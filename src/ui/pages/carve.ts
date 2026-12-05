/** 刻制页：选印稿/石料/刀法 → 生成高度场 → WebGL2 三维深浅 + 刻后宽度复检 */
import type { CarveParams, HeightField, WidthIssue } from '../../core/types';
import { rasterizeDraft } from '../../core/draftRasterizer';
import { carveHeightField } from '../../core/heightField';
import { checkCarvedWidth } from '../../core/widthCheck';
import { hashSeed } from '../../core/rng';
import { SealGLRenderer } from '../../webgl/sealRenderer';
import {
  currentDraft, currentKnife, currentStone, getCachedHeightField,
  getState, saveHeightField, selectDraft, selectKnife, selectStone,
} from '../../state/store';
import { h, clear, toast, modeTag } from '../dom';
import { draftRasterCanvas, heightFaceCanvas } from '../visuals';
import { navigate } from '../router';

const RES = 256;
let renderer: SealGLRenderer | null = null;

export async function renderCarvePage(root: HTMLElement): Promise<void> {
  const state = getState();
  const draft = currentDraft();
  const stone = currentStone();
  const knife = currentKnife();

  const head = h('div', { className: 'page-head' },
    h('h2', {}, '刻制'),
    h('p', {}, '高度场是唯一几何真相：崩口直接刻进高度场，三维印面与后续钤印读取同一份数据'),
  );

  if (!draft || !stone || !knife) {
    clear(root);
    root.append(head, h('div', { className: 'panel' }, '请先在印稿/石料/刀法页完成基础数据。'));
    return;
  }

  const raster = rasterizeDraft(draft, RES);
  const seedInput = h('input', {
    type: 'number', value: String(hashSeed(draft.id)),
  }) as HTMLInputElement;
  const resSel = h('select') as HTMLSelectElement;
  for (const n of [128, 192, 256]) {
    const o = h('option', { value: String(n) }, `${n}×${n}`) as HTMLOptionElement;
    o.selected = n === RES;
    resSel.append(o);
  }

  const draftSel = h('select') as HTMLSelectElement;
  for (const d of state.drafts) {
    const o = h('option', { value: d.id }, d.name) as HTMLOptionElement;
    o.selected = d.id === draft.id;
    draftSel.append(o);
  }
  draftSel.addEventListener('change', () => { selectDraft(draftSel.value); renderCarvePage(root); });

  const stoneSel = h('select') as HTMLSelectElement;
  for (const s of state.stones) {
    const o = h('option', { value: s.id }, s.name) as HTMLOptionElement;
    o.selected = s.id === stone.id;
    stoneSel.append(o);
  }
  stoneSel.addEventListener('change', () => { selectStone(stoneSel.value); renderCarvePage(root); });

  const knifeSel = h('select') as HTMLSelectElement;
  for (const k of state.knives) {
    const o = h('option', { value: k.id }, k.name) as HTMLOptionElement;
    o.selected = k.id === knife.id;
    knifeSel.append(o);
  }
  knifeSel.addEventListener('change', () => { selectKnife(knifeSel.value); renderCarvePage(root); });

  const settings = h('div', { className: 'panel' },
    h('h3', {}, '刻制参数'),
    h('div', { className: 'form-grid' },
      h('label', { className: 'field' }, '印稿', draftSel),
      h('label', { className: 'field' }, '石料', stoneSel),
      h('label', { className: 'field' }, '刀法', knifeSel),
      h('label', { className: 'field' }, '随机种子', seedInput),
      h('label', { className: 'field' }, '栅格分辨率', resSel),
    ),
    h('dl', { className: 'kv', style: 'margin-top:12px' },
      h('dt', {}, '印面'), h('dd', {}, `${draft.name} `, modeTag(draft.mode), ` ${draft.sizeMM} mm 方`),
      h('dt', {}, '石料'), h('dd', {}, `${stone.name} · 硬度 ${stone.hardness} · 脆性 ${stone.brittleness}`),
      h('dt', {}, '刀法'), h('dd', {}, `${knife.name} · 刃角 ${knife.edgeAngleDeg}° · 进刀 ${knife.biteDepthMM} mm`),
      h('dt', {}, '崩口'), h('dd', {}, `实际强度 ≈ ${(knife.chipStrength * (0.4 + stone.brittleness)).toFixed(2)}（刀法 × 石料脆性）`),
    ),
    h('div', { className: 'btn-row', style: 'margin-top:12px' },
      h('button', {
        className: 'primary',
        id: 'btn-carve',
        onclick: async () => {
          const params: CarveParams = {
            draftId: draft.id,
            stoneId: stone.id,
            knifeId: knife.id,
            seed: seedInput.valueAsNumber >>> 0,
            resolution: parseInt(resSel.value, 10),
            carvedAt: Date.now(),
          };
          await runCarve(root, params);
        },
      }, '▶ 开始刻制（生成高度场）'),
      h('button', {
        onclick: () => {
          seedInput.value = String((Math.random() * 0xffffffff) >>> 0);
          toast('已换种子，崩口分布将重新生成');
        },
      }, '换一枚种子'),
      h('button', { onclick: () => navigate('seal') }, '前往钤印 →'),
    ),
  );

  const draftPanel = h('div', { className: 'panel' },
    h('h3', {}, '印稿设计（二维）'),
    h('div', { className: 'canvas-frame paper' }, draftRasterCanvas(raster, 260)),
  );

  const glPanel = h('div', { className: 'panel' },
    h('h3', {}, '印面三维（拖拽旋转 · 滚轮缩放）'),
    h('div', { className: 'canvas-frame', style: 'min-height:380px;padding:0;overflow:hidden' },
      h('canvas', { id: 'gl-canvas', style: 'width:100%;height:380px;display:block' })),
    h('div', { className: 'btn-row' },
      h('button', {
        id: 'btn-toggle-kinds',
        onclick: () => {
          if (renderer) {
            renderer.showKinds = !renderer.showKinds;
            toast(renderer.showKinds ? '已切换：朱/白分区着色' : '已切换：石料真实着色');
          }
        },
      }, '切换朱/白分区着色'),
      h('button', { onclick: () => renderer?.presetView('top') }, '正俯视'),
      h('button', { onclick: () => renderer?.presetView('oblique') }, '斜视'),
      h('button', { onclick: () => renderer?.presetView('side') }, '侧视'),
      h('button', {
        onclick: () => { if (renderer) renderer.heightScale = Math.max(2, renderer.heightScale - 2); },
      }, '深度放大－'),
      h('button', {
        onclick: () => { if (renderer) renderer.heightScale = Math.min(20, renderer.heightScale + 2); },
      }, '深度放大＋'),
    ),
  );

  const facePanel = h('div', { className: 'panel' },
    h('h3', {}, '印面正射（高度着色）'),
    h('div', { className: 'canvas-frame paper', id: 'face-frame' },
      h('div', { className: 'muted' }, '刻制后在此显示，与三维/钤印共用同一高度场')),
  );

  const issuePanel = h('div', { className: 'panel' },
    h('h3', {}, '刻后宽度复检'),
    h('div', { className: 'issue-list', id: 'carve-issues' },
      h('div', { className: 'muted' }, '尚未刻制')),
  );

  clear(root);
  root.append(head, settings, h('div', { className: 'split' }, draftPanel, glPanel), h('div', { className: 'split' }, facePanel, issuePanel));

  // 复用已缓存高度场
  const cached = getCachedHeightField(draft.id);
  if (cached && cached.params.stoneId === stone.id && cached.params.knifeId === knife.id) {
    seedInput.value = String(cached.params.seed);
    resSel.value = String(cached.resolution);
    await showResult(root, cached);
  }
}

async function runCarve(root: HTMLElement, params: CarveParams): Promise<void> {
  const state = getState();
  const draft = state.drafts.find((d) => d.id === params.draftId)!;
  const stone = state.stones.find((s) => s.id === params.stoneId)!;
  const knife = state.knives.find((k) => k.id === params.knifeId)!;
  const raster = rasterizeDraft(draft, params.resolution);
  const t0 = performance.now();
  const hf = carveHeightField(raster, stone, knife, params);
  await saveHeightField(hf);
  toast(`刻制完成，用时 ${(performance.now() - t0).toFixed(0)} ms，高度场已入库`);
  await showResult(root, hf);
}

async function showResult(root: HTMLElement, hf: HeightField): Promise<void> {
  const state = getState();
  const stone = state.stones.find((s) => s.id === hf.params.stoneId)!;
  const canvas = root.querySelector('#gl-canvas') as HTMLCanvasElement | null;
  if (canvas) {
    renderer?.dispose();
    renderer = new SealGLRenderer(canvas);
    renderer.setHeightField(hf, stone);
  }

  const report = checkCarvedWidth(hf, state.minWidthMM);
  const faceFrame = root.querySelector('#face-frame') as HTMLElement | null;
  if (faceFrame) {
    faceFrame.replaceChildren(heightFaceCanvas(hf, 260, report.issues.slice(0, 24)));
  }
  const issueHost = root.querySelector('#carve-issues') as HTMLElement | null;
  if (issueHost) {
    issueHost.replaceChildren();
    if (report.issues.length === 0) {
      issueHost.append(h('div', { className: 'issue ok-item' },
        `刻后所有脊线/沟槽均宽于 ${state.minWidthMM} mm，崩口未造成特征断裂。`));
    } else {
      for (const iss of report.issues.slice(0, 15)) issueHost.append(renderIssue(iss));
      if (report.issues.length > 15) issueHost.append(h('div', { className: 'muted' }, `其余 ${report.issues.length - 15} 条略`));
    }
    for (const st of report.stats) {
      issueHost.append(h('div', { className: 'muted', style: 'margin-top:4px' },
        `${st.kind === 'zhu' ? '朱区/脊线' : st.kind === 'bai' ? '白区/沟槽' : st.kind}：最细 ${st.minMM} mm · 中位 ${st.medianMM} mm · 采样 ${st.count} 点`));
    }
  }
}

function renderIssue(iss: WidthIssue): HTMLElement {
  return h('div', { className: `issue ${iss.widthMM === 0 ? 'danger' : ''}` },
    h('b', {}, '刻后预警：'), iss.message);
}
