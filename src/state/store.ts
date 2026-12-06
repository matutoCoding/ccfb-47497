import type {
  CarveResult,
  ImpressionConfig,
  KnifeSpec,
  OrderRecord,
  SealDesign,
} from '../core/types.ts';
import { SEAL_DESIGNS, STONE_CATALOG } from '../core/seed.ts';

/** 全局可观察状态 + localStorage 持久化（高度场不入库，重新刻制即可复现） */

export interface AppState {
  designId: string;
  stoneId: string;
  /** 石料参数微调（未调整时与目录值一致） */
  stoneTune: { hardness: number; texture: number; grainScale: number } | null;
  knife: KnifeSpec;
  sealSizeMm: number;
  /** 细线提示阈值（毫米） */
  minLineThresholdMm: number;
  impression: ImpressionConfig;
  customDesigns: SealDesign[];
  importedMasks: Record<string, Uint8Array>;
  carve: CarveResult | null;
  orders: OrderRecord[];
}

const STORAGE_KEY = 'seal-studio-state-v1';

export const DEFAULT_KNIFE: KnifeSpec = {
  technique: 'chong',
  chipStrength: 0.45,
  chipDensity: 0.4,
  wallWidth: 3,
  seed: 20260001,
};

export const DEFAULT_IMPRESSION: ImpressionConfig = {
  pressure: 0.55,
  inkAmount: 0.8,
  dryness: 0.25,
  paperTexture: 0.5,
  seed: 77001,
};

function defaultState(): AppState {
  return {
    designId: SEAL_DESIGNS[0].id,
    stoneId: STONE_CATALOG[0].id,
    stoneTune: null,
    knife: { ...DEFAULT_KNIFE },
    sealSizeMm: 30,
    minLineThresholdMm: 1.0,
    impression: { ...DEFAULT_IMPRESSION },
    customDesigns: [],
    importedMasks: {},
    carve: null,
    orders: [],
  };
}

function hasStorage(): boolean {
  return typeof localStorage !== 'undefined';
}

function loadPersisted(): AppState {
  const s = defaultState();
  try {
    if (!hasStorage()) return s;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return s;
    const p = JSON.parse(raw);
    return {
      ...s,
      ...p,
      knife: { ...DEFAULT_KNIFE, ...(p.knife ?? {}) },
      impression: { ...DEFAULT_IMPRESSION, ...(p.impression ?? {}) },
      carve: null, // 高度场不持久化
      importedMasks: {},
      orders: [],
    };
  } catch {
    return s;
  }
}

class Store {
  state: AppState = loadPersisted();
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** 局部更新并通知 */
  update(patch: Partial<AppState>): void {
    Object.assign(this.state, patch);
    this.persist();
    this.emit();
  }

  setKnife(patch: Partial<KnifeSpec>): void {
    this.state.knife = { ...this.state.knife, ...patch };
    this.persist();
    this.emit();
  }

  setImpression(patch: Partial<ImpressionConfig>): void {
    this.state.impression = { ...this.state.impression, ...patch };
    this.persist();
    this.emit();
  }

  setCarve(carve: CarveResult | null): void {
    this.state.carve = carve;
    // 高度场不入库，只通知不持久化
    this.emit();
  }

  addCustomDesign(design: SealDesign, mask?: Uint8Array): void {
    this.state.customDesigns = [...this.state.customDesigns, design];
    if (mask) this.state.importedMasks[design.id] = mask;
    this.state.designId = design.id;
    this.persist();
    this.emit();
  }

  setOrders(orders: OrderRecord[]): void {
    this.state.orders = orders;
    this.emit();
  }

  /** 切换石料时重置微调 */
  selectStone(stoneId: string): void {
    this.state.stoneId = stoneId;
    this.state.stoneTune = null;
    this.state.carve = null;
    this.persist();
    this.emit();
  }

  setStoneTune(patch: Partial<{ hardness: number; texture: number; grainScale: number }>): void {
    const base = STONE_CATALOG.find((s) => s.id === this.state.stoneId) ?? STONE_CATALOG[0];
    const cur = this.state.stoneTune ?? {
      hardness: base.hardness,
      texture: base.texture,
      grainScale: base.grainScale,
    };
    this.state.stoneTune = { ...cur, ...patch };
    this.state.carve = null;
    this.persist();
    this.emit();
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private persist(): void {
    if (!hasStorage()) return;
    try {
      const { carve: _c, importedMasks: _m, orders: _o, ...rest } = this.state;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
    } catch {
      // 存储不可用时静默降级
    }
  }
}

export const store = new Store();

/** 内置 + 自定义的全部印稿 */
export function allDesigns(): SealDesign[] {
  return [...SEAL_DESIGNS, ...store.state.customDesigns];
}

export function findDesign(id: string): SealDesign | undefined {
  return allDesigns().find((d) => d.id === id);
}

/** 当前生效石料（叠加微调） */
export function effectiveStone() {
  const base = STONE_CATALOG.find((s) => s.id === store.state.stoneId) ?? STONE_CATALOG[0];
  const tune = store.state.stoneTune;
  return tune ? { ...base, ...tune } : base;
}
