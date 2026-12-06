import { chamferDistance, zhangSuenSkeleton } from './distance.ts';
import type { LineWidthReport } from './types.ts';

/**
 * 线宽测量：骨架处的局部宽度 ≈ 2 × 到背景距离。
 * 输出毫米尺寸，sealSizeMm 为印面实际边长。
 */
export function measureLineWidth(
  binary: Uint8Array,
  N: number,
  sealSizeMm: number,
  kind: 'raised' | 'groove',
): LineWidthReport {
  const skeleton = zhangSuenSkeleton(binary, N);
  const dist = chamferDistance(binary, N);
  const mmPerCell = sealSizeMm / N;

  let minW = Infinity;
  let sumW = 0;
  let count = 0;
  let minX = 0;
  let minY = 0;

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (!skeleton[i]) continue;
      const w = Math.max(dist[i] * 2, 1) * mmPerCell;
      sumW += w;
      count++;
      if (w < minW) {
        minW = w;
        minX = x;
        minY = y;
      }
    }
  }

  if (count === 0) {
    return {
      minWidthMm: 0,
      avgWidthMm: 0,
      kind,
      minAt: { x: 0, y: 0 },
      skeletonPixels: 0,
    };
  }
  return {
    minWidthMm: minW,
    avgWidthMm: sumW / count,
    kind,
    minAt: { x: minX, y: minY },
    skeletonPixels: count,
  };
}
