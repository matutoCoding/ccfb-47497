/**
 * 倒角距离变换（3-4 权重，误差 <2%）+ 形态学 + Zhang-Suen 骨架
 * 全部手写，用于刀壁斜坡、细线测量与飞白。
 */

/**
 * 距离变换：对 binary 中为 1 的像素，返回其到最近 0 像素的距离（网格单位）。
 * 为 0 的像素返回 0。行优先 N×N。
 */
export function chamferDistance(binary: Uint8Array, N: number): Float32Array {
  const dist = new Float32Array(N * N);
  const INF = 1e9;
  for (let i = 0; i < N * N; i++) dist[i] = binary[i] ? INF : 0;

  // 前向扫
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (dist[i] === 0) continue;
      let d = dist[i];
      if (x > 0) d = Math.min(d, dist[i - 1] + 2);
      if (y > 0) d = Math.min(d, dist[i - N] + 2);
      if (x > 0 && y > 0) d = Math.min(d, dist[i - N - 1] + 3);
      if (x < N - 1 && y > 0) d = Math.min(d, dist[i - N + 1] + 3);
      dist[i] = d;
    }
  }
  // 后向扫
  for (let y = N - 1; y >= 0; y--) {
    for (let x = N - 1; x >= 0; x--) {
      const i = y * N + x;
      if (dist[i] === 0) continue;
      let d = dist[i];
      if (x < N - 1) d = Math.min(d, dist[i + 1] + 2);
      if (y < N - 1) d = Math.min(d, dist[i + N] + 2);
      if (x < N - 1 && y < N - 1) d = Math.min(d, dist[i + N + 1] + 3);
      if (x > 0 && y < N - 1) d = Math.min(d, dist[i + N - 1] + 3);
      dist[i] = d;
    }
  }
  for (let i = 0; i < N * N; i++) dist[i] *= 0.5;
  return dist;
}

/** 腐蚀：保留距背景 >= radiusGrid 的像素 */
export function erode(binary: Uint8Array, N: number, radiusGrid: number): Uint8Array {
  const dist = chamferDistance(binary, N);
  const out = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) out[i] = dist[i] >= radiusGrid ? 1 : 0;
  return out;
}

/** Zhang-Suen 细化，返回单像素骨架 */
export function zhangSuenSkeleton(binary: Uint8Array, N: number): Uint8Array {
  const sk = new Uint8Array(binary);
  const get = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= N || y >= N ? 0 : sk[y * N + x];

  let changed = true;
  let guard = 0;
  while (changed && guard++ < N * 4) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      const deleteList: number[] = [];
      for (let y = 1; y < N - 1; y++) {
        for (let x = 1; x < N - 1; x++) {
          const i = y * N + x;
          if (!sk[i]) continue;
          const p2 = get(x, y - 1);
          const p3 = get(x + 1, y - 1);
          const p4 = get(x + 1, y);
          const p5 = get(x + 1, y + 1);
          const p6 = get(x, y + 1);
          const p7 = get(x - 1, y + 1);
          const p8 = get(x - 1, y);
          const p9 = get(x - 1, y - 1);
          const neighbors = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (neighbors < 2 || neighbors > 6) continue;
          // 0->1 跳变计数
          const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let transitions = 0;
          for (let k = 0; k < 8; k++) if (seq[k] === 0 && seq[k + 1] === 1) transitions++;
          if (transitions !== 1) continue;
          if (step === 0) {
            if (p2 * p4 * p6 !== 0) continue;
            if (p4 * p6 * p8 !== 0) continue;
          } else {
            if (p2 * p4 * p8 !== 0) continue;
            if (p2 * p6 * p8 !== 0) continue;
          }
          deleteList.push(i);
        }
      }
      if (deleteList.length) {
        changed = true;
        for (const i of deleteList) sk[i] = 0;
      }
    }
  }
  return sk;
}
