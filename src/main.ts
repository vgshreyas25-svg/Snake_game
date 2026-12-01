import { chooseBotDirection } from './bot.js';
import {
  type Difficulty,
  type GameMode,
  SNAKE_PALETTES,
  type WallMode,
} from './config.js';
import { type Direction, type GameSnapshot, SnakeGame } from './engine.js';
import { OnlineSession } from './network.js';
import { CanvasRenderer } from './renderer.js';
import { loadHighScore, saveHighScore } from './storage.js';

function getElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required DOM element #${id}`);
  }
  return el as T;
}

const ARROW_TO_DIR: Record<string, Direction> = {
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
};

const WASD_TO_DIR: Record<string, Direction> = {
  w: 'UP',
  W: 'UP',
  s: 'DOWN',
  S: 'DOWN',
  a: 'LEFT',
  A: 'LEFT',
  d: 'RIGHT',
  D: 'RIGHT',
};

function bootstrap(): void {
  const canvas = getElement<HTMLCanvasElement>('game-canvas');
  const highScoreEl = getElement<HTMLElement>('high-score-value');
  const playersBar = getElement<HTMLElement>('players-bar');
  const modeSelect = getElement<HTMLSelectElement>('mode-select');
  const difficultySelect = getElement<HTMLSelectElement>('difficulty-select');
  const wallModeBtn = getElement<HTMLButtonElement>('wall-mode-btn');
  const obstaclesBtn = getElement<HTMLButtonElement>('obstacles-btn');
  const pauseBtn = getElement<HTMLButtonElement>('pause-btn');
  const restartBtn = getElement<HTMLButtonElement>('restart-btn');

  const onlinePanel = getElement<HTMLElement>('online-panel');
  const hostRoomBtn = getElement<HTMLButtonElement>('host-room-btn');
  const roomInput = getElement<HTMLInputElement>('room-code-input');
  const joinRoomBtn = getElement<HTMLButtonElement>('join-room-btn');
  const onlineStatusEl = getElement<HTMLElement>('online-status');

  const overlay = getElement<HTMLElement>('board-overlay');
  const overlayTitle = getElement<HTMLElement>('overlay-title');
  const overlaySubtitle = getElement<HTMLElement>('overlay-subtitle');
  const overlayActionBtn = getElement<HTMLButtonElement>('overlay-action-btn');

  const renderer = new CanvasRenderer(canvas);
  const online = new OnlineSession();

  let currentMode: GameMode = modeSelect.value as GameMode;
  let difficulty: Difficulty = difficultySelect.value as Difficulty;
  let wallMode: WallMode = 'classic';
  let obstaclesEnabled = true;
  let onlineRole: 'none' | 'host' | 'client' = 'none';
  let localPlayerId = 'p1';
  let remotePlayers: Array<{ id: string; name: string }> = [];
  let clientSnapshot: GameSnapshot | null = null;

  let highScore = loadHighScore();
  let lastFrameMs = performance.now();
  let accumulatorMs = 0;

  let game = createGame();

  function createGame(): SnakeGame {
    return new SnakeGame({
      mode: currentMode,
      difficulty,
      wallMode,
      obstaclesEnabled,
      remotePlayers,
    });
  }

  function activeSnapshot(): GameSnapshot {
    return onlineRole === 'client' && clientSnapshot ? clientSnapshot : game.getSnapshot();
  }

  function renderPlayersHud(snapshot: GameSnapshot): void {
    playersBar.innerHTML = '';
    for (const snake of snapshot.snakes) {
      const palette = SNAKE_PALETTES[snake.colorIndex % SNAKE_PALETTES.length]!;
      const card = document.createElement('div');
      card.className = `player-chip${snake.alive ? '' : ' eliminated'}`;
      card.style.borderColor = palette.badge;

      const dot = document.createElement('span');
      dot.className = 'player-dot';
      dot.style.background = palette.head;

      const meta = document.createElement('div');
      meta.className = 'player-meta';

      const nameLine = document.createElement('span');
      nameLine.className = 'player-name';
      nameLine.textContent = snake.name;

      const effects: string[] = [];
      if (snake.boostRemainingMs > 0) {
        effects.push(`⚡${Math.ceil(snake.boostRemainingMs / 1000)}s`);
      }
      if (snake.doubleScoreRemainingMs > 0) {
        effects.push(`2×${Math.ceil(snake.doubleScoreRemainingMs / 1000)}s`);
      }

      const scoreLine = document.createElement('strong');
      scoreLine.className = 'player-score';
      scoreLine.textContent = snake.alive
        ? `${snake.score} pts${effects.length ? ` · ${effects.join(' ')}` : ''}`
        : `${snake.score} pts · OUT`;

      meta.append(nameLine, scoreLine);
      card.append(dot, meta);
      playersBar.appendChild(card);
    }
  }

  function syncUI(snapshot: GameSnapshot): void {
    const topScore = snapshot.snakes.reduce((m, s) => Math.max(m, s.score), 0);
    if (topScore > highScore) {
      highScore = topScore;
      saveHighScore(highScore);
    }
    highScoreEl.textContent = String(highScore);

    renderPlayersHud(snapshot);

    wallModeBtn.textContent =
      snapshot.wallMode === 'classic' ? 'Walls: Classic' : 'Walls: Wrap';
    obstaclesBtn.textContent = snapshot.obstaclesEnabled
      ? 'Obstacles: On'
      : 'Obstacles: Off';

    const isClient = onlineRole === 'client';
    pauseBtn.disabled =
      isClient ||
      snapshot.status === 'READY' ||
      snapshot.status === 'GAME_OVER' ||
      snapshot.status === 'WON';
    pauseBtn.textContent = snapshot.status === 'PAUSED' ? 'Resume' : 'Pause';

    const canChangeSettings =
      !isClient &&
      (snapshot.status === 'READY' ||
        snapshot.status === 'GAME_OVER' ||
        snapshot.status === 'WON');
    difficultySelect.disabled = !canChangeSettings;
    wallModeBtn.disabled = !canChangeSettings;
    obstaclesBtn.disabled = !canChangeSettings;
    restartBtn.disabled = isClient;

    onlinePanel.classList.toggle('hidden', currentMode !== 'online');

    if (snapshot.status === 'RUNNING') {
      overlay.classList.add('hidden');
      return;
    }

    overlay.classList.remove('hidden');
    if (snapshot.status === 'READY') {
      overlayTitle.textContent =
        currentMode === 'local2p'
          ? '2P Local Ready'
          : currentMode === 'online'
            ? 'Online Room Ready'
            : 'Ready to Play';
      overlaySubtitle.textContent =
        currentMode === 'local2p'
          ? 'P1: Arrow Keys · P2: WASD. Press Start or move to begin.'
          : isClient
            ? 'Waiting for the room host to start the match...'
            : 'Move with Arrows / WASD or press Start. Collect ⚡ Nitro & 2× Coins!';
      overlayActionBtn.textContent = isClient ? 'Connected' : 'Start Game';
      overlayActionBtn.disabled = isClient;
    } else if (snapshot.status === 'PAUSED') {
      overlayTitle.textContent = 'Paused';
      overlaySubtitle.textContent = 'Press Space or P to resume.';
      overlayActionBtn.textContent = 'Resume';
      overlayActionBtn.disabled = isClient;
    } else if (snapshot.status === 'WON') {
      const winner = snapshot.snakes.find((s) => s.id === snapshot.winnerId);
      overlayTitle.textContent = 'Perfect Board!';
      overlaySubtitle.textContent = winner
        ? `${winner.name} wins with ${winner.score} pts!`
        : 'Board cleared!';
      overlayActionBtn.textContent = 'Play Again';
      overlayActionBtn.disabled = isClient;
    } else {
      const winner = snapshot.snakes.find((s) => s.id === snapshot.winnerId);
      if (snapshot.mode === 'solo') {
        const solo = snapshot.snakes[0];
        overlayTitle.textContent = 'Game Over';
        overlaySubtitle.textContent = `Final Score: ${solo?.score ?? 0}`;
      } else if (winner) {
        overlayTitle.textContent = `${winner.name} Wins!`;
        overlaySubtitle.textContent = `Score: ${winner.score} pts (Length ${winner.segments.length})`;
      } else {
        overlayTitle.textContent = 'Draw!';
        overlaySubtitle.textContent = 'All snakes were eliminated.';
      }
      overlayActionBtn.textContent = isClient ? 'Waiting for Host' : 'Play Again';
      overlayActionBtn.disabled = isClient;
    }
  }

  function rebuildAndReset(): void {
    accumulatorMs = 0;
    clientSnapshot = null;
    game = createGame();
    const snap = game.getSnapshot();
    if (onlineRole === 'host') {
      online.broadcastSnapshot(snap);
    }
    syncUI(snap);
  }

  function handleDirection(playerId: string, dir: Direction): void {
    if (onlineRole === 'client') {
      online.sendInput(dir);
      return;
    }

    const prevStatus = game.getSnapshot().status;
    if (prevStatus === 'GAME_OVER' || prevStatus === 'WON') {
      return;
    }
    if (game.queueDirection(playerId, dir) && prevStatus === 'READY') {
      accumulatorMs = 0;
      const snap = game.getSnapshot();
      if (onlineRole === 'host') {
        online.broadcastSnapshot(snap);
      }
      syncUI(snap);
    }
  }

  window.addEventListener('keydown', (event) => {
    if (document.activeElement === roomInput) {
      return;
    }

    const arrowDir = ARROW_TO_DIR[event.key];
    if (arrowDir) {
      event.preventDefault();
      handleDirection(localPlayerId, arrowDir);
      return;
    }

    const wasdDir = WASD_TO_DIR[event.key];
    if (wasdDir) {
      event.preventDefault();
      const targetId = currentMode === 'local2p' ? 'p2' : localPlayerId;
      handleDirection(targetId, wasdDir);
      return;
    }

    if (event.key === ' ' || event.key === 'p' || event.key === 'P') {
      if (onlineRole === 'client') return;
      event.preventDefault();
      const current = game.getSnapshot();
      if (current.status === 'READY') {
        game.start();
        accumulatorMs = 0;
        syncUI(game.getSnapshot());
      } else if (current.status === 'RUNNING' || current.status === 'PAUSED') {
        syncUI(game.togglePause());
      }
      return;
    }

    if (event.key === 'r' || event.key === 'R' || event.key === 'Enter') {
      if (onlineRole === 'client') return;
      const current = game.getSnapshot();
      if (current.status === 'READY' && event.key === 'Enter') {
        event.preventDefault();
        game.start();
        accumulatorMs = 0;
        syncUI(game.getSnapshot());
      } else if (
        event.key === 'r' ||
        event.key === 'R' ||
        current.status === 'GAME_OVER' ||
        current.status === 'WON'
      ) {
        event.preventDefault();
        rebuildAndReset();
      }
    }
  });

  modeSelect.addEventListener('change', () => {
    online.close();
    onlineRole = 'none';
    localPlayerId = 'p1';
    remotePlayers = [];
    onlineStatusEl.textContent = 'Host a room or enter a code to join.';
    currentMode = modeSelect.value as GameMode;
    rebuildAndReset();
  });

  difficultySelect.addEventListener('change', () => {
    difficulty = difficultySelect.value as Difficulty;
    game.setDifficulty(difficulty);
    syncUI(activeSnapshot());
  });

  wallModeBtn.addEventListener('click', () => {
    wallMode = wallMode === 'classic' ? 'wrap' : 'classic';
    game.setWallMode(wallMode);
    syncUI(activeSnapshot());
  });

  obstaclesBtn.addEventListener('click', () => {
    obstaclesEnabled = !obstaclesEnabled;
    game.setObstaclesEnabled(obstaclesEnabled);
    syncUI(activeSnapshot());
  });

  pauseBtn.addEventListener('click', () => {
    if (onlineRole === 'client') return;
    syncUI(game.togglePause());
  });

  restartBtn.addEventListener('click', () => {
    if (onlineRole === 'client') return;
    rebuildAndReset();
  });

  overlayActionBtn.addEventListener('click', () => {
    if (onlineRole === 'client') return;
    const status = game.getSnapshot().status;
    if (status === 'READY') {
      game.start();
      accumulatorMs = 0;
      const snap = game.getSnapshot();
      if (onlineRole === 'host') online.broadcastSnapshot(snap);
      syncUI(snap);
    } else if (status === 'PAUSED') {
      syncUI(game.togglePause());
    } else {
      rebuildAndReset();
    }
  });

  hostRoomBtn.addEventListener('click', () => {
    onlineRole = 'host';
    localPlayerId = 'p1';
    onlineStatusEl.textContent = 'Creating room...';
    online.startHost({
      onReady: (roomId) => {
        onlineStatusEl.textContent = `Room Code: ${roomId} (waiting for players)`;
        rebuildAndReset();
      },
      onPeersChanged: (players) => {
        remotePlayers = [...players];
        onlineStatusEl.textContent = `Connected players: ${players.length + 1}/4`;
        rebuildAndReset();
      },
      onRemoteInput: (playerId, dir) => {
        game.queueDirection(playerId, dir);
      },
      onError: (msg) => {
        onlineStatusEl.textContent = `Host error: ${msg}`;
      },
    });
  });

  joinRoomBtn.addEventListener('click', () => {
    const code = roomInput.value.trim();
    if (!code) {
      onlineStatusEl.textContent = 'Enter a room code first.';
      return;
    }
    onlineRole = 'client';
    onlineStatusEl.textContent = `Connecting to ${code.toUpperCase()}...`;
    online.joinRoom(code, {
      onAssigned: (playerId) => {
        localPlayerId = playerId;
        onlineStatusEl.textContent = `Joined as ${playerId.toUpperCase()}`;
      },
      onSnapshot: (snap) => {
        clientSnapshot = snap;
        syncUI(snap);
      },
      onDisconnected: () => {
        onlineStatusEl.textContent = 'Disconnected from host.';
        onlineRole = 'none';
      },
      onError: (msg) => {
        onlineStatusEl.textContent = `Join error: ${msg}`;
      },
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-dir]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dir = btn.dataset.dir as Direction | undefined;
      if (dir) {
        handleDirection(localPlayerId, dir);
      }
    });
  });

  let touchStartX = 0;
  let touchStartY = 0;
  canvas.addEventListener(
    'touchstart',
    (e) => {
      const touch = e.touches[0];
      if (touch) {
        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
      }
    },
    { passive: true },
  );

  canvas.addEventListener(
    'touchend',
    (e) => {
      const touch = e.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - touchStartX;
      const dy = touch.clientY - touchStartY;
      if (Math.abs(dx) < 20 && Math.abs(dy) < 20) return;

      if (Math.abs(dx) > Math.abs(dy)) {
        handleDirection(localPlayerId, dx > 0 ? 'RIGHT' : 'LEFT');
      } else {
        handleDirection(localPlayerId, dy > 0 ? 'DOWN' : 'UP');
      }
    },
    { passive: true },
  );

  window.addEventListener('resize', () => renderer.resize());

  syncUI(activeSnapshot());

  function loop(nowMs: number): void {
    const deltaMs = Math.min(250, Math.max(0, nowMs - lastFrameMs));
    lastFrameMs = nowMs;

    if (onlineRole !== 'client') {
      const current = game.getSnapshot();
      if (current.status === 'RUNNING') {
        accumulatorMs += deltaMs;
        const tickMs = current.tickIntervalMs;
        while (accumulatorMs >= tickMs) {
          accumulatorMs -= tickMs;

          // Decide AI bot directions right before stepping
          const preSnap = game.getSnapshot();
          for (const snake of preSnap.snakes) {
            if (snake.alive && snake.isBot) {
              const botDir = chooseBotDirection(preSnap, snake.id);
              if (botDir) {
                game.queueDirection(snake.id, botDir);
              }
            }
          }

          const nextSnap = game.step();
          if (onlineRole === 'host') {
            online.broadcastSnapshot(nextSnap);
          }
          syncUI(nextSnap);
          if (nextSnap.status !== 'RUNNING') {
            accumulatorMs = 0;
            break;
          }
        }
      }
    }

    renderer.render(activeSnapshot(), nowMs);
    window.requestAnimationFrame(loop);
  }

  window.requestAnimationFrame(loop);
}

bootstrap();
