import { describe, it, expect } from 'vitest';
import { distanceToZero, distanceToOne, distanceTransform } from '../src/core/edt';
import { labelComponents } from '../src/core/components';

describe('距离变换', () => {
  it('实心圆盘中心距离≈半径', () => {
    const N = 64;
    const m = new Uint8Array(N * N);
    const c = 32;
    const r = 20;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if ((x - c) ** 2 + (y - c) ** 2 <= r * r) m[y * N + x] = 1;
      }
    }
    const d = distanceToZero(m, N);
    // 像素栅格化带来约 ±0.05 像素误差
    expect(d[c * N + c]).toBeGreaterThan(r - 1.5);
    expect(d[c * N + c]).toBeLessThanOrEqual(r + 0.05);
  });

  it('竖直条带半宽准确（宽度测量基础）', () => {
    const N = 50;
    const m = new Uint8Array(N * N);
    // x∈[20,30) 宽 10 像素的竖条
    for (let y = 0; y < N; y++) {
      for (let x = 20; x < 30; x++) m[y * N + x] = 1;
    }
    const d = distanceToZero(m, N);
    // 条带中心骨架半宽 ≈ 5
    expect(d[25 * N + 25]).toBeGreaterThan(4.4);
    expect(d[25 * N + 25]).toBeLessThanOrEqual(5.01);
    // 背景侧距离
    const dOut = distanceToOne(m, N);
    expect(dOut[25 * N + 10]).toBe(10);
  });

  it('通用距离变换在 feature 点为 0', () => {
    const N = 8;
    const f = new Uint8Array(N * N);
    f[0] = 1;
    const d = distanceTransform(f, N);
    expect(d[0]).toBe(0);
    // 输出为欧氏距离（实现末尾开平方）
    expect(d[N * N - 1]).toBeCloseTo(Math.sqrt((N - 1) ** 2 + (N - 1) ** 2), 4);
  });

  it('连通域标注能分开两个笔画', () => {
    const N = 20;
    const m = new Uint8Array(N * N);
    for (let y = 2; y < 6; y++) for (let x = 2; x < 6; x++) m[y * N + x] = 1;
    for (let y = 12; y < 16; y++) for (let x = 12; x < 16; x++) m[y * N + x] = 1;
    const labels = labelComponents(m, N);
    const ids = new Set(labels.filter((x) => x > 0));
    expect(ids.size).toBe(2);
  });
});
