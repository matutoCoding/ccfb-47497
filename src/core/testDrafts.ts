/**
 * 二十方测试印稿（合成数据，覆盖朱文/白文/朱白相间、1~4 字、边框有无、细线条预警场景）。
 * 传统读法：竖排从右至左，每列自上而下。
 */
import type { DraftDesign, DraftGlyph, SealMode } from './types';

let seq = 0;
function glyph(charKey: string, label: string, col: number, row: number, mode: SealMode): DraftGlyph {
  seq += 1;
  return { id: `g${seq}`, charKey, label, col, row, mode };
}

interface Spec {
  name: string;
  chars: string;
  mode: SealMode;
  cols: number;
  rows: number;
  /** 网格位置（col,row，按读法顺序给出） */
  layout: [number, number][];
  /** 每个字单独模式（仅 mixed 用），与 layout 同序 */
  glyphModes?: SealMode[];
  border: boolean;
  strokeWidthMM: number;
  borderWidthMM: number;
  sizeMM: number;
}

const SPECS: Spec[] = [
  {
    name: '樂之', chars: '樂之', mode: 'zhu', cols: 2, rows: 1,
    layout: [[0, 0], [1, 0]], border: true, strokeWidthMM: 0.9, borderWidthMM: 0.8, sizeMM: 30,
  },
  {
    name: '書畫', chars: '書畫', mode: 'bai', cols: 2, rows: 1,
    layout: [[0, 0], [1, 0]], border: false, strokeWidthMM: 1.6, borderWidthMM: 1.0, sizeMM: 30,
  },
  {
    name: '意與之會（試細線）', chars: '意之書心', mode: 'zhu', cols: 2, rows: 2,
    layout: [[0, 0], [0, 1], [1, 0], [1, 1]], border: true, strokeWidthMM: 0.45, borderWidthMM: 0.6, sizeMM: 25,
  },
  {
    name: '不求甚解', chars: '不求甚解', mode: 'bai', cols: 2, rows: 2,
    layout: [[0, 0], [0, 1], [1, 0], [1, 1]], border: true, strokeWidthMM: 1.4, borderWidthMM: 1.0, sizeMM: 30,
  },
  {
    name: '清風明月', chars: '清風明月', mode: 'zhu', cols: 2, rows: 2,
    layout: [[0, 0], [0, 1], [1, 0], [1, 1]], border: true, strokeWidthMM: 0.8, borderWidthMM: 0.7, sizeMM: 30,
  },
  {
    name: '靜安', chars: '靜安', mode: 'mixed', cols: 2, rows: 1,
    layout: [[0, 0], [1, 0]], glyphModes: ['zhu', 'bai'],
    border: true, strokeWidthMM: 1.0, borderWidthMM: 0.8, sizeMM: 30,
  },
  {
    name: '長樂', chars: '長樂', mode: 'zhu', cols: 2, rows: 1,
    layout: [[0, 0], [1, 0]], border: false, strokeWidthMM: 0.85, borderWidthMM: 0.8, sizeMM: 25,
  },
  {
    name: '安道', chars: '安道', mode: 'bai', cols: 2, rows: 1,
    layout: [[0, 0], [1, 0]], border: true, strokeWidthMM: 1.5, borderWidthMM: 1.0, sizeMM: 30,
  },
  {
    name: '仁者壽', chars: '仁者壽', mode: 'zhu', cols: 3, rows: 1,
    layout: [[0, 0], [1, 0], [2, 0]], border: true, strokeWidthMM: 0.75, borderWidthMM: 0.7, sizeMM: 30,
  },
  {
    name: '墨戲', chars: '墨戲', mode: 'bai', cols: 2, rows: 1,
    layout: [[0, 0], [1, 0]], border: true, strokeWidthMM: 1.7, borderWidthMM: 1.1, sizeMM: 30,
  },
  {
    name: '石癡（肖形意）', chars: '石癡', mode: 'mixed', cols: 2, rows: 1,
    layout: [[0, 0], [1, 0]], glyphModes: ['bai', 'zhu'],
    border: true, strokeWidthMM: 0.9, borderWidthMM: 0.8, sizeMM: 30,
  },
  {
    name: '觀海聽濤', chars: '觀海聽濤', mode: 'bai', cols: 2, rows: 2,
    layout: [[0, 0], [0, 1], [1, 0], [1, 1]], border: true, strokeWidthMM: 1.3, borderWidthMM: 0.9, sizeMM: 35,
  },
  {
    name: '見賢思齊', chars: '見賢思齊', mode: 'zhu', cols: 2, rows: 2,
    layout: [[0, 0], [0, 1], [1, 0], [1, 1]], border: true, strokeWidthMM: 0.7, borderWidthMM: 0.65, sizeMM: 30,
  },
  {
    name: '厚德載物', chars: '厚德載物', mode: 'mixed', cols: 2, rows: 2,
    layout: [[0, 0], [0, 1], [1, 0], [1, 1]],
    glyphModes: ['zhu', 'bai', 'bai', 'zhu'],
    border: true, strokeWidthMM: 0.95, borderWidthMM: 0.8, sizeMM: 30,
  },
  {
    name: '寧靜致遠', chars: '寧靜致遠', mode: 'zhu', cols: 2, rows: 2,
    layout: [[0, 0], [0, 1], [1, 0], [1, 1]], border: true, strokeWidthMM: 0.6, borderWidthMM: 0.6, sizeMM: 30,
  },
  {
    name: '淡泊明志', chars: '淡泊明志', mode: 'bai', cols: 2, rows: 2,
    layout: [[0, 0], [0, 1], [1, 0], [1, 1]], border: false, strokeWidthMM: 1.5, borderWidthMM: 1.0, sizeMM: 30,
  },
  {
    name: '游於藝', chars: '游於藝', mode: 'zhu', cols: 3, rows: 1,
    layout: [[0, 0], [1, 0], [2, 0]], border: true, strokeWidthMM: 0.7, borderWidthMM: 0.65, sizeMM: 30,
  },
  {
    name: '金石緣', chars: '金石緣', mode: 'mixed', cols: 3, rows: 1,
    layout: [[0, 0], [1, 0], [2, 0]], glyphModes: ['zhu', 'bai', 'zhu'],
    border: true, strokeWidthMM: 0.9, borderWidthMM: 0.75, sizeMM: 30,
  },
  {
    name: '雅趣（微印·試極細線）', chars: '雅趣', mode: 'zhu', cols: 2, rows: 1,
    layout: [[0, 0], [1, 0]], border: true, strokeWidthMM: 0.35, borderWidthMM: 0.5, sizeMM: 20,
  },
  {
    name: '醉墨吉祥', chars: '醉墨吉祥', mode: 'bai', cols: 2, rows: 2,
    layout: [[0, 0], [0, 1], [1, 0], [1, 1]], border: true, strokeWidthMM: 1.6, borderWidthMM: 1.0, sizeMM: 35,
  },
];

export function buildTestDrafts(now = Date.now()): DraftDesign[] {
  return SPECS.map((s, i) => {
    const glyphs: DraftGlyph[] = s.chars.split('').map((ch, k) =>
      glyph(ch, ch, s.layout[k][0], s.layout[k][1], s.glyphModes ? s.glyphModes[k] : s.mode),
    );
    return {
      id: `draft-test-${String(i + 1).padStart(2, '0')}`,
      name: s.name,
      mode: s.mode,
      cols: s.cols,
      rows: s.rows,
      glyphs,
      sizeMM: s.sizeMM,
      strokeWidthMM: s.strokeWidthMM,
      border: s.border,
      borderWidthMM: s.borderWidthMM,
      createdAt: now + i,
      updatedAt: now + i,
    };
  });
}
