import { simulateImpression, impressionToCanvas, INK_WET, PAPER_COLOR } from '../../core/impression.ts';
import { INK_PRESETS } from '../../core/seed.ts';
import { findDesign, store } from '../../state/store.ts';
import { h, slider, select, toast, downloadDataUrl, canvasToDataUrl } from '../dom.ts';
import type { ImpressionConfig, ImpressionResult } from '../../core/types.ts';
import type { PageModule } from '../router.ts';

const COMPARE_PRESSURES = [0.15, 0.4, 0.65, 0.9];

export function createPage(): PageModule {
  const root = h('div');
  let unsub = () => {};
  let lastResult: ImpressionResult | null = null;
  let compareResults: { pressure: number; result: ImpressionResult }[] = [];

  function heightFieldCanvas(size = 220): HTMLCanvasElement {
    const carve = store.state.carve!;
    const N = carve.gridN;
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(N, N);
    for (let i = 0; i < N * N; i++) {
      const v = carve.height[i];
      // 槽底深棕 → 凸起米黄，直观看深浅
      img.data[i * 4] = 40 + v * 200;
      img.data[i * 4 + 1] = 30 + v * 175;
      img.data[i * 4 + 2] = 22 + v * 130;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const out = document.createElement('canvas');
    out.width = size;
    out.height = size;
    const octx = out.getContext('2d')!;
    octx.imageSmoothingEnabled = false;
    octx.drawImage(c, 0, 0, size, size);
    return out;
  }

  function rerender(): void {
    root.innerHTML = '';
    const state = store.state;
    const carve = state.carve;
    const design = findDesign(state.designId);

    const head = h('div', { class: 'page-head' },
      h('h2', {}, '钤印预览'),
      h('span', { class: 'sub' }, '接触判定逐格读取同一块高度场——印面凸起处才可能着红，几何一一对应'),
    );

    if (!carve) {
      root.append(head, h('div', { class: 'card' },
        h('div', { class: 'alert alert-warn' }, '还没有高度场，请先到「刻制」页完成刻制。'),
        h('a', { href: '#/carve' }, h('button', { class: 'gold' }, '前往刻制 →'))));
      return;
    }

    const cfg = state.impression;
    lastResult = simulateImpression(carve.height, carve.gridN, cfg);
    compareResults = COMPARE_PRESSURES.map((p) => {
      const subCfg: ImpressionConfig = { ...cfg, pressure: p, seed: cfg.seed + Math.round(p * 1000) };
      return { pressure: p, result: simulateImpression(carve.height, carve.gridN, subCfg) };
    });

    const mainCanvas = impressionToCanvas(lastResult);
    mainCanvas.style.height = '380px';

    // —— 高度场小图 + 联动十字 ——
    const hfCanvas = heightFieldCanvas(240);
    const cross = h('div', { class: 'cross', hidden: true });
    const hfWrap = h('div', { class: 'minimap-wrap canvas-frame', style: 'max-width:240px' }, hfCanvas, cross);

    function bindCorrespondence(target: HTMLCanvasElement, hf: NonNullable<typeof carve>): void {
      target.addEventListener('pointermove', (e) => {
        const rect = target.getBoundingClientRect();
        const fx = (e.clientX - rect.left) / rect.width;
        const fy = (e.clientY - rect.top) / rect.height;
        const N = hf.gridN;
        const gx = Math.min(N - 1, Math.max(0, Math.floor(fx * N)));
        const gy = Math.min(N - 1, Math.max(0, Math.floor(fy * N)));
        const hv = hf.height[gy * N + gx];
        const threshold = 0.92 - cfg.pressure * 0.55;
        cross.hidden = false;
        cross.style.left = `${fx * 100}%`;
        cross.style.top = `${fy * 100}%`;
        const contact = hv >= threshold;
        (document.getElementById('corr-readout') as HTMLElement).textContent =
          `坐标 (${gx}, ${gy})｜高度 ${hv.toFixed(3)}｜接触阈值 ${threshold.toFixed(3)}｜` +
          (contact ? '凸起接触 → 应着红' : '槽底悬空 → 不着墨');
      });
      target.addEventListener('pointerleave', () => { cross.hidden = true; });
    }
    requestAnimationFrame(() => bindCorrespondence(mainCanvas, carve));

    const inkSel = select('custom', [
      { value: 'custom', label: '自定义参数' },
      ...INK_PRESETS.map((p) => ({ value: p.id, label: p.name })),
    ], (v) => {
      const preset = INK_PRESETS.find((p) => p.id === v);
      if (preset) store.setImpression({ inkAmount: preset.inkAmount, dryness: preset.dryness });
    });

    const controls = h('div', { class: 'card' },
      h('h3', {}, '钤印参数'),
      h('div', { class: 'row', style: 'margin-bottom:8px' }, h('span', { class: 'muted' }, '印泥预设：'), inkSel),
      slider('按压力', {
        min: 0, max: 1, step: 0.05, value: cfg.pressure,
        format: (v) => `${(v * 100) | 0}%`,
        oninput: (v) => store.setImpression({ pressure: v }),
      }),
      slider('印泥量（浓淡）', {
        min: 0.1, max: 1, step: 0.05, value: cfg.inkAmount,
        format: (v) => `${(v * 100) | 0}%`,
        oninput: (v) => store.setImpression({ inkAmount: v }),
      }),
      slider('飞白干度', {
        min: 0, max: 1, step: 0.05, value: cfg.dryness,
        format: (v) => `${(v * 100) | 0}%`,
        oninput: (v) => store.setImpression({ dryness: v }),
      }),
      slider('宣纸纹理', {
        min: 0, max: 1, step: 0.05, value: cfg.paperTexture,
        format: (v) => `${(v * 100) | 0}%`,
        oninput: (v) => store.setImpression({ paperTexture: v }),
      }),
      slider('随机种子', {
        min: 1, max: 999999, step: 1, value: cfg.seed,
        format: (v) => String(v),
        oninput: (v) => store.setImpression({ seed: v }),
      }),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', {
          class: 'ghost',
          onclick: () => store.setImpression({ seed: Math.floor(Math.random() * 999999) + 1 }),
        }, '换一炉泥（随机种子）'),
        h('button', {
          onclick: () => {
            downloadDataUrl(canvasToDataUrl(mainCanvas), `${design?.name ?? 'seal'}-钤印.png`);
            toast('钤印图已导出 PNG', 'ok');
          },
        }, '导出当前钤印 PNG'),
      ),
    );

    const resultCard = h('div', { class: 'card' },
      h('h3', {}, `当前钤印（${design?.name ?? ''}）`),
      h('div', { class: 'grid-2' },
        h('div', { class: 'canvas-frame' }, mainCanvas,
          h('span', { class: 'hint' }, '鼠标移动查看与高度场的逐格对应')),
        h('div', {},
          h('div', { class: 'muted small', style: 'margin-bottom:4px' }, '同源高度场（亮=凸起 暗=槽底）'),
          hfWrap,
          h('div', { id: 'corr-readout', class: 'small', style: 'margin-top:8px;color:var(--gold)' },
            '移动鼠标查看逐格对应关系'),
          h('div', { class: 'kv', style: 'margin-top:10px' },
            h('span', { class: 'k' }, '接触覆盖率'), h('span', {}, `${(lastResult.coverage * 100).toFixed(1)}%`),
            h('span', { class: 'k' }, '平均着墨'), h('span', {}, `${(lastResult.meanInk * 100).toFixed(1)}%`),
            h('span', { class: 'k' }, '朱砂色'), h('span', {}, `rgb(${INK_WET.join(',')}) / 宣纸 rgb(${PAPER_COLOR.join(',')})`),
          ),
        ),
      ),
    );

    const compareCells = compareResults.map(({ pressure, result }) => {
      const c = impressionToCanvas(result);
      const label = h('div', { class: 'ic-cap' },
        h('span', {}, `按压力 ${(pressure * 100) | 0}%`),
        h('span', {}, `覆盖 ${(result.coverage * 100).toFixed(1)}%`),
      );
      const cell = h('div', { class: 'impression-cell' }, c, label);
      c.addEventListener('click', () => {
        store.setImpression({ pressure });
        toast(`已把主预览按压力切换为 ${(pressure * 100) | 0}%`, 'info');
      });
      c.title = '点击把该按压力应用到主预览';
      return cell;
    });

    const compareCard = h('div', { class: 'card' },
      h('h3', {}, '同一印面 · 四种按压力对比（点击任一方应用到主预览）'),
      h('div', { class: 'impression-grid' }, ...compareCells),
      h('div', { class: 'muted small', style: 'margin-top:8px' },
        '轻按仅峰顶着纸、飞白多；重按时刀壁斜坡也被压上，线条变粗、白文间隙变窄——四方图与三维印面共用同一高度场。'),
    );

    root.append(head, h('div', { class: 'grid-2' }, controls, resultCard), compareCard);
  }

  unsub = store.subscribe(rerender);
  rerender();
  return { render: () => root, dispose: unsub };
}
