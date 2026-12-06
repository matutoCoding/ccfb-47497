/** 全系统共享的类型定义 */

export type SealMode = 'zhu' | 'bai' | 'mixed';
// zhu = 朱文（红字，保留笔画为凸起）
// bai = 白文（红底，刻去笔画）
// mixed = 朱白相间（逐字指定）

export type CharMode = 'zhu' | 'bai';

export type KnifeTechnique = 'chong' | 'qie';
// chong = 冲刀：直线推进，长向撕裂、崩口大而疏
// qie  = 切刀：短程切落，锯齿边缘、崩口小而密

export interface SealDesign {
  id: string;
  name: string;
  text: string;                 // 印面文字（阅读顺序）
  mode: SealMode;
  charModes: CharMode[];        // mixed 模式下逐字朱/白
  gridCols: number;             // 布局列数
  gridRows: number;
  border: boolean;              // 是否带边栏
  borderWidthRatio: number;     // 边栏相对印面宽度比例
  fontFamily: string;
  gridN: number;                // 掩码/高度场分辨率（边长像素）
  /** 导入字稿时保存的原始文件名（内置设计为空） */
  sourceImage?: string;
  note?: string;
}

export interface StoneSpec {
  id: string;
  name: string;
  hardness: number;             // 摩氏 1-5，影响崩口与粗糙度
  texture: number;              // 纹理强度 0-1
  grainScale: number;           // 纹理颗粒尺度（网格单位）
  baseColor: [number, number, number]; // 石料本色 0-1
  note: string;
}

export interface KnifeSpec {
  technique: KnifeTechnique;
  chipStrength: number;         // 崩口强度 0-1
  chipDensity: number;          // 崩口密度 0-1
  wallWidth: number;            // 刀壁斜坡宽度（网格单位）
  seed: number;
}

export interface CarveResult {
  designId: string;
  stoneId: string;
  knife: KnifeSpec;
  gridN: number;
  /** 高度场，长度 gridN*gridN，1=凸起印面 0=槽底，行优先 y*N+x */
  height: Float32Array;
  /** 刻制前的二值掩码（true=该位置是凸起区域），与高度场同分辨率 */
  raisedMask: Uint8Array;
  createdAt: number;
  /** 刻制参数快照，保证订单可追溯 */
  paramsSnapshot: Record<string, unknown>;
}

export interface ImpressionConfig {
  /** 按压力 0-1：抬高接触阈值，压力越大接触面积越大 */
  pressure: number;
  /** 印泥量 0-1：决定着色浓度上限 */
  inkAmount: number;
  /** 飞白/干度 0-1：随机缺墨，模拟干笔干泥 */
  dryness: number;
  /** 宣纸纹理强度 0-1 */
  paperTexture: number;
  seed: number;
}

export interface ImpressionResult {
  /** RGBA 图像，边长 outN */
  rgba: Uint8ClampedArray;
  outN: number;
  /** 接触覆盖率（接触像素/总面积），用于浓淡量化 */
  coverage: number;
  /** 平均着墨深度 0-1 */
  meanInk: number;
}

export interface LineWidthReport {
  /** 实测最小线宽（毫米） */
  minWidthMm: number;
  /** 平均线宽（毫米） */
  avgWidthMm: number;
  /** 检测的是凸起笔画还是凹槽 */
  kind: 'raised' | 'groove';
  /** 最小线宽出现的网格坐标 */
  minAt: { x: number; y: number };
  /** 骨架像素数（无有效笔画时为 0） */
  skeletonPixels: number;
}

export interface OrderRecord {
  id?: number;
  orderNo: string;
  customer: string;
  designId: string;
  designName: string;
  stoneId: string;
  stoneName: string;
  knifeSnapshot: KnifeSpec;
  impression: ImpressionConfig;
  /** 钤印缩略图 dataURL */
  thumbnail: string;
  /** 印面三维缩略图 dataURL */
  surfaceThumb: string;
  sealSizeMm: number;
  minLineWidthMm: number;
  note: string;
  createdAt: number;
}
