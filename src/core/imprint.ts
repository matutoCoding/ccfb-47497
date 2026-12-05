/**
 * 钤印仿真：高度场 + 按压力 + 印泥参数 → 宣纸 RGBA。
 * 与三维印面共用同一 HeightField，物理上等价于"把这方石章按到纸上"，
 * 保证印面与钤印结果一一对应。
 */
import type { HeightField, ImprintParams, ImprintResult, WidthIssue } from './types';
import { KIND_INDEX } from './types';
import { gaussian, makeValueNoise2D, mulberry32 } from './rng';
import { checkImprintWidth, closedGrooveIssues } from './widthCheck';

/** 朱砂印泥主色（偏暖的朱磦色） */
export const VERMILION: [number, number, number] = [178, 34, 31];
/** 宣纸底色 */
export const PAPER: [number, number, number] = [244, 238, 224];

/**
 * 接触判定：纸模下陷深度按该高度场实际最大刻深缩放，
 * 压力 0 → 只触脊面，压力 1 → 可压到最深槽底（白文即糊）。
 */
export function computeContact(hf: HeightField, pressure: number): {
  contact: Uint8Array;
  /** 0~1 接触强度（用于墨量浓淡） */
  strength: Float32Array;
} {
  const N = hf.resolution;
  const contact = new Uint8Array(N * N);
  const strength = new Float32Array(N * N);
  let minH = 0;
  for (let i = 0; i < N * N; i++) {
    if (hf.kinds[i] !== KIND_INDEX.outside && hf.heights[i] < minH) minH = hf.heights[i];
  }
  const maxDepth = Math.max(0.3, -minH);
  // 非线性下陷：高压下石章与纸垫共同变形，接触深度迅速逼近槽底
  const threshold = -Math.pow(pressure, 0.7) * maxDepth;
  for (let i = 0; i < N * N; i++) {
    if (hf.kinds[i] === KIND_INDEX.outside) continue;
    const h = hf.heights[i];
    if (h <= threshold) continue;
    contact[i] = 1;
    // 在 (threshold, 0) 之间线性映射到 0.55~1
    const t = Math.max(0, Math.min(1, (h - threshold) / (-threshold || maxDepth)));
    strength[i] = 0.55 + 0.45 * t;
  }
  return { contact, strength };
}

export function imprint(hf: HeightField, params: ImprintParams, widthThresholdMM: number): ImprintResult {
  const N = hf.resolution;
  const { contact, strength } = computeContact(hf, params.pressure);
  const rng = mulberry32(params.seed);
  const inkNoise = makeValueNoise2D(params.seed ^ 0x51ed270b);
  const paperNoise = makeValueNoise2D(params.seed ^ 0x12345678);

  const pixels = new Uint8ClampedArray(N * N * 4);
  const redMask = new Uint8Array(N * N);
  let inked = 0;
  let paperCount = 0;

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const o = i * 4;
      const nx = (x + 0.5) / N;
      const ny = (y + 0.5) / N;

      // 宣纸纤维纹理
      const pn = paperNoise.fbm(nx * 14, ny * 14, 4);
      const fiber = paperNoise.noise2(nx * 60, ny * 60) * 0.5;
      const paperR = PAPER[0] + pn * 6 + fiber * 4;
      const paperG = PAPER[1] + pn * 5 + fiber * 3;
      const paperB = PAPER[2] + pn * 4 + fiber * 2;

      if (hf.kinds[i] === KIND_INDEX.outside) {
        pixels[o] = paperR;
        pixels[o + 1] = paperG;
        pixels[o + 2] = paperB;
        pixels[o + 3] = 255;
        continue;
      }
      paperCount++;

      if (!contact[i]) {
        // 凹槽留白
        pixels[o] = paperR;
        pixels[o + 1] = paperG;
        pixels[o + 2] = paperB;
        pixels[o + 3] = 255;
        continue;
      }

      // ---- 着墨量：接触强度 × 印泥负载 × 空间噪声，再按干涩做飞白 ----
      const loadField = 0.7 + 0.3 * inkNoise.fbm(nx * 9 + 3.1, ny * 9 - 1.7, 3);
      let amount = strength[i] * params.inkLoad * loadField;

      // 飞白：干涩越高，越容易出现纤维状脱墨（沿 x 方向拉长的噪声像笔锋丝缕）
      if (params.dryness > 0.01) {
        const streak = inkNoise.fbm(nx * 22, ny * 5.5, 3); // 横向丝缕
        const gate = 1 - params.dryness * 0.85;
        const miss = streak > gate ? (streak - gate) / Math.max(0.05, 1 - gate) : 0;
        // 局部随机点状干脱
        const pinhole = rng() < params.dryness * 0.12 * (1.1 - strength[i]);
        amount *= (1 - Math.min(0.95, miss * params.dryness * 1.4)) * (pinhole ? 0.15 : 1);
      }
      // 印泥颗粒：细小浓淡波动
      amount += gaussian(rng) * 0.035;
      amount = Math.max(0, Math.min(1, amount));

      if (amount < 0.06) {
        pixels[o] = paperR;
        pixels[o + 1] = paperG;
        pixels[o + 2] = paperB;
        pixels[o + 3] = 255;
        continue;
      }

      redMask[i] = 1;
      inked++;

      // 印泥浓淡：朱砂随墨量在浅朱→深朱间变化，叠一点颗粒色差
      const shade = 0.65 + 0.45 * amount;
      const grainC = inkNoise.noise2(nx * 40, ny * 40) * 7;
      const r = PAPER[0] + (VERMILION[0] * shade - PAPER[0]) * amount + grainC;
      const g = PAPER[1] + (VERMILION[1] * shade - PAPER[1]) * amount + grainC * 0.4;
      const b = PAPER[2] + (VERMILION[2] * shade - PAPER[2]) * amount;
      pixels[o] = r;
      pixels[o + 1] = g;
      pixels[o + 2] = b;
      pixels[o + 3] = 255;
    }
  }

  // ---- 钤印层宽度复检 ----
  const widthReport = checkImprintWidth(redMask, hf.kinds, N, hf.sizeMM, widthThresholdMM);
  const closure = closedGrooveIssues(contact, hf, widthThresholdMM);
  const issues: WidthIssue[] = [...widthReport.issues, ...closure];

  return {
    params,
    pixels,
    resolution: N,
    issues,
    coverage: paperCount ? inked / paperCount : 0,
  };
}

/** HeightField → 平面着色的印面预览（朱=凸起、白=凹槽），用于"印面/钤印对照" */
export function heightFieldToFacePreview(hf: HeightField): Uint8ClampedArray {
  const N = hf.resolution;
  const out = new Uint8ClampedArray(N * N * 4);
  const maxDepth = Math.max(0.5, -Math.min(...hf.heights));
  for (let i = 0; i < N * N; i++) {
    const o = i * 4;
    if (hf.kinds[i] === KIND_INDEX.outside) {
      out[o] = 40; out[o + 1] = 36; out[o + 2] = 32; out[o + 3] = 255;
      continue;
    }
    const t = Math.max(0, Math.min(1, -hf.heights[i] / maxDepth)); // 0 脊面 → 1 最深
    // 脊面朱色，凹槽渐变到石色暗调
    const r = VERMILION[0] * (1 - t) + 96 * t;
    const g = VERMILION[1] * (1 - t) + 78 * t;
    const b = VERMILION[2] * (1 - t) + 70 * t;
    out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
  }
  return out;
}

/** 把 RGBA 数组画到 canvas（可放大） */
export function paintPixelsToCanvas(
  pixels: Uint8ClampedArray, N: number, canvas: HTMLCanvasElement, scale = 2,
): void {
  canvas.width = N;
  canvas.height = N;
  const ctx = canvas.getContext('2d')!;
  const img = new ImageData(pixels, N, N);
  ctx.putImageData(img, 0, 0);
  if (scale !== 1) {
    const scaled = document.createElement('canvas');
    scaled.width = N * scale;
    scaled.height = N * scale;
    const sctx = scaled.getContext('2d')!;
    sctx.imageSmoothingEnabled = false;
    sctx.drawImage(canvas, 0, 0, N * scale, N * scale);
    canvas.width = N * scale;
    canvas.height = N * scale;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scaled, 0, 0);
  }
}

export function pixelsToDataURL(pixels: Uint8ClampedArray, N: number, scale = 2): string {
  const c = document.createElement('canvas');
  paintPixelsToCanvas(pixels, N, c, scale);
  return c.toDataURL('image/png');
}

export interface CompareTile {
  pressure: number;
  label: string;
  pixels: Uint8ClampedArray;
}

/** 几方不同压力的钤印拼成对比图（2×2），返回 dataURL */
export function composeCompare(tiles: CompareTile[], N: number, tileScale = 2): string {
  const tile = N * tileScale;
  const pad = Math.round(tile * 0.06);
  const labelH = Math.round(tile * 0.14);
  const c = document.createElement('canvas');
  c.width = tile * 2 + pad * 3;
  c.height = (tile + labelH) * 2 + pad * 3;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = `rgb(${PAPER[0]},${PAPER[1]},${PAPER[2]})`;
  ctx.fillRect(0, 0, c.width, c.height);
  tiles.slice(0, 4).forEach((t, k) => {
    const col = k % 2;
    const row = Math.floor(k / 2);
    const x = pad + col * (tile + pad);
    const y = pad + row * (tile + labelH + pad);
    const tileCanvas = document.createElement('canvas');
    paintPixelsToCanvas(t.pixels, N, tileCanvas, tileScale);
    ctx.drawImage(tileCanvas, x, y + labelH);
    ctx.fillStyle = '#3a2c22';
    ctx.font = `${Math.round(labelH * 0.62)}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(t.label, x + 4, y + labelH / 2);
  });
  return c.toDataURL('image/png');
}
