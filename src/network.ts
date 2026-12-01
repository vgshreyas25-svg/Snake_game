import Peer, { type DataConnection } from 'peerjs';
import type { Direction, GameSnapshot } from './engine.js';

export type NetworkMessage =
  | { readonly type: 'snapshot'; readonly snapshot: GameSnapshot }
  | { readonly type: 'input'; readonly direction: Direction }
  | { readonly type: 'assigned'; readonly playerId: string };

export interface OnlineHostCallbacks {
  onReady: (roomId: string) => void;
  onPeersChanged: (players: readonly { id: string; name: string }[]) => void;
  onRemoteInput: (playerId: string, direction: Direction) => void;
  onError: (message: string) => void;
}

export interface OnlineClientCallbacks {
  onAssigned: (playerId: string) => void;
  onSnapshot: (snapshot: GameSnapshot) => void;
  onDisconnected: () => void;
  onError: (message: string) => void;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'SNK-';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export class OnlineSession {
  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private clientConns = new Map<string, DataConnection>();

  public startHost(callbacks: OnlineHostCallbacks): void {
    this.close();
    const roomId = generateRoomCode();
    const peer = new Peer(roomId);
    this.peer = peer;

    peer.on('open', (id) => {
      callbacks.onReady(id);
    });

    peer.on('connection', (conn) => {
      if (this.clientConns.size >= 3) {
        conn.close();
        return;
      }

      const playerNumber = this.clientConns.size + 2;
      const playerId = `p${playerNumber}`;

      conn.on('open', () => {
        this.clientConns.set(playerId, conn);
        conn.send({ type: 'assigned', playerId } satisfies NetworkMessage);
        callbacks.onPeersChanged(this.listRemotePlayers());
      });

      conn.on('data', (raw) => {
        const msg = raw as NetworkMessage;
        if (msg && msg.type === 'input') {
          callbacks.onRemoteInput(playerId, msg.direction);
        }
      });

      conn.on('close', () => {
        this.clientConns.delete(playerId);
        callbacks.onPeersChanged(this.listRemotePlayers());
      });
    });

    peer.on('error', (err) => {
      callbacks.onError(err.message || 'PeerJS host error.');
    });
  }

  public joinRoom(roomId: string, callbacks: OnlineClientCallbacks): void {
    this.close();
    const peer = new Peer();
    this.peer = peer;

    peer.on('open', () => {
      const conn = peer.connect(roomId.trim().toUpperCase(), { reliable: true });
      this.hostConn = conn;

      conn.on('data', (raw) => {
        const msg = raw as NetworkMessage;
        if (!msg) return;
        if (msg.type === 'assigned') {
          callbacks.onAssigned(msg.playerId);
        } else if (msg.type === 'snapshot') {
          callbacks.onSnapshot(msg.snapshot);
        }
      });

      conn.on('close', () => {
        callbacks.onDisconnected();
      });

      conn.on('error', (err) => {
        callbacks.onError(err.message || 'Connection error.');
      });
    });

    peer.on('error', (err) => {
      callbacks.onError(err.message || 'Could not reach room.');
    });
  }

  public broadcastSnapshot(snapshot: GameSnapshot): void {
    const msg: NetworkMessage = { type: 'snapshot', snapshot };
    for (const conn of this.clientConns.values()) {
      if (conn.open) {
        conn.send(msg);
      }
    }
  }

  public sendInput(direction: Direction): void {
    if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'input', direction } satisfies NetworkMessage);
    }
  }

  public listRemotePlayers(): Array<{ id: string; name: string }> {
    return Array.from(this.clientConns.keys()).map((id, idx) => ({
      id,
      name: `Player ${idx + 2}`,
    }));
  }

  public close(): void {
    for (const conn of this.clientConns.values()) {
      conn.close();
    }
    this.clientConns.clear();
    this.hostConn?.close();
    this.hostConn = null;
    this.peer?.destroy();
    this.peer = null;
  }
}
