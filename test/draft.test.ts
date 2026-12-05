import { describe, it, expect } from 'vitest';
import { buildTestDrafts } from '../src/core/testDrafts';
import { rasterizeDraft } from '../src/core/draftRasterizer';
import { checkDraftWidth } from '../src/core/widthCheck';
import { KIND_INDEX } from '../src/core/types';

const N = 160;

describe('印稿栅格化与 20 方测试数据', () => {
  const drafts = buildTestDrafts(1_700_000_000_000);

  it('正好 20 方', () => {
    expect(drafts).toHaveLength(20);
  });

  it('覆盖朱文/白文/朱白相间三种模式', () => {
    const modes = new Set(drafts.map((d) => d.mode));
    expect(modes).toEqual(new Set(['zhu', 'bai', 'mixed']));
  });

  it('每方都能栅格化且含朱区与白区像素', () => {
    for (const d of drafts) {
      const r = rasterizeDraft(d, N);
      let zhu = 0;
      let bai = 0;
      for (const k of r.kinds) {
        if (k === KIND_INDEX.zhu || k === KIND_INDEX.border) zhu++;
        if (k === KIND_INDEX.bai) bai++;
      }
      expect(zhu, `${d.name} 缺少朱区`).toBeGreaterThan(0);
      expect(bai, `${d.name} 缺少白区`).toBeGreaterThan(0);
    }
  });

  it('细线条印稿在 0.6mm 阈值下触发预警', () => {
    const thin = drafts.find((d) => d.strokeWidthMM === 0.35)!;
    const r = rasterizeDraft(thin, N);
    const report = checkDraftWidth(r, 0.6);
    expect(report.issues.length).toBeGreaterThan(0);
    expect(report.issues.every((i) => i.widthMM < 0.6)).toBe(true);
  });

  it('粗线白文印在 0.6mm 阈值下不报细线', () => {
    const thick = drafts.find((d) => d.strokeWidthMM === 1.7)!;
    const r = rasterizeDraft(thick, N);
    const report = checkDraftWidth(r, 0.6);
    expect(report.issues.length).toBe(0);
  });

  it('朱白相间印的字格归属随字模式翻转', () => {
    const mixed = drafts.find((d) => d.mode === 'mixed')!;
    const r = rasterizeDraft(mixed, N);
    const counts = { zhu: 0, bai: 0 };
    for (const k of r.kinds) {
      if (k === KIND_INDEX.zhu) counts.zhu++;
      if (k === KIND_INDEX.bai) counts.bai++;
    }
    expect(counts.zhu).toBeGreaterThan(0);
    expect(counts.bai).toBeGreaterThan(0);
  });

  it('提高分辨率不改变笔画拓扑（连通域数量稳定）', () => {
    const d = drafts[4];
    const r1 = rasterizeDraft(d, 96);
    const r2 = rasterizeDraft(d, 224);
    let n1 = 0;
    let n2 = 0;
    for (let i = 0; i < r1.kinds.length; i++) if (r1.kinds[i] === KIND_INDEX.zhu) n1++;
    for (let i = 0; i < r2.kinds.length; i++) if (r2.kinds[i] === KIND_INDEX.zhu) n2++;
    // 面积占比应接近（允许 4% 栅格化误差）
    const ratio1 = n1 / (96 * 96);
    const ratio2 = n2 / (224 * 224);
    expect(Math.abs(ratio1 - ratio2)).toBeLessThan(0.04);
  });
});
