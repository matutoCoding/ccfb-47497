/**
 * 中央状态仓库：内存缓存 + IndexedDB 同步，极简订阅模式。
 * 工作流选择（当前印稿/石料/刀法/高度场）贯穿六个页面。
 */
import type { DraftDesign, HeightField, KnifeProfile, Order, Stone } from '../core/types';
import { db, uid } from '../core/db';
import { BUILTIN_KNIVES, BUILTIN_STONES } from '../core/builtinData';
import { buildTestDrafts } from '../core/testDrafts';

export interface AppState {
  drafts: DraftDesign[];
  stones: Stone[];
  knives: KnifeProfile[];
  heightFields: HeightField[];
  orders: Order[];
  selectedDraftId: string | null;
  selectedStoneId: string | null;
  selectedKnifeId: string | null;
  selectedHeightFieldDraftId: string | null;
  /** 全局最小特征宽度阈值 mm（细线提示） */
  minWidthMM: number;
  seeded: boolean;
}

const state: AppState = {
  drafts: [],
  stones: [],
  knives: [],
  heightFields: [],
  orders: [],
  selectedDraftId: null,
  selectedStoneId: null,
  selectedKnifeId: null,
  selectedHeightFieldDraftId: null,
  minWidthMM: 0.6,
  seeded: false,
};

const listeners = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(): void {
  for (const fn of listeners) fn();
}

export async function initStore(forceReseed = false): Promise<void> {
  const existing = await db.drafts.all();
  if (existing.length === 0 || forceReseed) {
    if (forceReseed) {
      for (const d of existing) await db.drafts.remove(d.id);
    }
    const now = Date.now();
    await Promise.all(buildTestDrafts(now).map((d) => db.drafts.save(d)));
  }
  const stones = await db.stones.all();
  if (stones.length === 0) await Promise.all(BUILTIN_STONES.map((s) => db.stones.save(s)));
  const knives = await db.knives.all();
  if (knives.length === 0) await Promise.all(BUILTIN_KNIVES.map((k) => db.knives.save(k)));

  state.drafts = await db.drafts.all();
  state.stones = await db.stones.all();
  state.knives = await db.knives.all();
  state.heightFields = await db.heightFields.all();
  state.orders = await db.orders.all();
  state.selectedDraftId ??= state.drafts[0]?.id ?? null;
  state.selectedStoneId ??= state.stones[0]?.id ?? null;
  state.selectedKnifeId ??= state.knives[0]?.id ?? null;
  state.seeded = true;
  emit();
}

// ---- 印稿 ----
export async function saveDraft(d: DraftDesign): Promise<void> {
  d.updatedAt = Date.now();
  await db.drafts.save(d);
  state.drafts = await db.drafts.all();
  state.selectedDraftId = d.id;
  emit();
}

export async function deleteDraft(id: string): Promise<void> {
  await db.drafts.remove(id);
  await db.heightFields.remove(id).catch(() => undefined);
  state.drafts = await db.drafts.all();
  state.heightFields = state.heightFields.filter((h) => h.params.draftId !== id);
  if (state.selectedDraftId === id) state.selectedDraftId = state.drafts[0]?.id ?? null;
  emit();
}

export function newDraft(partial?: Partial<DraftDesign>): DraftDesign {
  const now = Date.now();
  return {
    id: uid('draft'),
    name: partial?.name ?? '新印稿',
    mode: partial?.mode ?? 'zhu',
    cols: partial?.cols ?? 2,
    rows: partial?.rows ?? 1,
    glyphs: partial?.glyphs ?? [],
    sizeMM: partial?.sizeMM ?? 30,
    strokeWidthMM: partial?.strokeWidthMM ?? 0.8,
    border: partial?.border ?? true,
    borderWidthMM: partial?.borderWidthMM ?? 0.8,
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

// ---- 石料 / 刀法 ----
export async function saveStone(s: Stone): Promise<void> {
  await db.stones.save(s);
  state.stones = await db.stones.all();
  emit();
}
export async function deleteStone(id: string): Promise<void> {
  await db.stones.remove(id);
  state.stones = await db.stones.all();
  if (state.selectedStoneId === id) state.selectedStoneId = state.stones[0]?.id ?? null;
  emit();
}
export async function saveKnife(k: KnifeProfile): Promise<void> {
  await db.knives.save(k);
  state.knives = await db.knives.all();
  emit();
}
export async function deleteKnife(id: string): Promise<void> {
  await db.knives.remove(id);
  state.knives = await db.knives.all();
  if (state.selectedKnifeId === id) state.selectedKnifeId = state.knives[0]?.id ?? null;
  emit();
}

// ---- 高度场 ----
export async function saveHeightField(hf: HeightField): Promise<void> {
  await db.heightFields.save(hf);
  state.heightFields = await db.heightFields.all();
  state.selectedHeightFieldDraftId = hf.params.draftId;
  emit();
}
export function getCachedHeightField(draftId: string): HeightField | undefined {
  return state.heightFields.find((h) => h.params.draftId === draftId);
}

// ---- 订单 ----
export async function saveOrder(o: Order): Promise<void> {
  o.updatedAt = Date.now();
  await db.orders.save(o);
  state.orders = await db.orders.all();
  emit();
}
export async function deleteOrder(id: string): Promise<void> {
  await db.orders.remove(id);
  state.orders = await db.orders.all();
  emit();
}

// ---- 选择与设置 ----
export function selectDraft(id: string): void { state.selectedDraftId = id; emit(); }
export function selectStone(id: string): void { state.selectedStoneId = id; emit(); }
export function selectKnife(id: string): void { state.selectedKnifeId = id; emit(); }
export function setMinWidthMM(v: number): void { state.minWidthMM = Math.max(0.1, v); emit(); }

export function currentDraft(): DraftDesign | undefined {
  return state.drafts.find((d) => d.id === state.selectedDraftId);
}
export function currentStone(): Stone | undefined {
  return state.stones.find((s) => s.id === state.selectedStoneId);
}
export function currentKnife(): KnifeProfile | undefined {
  return state.knives.find((k) => k.id === state.selectedKnifeId);
}
export function currentHeightField(): HeightField | undefined {
  if (!state.selectedHeightFieldDraftId) return undefined;
  return state.heightFields.find((h) => h.params.draftId === state.selectedHeightFieldDraftId);
}
