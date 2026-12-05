/**
 * 全局类型定义 —— 印稿 / 石料 / 刀法 / 高度场 / 钤印 / 订单
 * 所有核心数据结构都可结构化克隆，便于存入 IndexedDB。
 */

/** 印稿模式：朱文（红字白底）/ 白文（白字红底）/ 朱白相间 */
export type SealMode = 'zhu' | 'bai' | 'mixed';

/** 栅格上每个像素的归属：空(印面外) / 朱区(凸起) / 白区(凹下) / 边框 */
export type CellKind = 'outside' | 'zhu' | 'bai' | 'border';

/** 印稿中的一个字 */
export interface DraftGlyph {
  id: string;
  /** 字体表中的字 key，例如 "le"（樂） */
  charKey: string;
  /** 显示用汉字 */
  label: string;
  /** 排版网格位置（0 起，列、行） */
  col: number;
  row: number;
  /** 朱白相间模式下，该字单独的模式 */
  mode: SealMode;
}

/** 印稿 */
export interface DraftDesign {
  id: string;
  name: string;
  mode: SealMode;
  /** 排版列数/行数（传统多为 1~2 列，每列 1~2 字） */
  cols: number;
  rows: number;
  glyphs: DraftGlyph[];
  /** 印面物理边长 mm */
  sizeMM: number;
  /** 印稿笔画设计宽度 mm */
  strokeWidthMM: number;
  /** 是否带边框 */
  border: boolean;
  borderWidthMM: number;
  /** 自定义字稿（导入图片反字后生成的掩码），可选 */
  importedMask?: ImportedMask;
  createdAt: number;
  updatedAt: number;
}

/** 导入字稿：反字后的二值掩码（1 = 笔画） */
export interface ImportedMask {
  /** base64 PNG（二值黑底白笔画），仅作存档/预览 */
  dataUrl: string;
  width: number;
  height: number;
  /** 该字放置的网格位置 */
  col: number;
  row: number;
  mode: SealMode;
  label: string;
}

/** 石料 */
export interface Stone {
  id: string;
  name: string;
  /** 莫氏硬度 1~7（青田约 2~2.5，寿山约 2.3~3） */
  hardness: number;
  /** 崩口倾向 0~1：越高越容易崩裂（含砂钉、冻石差异） */
  brittleness: number;
  /** 纹理强度 0~1（FBM 噪声幅度） */
  grain: number;
  /** 纹理尺度（噪声频率系数） */
  grainScale: number;
  /** 石料底色（三维视图用） */
  baseColor: [number, number, number];
  /** 备注：产地/石品 */
  note: string;
  builtin?: boolean;
}

/** 刀法 */
export interface KnifeProfile {
  id: string;
  name: string;
  /** 冲刀 chong / 切刀 qie */
  kind: 'chong' | 'qie';
  /** 刀刃夹角（度），影响沟槽侧壁坡度 */
  edgeAngleDeg: number;
  /** 单次进刀深度 mm */
  biteDepthMM: number;
  /** 崩口强度 0~1（实际崩口还会乘石料脆性） */
  chipStrength: number;
  /** 切刀步进 mm（仅 qie 用），越小越密 */
  stepMM: number;
  builtin?: boolean;
}

/** 一次刻制任务的参数 */
export interface CarveParams {
  draftId: string;
  stoneId: string;
  knifeId: string;
  /** 随机种子（同种子 + 同参数 → 同一高度场） */
  seed: number;
  /** 栅格分辨率（边长像素） */
  resolution: number;
  /** 刻制时间戳 */
  carvedAt: number;
}

/** 高度场：印面的唯一几何真相，单位 mm，H=0 为印面原平面，刻槽为负 */
export interface HeightField {
  sizeMM: number;
  resolution: number;
  /** 长度 resolution²，行优先 */
  heights: Float32Array;
  /** 每个像素的归属，与 heights 等长 */
  kinds: Uint8Array;
  /** 生成它的参数（用于复现与一一对应校验） */
  params: CarveParams;
}

/** 细线检测结果条目 */
export interface WidthIssue {
  level: 'draft' | 'carved' | 'imprint';
  kind: CellKind;
  /** 骨架点（像素坐标） */
  x: number;
  y: number;
  /** 实测宽度 mm */
  widthMM: number;
  /** 判定阈值 mm */
  thresholdMM: number;
  message: string;
}

/** 钤印参数 */
export interface ImprintParams {
  /** 按压力 0~1（0.2 轻 ~ 0.95 重） */
  pressure: number;
  /** 印泥浓淡 0~1（含泥量） */
  inkLoad: number;
  /** 飞白倾向 0~1（纸面/印面干涩） */
  dryness: number;
  seed: number;
}

/** 钤印结果 */
export interface ImprintResult {
  params: ImprintParams;
  /** RGBA，边长 = 高度场 resolution */
  pixels: Uint8ClampedArray;
  resolution: number;
  /** 本次钤印检出的闭合/过细问题（白文糊、朱文断） */
  issues: WidthIssue[];
  /** 印泥覆盖率 0~1 */
  coverage: number;
}

/** 订单 */
export interface Order {
  id: string;
  code: string;
  customer: string;
  contact: string;
  note: string;
  status: 'draft' | 'carving' | 'proofed' | 'done';
  draftId: string;
  carveParams?: CarveParams;
  /** 选定的钤印参数（出图依据） */
  imprintParams?: ImprintParams;
  /** 出图 dataURL 存档（PNG） */
  proofDataUrl?: string;
  /** 对比图 dataURL（多方压力对比） */
  compareDataUrl?: string;
  price: number;
  createdAt: number;
  updatedAt: number;
}

/** CellKind 与整型互转（高度场 kinds 用 Uint8 存储） */
export const KIND_INDEX: Record<CellKind, number> = {
  outside: 0,
  zhu: 1,
  bai: 2,
  border: 3,
};
export const INDEX_KIND: CellKind[] = ['outside', 'zhu', 'bai', 'border'];
