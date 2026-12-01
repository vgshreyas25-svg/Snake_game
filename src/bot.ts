import { type Direction, type GameSnapshot, type Point, pointKey } from './engine.js';

const ALL_DIRECTIONS: readonly Direction[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'];

const OPPOSITE: Record<Direction, Direction> = {
  UP: 'DOWN',
  DOWN: 'UP',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
};

const DELTAS: Record<Direction, Point> = {
  UP: { x: 0, y: -1 },
  DOWN: { x: 0, y: 1 },
  LEFT: { x: -1, y: 0 },
  RIGHT: { x: 1, y: 0 },
};

function distance(a: Point, b: Point, snapshot: GameSnapshot): number {
  let dx = Math.abs(a.x - b.x);
  let dy = Math.abs(a.y - b.y);
  if (snapshot.wallMode === 'wrap') {
    dx = Math.min(dx, snapshot.gridWidth - dx);
    dy = Math.min(dy, snapshot.gridHeight - dy);
  }
  return dx + dy;
}

export function chooseBotDirection(
  snapshot: GameSnapshot,
  botId: string,
): Direction | null {
  const bot = snapshot.snakes.find((s) => s.id === botId && s.alive);
  if (!bot || bot.segments.length === 0) {
    return null;
  }

  const head = bot.segments[0]!;
  const blocked = new Set<string>(snapshot.obstacles.map(pointKey));
  for (const snake of snapshot.snakes) {
    if (!snake.alive) continue;
    for (let i = 0; i < snake.segments.length - 1; i++) {
      blocked.add(pointKey(snake.segments[i]!));
    }
  }

  const targets: Point[] = [...snapshot.foods, ...snapshot.powerUps];

  const safeCandidates: Array<{ dir: Direction; score: number }> = [];
  for (const dir of ALL_DIRECTIONS) {
    if (dir === OPPOSITE[bot.direction]) continue;

    const delta = DELTAS[dir];
    let nx = head.x + delta.x;
    let ny = head.y + delta.y;

    if (snapshot.wallMode === 'wrap') {
      nx = (nx + snapshot.gridWidth) % snapshot.gridWidth;
      ny = (ny + snapshot.gridHeight) % snapshot.gridHeight;
    } else if (nx < 0 || nx >= snapshot.gridWidth || ny < 0 || ny >= snapshot.gridHeight) {
      continue;
    }

    const candidate: Point = { x: nx, y: ny };
    if (blocked.has(pointKey(candidate))) continue;

    let minTargetDist = 999;
    for (const target of targets) {
      const d = distance(candidate, target, snapshot);
      if (d < minTargetDist) {
        minTargetDist = d;
      }
    }

    // Slight preference to continue straight to avoid jittering
    const straightBonus = dir === bot.direction ? -0.25 : 0;
    safeCandidates.push({ dir, score: minTargetDist + straightBonus });
  }

  if (safeCandidates.length === 0) {
    return null;
  }

  safeCandidates.sort((a, b) => a.score - b.score);
  return safeCandidates[0]!.dir;
}
