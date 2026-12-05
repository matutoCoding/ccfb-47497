/**
 * 印稿栅格化：DraftDesign → DraftRaster（笔画掩码 + 每像素朱/白归属）。
 * 这是整条管线的几何源头，后续高度场、钤印都从这里派生，
 * 因此印面与钤印天然一一对应。
 */
import type { DraftDesign, ImportedMask, SealMode } from './types';
import { KIND_INDEX } from './types';
import { RasterGrid } from './geometry';
import { getGlyph, drawGlyph } from './glyphFont';

export interface DraftRaster {
  resolution: number;
  sizeMM: number;
  /** 笔画/底纹掩码：1 = 该像素是"刻掉"还是"留下"由 kinds 决定 */
  strokeMask: Uint8Array;
  /** 1 = 边框占用 */
  borderMask: Uint8Array;
  kinds: Uint8Array;
}

const MARGIN = 0.06; // 印面四周留白（归一化）

export function rasterizeDraft(draft: DraftDesign, resolution: number): DraftRaster {
  const N = resolution;
  const strokeGrid = new RasterGrid(N);
  const borderGrid = new RasterGrid(N);
  const kinds = new Uint8Array(N * N);
  kinds.fill(KIND_INDEX.outside);

  const cellW = (1 - MARGIN * 2) / draft.cols;
  const cellH = (1 - MARGIN * 2) / draft.rows;

  const cellRect = (col: number, row: number): [number, number, number, number] => {
    // 传统竖排从右至左：col=0 在最右
    const ax = MARGIN + (draft.cols - 1 - col) * cellW + cellW * 0.06;
    const bx = MARGIN + (draft.cols - col) * cellW - cellW * 0.06;
    const ay = MARGIN + row * cellH + cellH * 0.06;
    const by = MARGIN + (row + 1) * cellH - cellH * 0.06;
    return [ax, ay, bx, by];
  };

  // ---- 1. 画字 ----
  for (const g of draft.glyphs) {
    const [ax, ay, bx, by] = cellRect(g.col, g.row);
    if (draft.importedMask && draft.importedMask.col === g.col && draft.importedMask.row === g.row) {
      blitImported(strokeGrid, draft.importedMask, ax, ay, bx, by);
      continue;
    }
    const glyph = getGlyph(g.charKey);
    if (!glyph) continue;
    // 字格内归一化线宽换算：设计线宽 mm / 字格物理宽 mm
    const cellMM = (draft.sizeMM * (bx - ax));
    const widthScale = draft.strokeWidthMM / Math.max(0.5, cellMM) / 0.085;
    drawGlyph(strokeGrid, glyph, ax, ay, bx, by, widthScale);
  }

  // ---- 2. 画边框 ----
  if (draft.border) {
    const w = draft.borderWidthMM / draft.sizeMM;
    const r0 = 0.025;
    const r1 = r0 + w;
    borderGrid.rect(r0, r0, 1 - r0, 1 - r0, w);
    // 框线环带也纳入 borderMask
    const hw = w / 2;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const px = (x + 0.5) / N;
        const py = (y + 0.5) / N;
        const onRing =
          (px >= r0 - hw && px <= r1 + hw && py >= r0 && py <= 1 - r0) ||
          (px >= 1 - r1 - hw && px <= 1 - r0 + hw && py >= r0 && py <= 1 - r0) ||
          (py >= r0 - hw && py <= r1 + hw && px >= r0 && px <= 1 - r0) ||
          (py >= 1 - r1 - hw && py <= 1 - r0 + hw && px >= r0 && px <= 1 - r0);
        if (onRing) borderGrid.mask[y * N + x] = 1;
      }
    }
  }

  // ---- 3. 朱/白归属 ----
  for (let i = 0; i < N * N; i++) {
    const onBorder = borderGrid.mask[i] === 1;
    const onStroke = strokeGrid.mask[i] === 1;
    if (onBorder) {
      // 朱文印边框是凸起（留），白文印边框是凹槽（刻）
      kinds[i] = KIND_INDEX.border;
    } else if (onStroke) {
      kinds[i] = KIND_INDEX.zhu; // 占位，下面按模式改写
    } else {
      kinds[i] = KIND_INDEX.bai;
    }
  }

  // 按每个字的模式重写其字格内归属
  for (const g of draft.glyphs) {
    const [ax, ay, bx, by] = cellRect(g.col, g.row);
    const x0 = Math.floor(ax * N);
    const x1 = Math.ceil(bx * N) - 1;
    const y0 = Math.floor(ay * N);
    const y1 = Math.ceil(by * N) - 1;
    const zhuChar = g.mode === 'zhu';
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * N + x;
        if (kinds[i] === KIND_INDEX.border) continue;
        if (strokeGrid.mask[i]) {
          kinds[i] = zhuChar ? KIND_INDEX.zhu : KIND_INDEX.bai;
        } else {
          kinds[i] = zhuChar ? KIND_INDEX.bai : KIND_INDEX.zhu;
        }
      }
    }
  }

  // 边框外一律 outside
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const px = (x + 0.5) / N;
      const py = (y + 0.5) / N;
      if (px < 0.015 || px > 0.985 || py < 0.015 || py > 0.985) {
        kinds[y * N + x] = KIND_INDEX.outside;
      }
    }
  }

  return {
    resolution: N,
    sizeMM: draft.sizeMM,
    strokeMask: strokeGrid.mask,
    borderMask: borderGrid.mask,
    kinds,
  };
}

/** 导入字稿反字：石章反刻等价于纸面正字的 180° 旋转 */
function blitImported(grid: RasterGrid, imp: ImportedMask, ax: number, ay: number, bx: number, by: number): void {
  grid.blit(decodeImportedMask(imp), imp.width, ax, ay, bx, by);
}

/** 从 dataURL 解码并 180° 旋转，得到反字二值掩码（缓存于模块表，避免每帧解码） */
const importCache = new Map<string, Uint8Array>();

export function decodeImportedMask(imp: ImportedMask): Uint8Array {
  const cached = importCache.get(imp.dataUrl);
  if (cached) return rotate180(cached, imp.width, imp.height);
  // 同步路径下若无缓存，返回全 0；UI 层应先 await prepareImportedMask
  return new Uint8Array(imp.width * imp.height);
}

export async function prepareImportedMask(imp: ImportedMask): Promise<void> {
  if (importCache.has(imp.dataUrl)) return;
  const img = await loadImage(imp.dataUrl);
  const c = document.createElement('canvas');
  c.width = imp.width;
  c.height = imp.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, imp.width, imp.height);
  const data = ctx.getImageData(0, 0, imp.width, imp.height).data;
  const raw = new Uint8Array(imp.width * imp.height);
  for (let i = 0; i < raw.length; i++) {
    // 深色像素视为笔画
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    raw[i] = (r + g + b) / 3 < 128 ? 1 : 0;
  }
  importCache.set(imp.dataUrl, raw);
}

function rotate180(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[(h - 1 - y) * w + (w - 1 - x)] = src[y * w + x];
    }
  }
  return out;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

/** 把上传图片文件处理成 ImportedMask（灰度阈值二值化） */
export async function fileToImportedMask(
  file: File, col: number, row: number, mode: SealMode, label: string,
  targetN = 128,
): Promise<ImportedMask> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const c = document.createElement('canvas');
    c.width = targetN;
    c.height = targetN;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, targetN, targetN);
    // 等比缩放居中
    const scale = Math.min(targetN / img.width, targetN / img.height) * 0.9;
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, (targetN - dw) / 2, (targetN - dh) / 2, dw, dh);
    const data = ctx.getImageData(0, 0, targetN, targetN).data;
    // 黑底白笔画：先做二值化再反相，输出黑底白笔画 PNG
    const out = ctx.createImageData(targetN, targetN);
    for (let i = 0; i < targetN * targetN; i++) {
      const dark = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3 < 128;
      out.data[i * 4] = dark ? 255 : 0;
      out.data[i * 4 + 1] = dark ? 255 : 0;
      out.data[i * 4 + 2] = dark ? 255 : 0;
      out.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
    const dataUrl = c.toDataURL('image/png');
    const mask: ImportedMask = { dataUrl, width: targetN, height: targetN, col, row, mode, label };
    // 直接缓存原始正向掩码，解码时旋转 180°
    const raw = new Uint8Array(targetN * targetN);
    for (let i = 0; i < raw.length; i++) raw[i] = out.data[i * 4] > 128 ? 1 : 0;
    importCache.set(dataUrl, raw);
    return mask;
  } finally {
    URL.revokeObjectURL(url);
  }
}
