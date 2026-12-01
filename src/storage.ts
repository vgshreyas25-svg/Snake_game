import { HIGH_SCORE_STORAGE_KEY } from './config.js';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveStorage(customStorage?: StorageLike): StorageLike | null {
  if (customStorage) {
    return customStorage;
  }
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

export function loadHighScore(customStorage?: StorageLike): number {
  const store = resolveStorage(customStorage);
  if (!store) {
    return 0;
  }

  try {
    const raw = store.getItem(HIGH_SCORE_STORAGE_KEY);
    if (!raw) {
      return 0;
    }
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function saveHighScore(score: number, customStorage?: StorageLike): void {
  const store = resolveStorage(customStorage);
  if (!store || !Number.isFinite(score) || score < 0) {
    return;
  }

  try {
    store.setItem(HIGH_SCORE_STORAGE_KEY, String(Math.floor(score)));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}
