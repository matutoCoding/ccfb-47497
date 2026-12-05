/**
 * 刻制：印稿掩码 + 石料 + 刀法 + 种子 → 高度场。
 * 高度场是系统的唯一几何真相：三维视图、钤印、宽度复检全部读它，
 * 因此"印面什么样，盖出来就什么样"在数据层面被强制保证。
 *
 * 冲刀：长程平滑 V 槽，槽底连续，崩口少而大；
 * 切刀：分段短切，侧壁呈阶梯起伏，崩口密而碎。
 */
import type { CarveParams, HeightField, KnifeProfile, Stone } from './types';
import { KIND_INDEX } from './types';
import type { DraftRaster } from './draftRasterizer';
import { distanceToZero, distanceToOne } from './edt';
import { makeValueNoise2D, mulberry32, type RNG } from './rng';

const PLANE_EPS = 1e-4;

export function carveHeightField(
  raster: DraftRaster,
  stone: Stone,
  knife: KnifeProfile,
  params: CarveParams,
): HeightField {
  const N = params.resolution;
  const pxMM = raster.sizeMM / N;
  const kinds = Uint8Array.from(raster.kinds);

  // 刻除域：白文笔画 + 朱文印的留白底槽（浅刻）+ 白文模式的边框
  const carveMask = new Uint8Array(N * N);
  const deepMask = new Uint8Array(N * N); // 深刻（白文笔画）
  for (let i = 0; i < N * N; i++) {
    const k = kinds[i];
    if (k === KIND_INDEX.outside) continue;
    if (k === KIND_INDEX.bai) {
      carveMask[i] = 1;
      deepMask[i] = 1;
    } else if (k === KIND_INDEX.border) {
      // 边框：白文印里边框是刻槽
      carveMask[i] = 1;
    }
  }

  // 距离场：
  // dIn  —— 槽内像素到最近脊面（未刻像素）的距离，边缘=0、槽中心最大
  // dOut —— 脊面像素到最近刻槽的距离
  const dIn = distanceToZero(carveMask, N);
  const dOut = distanceToOne(carveMask, N);

  const rng = mulberry32(params.seed);
  const noise = makeValueNoise2D(params.seed ^ 0x9e3779b9);
  // 切刀分段（像素）
  const stepPx = Math.max(1.2, knife.stepMM / pxMM);

  const heights = new Float32Array(N * N);
  const chipAmt = knife.chipStrength * (0.4 + stone.brittleness);
  const grooveBase = -knife.biteDepthMM;

  // ---------- 1. 槽深轮廓（冲/切剖面） ----------
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (kinds[i] === KIND_INDEX.outside) {
        heights[i] = -knife.biteDepthMM * 1.6; // 印面之外
        continue;
      }
      const nx = (x + 0.5) / N;
      const ny = (y + 0.5) / N;

      if (carveMask[i]) {
        const d = dIn[i]; // 距槽口边缘的像素
        // 侧壁过渡带（像素）：约 0.45mm，窄于常见槽宽，使大多数槽具有平坦槽底
        const wallPx = Math.max(1.2, 0.45 / pxMM);
        const wallT = Math.min(1, d / wallPx);
        let profile: number;
        if (knife.kind === 'chong') {
          // 冲刀：平滑侧壁 + 平坦槽底，深处略圆
          profile = grooveBase * (0.72 * wallT + 0.28 * wallT * wallT);
        } else {
          // 切刀：沿行进方向（用 y 方向近似分段）阶梯起伏
          const seg = Math.floor(ny * N / stepPx);
          const segJitter = (mulberry32(params.seed + seg * 7919)() - 0.5) * 0.18;
          const stair = 1 - (seg % 2) * 0.12 + segJitter;
          profile = grooveBase * (0.68 * wallT + 0.32 * wallT * wallT) * stair;
        }
        // 石料纹理：越硬纹理越浅，槽底起伏由 grain 控制
        const grainN = noise.fbm(nx * stone.grainScale * 6, ny * stone.grainScale * 6, 3)
          * stone.grain * 0.12 * knife.biteDepthMM;
        heights[i] = profile + grainN;
      } else {
        // 脊面：初始平面，稍后做表层纹理与崩口
        heights[i] = 0;
      }
    }
  }

  // ---------- 2. 崩口：沿槽口边缘向脊线一侧崩裂 ----------
  applyChips(heights, kinds, carveMask, dOut, N, pxMM, knife, stone, rng, noise);

  // ---------- 3. 全表面石材纹理（未崩到的脊面也有微小起伏） ----------
  const surfaceAmp = 0.012 + stone.grain * 0.05;
  for (let i = 0; i < N * N; i++) {
    if (kinds[i] === KIND_INDEX.outside) continue;
    if (!carveMask[i] && heights[i] >= -PLANE_EPS) {
      const x = (i % N + 0.5) / N;
      const y = (Math.floor(i / N) + 0.5) / N;
      heights[i] = noise.fbm(x * stone.grainScale * 8, y * stone.grainScale * 8, 3) * surfaceAmp;
    }
  }

  return {
    sizeMM: raster.sizeMM,
    resolution: N,
    heights,
    kinds,
    params,
  };
}

interface Chip {
  x: number;
  y: number;
  rPx: number;
  depth: number;
}

function applyChips(
  heights: Float32Array,
  kinds: Uint8Array,
  carveMask: Uint8Array,
  dOut: Float32Array,
  N: number,
  pxMM: number,
  knife: KnifeProfile,
  stone: Stone,
  rng: RNG,
  noise: ReturnType<typeof makeValueNoise2D>,
): void {
  const chipAmt = knife.chipStrength * (0.4 + stone.brittleness);
  // 边缘像素总数决定崩口数量；切刀更密。
  // dOut>0 即"未刻像素到最近刻槽的距离"，取最靠近槽口的 2.5 像素窄带
  let edgeCount = 0;
  for (let i = 0; i < N * N; i++) {
    if (!carveMask[i] && dOut[i] > 0 && dOut[i] <= 2.5) edgeCount++;
  }
  const density = knife.kind === 'qie' ? 0.09 : 0.045;
  const chipCount = Math.max(8, Math.floor(edgeCount * density * chipAmt * 2.2));
  const maxR = (knife.kind === 'qie' ? 0.9 : 1.6) * (0.6 + stone.brittleness); // mm

  const chips: Chip[] = [];
  let guard = 0;
  while (chips.length < chipCount && guard++ < chipCount * 30) {
    // 在边缘带内随机取点：先随机索引再校验
    const idx = Math.floor(rng() * N * N);
    if (carveMask[idx] || dOut[idx] <= 0 || dOut[idx] > 2.5) continue;
    const rMM = (0.25 + rng() * maxR) * (0.5 + chipAmt);
    chips.push({
      x: idx % N,
      y: Math.floor(idx / N),
      rPx: rMM / pxMM,
      depth: knife.biteDepthMM * (0.25 + rng() * 0.55) * chipAmt,
    });
  }

  for (const c of chips) {
    const r = c.rPx;
    const x0 = Math.max(0, Math.floor(c.x - r));
    const x1 = Math.min(N - 1, Math.ceil(c.x + r));
    const y0 = Math.max(0, Math.floor(c.y - r));
    const y1 = Math.min(N - 1, Math.ceil(c.y + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * N + x;
        if (kinds[i] === KIND_INDEX.outside) continue;
        // 脊面侧：崩口只能啃入距槽口约一个半径的窄带，不能让整片脊面崩穿
        if (!carveMask[i] && dOut[i] > c.rPx * 1.15) continue;
        const dx = x - c.x;
        const dy = y - c.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > r) continue;
        // 不规则崩裂：噪声扰动半径
        const n = noise.noise2(x * 0.35 + c.x, y * 0.35 + c.y);
        const edge = 1 - dist / r + n * 0.35;
        if (edge <= 0) continue;
        // 崩口是从槽口向脊面啃噬出的凹坑，深度随半径衰减
        const dip = -c.depth * Math.min(1, edge);
        if (dip < heights[i]) heights[i] = dip;
      }
    }
  }
}
