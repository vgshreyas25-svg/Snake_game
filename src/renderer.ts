import { PALETTE } from './config.js';
import type { Direction, GameSnapshot } from './engine.js';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
  ctx.fill();
}

function getEyeOffsets(
  direction: Direction,
  cellSize: number,
): [{ dx: number; dy: number }, { dx: number; dy: number }] {
  const near = cellSize * 0.72;
  const far = cellSize * 0.28;
  const sideA = cellSize * 0.3;
  const sideB = cellSize * 0.7;

  switch (direction) {
    case 'RIGHT':
      return [
        { dx: near, dy: sideA },
        { dx: near, dy: sideB },
      ];
    case 'LEFT':
      return [
        { dx: far, dy: sideA },
        { dx: far, dy: sideB },
      ];
    case 'UP':
      return [
        { dx: sideA, dy: far },
        { dx: sideB, dy: far },
      ];
    case 'DOWN':
      return [
        { dx: sideA, dy: near },
        { dx: sideB, dy: near },
      ];
  }
}

export class CanvasRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private logicalSize = 520;

  constructor(canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D rendering context.');
    }
    this.canvas = canvas;
    this.ctx = context;
    this.resize();
  }

  public resize(): void {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const rect = this.canvas.getBoundingClientRect();
    const targetSize = rect.width > 0 ? Math.round(rect.width) : 520;
    this.logicalSize = targetSize;

    const pixelSize = Math.round(targetSize * dpr);
    if (this.canvas.width !== pixelSize || this.canvas.height !== pixelSize) {
      this.canvas.width = pixelSize;
      this.canvas.height = pixelSize;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public render(snapshot: GameSnapshot, nowMs: number): void {
    const { ctx, logicalSize } = this;
    const cellW = logicalSize / snapshot.gridWidth;
    const cellH = logicalSize / snapshot.gridHeight;

    // Background
    ctx.fillStyle = PALETTE.boardBg;
    ctx.fillRect(0, 0, logicalSize, logicalSize);

    // Subtle grid lines
    ctx.strokeStyle = PALETTE.gridLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < snapshot.gridWidth; x++) {
      const px = Math.floor(x * cellW) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, logicalSize);
    }
    for (let y = 1; y < snapshot.gridHeight; y++) {
      const py = Math.floor(y * cellH) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(logicalSize, py);
    }
    ctx.stroke();

    // Food with subtle pulse
    if (snapshot.food) {
      const pulse = 1 + 0.08 * Math.sin(nowMs / 180);
      const cx = (snapshot.food.x + 0.5) * cellW;
      const cy = (snapshot.food.y + 0.5) * cellH;
      const radius = Math.min(cellW, cellH) * 0.34 * pulse;

      ctx.save();
      ctx.shadowColor = PALETTE.foodOuter;
      ctx.shadowBlur = 12;
      ctx.fillStyle = PALETTE.foodOuter;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = PALETTE.foodInner;
      ctx.beginPath();
      ctx.arc(cx - radius * 0.25, cy - radius * 0.25, radius * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Snake body (draw tail-to-head so head sits cleanly on top)
    const total = snapshot.snake.length;
    for (let i = total - 1; i >= 0; i--) {
      const seg = snapshot.snake[i]!;
      const isHead = i === 0;
      const pad = isHead ? cellW * 0.06 : cellW * 0.1;
      const x = seg.x * cellW + pad;
      const y = seg.y * cellH + pad;
      const w = cellW - pad * 2;
      const h = cellH - pad * 2;

      if (isHead) {
        ctx.fillStyle = PALETTE.snakeHead;
      } else {
        const ratio = total > 1 ? i / (total - 1) : 0;
        const green = Math.round(185 - ratio * 65);
        const blue = Math.round(129 - ratio * 42);
        ctx.fillStyle = `rgb(16, ${green}, ${blue})`;
      }

      drawRoundedRect(ctx, x, y, w, h, Math.min(w, h) * 0.3);

      if (isHead) {
        const eyes = getEyeOffsets(snapshot.direction, cellW);
        const eyeRadius = Math.max(1.8, cellW * 0.085);
        ctx.fillStyle = PALETTE.snakeEye;
        for (const eye of eyes) {
          ctx.beginPath();
          ctx.arc(seg.x * cellW + eye.dx, seg.y * cellH + eye.dy, eyeRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
}
