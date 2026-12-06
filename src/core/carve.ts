import { chamferDistance } from './distance.ts';
import { Rng, clamp, fbm2D, streakNoise2D } from './random.ts';
import type { KnifeSpec } from './types.ts';

export interface CarveOptions {
  N: number;
  raisedMask: Uint8Array;
  knife: KnifeSpec;
  /** 石料摩氏硬度 1-5 */
  hardness: number;
  /** 石料纹理强度 0-1 */
  texture: number;
  grainScale: number;
}

/**
 * 由凸起掩码刻制高度场。
 *
 * 几何约定（这是"印面↔钤印一一对应"的基础）：
 *   高度 1 = 印面凸起，钤印时接触纸面着红
 *   高度 0 = 槽底，不接触纸面
 * 同一高度场既供三维渲染，也供钤印接触判定，不存在第二份几何数据。
 *
 * 冲刀：沿推进方向拉伸的长条撕裂噪声 + 大而疏的随机崩点，斜坡较缓。
 * 切刀：各向同性细碎噪声 + 小而密的锯齿崩点，斜坡较陡。
 */
export function carveHeightField(opts: CarveOptions): Float32Array {
  const { N, raisedMask, knife, hardness, texture, grainScale } = opts;
  const rng = new Rng(knife.seed);

  // 凸起区像素到刻槽的距离 / 槽区像素到凸起的距离
  const distRaised = chamferDistance(raisedMask, N);
  const inverted = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) inverted[i] = raisedMask[i] ? 0 : 1;
  const distGroove = chamferDistance(inverted, N);

  // 边界带：距离边界 <= band 内才允许崩口
  const band = Math.max(4, knife.wallWidth * 2.2);

  // 随机崩点（冲刀疏、切刀密）
  const impulse = new Float32Array(N * N);
  const hardFactor = 0.65 + hardness / 5 * 0.7; // 硬石崩口更剧烈
  const spotCount = Math.round(N * N * knife.chipDensity * 0.06);
  for (let k = 0; k < spotCount; k++) {
    const x = rng.int(N);
    const y = rng.int(N);
    const radius = knife.technique === 'chong'
      ? 1.5 + rng.next() * 3.5            // 冲刀：大块崩落
      : 0.8 + rng.next() * 1.6;           // 切刀：细碎缺口
    const depth = (0.25 + rng.next() * 0.75) * knife.chipStrength * hardFactor;
    const r2 = radius * radius;
    const ri = Math.ceil(radius);
    for (let dy = -ri; dy <= ri; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= N) continue;
      for (let dx = -ri; dx <= ri; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= N) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        const falloff = 1 - Math.sqrt(d2) / radius;
        const idx = yy * N + xx;
        impulse[idx] = Math.max(impulse[idx], depth * falloff);
      }
    }
  }

  const height = new Float32Array(N * N);
  const invScale = grainScale > 0 ? 1 / grainScale : 1;
  // 冲刀推进方向取 20°，配合拉伸形成长向撕裂
  const dirAngle = 0.35 + (knife.seed % 7) * 0.09;

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const isRaised = raisedMask[i] === 1;

      // —— 刀壁斜坡：边界 wallWidth 内高度线性过渡 ——
      let h: number;
      if (isRaised) {
        const d = distRaised[i];
        h = d >= knife.wallWidth ? 1 : clamp(d / knife.wallWidth, 0, 1);
      } else {
        const d = distGroove[i];
        h = d >= knife.wallWidth ? 0 : 1 - clamp(d / knife.wallWidth, 0, 1);
      }

      // —— 边缘崩口噪声（只作用于边界带）——
      const nearEdge = isRaised ? distRaised[i] < band : distGroove[i] < band;
      if (nearEdge && knife.chipStrength > 0) {
        let edgeNoise: number;
        if (knife.technique === 'chong') {
          // 长向撕裂：沿推进方向拉伸 4 倍
          edgeNoise = streakNoise2D(x * 0.5, y * 0.5, dirAngle, 4, knife.seed + 17);
        } else {
          // 切刀：各向同性高频细碎
          edgeNoise = fbm2D(x * 0.9, y * 0.9, knife.seed + 29, 3);
        }
        const edgeAmp = knife.chipStrength * hardFactor * 0.35;
        const chip = Math.max(0, -edgeNoise) * edgeAmp + impulse[i];
        h -= chip;
      }

      // —— 石料纹理：凸起面轻微起伏，槽底粗糙 ——
      if (texture > 0) {
        const grain = fbm2D(x * invScale * 0.35, y * invScale * 0.35, knife.seed + 91, 4);
        const grainAmp = texture * (isRaised ? 0.04 : 0.09);
        h += grain * grainAmp;
      }

      height[i] = clamp(h, 0, 1);
    }
  }
  return height;
}

/** 高度场统计：最深槽、平均凸起高度等，供刻制页展示 */
export function summarizeHeight(height: Float32Array): {
  min: number;
  max: number;
  meanRaised: number;
  meanGroove: number;
} {
  let min = Infinity;
  let max = -Infinity;
  let sumHi = 0;
  let nHi = 0;
  let sumLo = 0;
  let nLo = 0;
  for (let i = 0; i < height.length; i++) {
    const h = height[i];
    if (h < min) min = h;
    if (h > max) max = h;
    if (h >= 0.5) {
      sumHi += h;
      nHi++;
    } else {
      sumLo += h;
      nLo++;
    }
  }
  return {
    min,
    max,
    meanRaised: nHi ? sumHi / nHi : 0,
    meanGroove: nLo ? sumLo / nLo : 0,
  };
}
