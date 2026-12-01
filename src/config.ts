export type Difficulty = 'easy' | 'normal' | 'hard';
export type WallMode = 'classic' | 'wrap';
export type GameMode = 'solo' | 'local2p' | 'arena' | 'online';

export const GRID_SIZE_SOLO = 20;
export const GRID_SIZE_MULTI = 28;
export const POINTS_PER_FOOD = 10;

export const NITRO_DURATION_MS = 5000;
export const COIN_DURATION_MS = 10000;

export const DIFFICULTY_SPEED_MS: Record<Difficulty, number> = {
  easy: 150,
  normal: 110,
  hard: 75,
};

export const MIN_TICK_MS = 55;
export const SPEED_RAMP_PER_FOOD_MS = 1;
export const MAX_SPEED_RAMP_MS = 30;

export const HIGH_SCORE_STORAGE_KEY = 'snake_game_high_score_v2';

export interface SnakeColorPalette {
  readonly name: string;
  readonly badge: string;
  readonly head: string;
  readonly bodyStartRgb: readonly [number, number, number];
  readonly bodyEndRgb: readonly [number, number, number];
  readonly eye: string;
}

export const SNAKE_PALETTES: readonly SnakeColorPalette[] = [
  {
    name: 'Emerald',
    badge: '#10b981',
    head: '#34d399',
    bodyStartRgb: [16, 185, 129],
    bodyEndRgb: [4, 120, 87],
    eye: '#052e16',
  },
  {
    name: 'Sky',
    badge: '#0ea5e9',
    head: '#38bdf8',
    bodyStartRgb: [14, 165, 233],
    bodyEndRgb: [3, 105, 161],
    eye: '#082f49',
  },
  {
    name: 'Amber',
    badge: '#f59e0b',
    head: '#fbbf24',
    bodyStartRgb: [245, 158, 11],
    bodyEndRgb: [180, 83, 9],
    eye: '#451a03',
  },
  {
    name: 'Violet',
    badge: '#a855f7',
    head: '#c084fc',
    bodyStartRgb: [168, 85, 247],
    bodyEndRgb: [109, 40, 217],
    eye: '#2e1065',
  },
];

export const PALETTE = {
  boardBg: '#0d1321',
  gridLine: 'rgba(148, 163, 184, 0.08)',
  obstacleFill: '#334155',
  obstacleBorder: '#64748b',
  foodOuter: '#f43f5e',
  foodInner: '#fda4af',
  droppedFoodOuter: '#fb7185',
  nitroBg: '#0284c7',
  nitroBolt: '#fde047',
  coinOuter: '#eab308',
  coinInner: '#fef08a',
} as const;
