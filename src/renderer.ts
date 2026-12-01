import { PALETTE, SNAKE_PALETTES } from './config.js';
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
}

function getEyeOffsets(
  direction: Direction,
  cellW: number,
  cellH: number,
): [{ dx: number; dy: number }, { dx: number; dy: number }] {
  const nearX = cellW * 0.72;
  const farX = cellW * 0.28;
  const nearY = cellH * 0.72;
  const farY = cellH * 0.28;
  const sideAX = cellW * 0.3;
  const sideBX = cellW * 0.7;
  const sideAY = cellH * 0.3;
  const sideBY = cellH * 0.7;

  switch (direction) {
    case 'RIGHT':
      return [
        { dx: nearX, dy: sideAY },
        { dx: nearX, dy: sideBY },
      ];
    case 'LEFT':
      return [
        { dx: farX, dy: sideAY },
        { dx: farX, dy: sideBY },
      ];
    case 'UP':
      return [
        { dx: sideAX, dy: farY },
        { dx: sideBX, dy: farY },
      ];
    case 'DOWN':
      return [
        { dx: sideAX, dy: nearY },
        { dx: sideBX, dy: nearY },
      ];
  }
}

function drawNitroIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
): void {
  ctx.save();
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 12;
  ctx.fillStyle = PALETTE.nitroBg;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2);
  ctx.fill();

  // Crisp lightning bolt
  ctx.shadowBlur = 0;
  ctx.fillStyle = PALETTE.nitroBolt;
  ctx.beginPath();
  ctx.moveTo(cx + size * 0.05, cy - size * 0.3);
  ctx.lineTo(cx - size * 0.16, cy + size * 0.02);
  ctx.lineTo(cx + size * 0.01, cy + size * 0.02);
  ctx.lineTo(cx - size * 0.07, cy + size * 0.3);
  ctx.lineTo(cx + size * 0.17, cy - size * 0.04);
  ctx.lineTo(cx - size * 0.01, cy - size * 0.04);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCoinIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
): void {
  ctx.save();
  ctx.shadowColor = PALETTE.coinOuter;
  ctx.shadowBlur = 12;
  ctx.fillStyle = PALETTE.coinOuter;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.fillStyle = PALETTE.coinInner;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.31, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#713f12';
  ctx.font = `700 ${Math.max(8, Math.round(size * 0.34))}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('2x', cx, cy + 0.5);
  ctx.restore();
}

export class CanvasRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private logicalSize = 540;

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
    const targetSize = rect.width > 0 ? Math.round(rect.width) : 540;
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
    const cellMin = Math.min(cellW, cellH);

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

    // Inner grid obstacles
    for (const obs of snapshot.obstacles) {
      const pad = cellMin * 0.08;
      const x = obs.x * cellW + pad;
      const y = obs.y * cellH + pad;
      const w = cellW - pad * 2;
      const h = cellH - pad * 2;

      ctx.fillStyle = PALETTE.obstacleFill;
      drawRoundedRect(ctx, x, y, w, h, cellMin * 0.18);
      ctx.fill();

      ctx.strokeStyle = PALETTE.obstacleBorder;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    // Food items (normal + dropped body pellets)
    const pulse = 1 + 0.08 * Math.sin(nowMs / 180);
    for (const food of snapshot.foods) {
      const cx = (food.x + 0.5) * cellW;
      const cy = (food.y + 0.5) * cellH;
      const isDropped = food.kind === 'dropped';
      const baseColor = isDropped ? (food.color ?? PALETTE.droppedFoodOuter) : PALETTE.foodOuter;
      const radius = cellMin * (isDropped ? 0.28 : 0.34) * pulse;

      ctx.save();
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = isDropped ? 8 : 12;
      ctx.fillStyle = baseColor;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = isDropped ? '#f8fafc' : PALETTE.foodInner;
      ctx.beginPath();
      ctx.arc(cx - radius * 0.24, cy - radius * 0.24, radius * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Power-ups (Nitro + 2x Coin)
    for (const pu of snapshot.powerUps) {
      const cx = (pu.x + 0.5) * cellW;
      const cy = (pu.y + 0.5) * cellH;
      if (pu.kind === 'nitro') {
        drawNitroIcon(ctx, cx, cy, cellMin * pulse);
      } else {
        drawCoinIcon(ctx, cx, cy, cellMin * pulse);
      }
    }

    // Snakes (alive snakes)
    for (const snake of snapshot.snakes) {
      if (!snake.alive) continue;
      const palette = SNAKE_PALETTES[snake.colorIndex % SNAKE_PALETTES.length]!;
      const total = snake.segments.length;

      for (let i = total - 1; i >= 0; i--) {
        const seg = snake.segments[i]!;
        const isHead = i === 0;
        const pad = isHead ? cellMin * 0.05 : cellMin * 0.09;
        const x = seg.x * cellW + pad;
        const y = seg.y * cellH + pad;
        const w = cellW - pad * 2;
        const h = cellH - pad * 2;

        ctx.save();
        if (snake.boostRemainingMs > 0) {
          ctx.shadowColor = '#38bdf8';
          ctx.shadowBlur = 8;
        } else if (snake.doubleScoreRemainingMs > 0) {
          ctx.shadowColor = '#eab308';
          ctx.shadowBlur = 8;
        }

        if (isHead) {
          ctx.fillStyle = palette.head;
        } else {
          const ratio = total > 1 ? i / (total - 1) : 0;
          const [sr, sg, sb] = palette.bodyStartRgb;
          const [er, eg, eb] = palette.bodyEndRgb;
          const r = Math.round(sr + (er - sr) * ratio);
          const g = Math.round(sg + (eg - sg) * ratio);
          const b = Math.round(sb + (eb - sb) * ratio);
          ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        }

        drawRoundedRect(ctx, x, y, w, h, Math.min(w, h) * 0.3);
        ctx.fill();
        ctx.restore();

        if (isHead) {
          const eyes = getEyeOffsets(snake.direction, cellW, cellH);
          const eyeRadius = Math.max(1.6, cellMin * 0.085);
          ctx.fillStyle = palette.eye;
          for (const eye of eyes) {
            ctx.beginPath();
            ctx.arc(seg.x * cellW + eye.dx, seg.y * cellH + eye.dy, eyeRadius, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  }
}
