/**
 * 二维欧氏距离变换（Felzenszwalb & Huttenlocher 2004，O(N²)）。
 * 细线/沟槽宽度检测的基础：骨架点到边界的距离 × 2 即特征宽度。
 */

const INF = 1e20;

/** 通用距离变换：feature 像素 f=0，其余 f=INF，返回到最近 feature 的距离（像素） */
export function distanceTransform(feature: Uint8Array, N: number): Float32Array {
  const n2 = N * N;
  const f = new Float64Array(n2);
  for (let i = 0; i < n2; i++) f[i] = feature[i] ? 0 : INF;
  const d = new Float64Array(n2);
  const v = new Int32Array(Math.max(N, n2));
  const z = new Float64Array(Math.max(N, n2) + 1);

  // 沿列（x 方向）
  for (let y = 0; y < N; y++) {
    dt1d(f, d, v, z, y * N, 1, N);
  }
  // 沿行（y 方向），输入上一步结果
  const tmp = Float64Array.from(d);
  for (let x = 0; x < N; x++) {
    dt1d(tmp, d, v, z, x, N, N);
  }
  const out = new Float32Array(n2);
  for (let i = 0; i < n2; i++) out[i] = Math.sqrt(Math.max(0, d[i]));
  return out;
}

function dt1d(f: Float64Array, d: Float64Array, v: Int32Array, z: Float64Array,
  start: number, step: number, n: number): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  const at = (i: number) => f[start + i * step];
  for (let q = 1; q < n; q++) {
    let s: number;
    while (true) {
      const vk = v[k];
      s = ((at(q) + q * q) - (at(vk) + vk * vk)) / (2 * (q - vk));
      if (s > z[k] || k === 0) break;
      k--;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const vk = v[k];
    d[start + q * step] = (q - vk) * (q - vk) + at(vk);
  }
}

/** 掩码中 1 像素到最近 0 像素的距离（笔画半宽场） */
export function distanceToZero(mask: Uint8Array, N: number): Float32Array {
  const zero = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) zero[i] = mask[i] ? 0 : 1;
  return distanceTransform(zero, N);
}

/** 掩码中 0 像素到最近 1 像素的距离（沟槽半宽场） */
export function distanceToOne(mask: Uint8Array, N: number): Float32Array {
  return distanceTransform(mask, N);
}
