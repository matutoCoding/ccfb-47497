import { describe, it, expect } from 'vitest';
import { buildTestDrafts } from '../src/core/testDrafts';
import { rasterizeDraft } from '../src/core/draftRasterizer';
import { carveHeightField } from '../src/core/heightField';
import { checkCarvedWidth } from '../src/core/widthCheck';
import { computeContact, imprint } from '../src/core/imprint';
import { BUILTIN_STONES, BUILTIN_KNIVES } from '../src/core/builtinData';
import { KIND_INDEX, type CarveParams, type ImprintParams } from '../src/core/types';

const drafts = buildTestDrafts(1_700_000_000_000);
const N = 128;

function carve(draftIdx: number, seed = 42, knifeIdx = 0, stoneIdx = 0) {
  const draft = drafts[draftIdx];
  const stone = BUILTIN_STONES[stoneIdx];
  const knife = BUILTIN_KNIVES[knifeIdx];
  const params: CarveParams = {
    draftId: draft.id, stoneId: stone.id, knifeId: knife.id,
    seed, resolution: N, carvedAt: 1,
  };
  const raster = rasterizeDraft(draft, N);
  return { hf: carveHeightField(raster, stone, knife, params), draft, stone, knife, raster };
}

describe('刻制高度场', () => {
  it('同种子同参数高度场逐像素一致（可复现）', () => {
    const a = carve(4, 99).hf;
    const b = carve(4, 99).hf;
    expect(Array.from(a.heights)).toEqual(Array.from(b.heights));
  });

  it('换种子高度场不同（崩口分布变化）', () => {
    const a = carve(4, 1).hf;
    const b = carve(4, 2).hf;
    let diff = 0;
    for (let i = 0; i < a.heights.length; i++) {
      if (Math.abs(a.heights[i] - b.heights[i]) > 1e-6) diff++;
    }
    expect(diff).toBeGreaterThan(a.heights.length * 0.02);
  });

  it('脊面在平面附近，白文槽明显低于平面', () => {
    const { hf } = carve(1); // 白文印
    let ridge: number[] = [];
    let groove: number[] = [];
    for (let i = 0; i < hf.heights.length; i++) {
      if (hf.kinds[i] === KIND_INDEX.zhu) ridge.push(hf.heights[i]);
      if (hf.kinds[i] === KIND_INDEX.bai) groove.push(hf.heights[i]);
    }
    const ridgeAvg = ridge.reduce((a, b) => a + b, 0) / ridge.length;
    const grooveAvg = groove.reduce((a, b) => a + b, 0) / groove.length;
    expect(ridgeAvg).toBeGreaterThan(-0.15);
    expect(grooveAvg).toBeLessThan(-0.5);
    expect(grooveAvg).toBeLessThan(ridgeAvg);
  });

  it('冲刀槽底比切刀更连续平滑（相邻高差更小）', () => {
    const chong = carve(1, 7, 0).hf; // 冲刀
    const qie = carve(1, 7, 2).hf;  // 切刀
    const roughness = (hf: typeof chong) => {
      let sum = 0;
      let n = 0;
      for (let y = 1; y < N - 1; y++) {
        for (let x = 1; x < N - 1; x++) {
          const i = y * N + x;
          if (hf.kinds[i] !== KIND_INDEX.bai) continue;
          sum += Math.abs(hf.heights[i] - hf.heights[i + 1]);
          n++;
        }
      }
      return sum / Math.max(1, n);
    };
    expect(roughness(chong)).toBeLessThan(roughness(qie));
  });

  it('高脆性石料崩口数量多于低脆性石料', () => {
    const soft = carve(1, 5, 1, 1).hf; // 封门青 brittleness 0.35
    const hard = carve(1, 5, 1, 4).hf; // 都成坑 brittleness 0.7
    const chipped = (hf: typeof soft) => {
      let c = 0;
      for (let i = 0; i < hf.heights.length; i++) {
        if (hf.kinds[i] === KIND_INDEX.zhu && hf.heights[i] < -0.12) c++;
      }
      return c;
    };
    expect(chipped(hard)).toBeGreaterThan(chipped(soft));
  });

  it('刻后宽度复检可运行并返回统计', () => {
    const { hf } = carve(2);
    const report = checkCarvedWidth(hf, 0.6);
    expect(report.stats.length).toBeGreaterThan(0);
    expect(report.stats.every((s) => s.minMM >= 0 && s.medianMM >= s.minMM)).toBe(true);
  });
});

describe('钤印仿真与一一对应', () => {
  const base: ImprintParams = { pressure: 0.55, inkLoad: 0.85, dryness: 0.2, seed: 123 };

  it('同参数钤印逐像素一致', () => {
    const { hf } = carve(4);
    const a = imprint(hf, base, 0.6);
    const b = imprint(hf, { ...base }, 0.6);
    expect(Array.from(a.pixels)).toEqual(Array.from(b.pixels));
  });

  it('接触面积随压力单调不减', () => {
    const { hf } = carve(1);
    const ratios = [0.2, 0.4, 0.6, 0.8, 0.95].map((p) => {
      const { contact } = computeContact(hf, p);
      return contact.reduce((a, b) => a + b, 0) / contact.length;
    });
    for (let i = 1; i < ratios.length; i++) {
      expect(ratios[i]).toBeGreaterThanOrEqual(ratios[i - 1]);
    }
  });

  it('着墨像素必在接触区内（印面↔钤印一一对应的硬约束）', () => {
    const { hf } = carve(4);
    const r = imprint(hf, { ...base, pressure: 0.6 }, 0.6);
    const { contact } = computeContact(hf, 0.6);
    for (let i = 0; i < hf.resolution * hf.resolution; i++) {
      // 红像素（明显区别于纸色）只能出现在接触像素上
      const o = i * 4;
      const isRed = r.pixels[o] > 120 && r.pixels[o + 1] < 120;
      if (isRed) expect(contact[i], `像素 ${i} 着墨但未接触`).toBe(1);
      if (hf.kinds[i] === KIND_INDEX.outside) expect(isRed).toBe(false);
    }
  });

  it('高压下白文印触发糊合预警，低压不触发', () => {
    const { hf } = carve(1); // 白文
    const low = imprint(hf, { ...base, pressure: 0.15 }, 0.6);
    const high = imprint(hf, { ...base, pressure: 0.98 }, 0.6);
    const closed = (r: typeof low) => r.issues.filter((x) => x.widthMM === 0).length;
    expect(closed(high)).toBeGreaterThan(closed(low));
  });

  it('飞白干涩提高会降低印泥覆盖率', () => {
    const { hf } = carve(4);
    const wet = imprint(hf, { ...base, dryness: 0.05, pressure: 0.7 }, 0.6);
    const dry = imprint(hf, { ...base, dryness: 0.9, pressure: 0.7 }, 0.6);
    expect(dry.coverage).toBeLessThan(wet.coverage);
  });

  it('印泥负载提高会加深平均朱色', () => {
    const { hf } = carve(4);
    const light = imprint(hf, { ...base, inkLoad: 0.4, pressure: 0.7, dryness: 0 }, 0.6);
    const heavy = imprint(hf, { ...base, inkLoad: 1.0, pressure: 0.7, dryness: 0 }, 0.6);
    const redness = (r: typeof light) => {
      let sum = 0;
      let n = 0;
      for (let i = 0; i < hf.resolution * hf.resolution; i++) {
        const o = i * 4;
        if (r.pixels[o] > 120 && r.pixels[o + 1] < 120) {
          sum += r.pixels[o] - r.pixels[o + 1];
          n++;
        }
      }
      return sum / Math.max(1, n);
    };
    expect(redness(heavy)).toBeGreaterThan(redness(light));
  });
});
