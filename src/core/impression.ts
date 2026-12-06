import { Rng, clamp, clampByte, fbm2D } from './random.ts';
import type { ImpressionConfig, ImpressionResult } from './types.ts';

/** 朱砂印泥的湿色与干色（RGB 0-255） */
export const INK_WET: [number, number, number] = [206, 48, 36];
export const INK_DRY: [number, number, number] = [150, 40, 32];
/** 宣纸底色 */
export const PAPER_COLOR: [number, number, number] = [246, 240, 226];

/**
 * 钤印模拟。
 *
 * 一一对应保证：接触判定逐像素读取刻制产生的同一块高度场 ——
 *   高度 >= 接触阈值 ⇒ 该处印面凸起接触宣纸，可能着红；
 *   高度 <  接触阈值 ⇒ 槽底悬空，永远不可能着墨。
 * 三维印面上看到的深浅与钤印结果的红/白区域严格同源。
 *
 * @param height 刻制高度场
 * @param gridN  高度场边长
 * @param cfg    按压力 / 印泥量 / 飞白 / 纸纹 / seed
 * @param outN   输出边长（默认 512，双线性上采样）
 */
export function simulateImpression(
  height: Float32Array,
  gridN: number,
  cfg: ImpressionConfig,
  outN = 512,
): ImpressionResult {
  const rng = new Rng(cfg.seed);
  // 接触阈值：轻按时只有最高的峰能着纸；重按时斜坡也被压上
  const threshold = clamp(0.92 - cfg.pressure * 0.55, 0.25, 0.95);

  // —— 先在高度场分辨率上计算接触与着墨 ——
  const contact = new Uint8Array(gridN * gridN);
  const inkDepth = new Float32Array(gridN * gridN); // 0-1，着墨深度
  let contactCount = 0;
  let inkSum = 0;

  for (let y = 0; y < gridN; y++) {
    for (let x = 0; x < gridN; x++) {
      const i = y * gridN + x;
      const h = height[i];
      if (h < threshold) continue;
      contact[i] = 1;
      contactCount++;

      // 接触越实（越高）墨越足
      const firmness = clamp((h - threshold) / Math.max(1 - threshold, 1e-3), 0, 1);
      let depth = (0.35 + 0.65 * firmness) * (0.45 + 0.55 * cfg.inkAmount);

      // 飞白：干度越高，着墨点被纸纹噪声抠掉的概率越大
      if (cfg.dryness > 0) {
        const paperNoise = fbm2D(x * 0.55, y * 0.55, cfg.seed + 7, 3);
        // paperNoise 约 [-1,1]，映射成保留系数
        const retain = clamp(1 - cfg.dryness * 1.15 + paperNoise * (0.25 + cfg.dryness * 0.8), 0, 1);
        depth *= retain;
        // 极端干泥下的随机断点
        if (cfg.dryness > 0.55 && rng.next() < (cfg.dryness - 0.55) * 0.5) depth *= 0.15;
      }
      inkDepth[i] = clamp(depth, 0, 1);
      inkSum += inkDepth[i];
    }
  }

  // —— 上采样到输出分辨率并着色 ——
  const rgba = new Uint8ClampedArray(outN * outN * 4);
  const scale = gridN / outN;
  const paperGrainSeed = cfg.seed + 123;

  for (let oy = 0; oy < outN; oy++) {
    for (let ox = 0; ox < outN; ox++) {
      const d = sampleBilinear(inkDepth, gridN, (ox + 0.5) * scale - 0.5, (oy + 0.5) * scale - 0.5);
      // 宣纸纤维颗粒
      const grain = cfg.paperTexture * 0.05 *
        fbm2D(ox * 0.12, oy * 0.12, paperGrainSeed, 3);
      const t = clamp(d + (d > 0.02 ? 0 : 0), 0, 1);

      let r: number, g: number, b: number;
      if (t <= 0.01) {
        // 纸面
        const v = grain;
        r = PAPER_COLOR[0] + v * 255;
        g = PAPER_COLOR[1] + v * 255;
        b = PAPER_COLOR[2] + v * 255;
      } else {
        // 干墨偏暗、湿墨鲜亮
        const dryMix = clamp((1 - cfg.inkAmount) * 0.6 + cfg.dryness * 0.4, 0, 1);
        const ir = INK_WET[0] * (1 - dryMix) + INK_DRY[0] * dryMix;
        const ig = INK_WET[1] * (1 - dryMix) + INK_DRY[1] * dryMix;
        const ib = INK_WET[2] * (1 - dryMix) + INK_DRY[2] * dryMix;
        // 正片叠底式混色到宣纸
        r = PAPER_COLOR[0] * (1 - t) + ir * t + grain * 255 * (1 - t);
        g = PAPER_COLOR[1] * (1 - t) + ig * t + grain * 255 * (1 - t);
        b = PAPER_COLOR[2] * (1 - t) + ib * t + grain * 255 * (1 - t);
      }
      const o = (oy * outN + ox) * 4;
      rgba[o] = clampByte(r);
      rgba[o + 1] = clampByte(g);
      rgba[o + 2] = clampByte(b);
      rgba[o + 3] = 255;
    }
  }

  return {
    rgba,
    outN,
    coverage: contactCount / (gridN * gridN),
    meanInk: contactCount ? inkSum / contactCount : 0,
  };
}

/** 双线性采样，越界返回 0 */
function sampleBilinear(field: Float32Array, N: number, fx: number, fy: number): number {
  if (fx < -0.5 || fy < -0.5 || fx > N - 0.5 || fy > N - 0.5) return 0;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= N || y >= N ? 0 : field[y * N + x];
  const a = at(x0, y0);
  const b = at(x0 + 1, y0);
  const c = at(x0, y0 + 1);
  const d = at(x0 + 1, y0 + 1);
  return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
}

/** 把钤印结果放到 canvas 上 */
export function impressionToCanvas(result: ImpressionResult): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = result.outN;
  c.height = result.outN;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(result.outN, result.outN);
  img.data.set(result.rgba);
  ctx.putImageData(img, 0, 0);
  return c;
}
