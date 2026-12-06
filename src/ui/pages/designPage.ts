import { buildRaisedMask, importImageToMask, renderDesignPreview, renderMaskPreview, resolveCharMode } from '../../core/glyph.ts';
import { measureLineWidth } from '../../core/lineWidth.ts';
import type { LineWidthReport, SealDesign } from '../../core/types.ts';
import { allDesigns, store } from '../../state/store.ts';
import { h, select, slider, toast } from '../dom.ts';
import type { PageModule } from '../router.ts';

const maskCache = new Map<string, Uint8Array>();
const reportCache = new Map<string, { raised: LineWidthReport; groove: LineWidthReport }>();

export function getDesignMask(design: SealDesign): Uint8Array {
  const cached = maskCache.get(design.id) ?? store.state.importedMasks[design.id];
  if (cached) return cached;
  const mask = buildRaisedMask(design);
  maskCache.set(design.id, mask);
  return mask;
}

export function getDesignReports(design: SealDesign) {
  const key = `${design.id}@${store.state.sealSizeMm}`;
  const hit = reportCache.get(key);
  if (hit) return hit;
  const mask = getDesignMask(design);
  const N = design.gridN;
  const raised = measureLineWidth(mask, N, store.state.sealSizeMm, 'raised');
  const inv = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) inv[i] = mask[i] ? 0 : 1;
  const groove = measureLineWidth(inv, N, store.state.sealSizeMm, 'groove');
  const reports = { raised, groove };
  reportCache.set(key, reports);
  return reports;
}

const MODE_LABEL: Record<string, string> = { zhu: '朱文', bai: '白文', mixed: '朱白相间' };

export function createPage(): PageModule {
  const root = h('div');
  let unsub = () => {};

  function rerender(): void {
    root.innerHTML = '';
    root.append(renderBody());
  }

  function renderBody(): HTMLElement {
    const state = store.state;
    const designs = allDesigns();
    const selected = designs.find((d) => d.id === state.designId) ?? designs[0];
    const reports = getDesignReports(selected);

    // 当前选中稿需要检查的线宽
    const checks: { report: LineWidthReport; label: string }[] = [];
    if (selected.mode === 'zhu') checks.push({ report: reports.raised, label: '朱文凸起笔画' });
    if (selected.mode === 'bai') checks.push({ report: reports.groove, label: '白文刻槽' });
    if (selected.mode === 'mixed') {
      const hasZhu = selected.charModes.some((m) => m === 'zhu');
      const hasBai = selected.charModes.some((m) => m === 'bai');
      if (hasZhu) checks.push({ report: reports.raised, label: '朱文字凸起笔画' });
      if (hasBai) checks.push({ report: reports.groove, label: '白文字刻槽' });
    }
    const threshold = state.minLineThresholdMm;
    const violations = checks.filter(
      (c) => c.report.skeletonPixels > 0 && c.report.minWidthMm < threshold,
    );

    const head = h('div', { class: 'page-head' },
      h('h2', {}, '印稿设计'),
      h('span', { class: 'sub' }, '内置二十方测试稿 · 字形自动水平镜像反字 · 刻制前先做细线预检'),
    );

    const settingsCard = h('div', { class: 'card' },
      h('h3', {}, '印面规格与细线阈值'),
      h('div', { class: 'grid-2' },
        slider('印面边长(mm)', {
          min: 10, max: 80, step: 1, value: state.sealSizeMm,
          format: (v) => `${v} mm`,
          oninput: (v) => { reportCache.clear(); store.update({ sealSizeMm: v }); },
        }),
        slider('细线提示阈值', {
          min: 0.3, max: 3, step: 0.1, value: threshold,
          format: (v) => `${v.toFixed(1)} mm`,
          oninput: (v) => store.update({ minLineThresholdMm: v }),
        }),
      ),
      violations.length
        ? h('div', { class: 'alert alert-warn' },
            h('strong', {}, '⚠ 细线提示：'),
            h('div', {}, violations.map((v) =>
              `${v.label}最小线宽 ${v.report.minWidthMm.toFixed(2)}mm，小于设定阈值 ${threshold.toFixed(1)}mm`).join('；')),
          )
        : h('div', { class: 'alert alert-ok' },
            `线宽预检通过：当前阈值 ${threshold.toFixed(1)}mm，` +
            `${checks.map((c) => `${c.label}最细 ${c.report.minWidthMm.toFixed(2)}mm`).join('，')}`,
          ),
    );

    const grid = h('div', { class: 'design-grid' });
    for (const design of designs) {
      const preview = renderDesignPreview(design, 180);
      const reps = getDesignReports(design);
      const minW = design.mode === 'bai' ? reps.groove.minWidthMm : reps.raised.minWidthMm;
      const warn = minW > 0 && minW < threshold;
      const card = h('div', {
        class: `design-card ${design.id === selected.id ? 'selected' : ''}`,
        onclick: () => store.update({ designId: design.id, carve: null }),
      },
        preview,
        h('div', { class: 'dc-name' }, design.name),
        h('div', { class: 'dc-meta' },
          h('span', { class: `badge ${design.mode}` }, MODE_LABEL[design.mode]),
          h('span', { style: warn ? 'color:var(--warn)' : '' },
            minW > 0 ? `最细 ${minW.toFixed(2)}mm` : '空稿'),
        ),
      );
      grid.append(card);
    }

    const libraryCard = h('div', { class: 'card' },
      h('h3', {}, '印稿库（点击选中）'),
      grid,
    );

    const detailCard = renderDetail(selected, reports);
    return h('div', {}, head, settingsCard, h('div', { class: 'grid-2' }, libraryCard, detailCard));
  }

  function renderDetail(design: SealDesign, reports: ReturnType<typeof getDesignReports>): HTMLElement {
    const mask = getDesignMask(design);
    const markReport = design.mode === 'bai' ? reports.groove : reports.raised;
    const maskView = renderMaskPreview(mask, design.gridN, 260,
      markReport.skeletonPixels ? markReport.minAt : undefined);

    const charRows = [...design.text].map((ch, k) =>
      h('div', { class: 'kv', style: 'margin-bottom:6px' },
        h('span', { class: 'k' }, `第 ${k + 1} 字「${ch}」`),
        h('span', {}, resolveCharMode(design, k) === 'zhu' ? '朱文（保留凸起）' : '白文（刻除成槽）'),
      ),
    );

    return h('div', { class: 'card' },
      h('h3', {}, `当前印稿：${design.name}`),
      h('div', { class: 'canvas-frame', style: 'max-width:280px' }, maskView,
        h('span', { class: 'hint' }, '蓝圈=最细线位置 · 已镜像反字')),
      h('div', { style: 'margin-top:14px' },
        h('div', { class: 'kv' },
          h('span', { class: 'k' }, '印文'), h('span', {}, design.text),
          h('span', { class: 'k' }, '制式'), h('span', {}, MODE_LABEL[design.mode]),
          h('span', { class: 'k' }, '布局'), h('span', {}, `${design.gridRows} 行 × ${design.gridCols} 列（右起竖排）`),
          h('span', { class: 'k' }, '边栏'), h('span', {}, design.border ? `有（${(design.borderWidthRatio * 100).toFixed(1)}%）` : '无'),
          h('span', { class: 'k' }, '分辨率'), h('span', {}, `${design.gridN} × ${design.gridN}`),
          h('span', { class: 'k' }, '凸起最细'), h('span', {}, `${reports.raised.minWidthMm.toFixed(2)} mm（均值 ${reports.raised.avgWidthMm.toFixed(2)}）`),
          h('span', { class: 'k' }, '刻槽最细'), h('span', {}, `${reports.groove.minWidthMm.toFixed(2)} mm（均值 ${reports.groove.avgWidthMm.toFixed(2)}）`),
        ),
        design.mode === 'mixed' ? h('div', { style: 'margin-top:10px' }, ...charRows) : null,
        design.note ? h('div', { class: 'alert alert-info', style: 'margin-top:12px' }, design.note) : null,
        design.sourceImage ? h('div', { class: 'muted small', style: 'margin-top:8px' }, `字稿来源：${design.sourceImage}（导入时已自动反字）`) : null,
      ),
      h('div', { style: 'margin-top:16px' }, renderCreateForm()),
    );
  }

  function renderCreateForm(): HTMLElement {
    let mode: SealDesign['mode'] = 'zhu';
    let cols = 2;
    let rows = 2;
    let border = true;

    const textInput = h('input', { type: 'text', placeholder: '1-4 字，如：抱朴', maxlength: 4, style: 'width:160px' }) as HTMLInputElement;
    const modeSel = select('zhu', [
      { value: 'zhu', label: '朱文' },
      { value: 'bai', label: '白文' },
      { value: 'mixed', label: '朱白相间' },
    ], (v) => { mode = v as SealDesign['mode']; });
    const layoutSel = select('2x2', [
      { value: '1x1', label: '一字方印' },
      { value: '2x1', label: '二字横排' },
      { value: '3x1', label: '三字横排' },
      { value: '4x1', label: '四字长条' },
      { value: '2x2', label: '四字方印' },
    ], (v) => {
      const [r, c] = v.split('x').map(Number);
      rows = r; cols = c;
    });
    const borderSel = select('yes', [
      { value: 'yes', label: '带边栏' },
      { value: 'no', label: '无边栏' },
    ], (v) => { border = v === 'yes'; });

    const createBtn = h('button', {
      onclick: () => {
        const text = textInput.value.trim();
        if (!text) return toast('请先输入印文', 'warn');
        if (text.length !== rows * cols) return toast(`该布局需要 ${rows * cols} 字，当前 ${text.length} 字`, 'warn');
        const id = `custom-${Date.now()}`;
        const design: SealDesign = {
          id, name: `自定义 · ${text}`, text, mode,
          charModes: [...text].map((_, k) => (k % 2 === 0 ? 'zhu' : 'bai')),
          gridCols: cols, gridRows: rows, border,
          borderWidthRatio: 0.025, fontFamily: '', gridN: 192,
          note: '工作室自定义印稿',
        };
        store.addCustomDesign(design);
        reportCache.clear();
        toast(`已创建印稿「${text}」`, 'ok');
        rerender();
      },
    }, '新建印稿');

    const fileInput = h('input', {
      type: 'file', accept: 'image/*', style: 'display:none',
      onchange: async () => {
        const file = (fileInput as HTMLInputElement).files?.[0];
        if (!file) return;
        try {
          const { mask, sourceName } = await importImageToMask(file, 192);
          const id = `import-${Date.now()}`;
          const design: SealDesign = {
            id, name: `导入 · ${sourceName}`, text: '图稿', mode: 'zhu',
            charModes: ['zhu'], gridCols: 1, gridRows: 1, border: false,
            borderWidthRatio: 0.02, fontFamily: '', gridN: 192,
            sourceImage: sourceName, note: '由外部字稿图片导入，自动水平镜像反字',
          };
          store.addCustomDesign(design, mask);
          maskCache.set(id, mask);
          reportCache.clear();
          toast(`字稿 ${sourceName} 已导入并反字`, 'ok');
          rerender();
        } catch (err) {
          toast(`导入失败：${(err as Error).message}`, 'error');
        }
      },
    }) as HTMLInputElement;

    const importBtn = h('button', { class: 'ghost', onclick: () => fileInput.click() }, '导入字稿（自动反字）');

    return h('div', { class: 'card' },
      h('h3', {}, '自定义与导入'),
      h('div', { class: 'row' }, textInput, modeSel, layoutSel, borderSel, createBtn, importBtn, fileInput),
      h('div', { class: 'muted small', style: 'margin-top:8px' },
        '导入约定：原稿按正常阅读方向制作，浅色笔画为保留部分；系统自动镜像为反字并阈值化。'),
    );
  }

  unsub = store.subscribe(rerender);
  rerender();
  return {
    render: () => root,
    dispose: unsub,
  };
}
