export type Difficulty = 'easy' | 'normal' | 'hard';
export type WallMode = 'classic' | 'wrap';

export const GRID_WIDTH = 20;
export const GRID_HEIGHT = 20;
export const POINTS_PER_FOOD = 10;

export const DIFFICULTY_SPEED_MS: Record<Difficulty, number> = {
  easy: 150,
  normal: 110,
  hard: 75,
};

export const MIN_TICK_MS = 50;
export const SPEED_RAMP_PER_FOOD_MS = 1.5;
export const MAX_SPEED_RAMP_MS = 35;

export const HIGH_SCORE_STORAGE_KEY = 'snake_game_high_score_v1';

export const PALETTE = {
  boardBg: '#0d1321',
  gridLine: 'rgba(148, 163, 184, 0.08)',
  snakeHead: '#34d399',
  snakeBodyStart: '#10b981',
  snakeBodyEnd: '#047857',
  snakeEye: '#052e16',
  foodOuter: '#f43f5e',
  foodInner: '#fda4af',
} as const;
