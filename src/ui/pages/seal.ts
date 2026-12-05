/** 钤印预览页：同一高度场 → 压力/印泥/飞白参数 → 宣纸钤印，附 4 方压力对比 */
import type { HeightField, ImprintParams, ImprintResult } from '../../core/types';
import { computeContact, composeCompare, imprint, pixelsToDataURL, type CompareTile } from '../../core/imprint';
import { grooveOpeningMM } from '../../core/widthCheck';
import {
  currentDraft, currentHeightField, currentStone, getState,
} from '../../state/store';
import { h, clear, toast, downloadDataURL, pixelsCanvas } from '../dom';
import { heightFaceCanvas, drawIssueMarks } from '../visuals';
import { navigate } from '../router';

const COMPARE_PRESSURES = [0.25, 0.45, 0.65, 0.9];

export async function renderSealPage(root: HTMLElement): Promise<void> {
  const state = getState();
  const hf = currentHeightField()!;
  const draft = currentDraft();
  const stone = currentStone();

  const head = h('div', { className: 'page-head' },
    h('h2', {}, '钤印预览'),
    h('p', {}, '纸模按压力下陷接触高度场：压力越大接触越深，白文槽越容易糊；飞白模拟印泥干涩的纤维脱墨'),
  );

  if (!hf || !draft) {
    clear(root);
    root.append(head, h('div', { className: 'panel' },
      h('p', {}, '还没有高度场，请先在刻制页生成。'),
      h('button', { className: 'primary', onclick: () => navigate('carve') }, '去刻制')));
    return;
  }

  const params: ImprintParams = {
    pressure: 0.55,
    inkLoad: 0.85,
    dryness: 0.25,
    seed: (hf.params.seed ^ 0x7777aaaa) >>> 0,
  };

  const opening = grooveOpeningMM(hf);

  // ---- 控件 ----
  const pressureVal = h('span', { className: 'val' });
  const inkVal = h('span', { className: 'val' });
  const dryVal = h('span', { className: 'val' });
  const pressure = slider('按压力', 0.1, 0.98, 0.01, params.pressure, pressureVal);
  const ink = slider('印泥浓淡', 0.3, 1, 0.01, params.inkLoad, inkVal);
  const dry = slider('飞白干涩', 0, 0.95, 0.01, params.dryness, dryVal);
  const seedIn = h('input', { type: 'number', value: String(params.seed) }) as HTMLInputElement;

  // ---- 展示区 ----
  const faceFrame = h('div', { className: 'canvas-frame paper' });
  const sealFrame = h('div', { className: 'canvas-frame paper' });
  const contactFrame = h('div', { className: 'canvas-frame paper' });
  const issueHost = h('div', { className: 'issue-list' });
  const statHost = h('div', { className: 'meta', style: 'margin-top:8px;line-height:1.9' });
  const compareHost = h('div', { className: 'compare-grid' });

  function render(): void {
    params.pressure = pressure.valueAsNumber;
    params.inkLoad = ink.valueAsNumber;
    params.dryness = dry.valueAsNumber;
    params.seed = seedIn.valueAsNumber >>> 0;
    const result = imprint(hf, params, state.minWidthMM);

    // 印面正射（与钤印同高度场）
    faceFrame.replaceChildren(heightFaceCanvas(hf, 250));
    // 钤印
    const sealCanvas = pixelsCanvas(result.pixels, hf.resolution, 250);
    const sctx = sealCanvas.getContext('2d')!;
    drawIssueMarks(sctx, hf.resolution, result.issues.slice(0, 24));
    sealFrame.replaceChildren(sealCanvas);
    // 接触区示意（灰底，接触=朱）
    contactFrame.replaceChildren(contactCanvas(hf, params.pressure, 250));

    // 问题清单
    issueHost.replaceChildren();
    const closure = result.issues.filter((x) => x.widthMM === 0);
    const thin = result.issues.filter((x) => x.widthMM > 0);
    if (result.issues.length === 0) {
      issueHost.append(h('div', { className: 'issue ok-item' },
        `钤印特征均宽于 ${state.minWidthMM} mm，白文槽留白正常，无糊合。`));
    } else {
      for (const iss of closure.slice(0, 6)) issueHost.append(h('div', { className: 'issue danger' }, h('b', {}, '糊合：'), iss.message));
      for (const iss of thin.slice(0, 10)) issueHost.append(h('div', { className: 'issue' }, h('b', {}, '细线：'), iss.message));
    }

    statHost.replaceChildren();
    const { contact } = computeContact(hf, params.pressure);
    const contactRatio = contact.reduce((a, b) => a + b, 0) / contact.length;
    statHost.append(
      h('div', {}, `印面尺寸：${hf.sizeMM} mm · 分辨率 ${hf.resolution}²`),
      h('div', {}, `接触面积：${(contactRatio * 100).toFixed(1)}% · 印泥覆盖率：${(result.coverage * 100).toFixed(1)}%`),
      h('div', {}, `白文槽最小开口：${opening.toFixed(2)} mm（阈值 ${state.minWidthMM} mm）`),
      h('div', { className: 'muted' }, '印面正射与钤印像素一一对应：同一 (x,y) 的高度决定该处是否着墨'),
    );
  }

  for (const s of [pressure, ink, dry]) s.addEventListener('input', render);
  seedIn.addEventListener('change', render);

  // ---- 4 方压力对比 ----
  function renderCompare(): CompareTile[] {
    compareHost.replaceChildren();
    const tiles: CompareTile[] = COMPARE_PRESSURES.map((p) => {
      const r = imprint(hf, { ...params, pressure: p, seed: params.seed }, state.minWidthMM);
      const wrap = h('div', { className: 'tile' },
        h('p', {}, h('span', {}, `压力 ${p.toFixed(2)}`), h('span', {}, r.issues.some((x) => x.widthMM === 0) ? '⚠ 糊合' : '')),
        pixelsCanvas(r.pixels, hf.resolution, 180),
      );
      compareHost.append(wrap);
      return { pressure: p, label: `压力 ${p.toFixed(2)}`, pixels: r.pixels };
    });
    return tiles;
  }

  let lastTiles: CompareTile[] = [];
  const compareBtn = h('button', {
    onclick: () => { lastTiles = renderCompare(); toast('已按四档压力重新钤印'); },
  }, '重新生成四方对比');

  const exportBtn = h('button', {
    className: 'primary',
    onclick: () => {
      const r = imprint(hf, params, state.minWidthMM);
      const url = pixelsToDataURL(r.pixels, hf.resolution, 3);
      downloadDataURL(url, `${draft.name}-钤印-p${params.pressure}.png`);
      toast('钤印 PNG 已导出');
    },
  }, '导出当前钤印 PNG');

  const exportCompareBtn = h('button', {
    onclick: () => {
      const tiles = lastTiles.length ? lastTiles : renderCompare();
      const url = composeCompare(tiles, hf.resolution, 2);
      downloadDataURL(url, `${draft.name}-四方压力对比.png`);
      toast('对比图已导出');
    },
  }, '导出四方对比图');

  const toOrderBtn = h('button', {
    onclick: () => {
      const r = imprint(hf, params, state.minWidthMM);
      sessionStorage.setItem('pending-imprint', JSON.stringify({
        params,
        dataUrl: pixelsToDataURL(r.pixels, hf.resolution, 3),
        compareUrl: composeCompare(lastTiles.length ? lastTiles : renderCompare(), hf.resolution, 2),
      }));
      navigate('orders');
    },
  }, '送订单存档 →');

  const controls = h('div', { className: 'panel' },
    h('h3', {}, '钤印参数'),
    h('div', { className: 'slider-row' }, h('span', {}, '按压力'), pressure, pressureVal),
    h('div', { className: 'slider-row' }, h('span', {}, '印泥浓淡'), ink, inkVal),
    h('div', { className: 'slider-row' }, h('span', {}, '飞白干涩'), dry, dryVal),
    h('label', { className: 'field', style: 'max-width:200px' }, '随机种子', seedIn),
    h('p', { className: 'muted' }, `石料：${stone?.name ?? '—'}；修改任一项立即重钤，种子固定时结果可复现`),
    h('div', { className: 'btn-row' }, exportBtn, exportCompareBtn, toOrderBtn),
  );

  const comparePanel = h('div', { className: 'panel' },
    h('h3', {}, '四方压力对比（同印面 · 同印泥）'),
    compareHost,
    h('div', { className: 'btn-row', style: 'margin-top:10px' }, compareBtn),
  );

  clear(root);
  root.append(
    head,
    controls,
    h('div', { className: 'split-3' },
      h('div', { className: 'panel' }, h('h3', {}, '印面正射（高度场）'), faceFrame),
      h('div', { className: 'panel' }, h('h3', {}, '钤印结果（宣纸）'), sealFrame),
      h('div', { className: 'panel' }, h('h3', {}, '纸模接触区'), contactFrame),
    ),
    h('div', { className: 'panel' }, h('h3', {}, '宽度与糊合预警'), issueHost, statHost),
    comparePanel,
  );

  render();
  lastTiles = renderCompare();
}

function slider(label: string, min: number, max: number, step: number, value: number, valEl: HTMLElement): HTMLInputElement {
  const s = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) }) as HTMLInputElement;
  const update = () => { valEl.textContent = Number(s.value).toFixed(2); };
  s.addEventListener('input', update);
  update();
  void label;
  return s;
}

/** 接触区可视化：未接触=纸色，接触=朱色，深浅表示接触强度 */
function contactCanvas(hf: HeightField, pressure: number, display: number): HTMLCanvasElement {
  const N = hf.resolution;
  const { contact, strength } = computeContact(hf, pressure);
  const px = new Uint8ClampedArray(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const o = i * 4;
    if (!contact[i]) {
      px[o] = 244; px[o + 1] = 238; px[o + 2] = 224; px[o + 3] = 255;
    } else {
      const t = strength[i];
      px[o] = 178 * t + 244 * (1 - t);
      px[o + 1] = 34 * t + 238 * (1 - t);
      px[o + 2] = 31 * t + 224 * (1 - t);
      px[o + 3] = 255;
    }
  }
  return pixelsCanvas(px, N, display);
}
