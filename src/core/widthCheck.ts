/**
 * 特征宽度检测（用户最在意的"细线小于设定宽度要提示"）。
 * 原理：对二值特征做距离变换，骨架点（局部距离极大）的距离 ×2 即特征宽度。
 * 三个层级：
 *   draft   —— 印稿设计宽度（刻之前，按设计稿判断）
 *   carved  —— 刻后高度场上的凸起脊线/凹槽实际宽度（崩口会使其变窄）
 *   imprint —— 钤印后实际转印到纸面的朱线宽度 / 白字留白宽度（高压闭合即"糊"）
 */
import type { CellKind, HeightField, WidthIssue } from './types';
import { INDEX_KIND, KIND_INDEX } from './types';
import type { DraftRaster } from './draftRasterizer';
import { distanceToZero, distanceToOne } from './edt';
import { labelComponents } from './components';

export interface WidthReport {
  issues: WidthIssue[];
  /** 每类特征的最小/中位宽度（mm），供 UI 展示 */
  stats: { kind: CellKind; minMM: number; medianMM: number; count: number }[];
}

const MM = (N: number, sizeMM: number) => sizeMM / N;

/** 骨架：特征像素中距离值不小于任一 8 邻域的点（对角线方向也覆盖，减少尖端伪极值） */
function skeletonPoints(dist: Float32Array, feature: Uint8Array, N: number): Uint8Array {
  const skel = new Uint8Array(N * N);
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      const i = y * N + x;
      if (!feature[i]) continue;
      const d = dist[i];
      if (
        d >= dist[i - 1] && d >= dist[i + 1] &&
        d >= dist[i - N] && d >= dist[i + N] &&
        d >= dist[i - N - 1] && d >= dist[i - N + 1] &&
        d >= dist[i + N - 1] && d >= dist[i + N + 1]
      ) {
        skel[i] = 1;
      }
    }
  }
  return skel;
}

function median(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  return sorted.length % 2
    ? sorted[(sorted.length - 1) / 2]
    : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
}

/** 印稿层检测：feature=1 的像素宽度 */
function analyzeFeature(
  feature: Uint8Array, kindOf: (i: number) => CellKind,
  N: number, sizeMM: number, thresholdMM: number, level: WidthIssue['level'],
): WidthReport {
  const dist = distanceToZero(feature, N);
  const skel = skeletonPoints(dist, feature, N);
  const labels = labelComponents(feature, N);
  const pxMM = MM(N, sizeMM);

  // 先统计每个连通域大小，剔除栅格化毛刺（< 12 像素的孤立碎点）
  const compSize = new Map<number, number>();
  for (let i = 0; i < N * N; i++) {
    const lab = labels[i];
    if (lab) compSize.set(lab, (compSize.get(lab) ?? 0) + 1);
  }

  // 每个连通域：骨架宽度分布 + 低于阈值的骨架点占比
  const compData = new Map<number, {
    widths: number[]; thinCount: number; total: number; x: number; y: number; kind: CellKind;
  }>();
  const widthsByKind = new Map<CellKind, number[]>();

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (!skel[i]) continue;
      const lab = labels[i];
      if ((compSize.get(lab) ?? 0) < 12) continue;
      const widthMM = dist[i] * 2 * pxMM;
      const kind = kindOf(i);
      const arr = widthsByKind.get(kind) ?? [];
      arr.push(widthMM);
      widthsByKind.set(kind, arr);
      const data = compData.get(lab) ?? { widths: [], thinCount: 0, total: 0, x: 0, y: 0, kind };
      data.widths.push(widthMM);
      data.total += 1;
      data.x += x;
      data.y += y;
      if (widthMM < thresholdMM) data.thinCount += 1;
      compData.set(lab, data);
    }
  }

  const issues: WidthIssue[] = [];
  for (const data of compData.values()) {
    const sorted = [...data.widths].sort((a, b) => a - b);
    const minW = sorted[0];
    const thinRatio = data.thinCount / Math.max(1, data.total);
    // 细骨架点占比超过 12% 才判定为真细线特征（尖端个别伪极值不报警）
    if (minW < thresholdMM && thinRatio > 0.12) {
      issues.push({
        level,
        kind: data.kind,
        x: Math.round(data.x / Math.max(1, data.total)),
        y: Math.round(data.y / Math.max(1, data.total)),
        widthMM: round2(minW),
        thresholdMM,
        message:
          level === 'imprint'
            ? `${kindName(data.kind)}钤印后最细处仅 ${minW.toFixed(2)} mm（阈值 ${thresholdMM} mm，细点占比 ${(thinRatio * 100).toFixed(0)}%），存在断线/糊合风险`
            : `${kindName(data.kind)}特征最细处 ${minW.toFixed(2)} mm，小于设定宽度 ${thresholdMM} mm（细点占比 ${(thinRatio * 100).toFixed(0)}%）`,
      });
    }
  }

  const stats = [...widthsByKind.entries()].map(([kind, arr]) => {
    const sorted = [...arr].sort((a, b) => a - b);
    return { kind, minMM: round2(sorted[0] ?? 0), medianMM: round2(median(sorted)), count: sorted.length };
  });
  return { issues, stats };
}

/** 印稿层：分别检测朱线（凸起）与白槽（刻掉）的设计宽度 */
export function checkDraftWidth(raster: DraftRaster, thresholdMM: number): WidthReport {
  const { kinds, resolution: N, sizeMM } = raster;
  const zhu = new Uint8Array(N * N);
  const bai = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    if (kinds[i] === KIND_INDEX.zhu || kinds[i] === KIND_INDEX.border) zhu[i] = 1;
    if (kinds[i] === KIND_INDEX.bai) bai[i] = 1;
  }
  const kindAt = (i: number): CellKind => INDEX_KIND[kinds[i]];
  const r1 = analyzeFeature(zhu, kindAt, N, sizeMM, thresholdMM, 'draft');
  const r2 = analyzeFeature(bai, kindAt, N, sizeMM, thresholdMM, 'draft');
  return { issues: [...r1.issues, ...r2.issues], stats: [...r1.stats, ...r2.stats] };
}

/** 刻后层：从高度场判断真实脊线/沟槽宽度（崩口已改变边界） */
export function checkCarvedWidth(hf: HeightField, thresholdMM: number): WidthReport {
  const N = hf.resolution;
  // 脊线：H 高于印面平均面 5% 刻深以内；沟槽：H 明显低于平面
  const depths = hf.heights.filter((h) => h < -0.05);
  const maxDepth = depths.length ? -Math.min(...hf.heights) : 1;
  const ridge = new Uint8Array(N * N);
  const groove = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    if (hf.kinds[i] === KIND_INDEX.outside) continue;
    if (hf.heights[i] > -0.08 * maxDepth) ridge[i] = 1;
    if (hf.heights[i] < -0.25 * maxDepth) groove[i] = 1;
  }
  const kindAt = (i: number): CellKind => INDEX_KIND[hf.kinds[i]];
  const r1 = analyzeFeature(ridge, kindAt, N, hf.sizeMM, thresholdMM, 'carved');
  const r2 = analyzeFeature(groove, kindAt, N, hf.sizeMM, thresholdMM, 'carved');
  return { issues: [...r1.issues, ...r2.issues], stats: [...r1.stats, ...r2.stats] };
}

/** 钤印层：实际转印的红/白特征宽度 */
export function checkImprintWidth(
  redMask: Uint8Array, kinds: Uint8Array, N: number, sizeMM: number, thresholdMM: number,
): WidthReport {
  const paper = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) paper[i] = kinds[i] === KIND_INDEX.outside ? 0 : 1;
  // 红特征 = 纸上着墨；白特征 = 纸面内未着墨
  const white = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) white[i] = paper[i] && !redMask[i] ? 1 : 0;
  const kindAt = (i: number): CellKind => (redMask[i] ? 'zhu' : 'bai');
  const r1 = analyzeFeature(redMask, kindAt, N, sizeMM, thresholdMM, 'imprint');
  const r2 = analyzeFeature(white, kindAt, N, sizeMM, thresholdMM, 'imprint');
  return { issues: [...r1.issues, ...r2.issues], stats: [...r1.stats, ...r2.stats] };
}

/** 凹槽闭合检测：深槽区（>40% 最大刻深）在接触阈值下被纸模触及 → 白字糊死 */
export function closedGrooveIssues(
  contact: Uint8Array, hf: HeightField, thresholdMM: number,
): WidthIssue[] {
  const N = hf.resolution;
  let minH = 0;
  for (let i = 0; i < N * N; i++) {
    if (hf.kinds[i] !== KIND_INDEX.outside && hf.heights[i] < minH) minH = hf.heights[i];
  }
  const maxDepth = Math.max(0.3, -minH);
  const groove = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    groove[i] = hf.kinds[i] === KIND_INDEX.bai && hf.heights[i] < -0.4 * maxDepth ? 1 : 0;
  }
  const labels = labelComponents(groove, N);
  const sizes = new Map<number, { n: number; open: number; cx: number; cy: number }>();
  for (let i = 0; i < N * N; i++) {
    const lab = labels[i];
    if (lab === 0) continue;
    const s = sizes.get(lab) ?? { n: 0, open: 0, cx: 0, cy: 0 };
    s.n += 1;
    s.cx += i % N;
    s.cy += Math.floor(i / N);
    if (!contact[i]) s.open += 1; // 槽底未接触纸面 = 留白成功
    sizes.set(lab, s);
  }
  const issues: WidthIssue[] = [];
  for (const s of sizes.values()) {
    if (s.n < 12) continue; // 忽略碎点
    const closedRatio = 1 - s.open / s.n;
    if (closedRatio > 0.7) {
      issues.push({
        level: 'imprint',
        kind: 'bai',
        x: Math.round(s.cx / s.n),
        y: Math.round(s.cy / s.n),
        widthMM: 0,
        thresholdMM,
        message: `白文深槽 ${(closedRatio * 100).toFixed(0)}% 槽底在该压力下接触纸面，钤印将糊成一片，建议降低按压力或加宽槽口`,
      });
    }
  }
  return issues;
}

/** 白文槽最小开口宽度（mm），辅助 UI 展示压力裕度 */
export function grooveOpeningMM(hf: HeightField): number {
  const report = checkCarvedWidth(hf, 0);
  const bai = report.stats.find((s) => s.kind === 'bai');
  return bai?.minMM ?? 0;
}

function kindName(k: CellKind): string {
  return k === 'zhu' ? '朱文线' : k === 'bai' ? '白文槽' : k === 'border' ? '边框' : '特征';
}
function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
