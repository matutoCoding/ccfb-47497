/** 印稿/掩码的二维可视化与宽度问题标记 */
import type { WidthIssue } from '../core/types';
import type { DraftRaster } from '../core/draftRasterizer';
import { KIND_INDEX } from '../core/types';
import { heightFieldToFacePreview } from '../core/imprint';
import type { HeightField } from '../core/types';
import { h } from './dom';

/** 印稿设计预览：朱区朱砂色、白区留纸色、边框加深 */
export function draftRasterCanvas(raster: DraftRaster, display = 220, issues: WidthIssue[] = []): HTMLCanvasElement {
  const N = raster.resolution;
  const c = h('canvas', { width: N, height: N });
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  for (let i = 0; i < N * N; i++) {
    const o = i * 4;
    const k = raster.kinds[i];
    if (k === KIND_INDEX.outside) {
      img.data[o] = 38; img.data[o + 1] = 32; img.data[o + 2] = 27; img.data[o + 3] = 255;
    } else if (k === KIND_INDEX.zhu || k === KIND_INDEX.border) {
      img.data[o] = 178; img.data[o + 1] = 34; img.data[o + 2] = 31; img.data[o + 3] = 255;
    } else {
      img.data[o] = 244; img.data[o + 1] = 238; img.data[o + 2] = 224; img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  drawIssueMarks(ctx, N, issues);
  c.style.width = `${display}px`;
  c.style.height = `${display}px`;
  c.style.imageRendering = 'pixelated';
  return c;
}

export function heightFaceCanvas(hf: HeightField, display = 220, issues: WidthIssue[] = []): HTMLCanvasElement {
  const N = hf.resolution;
  const c = h('canvas', { width: N, height: N });
  const ctx = c.getContext('2d')!;
  const px = heightFieldToFacePreview(hf);
  ctx.putImageData(new ImageData(px, N, N), 0, 0);
  drawIssueMarks(ctx, N, issues);
  c.style.width = `${display}px`;
  c.style.height = `${display}px`;
  c.style.imageRendering = 'pixelated';
  return c;
}

/** 问题点黄圈（宽度不足）/ 紫叉（糊合） */
export function drawIssueMarks(ctx: CanvasRenderingContext2D, N: number, issues: WidthIssue[]): void {
  const scale = ctx.canvas.width / N;
  for (const iss of issues) {
    const cx = (iss.x + 0.5) * scale;
    const cy = (iss.y + 0.5) * scale;
    if (iss.widthMM === 0) {
      ctx.strokeStyle = '#7a1fa2';
      ctx.lineWidth = Math.max(2, scale * 0.18);
      const r = scale * 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r);
      ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = Math.max(1.5, scale * 0.14);
      ctx.beginPath();
      ctx.arc(cx, cy, scale * 1.3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}
