/**
 * 栅格几何：在 N×N 网格上用"到图元距离"绘制二值掩码。
 * 坐标全部使用归一化 [0,1]（印面局部坐标），圆头线段天然支持。
 */
export class RasterGrid {
  readonly N: number;
  readonly mask: Uint8Array;

  constructor(N: number) {
    this.N = N;
    this.mask = new Uint8Array(N * N);
  }

  idx(x: number, y: number): number {
    return y * this.N + x;
  }

  /** 圆头线段，w 为归一化线宽 */
  seg(ax: number, ay: number, bx: number, by: number, w: number): void {
    const N = this.N;
    const half = w / 2;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - half) * N);
    const x1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + half) * N));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - half) * N);
    const y1 = Math.min(N - 1, Math.ceil((Math.max(ay, by) + half) * N));
    const r2 = half * half;
    for (let y = y0; y <= y1; y++) {
      const py = (y + 0.5) / N;
      for (let x = x0; x <= x1; x++) {
        const px = (x + 0.5) / N;
        if (pointSegDist2(px, py, ax, ay, bx, by) <= r2) {
          this.mask[y * N + x] = 1;
        }
      }
    }
  }

  /** 矩形框（四条圆头线） */
  rect(ax: number, ay: number, bx: number, by: number, w: number): void {
    this.seg(ax, ay, bx, ay, w);
    this.seg(bx, ay, bx, by, w);
    this.seg(bx, by, ax, by, w);
    this.seg(ax, by, ax, ay, w);
  }

  /** 实心圆盘（小点画用） */
  disc(cx: number, cy: number, r: number): void {
    const N = this.N;
    const x0 = Math.max(0, Math.floor((cx - r) * N));
    const x1 = Math.min(N - 1, Math.ceil((cx + r) * N));
    const y0 = Math.max(0, Math.floor((cy - r) * N));
    const y1 = Math.min(N - 1, Math.ceil((cy + r) * N));
    const r2 = r * r;
    for (let y = y0; y <= y1; y++) {
      const py = (y + 0.5) / N;
      for (let x = x0; x <= x1; x++) {
        const px = (x + 0.5) / N;
        const dx = px - cx;
        const dy = py - cy;
        if (dx * dx + dy * dy <= r2) this.mask[y * N + x] = 1;
      }
    }
  }

  /** 实心矩形（导入字稿 blit 用） */
  fillRect(ax: number, ay: number, bx: number, by: number): void {
    const N = this.N;
    const x0 = Math.max(0, Math.floor(ax * N));
    const x1 = Math.min(N - 1, Math.ceil(bx * N) - 1);
    const y0 = Math.max(0, Math.floor(ay * N));
    const y1 = Math.min(N - 1, Math.ceil(by * N) - 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) this.mask[y * N + x] = 1;
    }
  }

  /** 把另一个网格的掩码叠加到本网格的指定归一化矩形内 */
  blit(src: Uint8Array, srcN: number, ax: number, ay: number, bx: number, by: number): void {
    const N = this.N;
    const x0 = Math.max(0, Math.floor(ax * N));
    const x1 = Math.min(N - 1, Math.ceil(bx * N) - 1);
    const y0 = Math.max(0, Math.floor(ay * N));
    const y1 = Math.min(N - 1, Math.ceil(by * N) - 1);
    for (let y = y0; y <= y1; y++) {
      const sy = Math.min(srcN - 1, Math.floor(((y + 0.5) / N - ay) / (by - ay) * srcN));
      for (let x = x0; x <= x1; x++) {
        const sx = Math.min(srcN - 1, Math.floor(((x + 0.5) / N - ax) / (bx - ax) * srcN));
        if (src[sy * srcN + sx]) this.mask[y * N + x] = 1;
      }
    }
  }

  clear(): void {
    this.mask.fill(0);
  }
}

function pointSegDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}
