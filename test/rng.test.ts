import { describe, it, expect } from 'vitest';
import { mulberry32, hashSeed, makeValueNoise2D } from '../src/core/rng';

describe('种子化随机', () => {
  it('同种子序列完全一致', () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    const sa = Array.from({ length: 100 }, a);
    const sb = Array.from({ length: 100 }, b);
    expect(sa).toEqual(sb);
  });
  it('不同种子序列不同', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    expect(a()).not.toBe(b());
  });
  it('字符串哈希稳定且为 32 位无符号', () => {
    expect(hashSeed('樂之')).toBe(hashSeed('樂之'));
    expect(hashSeed('樂之')).toBeGreaterThanOrEqual(0);
    expect(hashSeed('樂之')).toBeLessThanOrEqual(0xffffffff);
  });
  it('value noise 可复现且范围合理', () => {
    const n1 = makeValueNoise2D(7);
    const n2 = makeValueNoise2D(7);
    let max = 0;
    for (let i = 0; i < 50; i++) {
      const v1 = n1.fbm(i * 0.37, i * 0.53, 3);
      const v2 = n2.fbm(i * 0.37, i * 0.53, 3);
      expect(v1).toBeCloseTo(v2, 10);
      max = Math.max(max, Math.abs(v1));
    }
    expect(max).toBeLessThanOrEqual(1.0001);
  });
});
