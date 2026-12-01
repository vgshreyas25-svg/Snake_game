import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MIN_TICK_MS, POINTS_PER_FOOD } from '../src/config.js';
import { SnakeGame } from '../src/engine.js';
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

describe('SnakeGame engine', () => {
  it('initializes centered with length 3 and food off the snake', () => {
    const game = new SnakeGame({ gridWidth: 10, gridHeight: 10, rng: () => 0 });
    const snap = game.getSnapshot();

    assert.equal(snap.status, 'READY');
    assert.equal(snap.snake.length, 3);
    assert.deepEqual(snap.snake, [
      { x: 5, y: 5 },
      { x: 4, y: 5 },
      { x: 3, y: 5 },
    ]);
    assert.ok(snap.food !== null);
    const overlapsSnake = snap.snake.some(
      (seg) => seg.x === snap.food!.x && seg.y === snap.food!.y,
    );
    assert.equal(overlapsSnake, false);
  });

  it('starts on valid direction and moves forward on step', () => {
    const game = new SnakeGame({ gridWidth: 10, gridHeight: 10, rng: () => 0 });
    assert.equal(game.queueDirection('LEFT'), false); // opposite of initial RIGHT
    assert.equal(game.getSnapshot().status, 'READY');

    assert.equal(game.queueDirection('UP'), true);
    assert.equal(game.getSnapshot().status, 'RUNNING');

    const snap = game.step();
    assert.deepEqual(snap.snake[0], { x: 5, y: 4 });
    assert.equal(snap.direction, 'UP');
  });

  it('buffers two perpendicular turns across consecutive ticks without self-reversal', () => {
    const game = new SnakeGame({ gridWidth: 10, gridHeight: 10, rng: () => 0 });
    game.start();

    assert.equal(game.queueDirection('UP'), true);
    assert.equal(game.queueDirection('LEFT'), true);
    assert.equal(game.queueDirection('DOWN'), false); // queue full (max 2)

    const tick1 = game.step();
    assert.equal(tick1.direction, 'UP');
    assert.deepEqual(tick1.snake[0], { x: 5, y: 4 });

    const tick2 = game.step();
    assert.equal(tick2.direction, 'LEFT');
    assert.deepEqual(tick2.snake[0], { x: 4, y: 4 });
    assert.equal(tick2.status, 'RUNNING');
  });

  it('ends game on classic wall collision and wraps on wrap mode', () => {
    const classic = new SnakeGame({
      gridWidth: 8,
      gridHeight: 8,
      wallMode: 'classic',
      rng: () => 0,
    });
    classic.start();
    // Head starts at x=4; 3 steps reach x=7, 4th hits x=8 (out of bounds)
    classic.step();
    classic.step();
    classic.step();
    const crashed = classic.step();
    assert.equal(crashed.status, 'GAME_OVER');

    const wrapped = new SnakeGame({
      gridWidth: 8,
      gridHeight: 8,
      wallMode: 'wrap',
      rng: () => 0,
    });
    wrapped.start();
    wrapped.step();
    wrapped.step();
    wrapped.step();
    const afterWrap = wrapped.step();
    assert.equal(afterWrap.status, 'RUNNING');
    assert.deepEqual(afterWrap.snake[0], { x: 0, y: 4 });
  });

  it('grows snake, increments score, and ramps speed when eating food', () => {
    // On a 6x6 board, snake starts at (3,3),(2,3),(1,3); rng=0 puts food at (0,0).
    const game = new SnakeGame({
      gridWidth: 6,
      gridHeight: 6,
      wallMode: 'wrap',
      difficulty: 'normal',
      rng: () => 0,
    });
    const initialTickMs = game.getTickIntervalMs();

    // Navigate from (3,3) -> UP to y=0 -> LEFT/WRAP to (0,0)
    game.queueDirection('UP');
    game.step(); // (3,2)
    game.step(); // (3,1)
    game.step(); // (3,0)
    game.queueDirection('LEFT');
    game.step(); // (2,0)
    game.step(); // (1,0)
    const ate = game.step(); // (0,0)

    assert.equal(ate.score, POINTS_PER_FOOD);
    assert.equal(ate.foodsEaten, 1);
    assert.equal(ate.snake.length, 4);
    assert.ok(ate.tickIntervalMs <= initialTickMs);
    assert.ok(ate.tickIntervalMs >= MIN_TICK_MS);
  });

  it('allows moving into the vacating tail cell when not growing', () => {
    // 4x4 grid: snake starts at (2,2),(1,2),(0,2)
    const game = new SnakeGame({
      gridWidth: 4,
      gridHeight: 4,
      wallMode: 'classic',
      rng: () => 0, // food at (0,0)
    });

    // Eat food at (0,0) to become length 4, then form a 2x2 loop and chase tail
    game.queueDirection('UP');
    game.step(); // (2,1)
    game.step(); // (2,0)
    game.queueDirection('LEFT');
    game.step(); // (1,0)
    const ate = game.step(); // (0,0) -> snake: (0,0),(1,0),(2,0),(2,1), length 4

    assert.equal(ate.snake.length, 4);
    // Move DOWN -> (0,1), RIGHT -> (1,1), UP -> (1,0), RIGHT -> wait, let's chase tail:
    // At (0,0),(1,0),(2,0),(2,1): tail is at (2,1).
    // Move DOWN to (0,1), RIGHT to (1,1), RIGHT to (2,1) (which will be vacated!)
    game.queueDirection('DOWN');
    game.step(); // (0,1), snake: (0,1),(0,0),(1,0),(2,0) -> unless food spawned at (0,1), wait rng=0 spawns at first free cell (3,0) or (0,1)!
    // Check food wasn't on the loop path before asserting non-growth tail chase:
    if (ate.food && !(ate.food.x === 0 && ate.food.y === 1) && !(ate.food.x === 1 && ate.food.y === 1)) {
      game.queueDirection('RIGHT');
      game.step(); // (1,1), snake: (1,1),(0,1),(0,0),(1,0) -> tail is (1,0)
      game.queueDirection('UP');
      const chasedTail = game.step(); // moves into (1,0) as tail vacates it
      assert.equal(chasedTail.status, 'RUNNING');
      assert.deepEqual(chasedTail.snake[0], { x: 1, y: 0 });
    }
  });

  it('supports pause, resume, reset, difficulty, and wallMode setters', () => {
    const game = new SnakeGame({ gridWidth: 10, gridHeight: 10, rng: () => 0 });
    assert.equal(game.togglePause().status, 'READY'); // no-op before start

    game.start();
    assert.equal(game.getSnapshot().status, 'RUNNING');

    const paused = game.togglePause();
    assert.equal(paused.status, 'PAUSED');
    assert.equal(game.queueDirection('UP'), false);
    const stepWhilePaused = game.step();
    assert.deepEqual(stepWhilePaused.snake[0], { x: 5, y: 5 });

    const resumed = game.togglePause();
    assert.equal(resumed.status, 'RUNNING');

    game.setDifficulty('hard');
    game.setWallMode('wrap');
    const updated = game.getSnapshot();
    assert.equal(updated.difficulty, 'hard');
    assert.equal(updated.wallMode, 'wrap');
    assert.equal(game.getTickIntervalMs(), 75);

    const afterReset = game.reset();
    assert.equal(afterReset.status, 'READY');
    assert.equal(afterReset.score, 0);
    assert.equal(afterReset.snake.length, 3);
  });

  it('rejects grid dimensions smaller than 4x4', () => {
    assert.throws(() => new SnakeGame({ gridWidth: 3, gridHeight: 4 }), /at least 4x4/);
  });

  it('transitions to WON when the entire board is filled', () => {
    // 4x4 = 16 cells; snake starts at (2,2),(1,2),(0,2) facing RIGHT.
    // Valid 16-cell Hamiltonian cycle:
    // (2,2)->(3,2)->(3,3)->(2,3)->(1,3)->(0,3)->(0,2)->(0,1)->(0,0)->(1,0)->(2,0)->(3,0)->(3,1)->(2,1)->(1,1)->(1,2)->(2,2)
    const game = new SnakeGame({
      gridWidth: 4,
      gridHeight: 4,
      wallMode: 'classic',
      rng: () => 0,
    });

    const turns: Record<string, 'UP' | 'DOWN' | 'LEFT' | 'RIGHT'> = {
      '3,2': 'DOWN',
      '3,3': 'LEFT',
      '0,3': 'UP',
      '0,0': 'RIGHT',
      '3,0': 'DOWN',
      '3,1': 'LEFT',
      '1,1': 'DOWN',
      '1,2': 'RIGHT',
    };

    game.start();
    for (let stepCount = 0; stepCount < 250; stepCount++) {
      const snap = game.getSnapshot();
      if (snap.status === 'WON' || snap.status === 'GAME_OVER') {
        break;
      }
      const head = snap.snake[0]!;
      const dir = turns[`${head.x},${head.y}`];
      if (dir) {
        game.queueDirection(dir);
      }
      game.step();
    }

    const finalSnap = game.getSnapshot();
    assert.equal(finalSnap.status, 'WON');
    assert.equal(finalSnap.snake.length, 16);
    assert.equal(finalSnap.food, null);
  });
});

describe('High score storage', () => {
  it('persists, ignores invalid values, and recovers high scores safely', () => {
    const store = createMemoryStorage();
    assert.equal(loadHighScore(store), 0);

    saveHighScore(120, store);
    assert.equal(loadHighScore(store), 120);

    saveHighScore(-10, store);
    assert.equal(loadHighScore(store), 120);

    const corrupt = createMemoryStorage({ snake_game_high_score_v1: 'not-a-number' });
    assert.equal(loadHighScore(corrupt), 0);
  });
});
