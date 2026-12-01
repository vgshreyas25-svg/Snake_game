import { type Difficulty, type WallMode } from './config.js';
import { type Direction, type GameSnapshot, SnakeGame } from './engine.js';
import { CanvasRenderer } from './renderer.js';
import { loadHighScore, saveHighScore } from './storage.js';

function getElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required DOM element #${id}`);
  }
  return el as T;
}

const KEY_TO_DIRECTION: Record<string, Direction> = {
  ArrowUp: 'UP',
  w: 'UP',
  W: 'UP',
  ArrowDown: 'DOWN',
  s: 'DOWN',
  S: 'DOWN',
  ArrowLeft: 'LEFT',
  a: 'LEFT',
  A: 'LEFT',
  ArrowRight: 'RIGHT',
  d: 'RIGHT',
  D: 'RIGHT',
};

function bootstrap(): void {
  const canvas = getElement<HTMLCanvasElement>('game-canvas');
  const scoreEl = getElement<HTMLElement>('score-value');
  const highScoreEl = getElement<HTMLElement>('high-score-value');
  const lengthEl = getElement<HTMLElement>('length-value');
  const speedEl = getElement<HTMLElement>('speed-value');
  const difficultySelect = getElement<HTMLSelectElement>('difficulty-select');
  const wallModeBtn = getElement<HTMLButtonElement>('wall-mode-btn');
  const pauseBtn = getElement<HTMLButtonElement>('pause-btn');
  const restartBtn = getElement<HTMLButtonElement>('restart-btn');

  const overlay = getElement<HTMLElement>('board-overlay');
  const overlayTitle = getElement<HTMLElement>('overlay-title');
  const overlaySubtitle = getElement<HTMLElement>('overlay-subtitle');
  const overlayActionBtn = getElement<HTMLButtonElement>('overlay-action-btn');

  const game = new SnakeGame({
    difficulty: difficultySelect.value as Difficulty,
    wallMode: 'classic',
  });
  const renderer = new CanvasRenderer(canvas);

  let highScore = loadHighScore();
  let newRecordReached = false;
  let lastFrameMs = performance.now();
  let accumulatorMs = 0;

  function syncUI(snapshot: GameSnapshot): void {
    if (snapshot.score > highScore) {
      highScore = snapshot.score;
      newRecordReached = true;
      saveHighScore(highScore);
    }

    scoreEl.textContent = String(snapshot.score);
    highScoreEl.textContent = String(highScore);
    lengthEl.textContent = String(snapshot.snake.length);
    speedEl.textContent = `${Math.round(1000 / snapshot.tickIntervalMs)} t/s`;

    wallModeBtn.textContent =
      snapshot.wallMode === 'classic' ? 'Walls: Classic' : 'Walls: Wrap';
    wallModeBtn.dataset.mode = snapshot.wallMode;

    pauseBtn.disabled =
      snapshot.status === 'READY' ||
      snapshot.status === 'GAME_OVER' ||
      snapshot.status === 'WON';
    pauseBtn.textContent = snapshot.status === 'PAUSED' ? 'Resume' : 'Pause';

    const canChangeSettings =
      snapshot.status === 'READY' ||
      snapshot.status === 'GAME_OVER' ||
      snapshot.status === 'WON';
    difficultySelect.disabled = !canChangeSettings;
    wallModeBtn.disabled = !canChangeSettings;

    if (snapshot.status === 'RUNNING') {
      overlay.classList.add('hidden');
    } else {
      overlay.classList.remove('hidden');
      if (snapshot.status === 'READY') {
        overlayTitle.textContent = 'Ready to Play';
        overlaySubtitle.textContent = 'Press an arrow key, WASD, or Start to begin.';
        overlayActionBtn.textContent = 'Start Game';
      } else if (snapshot.status === 'PAUSED') {
        overlayTitle.textContent = 'Paused';
        overlaySubtitle.textContent = 'Press Space or P to resume.';
        overlayActionBtn.textContent = 'Resume';
      } else if (snapshot.status === 'WON') {
        overlayTitle.textContent = 'Perfect Board!';
        overlaySubtitle.textContent = `You filled the grid with ${snapshot.score} points!`;
        overlayActionBtn.textContent = 'Play Again';
      } else {
        overlayTitle.textContent = 'Game Over';
        overlaySubtitle.textContent = newRecordReached
          ? `New High Score: ${snapshot.score}!`
          : `Final Score: ${snapshot.score}`;
        overlayActionBtn.textContent = 'Play Again';
      }
    }
  }

  function handleRestart(): void {
    accumulatorMs = 0;
    newRecordReached = false;
    const snap = game.reset();
    syncUI(snap);
  }

  function handleDirection(dir: Direction): void {
    const prevStatus = game.getSnapshot().status;
    if (prevStatus === 'GAME_OVER' || prevStatus === 'WON') {
      return;
    }
    if (game.queueDirection(dir) && prevStatus === 'READY') {
      accumulatorMs = 0;
      syncUI(game.getSnapshot());
    }
  }

  window.addEventListener('keydown', (event) => {
    const dir = KEY_TO_DIRECTION[event.key];
    if (dir) {
      event.preventDefault();
      handleDirection(dir);
      return;
    }

    if (event.key === ' ' || event.key === 'p' || event.key === 'P') {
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
        handleRestart();
      }
    }
  });

  difficultySelect.addEventListener('change', () => {
    game.setDifficulty(difficultySelect.value as Difficulty);
    syncUI(game.getSnapshot());
  });

  wallModeBtn.addEventListener('click', () => {
    const nextMode: WallMode =
      game.getSnapshot().wallMode === 'classic' ? 'wrap' : 'classic';
    game.setWallMode(nextMode);
    syncUI(game.getSnapshot());
  });

  pauseBtn.addEventListener('click', () => {
    syncUI(game.togglePause());
  });

  restartBtn.addEventListener('click', handleRestart);

  overlayActionBtn.addEventListener('click', () => {
    const status = game.getSnapshot().status;
    if (status === 'READY') {
      game.start();
      accumulatorMs = 0;
      syncUI(game.getSnapshot());
    } else if (status === 'PAUSED') {
      syncUI(game.togglePause());
    } else {
      handleRestart();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-dir]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dir = btn.dataset.dir as Direction | undefined;
      if (dir) {
        handleDirection(dir);
      }
    });
  });

  // Basic touch swipe support on the canvas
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
        handleDirection(dx > 0 ? 'RIGHT' : 'LEFT');
      } else {
        handleDirection(dy > 0 ? 'DOWN' : 'UP');
      }
    },
    { passive: true },
  );

  window.addEventListener('resize', () => renderer.resize());

  syncUI(game.getSnapshot());

  function loop(nowMs: number): void {
    const deltaMs = Math.min(250, Math.max(0, nowMs - lastFrameMs));
    lastFrameMs = nowMs;

    const current = game.getSnapshot();
    if (current.status === 'RUNNING') {
      accumulatorMs += deltaMs;
      const tickMs = current.tickIntervalMs;
      while (accumulatorMs >= tickMs) {
        accumulatorMs -= tickMs;
        const nextSnap = game.step();
        syncUI(nextSnap);
        if (nextSnap.status !== 'RUNNING') {
          accumulatorMs = 0;
          break;
        }
      }
    }

    renderer.render(game.getSnapshot(), nowMs);
    window.requestAnimationFrame(loop);
  }

  window.requestAnimationFrame(loop);
}

bootstrap();
