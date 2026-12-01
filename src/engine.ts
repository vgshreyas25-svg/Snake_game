import {
  DIFFICULTY_SPEED_MS,
  type Difficulty,
  GRID_HEIGHT,
  GRID_WIDTH,
  MAX_SPEED_RAMP_MS,
  MIN_TICK_MS,
  POINTS_PER_FOOD,
  SPEED_RAMP_PER_FOOD_MS,
  type WallMode,
} from './config.js';

export type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
export type GameStatus = 'READY' | 'RUNNING' | 'PAUSED' | 'GAME_OVER' | 'WON';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface SnakeGameOptions {
  readonly gridWidth?: number;
  readonly gridHeight?: number;
  readonly difficulty?: Difficulty;
  readonly wallMode?: WallMode;
  readonly rng?: () => number;
}

export interface GameSnapshot {
  readonly gridWidth: number;
  readonly gridHeight: number;
  readonly snake: readonly Point[];
  readonly food: Point | null;
  readonly direction: Direction;
  readonly score: number;
  readonly foodsEaten: number;
  readonly status: GameStatus;
  readonly difficulty: Difficulty;
  readonly wallMode: WallMode;
  readonly tickIntervalMs: number;
}

const DIRECTION_DELTAS: Record<Direction, Point> = {
  UP: { x: 0, y: -1 },
  DOWN: { x: 0, y: 1 },
  LEFT: { x: -1, y: 0 },
  RIGHT: { x: 1, y: 0 },
};

const OPPOSITE_DIRECTION: Record<Direction, Direction> = {
  UP: 'DOWN',
  DOWN: 'UP',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
};

const MAX_TURN_QUEUE = 2;

export class SnakeGame {
  public readonly gridWidth: number;
  public readonly gridHeight: number;

  private readonly rng: () => number;
  private snake: Point[] = [];
  private food: Point | null = null;
  private direction: Direction = 'RIGHT';
  private turnQueue: Direction[] = [];
  private score = 0;
  private foodsEaten = 0;
  private status: GameStatus = 'READY';
  private difficulty: Difficulty;
  private wallMode: WallMode;

  constructor(options: SnakeGameOptions = {}) {
    this.gridWidth = options.gridWidth ?? GRID_WIDTH;
    this.gridHeight = options.gridHeight ?? GRID_HEIGHT;
    if (this.gridWidth < 4 || this.gridHeight < 4) {
      throw new Error('Grid dimensions must be at least 4x4.');
    }

    this.difficulty = options.difficulty ?? 'normal';
    this.wallMode = options.wallMode ?? 'classic';
    this.rng = options.rng ?? Math.random;

    this.reset();
  }

  public reset(): GameSnapshot {
    const centerX = Math.floor(this.gridWidth / 2);
    const centerY = Math.floor(this.gridHeight / 2);

    this.snake = [
      { x: centerX, y: centerY },
      { x: centerX - 1, y: centerY },
      { x: centerX - 2, y: centerY },
    ];
    this.direction = 'RIGHT';
    this.turnQueue = [];
    this.score = 0;
    this.foodsEaten = 0;
    this.status = 'READY';
    this.food = this.spawnFood();

    return this.getSnapshot();
  }

  public setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty;
  }

  public setWallMode(wallMode: WallMode): void {
    this.wallMode = wallMode;
  }

  public start(): void {
    if (this.status === 'READY') {
      this.status = 'RUNNING';
    }
  }

  public togglePause(): GameSnapshot {
    if (this.status === 'RUNNING') {
      this.status = 'PAUSED';
    } else if (this.status === 'PAUSED') {
      this.status = 'RUNNING';
      this.turnQueue = [];
    }
    return this.getSnapshot();
  }

  public queueDirection(nextDir: Direction): boolean {
    if (this.status === 'READY') {
      if (nextDir === OPPOSITE_DIRECTION[this.direction]) {
        return false;
      }
      this.status = 'RUNNING';
      if (nextDir !== this.direction) {
        this.turnQueue.push(nextDir);
      }
      return true;
    }

    if (this.status !== 'RUNNING') {
      return false;
    }

    const referenceDir =
      this.turnQueue.length > 0
        ? this.turnQueue[this.turnQueue.length - 1]!
        : this.direction;

    if (nextDir === referenceDir || nextDir === OPPOSITE_DIRECTION[referenceDir]) {
      return false;
    }

    if (this.turnQueue.length >= MAX_TURN_QUEUE) {
      return false;
    }

    this.turnQueue.push(nextDir);
    return true;
  }

  public step(): GameSnapshot {
    if (this.status !== 'RUNNING') {
      return this.getSnapshot();
    }

    const queued = this.turnQueue.shift();
    if (queued) {
      this.direction = queued;
    }

    const head = this.snake[0]!;
    const delta = DIRECTION_DELTAS[this.direction];
    let nextX = head.x + delta.x;
    let nextY = head.y + delta.y;

    if (this.wallMode === 'wrap') {
      nextX = (nextX + this.gridWidth) % this.gridWidth;
      nextY = (nextY + this.gridHeight) % this.gridHeight;
    } else if (
      nextX < 0 ||
      nextX >= this.gridWidth ||
      nextY < 0 ||
      nextY >= this.gridHeight
    ) {
      this.status = 'GAME_OVER';
      return this.getSnapshot();
    }

    const nextHead: Point = { x: nextX, y: nextY };
    const willEat =
      this.food !== null &&
      nextHead.x === this.food.x &&
      nextHead.y === this.food.y;

    // Exclude the tail when not growing since it vacates its cell on this tick.
    const collisionLimit = willEat ? this.snake.length : this.snake.length - 1;
    for (let i = 0; i < collisionLimit; i++) {
      const seg = this.snake[i]!;
      if (seg.x === nextHead.x && seg.y === nextHead.y) {
        this.status = 'GAME_OVER';
        return this.getSnapshot();
      }
    }

    this.snake.unshift(nextHead);

    if (willEat) {
      this.score += POINTS_PER_FOOD;
      this.foodsEaten += 1;
      this.food = this.spawnFood();
      if (this.food === null) {
        this.status = 'WON';
      }
    } else {
      this.snake.pop();
    }

    return this.getSnapshot();
  }

  public getTickIntervalMs(): number {
    const base = DIFFICULTY_SPEED_MS[this.difficulty];
    const ramp = Math.min(MAX_SPEED_RAMP_MS, this.foodsEaten * SPEED_RAMP_PER_FOOD_MS);
    return Math.max(MIN_TICK_MS, Math.round(base - ramp));
  }

  public getSnapshot(): GameSnapshot {
    return {
      gridWidth: this.gridWidth,
      gridHeight: this.gridHeight,
      snake: this.snake.map((segment) => ({ ...segment })),
      food: this.food ? { ...this.food } : null,
      direction: this.direction,
      score: this.score,
      foodsEaten: this.foodsEaten,
      status: this.status,
      difficulty: this.difficulty,
      wallMode: this.wallMode,
      tickIntervalMs: this.getTickIntervalMs(),
    };
  }

  private spawnFood(): Point | null {
    const occupied = new Set(this.snake.map((seg) => `${seg.x},${seg.y}`));
    const available: Point[] = [];

    for (let y = 0; y < this.gridHeight; y++) {
      for (let x = 0; x < this.gridWidth; x++) {
        if (!occupied.has(`${x},${y}`)) {
          available.push({ x, y });
        }
      }
    }

    if (available.length === 0) {
      return null;
    }

    const rawIndex = Math.floor(this.rng() * available.length);
    const safeIndex = Math.max(0, Math.min(available.length - 1, rawIndex));
    return available[safeIndex]!;
  }
}
