import type { SealDesign, StoneSpec } from './types.ts';

/** 石料目录：青田、寿山为主，附昌化、巴林 */
export const STONE_CATALOG: StoneSpec[] = [
  {
    id: 'qingtian-baidong',
    name: '青田石 · 白果冻',
    hardness: 2.2,
    texture: 0.25,
    grainScale: 6,
    baseColor: [0.82, 0.8, 0.72],
    note: '石质细腻微透，刀感爽利，崩口温和，最宜细朱文',
  },
  {
    id: 'qingtian-jingkeshuang',
    name: '青田石 · 封门青',
    hardness: 2.6,
    texture: 0.35,
    grainScale: 5,
    baseColor: [0.62, 0.72, 0.66],
    note: '青色匀净，质地坚致，冲刀走线利落',
  },
  {
    id: 'shoushan-tianhuang',
    name: '寿山石 · 田黄',
    hardness: 2.8,
    texture: 0.45,
    grainScale: 4,
    baseColor: [0.83, 0.62, 0.3],
    note: '萝卜纹明显，温润凝腻，纹理会进入刀痕',
  },
  {
    id: 'shoushan-furong',
    name: '寿山石 · 白芙蓉',
    hardness: 2.4,
    texture: 0.3,
    grainScale: 5,
    baseColor: [0.9, 0.85, 0.82],
    note: '洁白脂润，结而不松，切刀尤见韵味',
  },
  {
    id: 'changhua-jixue',
    name: '昌化石 · 鸡血',
    hardness: 3.4,
    texture: 0.6,
    grainScale: 3,
    baseColor: [0.72, 0.55, 0.52],
    note: '地子偏硬，含血色绺纹，易产生意外崩裂',
  },
  {
    id: 'balin-shixin',
    name: '巴林石 · 石馨',
    hardness: 2.5,
    texture: 0.35,
    grainScale: 5,
    baseColor: [0.78, 0.74, 0.78],
    note: '脆中带柔，纹理细密，新手友好',
  },
];

/** 印泥预设 */
export const INK_PRESETS = [
  { id: 'nong', name: '浓厚朱砂', inkAmount: 0.95, dryness: 0.12 },
  { id: 'zhong', name: '标准朱磦', inkAmount: 0.75, dryness: 0.28 },
  { id: 'dan', name: '清淡印泥', inkAmount: 0.5, dryness: 0.45 },
  { id: 'gan', name: '干泥飞白', inkAmount: 0.6, dryness: 0.75 },
] as const;

function d(
  id: string,
  name: string,
  text: string,
  mode: SealDesign['mode'],
  cols: number,
  rows: number,
  border: boolean,
  extra?: Partial<SealDesign>,
): SealDesign {
  const charModes = [...text].map((_, k) =>
    mode === 'mixed' ? ((extra?.charModes?.[k]) ?? (k % 2 === 0 ? 'zhu' : 'bai')) : 'zhu',
  );
  return {
    id,
    name,
    text,
    mode,
    charModes,
    gridCols: cols,
    gridRows: rows,
    border,
    borderWidthRatio: 0.025,
    fontFamily: '',
    gridN: 192,
    note: extra?.note,
    sourceImage: extra?.sourceImage,
  };
}

/** 二十方测试印稿：覆盖朱文/白文/相间、1-4 字、有栏无栏 */
export const SEAL_DESIGNS: SealDesign[] = [
  d('s01', '墨戏（朱文一字）', '墨', 'zhu', 1, 1, true, { note: '单字朱文，考验细线' }),
  d('s02', '守拙（白文一字）', '拙', 'bai', 1, 1, false),
  d('s03', '雅趣（朱文二字）', '雅趣', 'zhu', 2, 1, true),
  d('s04', '清欢（白文二字）', '清欢', 'bai', 2, 1, true),
  d('s05', '听雨（无边朱文）', '听雨', 'zhu', 2, 1, false, { note: '无边栏细线稿，易触发细线提示' }),
  d('s06', '观山（白文无栏）', '观山', 'bai', 2, 1, false),
  d('s07', '知足常乐（朱文四方）', '知足常乐', 'zhu', 2, 2, true),
  d('s08', '宁静致远（白文四方）', '宁静致远', 'bai', 2, 2, true),
  d('s09', '云水禅心（朱白相间）', '云水禅心', 'mixed', 2, 2, true, { note: '对角朱白，检验相间边界处理' }),
  d('s10', '风月同天（白文粗线）', '风月同天', 'bai', 2, 2, false),
  d('s11', '游于艺（朱文三字）', '游于艺', 'zhu', 3, 1, true),
  d('s12', '思无邪（白文三字）', '思无邪', 'bai', 3, 1, true),
  d('s13', '师造化（相间三字）', '师造化', 'mixed', 3, 1, true),
  d('s14', '金石延年（朱文四灵）', '金石延年', 'zhu', 2, 2, true),
  d('s15', '虚怀若竹（白文四格）', '虚怀若竹', 'bai', 2, 2, true),
  d('s16', '墨缘（朱白相间二字）', '墨缘', 'mixed', 2, 1, true),
  d('s17', '一以贯之（细朱文四格）', '一以贯之', 'zhu', 2, 2, false, { note: '无栏细朱文，压力测试' }),
  d('s18', '大巧若拙（白文厚边）', '大巧若拙', 'bai', 2, 2, true, {
    borderWidthRatio: 0.04,
    note: '厚边白文',
  }),
  d('s19', '见山是山（相间四方）', '见山是山', 'mixed', 2, 2, false),
  d('s20', '不负韶华（朱文长条）', '不负韶华', 'zhu', 4, 1, true, { note: '长条布局，考验横向排布' }),
];

export function getStone(id: string): StoneSpec {
  return STONE_CATALOG.find((s) => s.id === id) ?? STONE_CATALOG[0];
}

export function getDesign(id: string): SealDesign | undefined {
  return SEAL_DESIGNS.find((s) => s.id === id);
}
