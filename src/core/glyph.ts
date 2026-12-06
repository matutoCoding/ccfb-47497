import type { CharMode, SealDesign } from './types.ts';

/** 系统字体回退栈，优先楷体（写意味），其次宋体 */
export const SEAL_FONT_STACK =
  '"KaiTi","STKaiti","STZhongsong","SimSun","Songti SC","Noto Serif CJK SC",serif';

function makeCanvas(N: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  return [c, ctx];
}

/** 某字应按朱文（笔画凸起）还是白文（背景凸起）处理 */
export function resolveCharMode(design: SealDesign, charIndex: number): CharMode {
  if (design.mode === 'zhu') return 'zhu';
  if (design.mode === 'bai') return 'bai';
  return design.charModes[charIndex] ?? 'zhu';
}

/**
 * 生成"凸起掩码"：1=印面凸起（钤印着红），0=被刻除。
 * 内部先按正常阅读顺序（右起竖排）绘制，最后整体水平镜像 —— 印章必须反字，
 * 钤印拓到纸上后才是正字。
 */
export function buildRaisedMask(design: SealDesign): Uint8Array {
  const N = design.gridN;
  const [canvas, ctx] = makeCanvas(N);
  drawSealFace(canvas, ctx, design, false);

  // 水平镜像：自动反字
  const [mirrored, mctx] = makeCanvas(N);
  mctx.translate(N, 0);
  mctx.scale(-1, 1);
  mctx.drawImage(canvas, 0, 0);

  const img = mctx.getImageData(0, 0, N, N).data;
  const mask = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) mask[i] = img[i * 4] > 127 ? 1 : 0;
  return mask;
}

/** 绘制印面（未镜像），白色=凸起，黑色=刻除 */
function drawSealFace(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  design: SealDesign,
  showGrid: boolean,
): void {
  const N = design.gridN;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, N, N);

  const cols = design.gridCols;
  const rows = design.gridRows;
  const cellW = N / cols;
  const cellH = N / rows;
  const chars = [...design.text];

  // 边栏（凸起）
  if (design.border) {
    const b = Math.max(2, Math.round(N * design.borderWidthRatio));
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, N, b);
    ctx.fillRect(0, N - b, N, b);
    ctx.fillRect(0, 0, b, N);
    ctx.fillRect(N - b, 0, b, N);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontFamily = design.fontFamily || SEAL_FONT_STACK;

  chars.forEach((ch, k) => {
    const row = Math.floor(k / cols);
    const colFromRight = k % cols;                 // 右起
    const col = cols - 1 - colFromRight;
    const x0 = col * cellW;
    const y0 = row * cellH;
    const mode = resolveCharMode(design, k);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, cellW, cellH);
    ctx.clip();

    if (mode === 'bai') {
      // 白文：字底凸起、笔画刻除
      ctx.fillStyle = '#fff';
      ctx.fillRect(x0, y0, cellW, cellH);
    }

    const fontSize = Math.min(cellW, cellH) * 0.82;
    ctx.font = `bold ${fontSize}px ${fontFamily}`;
    ctx.fillStyle = mode === 'zhu' ? '#fff' : '#000';
    ctx.fillText(ch, x0 + cellW / 2, y0 + cellH / 2 + fontSize * 0.04);
    ctx.restore();
  });

  if (showGrid) {
    ctx.save();
    ctx.strokeStyle = 'rgba(0,180,255,0.55)';
    ctx.lineWidth = 1;
    for (let c = 1; c < cols; c++) {
      ctx.beginPath();
      ctx.moveTo(c * cellW, 0);
      ctx.lineTo(c * cellW, N);
      ctx.stroke();
    }
    for (let r = 1; r < rows; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * cellH);
      ctx.lineTo(N, r * cellH);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** 设计稿预览：返回镜像后的印面 canvas（白色凸起/黑色刻除，透明底） */
export function renderDesignPreview(design: SealDesign, outSize = 240): HTMLCanvasElement {
  const [face, fctx] = makeCanvas(design.gridN);
  drawSealFace(face, fctx, design, true);

  const out = document.createElement('canvas');
  out.width = outSize;
  out.height = outSize;
  const octx = out.getContext('2d')!;
  octx.translate(outSize, 0);
  octx.scale(-1, 1);
  octx.imageSmoothingEnabled = true;
  octx.drawImage(face, 0, 0, outSize, outSize);
  return out;
}

/** 把二值掩码画成 canvas（1=红，0=纸色），用于检测结果可视化 */
export function renderMaskPreview(
  mask: Uint8Array,
  N: number,
  outSize = 240,
  mark?: { x: number; y: number },
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  for (let i = 0; i < N * N; i++) {
    const on = mask[i] === 1;
    img.data[i * 4] = on ? 196 : 244;
    img.data[i * 4 + 1] = on ? 48 : 239;
    img.data[i * 4 + 2] = on ? 38 : 224;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  if (mark) {
    ctx.strokeStyle = '#00bfff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mark.x, mark.y, 5, 0, Math.PI * 2);
    ctx.stroke();
  }
  const out = document.createElement('canvas');
  out.width = outSize;
  out.height = outSize;
  const octx = out.getContext('2d')!;
  octx.imageSmoothingEnabled = false;
  octx.drawImage(c, 0, 0, outSize, outSize);
  return out;
}

/**
 * 导入字稿图片：自动水平镜像反字后阈值化为凸起掩码。
 * 约定：原稿按正常阅读方向制作，浅色笔画为保留（凸起）部分。
 */
export async function importImageToMask(
  file: File,
  N: number,
): Promise<{ mask: Uint8Array; sourceName: string }> {
  const bitmap = await createImageBitmap(file);
  const [c, ctx] = makeCanvas(N);
  // 居中裁剪为正方形
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  ctx.translate(N, 0);
  ctx.scale(-1, 1); // 自动反字
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, N, N);
  const img = ctx.getImageData(0, 0, N, N).data;
  const mask = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const lum = img[i * 4] * 0.299 + img[i * 4 + 1] * 0.587 + img[i * 4 + 2] * 0.114;
    mask[i] = lum > 127 ? 1 : 0;
  }
  return { mask, sourceName: file.name };
}
