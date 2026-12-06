/** 确定性随机数与值噪声 —— 全部手写，保证同一 seed 刻制结果可复现 */

export class Rng {
  private s: Uint32Array;

  constructor(seed: number) {
    // xoshiro128**
    const s = new Uint32Array(4);
    let h = (seed >>> 0) || 0x9e3779b9;
    for (let i = 0; i < 4; i++) {
      h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
      h ^= h >>> 16;
      s[i] = h || 0xdeadbeef;
    }
    this.s = s;
  }

  /** [0,1) 均匀分布 */
  next(): number {
    const s = this.s;
    const result = (Math.imul(s[1] * 5, 4) << 7 | Math.imul(s[1] * 5, 4) >>> 25) >>> 0;
    const t = s[1] << 9;
    s[2] ^= s[0];
    s[3] ^= s[1];
    s[1] ^= s[2];
    s[0] ^= s[3];
    s[2] ^= t;
    s[3] = (s[3] << 11) | (s[3] >>> 21);
    return (result >>> 0) / 4294967296;
  }

  /** 均值 0 的近似高斯 */
  gaussian(): number {
    return (this.next() + this.next() + this.next() + this.next() - 2) / 1.1547;
  }

  int(maxExclusive: number): number {
    return Math.floor(this.next() * maxExclusive);
  }
}

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 二维值噪声，返回约 [-1,1] */
export function valueNoise2D(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const v00 = hash2(x0, y0, seed);
  const v10 = hash2(x0 + 1, y0, seed);
  const v01 = hash2(x0, y0 + 1, seed);
  const v11 = hash2(x0 + 1, y0 + 1, seed);
  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fy) * 2 - 1;
}

/** 分形叠加值噪声，返回约 [-1,1] */
export function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise2D(x * freq, y * freq, seed + o * 1013);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/**
 * 方向性裂纹噪声：在沿 dirAngle 的拉伸坐标上采样，
 * 冲刀用它模拟沿推进方向的长条形撕裂崩口。
 */
export function streakNoise2D(
  x: number,
  y: number,
  dirAngle: number,
  stretch: number,
  seed: number,
): number {
  const ca = Math.cos(dirAngle);
  const sa = Math.sin(dirAngle);
  const u = (x * ca + y * sa) / stretch;
  const v = -x * sa + y * ca;
  return fbm2D(u, v, seed, 3);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}
