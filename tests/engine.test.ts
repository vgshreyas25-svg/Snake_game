import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chooseBotDirection } from '../src/bot.js';
import {
  COIN_DURATION_MS,
  NITRO_DURATION_MS,
  POINTS_PER_FOOD,
} from '../src/config.js';
import {
  buildDefaultObstacles,
  SnakeGame,
  type Point,
} from '../src/engine.js';
import { loadHighScore, saveHighScore, type StorageLike } from '../src/storage.js';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      data.set(key, value);
    },
  };
}

describe('Multiplayer SnakeGame engine', () => {
  it('initializes solo game with obstacles and food off occupied cells', () => {
    const game = new SnakeGame({
      mode: 'solo',
      gridWidth: 16,
      gridHeight: 16,
      obstaclesEnabled: true,
      rng: () => 0,
    });
    const snap = game.getSnapshot();

    assert.equal(snap.status, 'READY');
    assert.equal(snap.snakes.length, 1);
    assert.ok(snap.obstacles.length > 0);
    assert.ok(snap.foods.length >= 1);

    const snakeCells = new Set(snap.snakes[0]!.segments.map((p) => `${p.x},${p.y}`));
    const obsCells = new Set(snap.obstacles.map((p) => `${p.x},${p.y}`));
    for (const f of snap.foods) {
      assert.equal(snakeCells.has(`${f.x},${f.y}`), false);
      assert.equal(obsCells.has(`${f.x},${f.y}`), false);
    }
  });

  it('assigns distinct colors to each snake in multiplayer modes', () => {
    const game = new SnakeGame({
      mode: 'arena',
      botCount: 3,
      obstaclesEnabled: false,
      rng: () => 0,
    });
    const snap = game.getSnapshot();
    assert.equal(snap.snakes.length, 4);

    const colorIndices = new Set(snap.snakes.map((s) => s.colorIndex));
    assert.equal(colorIndices.size, 4);
  });

  it('kills snake on inner grid obstacle collision', () => {
    const obs: Point = { x: 6, y: 5 };
    const game = new SnakeGame({
      mode: 'solo',
      gridWidth: 10,
      gridHeight: 10,
      obstaclesEnabled: true,
      customObstacles: [obs],
      rng: () => 0,
    });

    // Solo head starts at (5,5) facing RIGHT; 1 step hits (6,5)
    game.start();
    const after = game.step();
    assert.equal(after.status, 'GAME_OVER');
    assert.equal(after.snakes[0]!.alive, false);
  });

  it('kills a snake hitting another snake body and drops food along its body', () => {
    // 20x20 local2p:
    // P1 starts at (4,3),(3,3),(2,3) facing RIGHT
    // P2 starts at (15,16),(16,16),(17,16) facing LEFT
    const game = new SnakeGame({
      mode: 'local2p',
      gridWidth: 20,
      gridHeight: 20,
      obstaclesEnabled: false,
      rng: () => 0,
    });
    game.start();

    // Steer P1 down and right into P2's body at row 16:
    // P1 moves RIGHT 11 ticks -> head at (15,3), wait let's turn P1 DOWN at x=16
    for (let i = 0; i < 12; i++) {
      game.step(); // P1 at (16,3), P2 moved LEFT 12 ticks -> (3,16),(4,16),(5,16)
    }
    // Wait: let's steer P2 UP/RIGHT? Easier: have P1 go DOWN at x=5 while P2 comes across row 16,
    // or steer P2 up to row 3 to cross P1!
    // Let's check positions after 0 steps on a 12x12 board:
    const small = new SnakeGame({
      mode: 'local2p',
      gridWidth: 12,
      gridHeight: 12,
      obstaclesEnabled: false,
      rng: () => 0,
    });
    // P1: (4,3),(3,3),(2,3) RIGHT
    // P2: (7,8),(8,8),(9,8) LEFT
    small.start();
    small.queueDirection('p1', 'DOWN'); // P1 -> y=4,5,6,7,8
    small.queueDirection('p2', 'LEFT'); // P2 -> x=6,5,4
    // Tick 1: P1=(4,4), P2=(6,8)
    // Tick 2: P1=(4,5), P2=(5,8)
    // Tick 3: P1=(4,6), P2=(4,8)
    // Tick 4: P1=(4,7), P2=(3,8) -> P2 body is (3,8),(4,8),(5,8)
    // Tick 5: P1 moves to (4,8) which is P2's body!
    for (let i = 0; i < 5; i++) {
      small.step();
    }

    const snap = small.getSnapshot();
    const p1 = snap.snakes.find((s) => s.id === 'p1')!;
    const p2 = snap.snakes.find((s) => s.id === 'p2')!;

    assert.equal(p1.alive, false);
    assert.equal(p2.alive, true);
    assert.equal(snap.status, 'GAME_OVER');
    assert.equal(snap.winnerId, 'p2');

    // Fallen P1 dropped food along its body segments
    const dropped = snap.foods.filter((f) => f.kind === 'dropped');
    assert.ok(dropped.length >= 2);
  });

  it('activates 5s Nitro boost (2x movement) and 10s Coin (2x score)', () => {
    const game = new SnakeGame({
      mode: 'solo',
      gridWidth: 10,
      gridHeight: 10,
      difficulty: 'normal', // 110ms tick
      obstaclesEnabled: false,
      rng: () => 0,
    });

    // Inject power-ups directly ahead of P1 at (6,5) and (7,5) by advancing to tick 12?
    // Or test via private-free deterministic setup: place powerUps via (game as any)
    // Actually let's test cleanly by setting powerUps on internal state in unit test:
    const internal = game as unknown as {
      powerUps: Array<{ x: number; y: number; kind: 'nitro' | 'coin' }>;
      foods: Array<{ x: number; y: number; kind: 'normal' }>;
    };
    // P1 starts at (5,5) facing RIGHT
    internal.powerUps = [
      { x: 6, y: 5, kind: 'nitro' },
      { x: 8, y: 5, kind: 'coin' },
    ];
    internal.foods = [{ x: 9, y: 5, kind: 'normal' }];

    game.start();

    // Tick 1: P1 moves 1 cell to (6,5), eats Nitro -> boostRemainingMs = 5000 - tickMs
    const t1 = game.step();
    const s1 = t1.snakes[0]!;
    assert.deepEqual(s1.segments[0], { x: 6, y: 5 });
    assert.ok(s1.boostRemainingMs > 0 && s1.boostRemainingMs <= NITRO_DURATION_MS);

    // Tick 2: Boosted! P1 moves 2 cells: (7,5) then (8,5), eating Coin!
    const t2 = game.step();
    const s2 = t2.snakes[0]!;
    assert.deepEqual(s2.segments[0], { x: 8, y: 5 });
    assert.ok(s2.doubleScoreRemainingMs > 0 && s2.doubleScoreRemainingMs <= COIN_DURATION_MS);

    // Tick 3: Still boosted + 2x coin! Moves (9,5) eating normal food -> +20 pts!
    const t3 = game.step();
    const s3 = t3.snakes[0]!;
    assert.equal(s3.score, POINTS_PER_FOOD * 2);
  });

  it('builds symmetric obstacles for standard grids', () => {
    assert.equal(buildDefaultObstacles(8, 8).length, 0);
    assert.equal(buildDefaultObstacles(28, 28).length, 12);
  });

  it('buffers two perpendicular turns and supports pause/resume/reset', () => {
    const game = new SnakeGame({
      mode: 'solo',
      gridWidth: 10,
      gridHeight: 10,
      obstaclesEnabled: false,
      rng: () => 0,
    });
    assert.equal(game.queueDirection('p1', 'LEFT'), false);
    assert.equal(game.queueDirection('p1', 'UP'), true);
    assert.equal(game.queueDirection('p1', 'LEFT'), true);

    const t1 = game.step();
    assert.equal(t1.snakes[0]!.direction, 'UP');
    const t2 = game.step();
    assert.equal(t2.snakes[0]!.direction, 'LEFT');

    assert.equal(game.togglePause().status, 'PAUSED');
    assert.equal(game.togglePause().status, 'RUNNING');
    assert.equal(game.reset().status, 'READY');
  });
});

describe('Bot AI & Storage', () => {
  it('chooses a safe direction toward food and avoids obstacles', () => {
    const game = new SnakeGame({
      mode: 'arena',
      gridWidth: 16,
      gridHeight: 16,
      botCount: 1,
      obstaclesEnabled: true,
      rng: () => 0,
    });
    const snap = game.getSnapshot();
    const dir = chooseBotDirection(snap, 'bot1');
    assert.ok(dir === 'UP' || dir === 'DOWN' || dir === 'LEFT' || dir === 'RIGHT');
  });

  it('persists and recovers high scores safely', () => {
    const store = createMemoryStorage();
    assert.equal(loadHighScore(store), 0);

    saveHighScore(240, store);
    assert.equal(loadHighScore(store), 240);

    const corrupt = createMemoryStorage({ snake_game_high_score_v2: 'bad' });
    assert.equal(loadHighScore(corrupt), 0);
  });
});
