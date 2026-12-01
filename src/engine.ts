import {
  COIN_DURATION_MS,
  DIFFICULTY_SPEED_MS,
  type Difficulty,
  type GameMode,
  GRID_SIZE_MULTI,
  GRID_SIZE_SOLO,
  MAX_SPEED_RAMP_MS,
  MIN_TICK_MS,
  NITRO_DURATION_MS,
  POINTS_PER_FOOD,
  SNAKE_PALETTES,
  SPEED_RAMP_PER_FOOD_MS,
  type WallMode,
} from './config.js';

export type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
export type GameStatus = 'READY' | 'RUNNING' | 'PAUSED' | 'GAME_OVER' | 'WON';
export type FoodKind = 'normal' | 'dropped';
export type PowerUpKind = 'nitro' | 'coin';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface FoodItem extends Point {
  readonly kind: FoodKind;
  readonly color?: string;
}

export interface PowerUpItem extends Point {
  readonly kind: PowerUpKind;
}

export interface SnakeSnapshot {
  readonly id: string;
  readonly name: string;
  readonly colorIndex: number;
  readonly isBot: boolean;
  readonly segments: readonly Point[];
  readonly direction: Direction;
  readonly score: number;
  readonly foodsEaten: number;
  readonly alive: boolean;
  readonly boostRemainingMs: number;
  readonly doubleScoreRemainingMs: number;
}

export interface SnakeGameOptions {
  readonly gridWidth?: number;
  readonly gridHeight?: number;
  readonly mode?: GameMode;
  readonly difficulty?: Difficulty;
  readonly wallMode?: WallMode;
  readonly obstaclesEnabled?: boolean;
  readonly customObstacles?: readonly Point[];
  readonly botCount?: number;
  readonly remotePlayers?: readonly { readonly id: string; readonly name: string }[];
  readonly rng?: () => number;
}

export interface GameSnapshot {
  readonly gridWidth: number;
  readonly gridHeight: number;
  readonly mode: GameMode;
  readonly snakes: readonly SnakeSnapshot[];
  readonly foods: readonly FoodItem[];
  readonly powerUps: readonly PowerUpItem[];
  readonly obstacles: readonly Point[];
  readonly status: GameStatus;
  readonly winnerId: string | null;
  readonly difficulty: Difficulty;
  readonly wallMode: WallMode;
  readonly obstaclesEnabled: boolean;
  readonly tickIntervalMs: number;
}

interface InternalSnake {
  readonly id: string;
  readonly name: string;
  readonly colorIndex: number;
  readonly isBot: boolean;
  segments: Point[];
  direction: Direction;
  turnQueue: Direction[];
  score: number;
  foodsEaten: number;
  alive: boolean;
  boostRemainingMs: number;
  doubleScoreRemainingMs: number;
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

export function pointKey(p: Point): string {
  return `${p.x},${p.y}`;
}

export function buildDefaultObstacles(gridWidth: number, gridHeight: number): Point[] {
  if (gridWidth < 12 || gridHeight < 12) {
    return [];
  }

  const obstacles: Point[] = [];
  const qx1 = Math.floor(gridWidth * 0.25);
  const qx2 = gridWidth - 1 - qx1;
  const qy1 = Math.floor(gridHeight * 0.25);
  const qy2 = gridHeight - 1 - qy1;

  // Four symmetric L/pillar clusters well inside the grid away from spawn lanes
  const seeds: Point[] = [
    { x: qx1, y: qy1 },
    { x: qx1 + 1, y: qy1 },
    { x: qx1, y: qy1 + 1 },
    { x: qx2, y: qy1 },
    { x: qx2 - 1, y: qy1 },
    { x: qx2, y: qy1 + 1 },
    { x: qx1, y: qy2 },
    { x: qx1 + 1, y: qy2 },
    { x: qx1, y: qy2 - 1 },
    { x: qx2, y: qy2 },
    { x: qx2 - 1, y: qy2 },
    { x: qx2, y: qy2 - 1 },
  ];

  const seen = new Set<string>();
  for (const pt of seeds) {
    const key = pointKey(pt);
    if (!seen.has(key)) {
      seen.add(key);
      obstacles.push(pt);
    }
  }
  return obstacles;
}

export class SnakeGame {
  public readonly gridWidth: number;
  public readonly gridHeight: number;

  private readonly rng: () => number;
  private readonly customObstacles: readonly Point[] | undefined;
  private mode: GameMode;
  private difficulty: Difficulty;
  private wallMode: WallMode;
  private obstaclesEnabled: boolean;
  private botCount: number;
  private remotePlayers: readonly { readonly id: string; readonly name: string }[];

  private snakes: InternalSnake[] = [];
  private foods: FoodItem[] = [];
  private powerUps: PowerUpItem[] = [];
  private obstacles: Point[] = [];
  private status: GameStatus = 'READY';
  private winnerId: string | null = null;
  private tickCount = 0;

  constructor(options: SnakeGameOptions = {}) {
    this.mode = options.mode ?? 'solo';
    const defaultSize = this.mode === 'solo' ? GRID_SIZE_SOLO : GRID_SIZE_MULTI;
    this.gridWidth = options.gridWidth ?? defaultSize;
    this.gridHeight = options.gridHeight ?? defaultSize;
    if (this.gridWidth < 6 || this.gridHeight < 6) {
      throw new Error('Grid dimensions must be at least 6x6.');
    }

    this.difficulty = options.difficulty ?? 'normal';
    this.wallMode = options.wallMode ?? 'classic';
    this.obstaclesEnabled = options.obstaclesEnabled ?? true;
    this.customObstacles = options.customObstacles;
    this.botCount = options.botCount ?? (this.mode === 'arena' ? 3 : 0);
    this.remotePlayers = options.remotePlayers ?? [];
    this.rng = options.rng ?? Math.random;

    this.reset();
  }

  public reset(): GameSnapshot {
    this.snakes = this.createInitialSnakes();
    this.foods = [];
    this.powerUps = [];
    this.status = 'READY';
    this.winnerId = null;
    this.tickCount = 0;

    if (this.obstaclesEnabled) {
      const candidateObstacles = this.customObstacles
        ? [...this.customObstacles]
        : buildDefaultObstacles(this.gridWidth, this.gridHeight);
      const snakeCells = this.getOccupiedSnakeCells();
      this.obstacles = candidateObstacles.filter(
        (obs) =>
          obs.x >= 0 &&
          obs.x < this.gridWidth &&
          obs.y >= 0 &&
          obs.y < this.gridHeight &&
          !snakeCells.has(pointKey(obs)),
      );
    } else {
      this.obstacles = [];
    }

    this.replenishFood();
    return this.getSnapshot();
  }

  public setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty;
  }

  public setWallMode(wallMode: WallMode): void {
    this.wallMode = wallMode;
  }

  public setObstaclesEnabled(enabled: boolean): void {
    this.obstaclesEnabled = enabled;
    if (this.status === 'READY' || this.status === 'GAME_OVER' || this.status === 'WON') {
      this.reset();
    }
  }

  public setBotCount(count: number): void {
    this.botCount = Math.max(0, Math.min(3, Math.floor(count)));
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
      for (const snake of this.snakes) {
        snake.turnQueue = [];
      }
    }
    return this.getSnapshot();
  }

  public queueDirection(playerId: string, nextDir: Direction): boolean {
    const snake = this.snakes.find((s) => s.id === playerId && s.alive);
    if (!snake) {
      return false;
    }

    if (this.status === 'READY') {
      if (nextDir === OPPOSITE_DIRECTION[snake.direction]) {
        return false;
      }
      this.status = 'RUNNING';
      if (nextDir !== snake.direction) {
        snake.turnQueue.push(nextDir);
      }
      return true;
    }

    if (this.status !== 'RUNNING') {
      return false;
    }

    const referenceDir =
      snake.turnQueue.length > 0
        ? snake.turnQueue[snake.turnQueue.length - 1]!
        : snake.direction;

    if (nextDir === referenceDir || nextDir === OPPOSITE_DIRECTION[referenceDir]) {
      return false;
    }

    if (snake.turnQueue.length >= MAX_TURN_QUEUE) {
      return false;
    }

    snake.turnQueue.push(nextDir);
    return true;
  }

  public step(): GameSnapshot {
    if (this.status !== 'RUNNING') {
      return this.getSnapshot();
    }

    const tickMs = this.getTickIntervalMs();
    this.tickCount += 1;

    // Sub-step 1: all alive snakes move 1 cell
    const boostedIds = new Set(
      this.snakes.filter((s) => s.alive && s.boostRemainingMs > 0).map((s) => s.id),
    );

    this.resolveMovePhase(this.snakes.filter((s) => s.alive));

    // Sub-step 2: boosted snakes move 1 extra cell without tunneling
    if (this.status === 'RUNNING' && boostedIds.size > 0) {
      const stillBoostedAlive = this.snakes.filter(
        (s) => s.alive && boostedIds.has(s.id),
      );
      if (stillBoostedAlive.length > 0) {
        this.resolveMovePhase(stillBoostedAlive);
      }
    }

    // Tick down active power-up timers
    for (const snake of this.snakes) {
      if (!snake.alive) continue;
      if (snake.boostRemainingMs > 0) {
        snake.boostRemainingMs = Math.max(0, snake.boostRemainingMs - tickMs);
      }
      if (snake.doubleScoreRemainingMs > 0) {
        snake.doubleScoreRemainingMs = Math.max(0, snake.doubleScoreRemainingMs - tickMs);
      }
    }

    if (this.status === 'RUNNING') {
      this.replenishFood();
      this.maybeSpawnPowerUp();
    }

    return this.getSnapshot();
  }

  public getTickIntervalMs(): number {
    const base = DIFFICULTY_SPEED_MS[this.difficulty];
    const maxFoods = this.snakes.reduce((acc, s) => Math.max(acc, s.foodsEaten), 0);
    const ramp = Math.min(MAX_SPEED_RAMP_MS, maxFoods * SPEED_RAMP_PER_FOOD_MS);
    return Math.max(MIN_TICK_MS, Math.round(base - ramp));
  }

  public getSnapshot(): GameSnapshot {
    return {
      gridWidth: this.gridWidth,
      gridHeight: this.gridHeight,
      mode: this.mode,
      snakes: this.snakes.map((s) => ({
        id: s.id,
        name: s.name,
        colorIndex: s.colorIndex,
        isBot: s.isBot,
        segments: s.segments.map((seg) => ({ ...seg })),
        direction: s.direction,
        score: s.score,
        foodsEaten: s.foodsEaten,
        alive: s.alive,
        boostRemainingMs: s.boostRemainingMs,
        doubleScoreRemainingMs: s.doubleScoreRemainingMs,
      })),
      foods: this.foods.map((f) => ({ ...f })),
      powerUps: this.powerUps.map((p) => ({ ...p })),
      obstacles: this.obstacles.map((o) => ({ ...o })),
      status: this.status,
      winnerId: this.winnerId,
      difficulty: this.difficulty,
      wallMode: this.wallMode,
      obstaclesEnabled: this.obstaclesEnabled,
      tickIntervalMs: this.getTickIntervalMs(),
    };
  }

  private resolveMovePhase(movingSnakes: InternalSnake[]): void {
    if (movingSnakes.length === 0) return;

    const obstacleSet = new Set(this.obstacles.map(pointKey));
    const foodMap = new Map<string, number>();
    this.foods.forEach((f, idx) => foodMap.set(pointKey(f), idx));

    const nextHeads = new Map<string, Point>();
    const willEatFood = new Set<string>();
    const diedThisPhase = new Set<string>();

    // 1. Pop turns & compute next head positions
    for (const snake of movingSnakes) {
      const queued = snake.turnQueue.shift();
      if (queued) {
        snake.direction = queued;
      }

      const head = snake.segments[0]!;
      const delta = DIRECTION_DELTAS[snake.direction];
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
        diedThisPhase.add(snake.id);
        continue;
      }

      const nextHead: Point = { x: nextX, y: nextY };
      if (obstacleSet.has(pointKey(nextHead))) {
        diedThisPhase.add(snake.id);
        continue;
      }

      nextHeads.set(snake.id, nextHead);
      if (foodMap.has(pointKey(nextHead))) {
        willEatFood.add(snake.id);
      }
    }

    // 2. Head-to-head collisions among moving snakes
    const headCounts = new Map<string, string[]>();
    for (const [id, head] of nextHeads.entries()) {
      const k = pointKey(head);
      const list = headCounts.get(k) ?? [];
      list.push(id);
      headCounts.set(k, list);
    }
    for (const ids of headCounts.values()) {
      if (ids.length > 1) {
        for (const id of ids) {
          diedThisPhase.add(id);
        }
      }
    }

    // 3. Self & other-snake body collisions (against all currently alive snakes)
    const movingSet = new Set(movingSnakes.map((s) => s.id));
    for (const snake of movingSnakes) {
      if (diedThisPhase.has(snake.id)) continue;
      const nextHead = nextHeads.get(snake.id);
      if (!nextHead) continue;

      for (const other of this.snakes) {
        if (!other.alive) continue;
        // A moving snake that is not eating vacates its tail on this phase
        const otherIsMoving = movingSet.has(other.id);
        const otherWillEat = willEatFood.has(other.id);
        const limit =
          otherIsMoving && !otherWillEat
            ? other.segments.length - 1
            : other.segments.length;

        for (let i = 0; i < limit; i++) {
          const seg = other.segments[i]!;
          if (seg.x === nextHead.x && seg.y === nextHead.y) {
            diedThisPhase.add(snake.id);
            break;
          }
        }
        if (diedThisPhase.has(snake.id)) break;
      }
    }

    // 4. Advance survivors, consume food & power-ups
    const eatenFoodKeys = new Set<string>();
    for (const snake of movingSnakes) {
      if (diedThisPhase.has(snake.id)) continue;
      const nextHead = nextHeads.get(snake.id)!;
      const headKey = pointKey(nextHead);

      snake.segments.unshift(nextHead);

      if (willEatFood.has(snake.id) && !eatenFoodKeys.has(headKey)) {
        eatenFoodKeys.add(headKey);
        const multiplier = snake.doubleScoreRemainingMs > 0 ? 2 : 1;
        snake.score += POINTS_PER_FOOD * multiplier;
        snake.foodsEaten += 1;
      } else {
        snake.segments.pop();
      }

      // Check power-up pickup
      const powerUpIdx = this.powerUps.findIndex(
        (p) => p.x === nextHead.x && p.y === nextHead.y,
      );
      if (powerUpIdx !== -1) {
        const picked = this.powerUps[powerUpIdx]!;
        this.powerUps.splice(powerUpIdx, 1);
        if (picked.kind === 'nitro') {
          snake.boostRemainingMs = NITRO_DURATION_MS;
        } else {
          snake.doubleScoreRemainingMs = COIN_DURATION_MS;
        }
      }
    }

    if (eatenFoodKeys.size > 0) {
      this.foods = this.foods.filter((f) => !eatenFoodKeys.has(pointKey(f)));
    }

    // 5. Mark dead snakes and drop food along their bodies
    if (diedThisPhase.size > 0) {
      for (const snake of this.snakes) {
        if (diedThisPhase.has(snake.id)) {
          snake.alive = false;
          this.dropFoodAlongBody(snake);
        }
      }
    }

    this.evaluateRoundState();
  }

  private dropFoodAlongBody(deadSnake: InternalSnake): void {
    const occupied = this.getBlockedCells();
    const color = SNAKE_PALETTES[deadSnake.colorIndex % SNAKE_PALETTES.length]?.head;

    for (const seg of deadSnake.segments) {
      const k = pointKey(seg);
      if (
        seg.x >= 0 &&
        seg.x < this.gridWidth &&
        seg.y >= 0 &&
        seg.y < this.gridHeight &&
        !occupied.has(k)
      ) {
        occupied.add(k);
        this.foods.push(
          color ? { x: seg.x, y: seg.y, kind: 'dropped', color } : { x: seg.x, y: seg.y, kind: 'dropped' },
        );
      }
    }
  }

  private evaluateRoundState(): void {
    const aliveSnakes = this.snakes.filter((s) => s.alive);
    const totalCells = this.gridWidth * this.gridHeight;
    const occupiedCount =
      this.obstacles.length +
      aliveSnakes.reduce((sum, s) => sum + s.segments.length, 0);

    if (this.mode === 'solo') {
      if (aliveSnakes.length === 0) {
        this.status = 'GAME_OVER';
        this.winnerId = null;
      } else if (occupiedCount >= totalCells) {
        this.status = 'WON';
        this.winnerId = aliveSnakes[0]!.id;
      }
      return;
    }

    // Multiplayer modes: round ends when 0 or 1 snake remains
    if (aliveSnakes.length <= 1) {
      this.status = 'GAME_OVER';
      this.winnerId = aliveSnakes[0]?.id ?? null;
    } else if (occupiedCount >= totalCells) {
      this.status = 'WON';
      const sorted = [...aliveSnakes].sort((a, b) => b.score - a.score);
      this.winnerId = sorted[0]?.id ?? null;
    }
  }

  private createInitialSnakes(): InternalSnake[] {
    const midX = Math.floor(this.gridWidth / 2);
    const midY = Math.floor(this.gridHeight / 2);

    if (this.mode === 'solo') {
      return [
        {
          id: 'p1',
          name: 'Player 1',
          colorIndex: 0,
          isBot: false,
          segments: [
            { x: midX, y: midY },
            { x: midX - 1, y: midY },
            { x: midX - 2, y: midY },
          ],
          direction: 'RIGHT',
          turnQueue: [],
          score: 0,
          foodsEaten: 0,
          alive: true,
          boostRemainingMs: 0,
          doubleScoreRemainingMs: 0,
        },
      ];
    }

    const spawnTemplates: Array<{
      segments: Point[];
      direction: Direction;
    }> = [
      {
        segments: [
          { x: 4, y: 3 },
          { x: 3, y: 3 },
          { x: 2, y: 3 },
        ],
        direction: 'RIGHT',
      },
      {
        segments: [
          { x: this.gridWidth - 5, y: this.gridHeight - 4 },
          { x: this.gridWidth - 4, y: this.gridHeight - 4 },
          { x: this.gridWidth - 3, y: this.gridHeight - 4 },
        ],
        direction: 'LEFT',
      },
      {
        segments: [
          { x: this.gridWidth - 4, y: 4 },
          { x: this.gridWidth - 4, y: 3 },
          { x: this.gridWidth - 4, y: 2 },
        ],
        direction: 'DOWN',
      },
      {
        segments: [
          { x: 3, y: this.gridHeight - 5 },
          { x: 3, y: this.gridHeight - 4 },
          { x: 3, y: this.gridHeight - 3 },
        ],
        direction: 'UP',
      },
    ];

    const players: Array<{ id: string; name: string; isBot: boolean }> = [
      { id: 'p1', name: 'Player 1', isBot: false },
    ];

    if (this.mode === 'local2p') {
      players.push({ id: 'p2', name: 'Player 2', isBot: false });
      for (let i = 0; i < Math.min(2, this.botCount); i++) {
        players.push({ id: `bot${i + 1}`, name: `Bot ${i + 1}`, isBot: true });
      }
    } else if (this.mode === 'arena') {
      const bots = Math.max(1, Math.min(3, this.botCount));
      for (let i = 0; i < bots; i++) {
        players.push({ id: `bot${i + 1}`, name: `Bot ${i + 1}`, isBot: true });
      }
    } else if (this.mode === 'online') {
      for (const remote of this.remotePlayers.slice(0, 3)) {
        players.push({ id: remote.id, name: remote.name, isBot: false });
      }
    }

    return players.map((p, index) => {
      const spawn = spawnTemplates[index % spawnTemplates.length]!;
      return {
        id: p.id,
        name: p.name,
        colorIndex: index % SNAKE_PALETTES.length,
        isBot: p.isBot,
        segments: spawn.segments.map((pt) => ({ ...pt })),
        direction: spawn.direction,
        turnQueue: [],
        score: 0,
        foodsEaten: 0,
        alive: true,
        boostRemainingMs: 0,
        doubleScoreRemainingMs: 0,
      };
    });
  }

  private getOccupiedSnakeCells(): Set<string> {
    const set = new Set<string>();
    for (const s of this.snakes) {
      if (!s.alive) continue;
      for (const seg of s.segments) {
        set.add(pointKey(seg));
      }
    }
    return set;
  }

  private getBlockedCells(): Set<string> {
    const blocked = this.getOccupiedSnakeCells();
    for (const obs of this.obstacles) {
      blocked.add(pointKey(obs));
    }
    for (const food of this.foods) {
      blocked.add(pointKey(food));
    }
    for (const pu of this.powerUps) {
      blocked.add(pointKey(pu));
    }
    return blocked;
  }

  private findFreeCells(): Point[] {
    const blocked = this.getBlockedCells();
    const free: Point[] = [];
    for (let y = 0; y < this.gridHeight; y++) {
      for (let x = 0; x < this.gridWidth; x++) {
        if (!blocked.has(`${x},${y}`)) {
          free.push({ x, y });
        }
      }
    }
    return free;
  }

  private pickRandomFreeCell(): Point | null {
    const free = this.findFreeCells();
    if (free.length === 0) return null;
    const raw = Math.floor(this.rng() * free.length);
    const idx = Math.max(0, Math.min(free.length - 1, raw));
    return free[idx]!;
  }

  private replenishFood(): void {
    const aliveCount = this.snakes.filter((s) => s.alive).length;
    const targetNormalFood = this.mode === 'solo' ? 1 : Math.max(2, Math.ceil(aliveCount / 2) + 1);
    const normalCount = this.foods.filter((f) => f.kind === 'normal').length;

    for (let i = normalCount; i < targetNormalFood; i++) {
      const cell = this.pickRandomFreeCell();
      if (!cell) break;
      this.foods.push({ x: cell.x, y: cell.y, kind: 'normal' });
    }
  }

  private maybeSpawnPowerUp(): void {
    const maxPowerUps = this.mode === 'solo' ? 2 : 3;
    if (this.powerUps.length >= maxPowerUps) return;

    // Spawn periodically (~every 12 ticks if slot available)
    if (this.tickCount % 12 !== 0) return;

    const cell = this.pickRandomFreeCell();
    if (!cell) return;

    const hasNitro = this.powerUps.some((p) => p.kind === 'nitro');
    const hasCoin = this.powerUps.some((p) => p.kind === 'coin');

    let kind: PowerUpKind;
    if (!hasNitro && hasCoin) {
      kind = 'nitro';
    } else if (!hasCoin && hasNitro) {
      kind = 'coin';
    } else {
      kind = this.rng() < 0.5 ? 'nitro' : 'coin';
    }

    this.powerUps.push({ x: cell.x, y: cell.y, kind });
  }
}
