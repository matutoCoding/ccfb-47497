/** 印稿页：列表 + 设计预览 + 细线预警 + 导入字稿反字 + 新建/编辑 */
import type { DraftDesign, DraftGlyph, SealMode, WidthIssue } from '../../core/types';
import { rasterizeDraft, prepareImportedMask, fileToImportedMask } from '../../core/draftRasterizer';
import { checkDraftWidth } from '../../core/widthCheck';
import { SEAL_GLYPHS, getGlyph } from '../../core/glyphFont';
import {
  deleteDraft, getState, newDraft, saveDraft, selectDraft,
} from '../../state/store';
import { h, clear, toast, modeTag } from '../dom';
import { draftRasterCanvas } from '../visuals';
import { navigate } from '../router';

const RES = 200;

interface PreviewCache {
  issues: WidthIssue[];
}

function previewDraft(d: DraftDesign, thresholdMM: number): PreviewCache {
  const raster = rasterizeDraft(d, RES);
  const report = checkDraftWidth(raster, thresholdMM);
  return { issues: report.issues };
}

export async function renderDraftsPage(root: HTMLElement): Promise<void> {
  const state = getState();
  const head = h('div', { className: 'page-head' },
    h('h2', {}, '印稿'),
    h('p', {}, `共 ${state.drafts.length} 方，支持朱文 / 白文 / 朱白相间；黄圈标记小于阈值 ${state.minWidthMM} mm 的特征`),
  );

  const toolbar = h('div', { className: 'toolbar' },
    h('button', { className: 'primary', onclick: () => openEditor(null) }, '＋ 新建印稿'),
    h('div', { className: 'spacer' }),
    h('span', { className: 'muted' }, '点击卡片选中后可进入刻制'),
  );

  const cards = h('div', { className: 'cards' });
  for (const d of state.drafts) {
    const raster = rasterizeDraft(d, RES);
    const report = checkDraftWidth(raster, state.minWidthMM);
    const danger = report.issues.filter((x) => x.widthMM === 0).length;
    const card = h('div', {
      className: `card ${d.id === state.selectedDraftId ? 'selected' : ''}`,
      onclick: () => { selectDraft(d.id); renderDraftsPage(root); },
    },
      h('div', { className: 'thumb' }, draftRasterCanvas(raster, 200, report.issues.slice(0, 24))),
      h('h3', {}, d.name),
      h('div', { className: 'meta' },
        h('div', {}, modeTag(d.mode), ' ', `${d.cols}×${d.rows} · ${d.glyphs.length} 字 · ${d.sizeMM} mm`),
        h('div', {}, `设计线宽 ${d.strokeWidthMM} mm${d.border ? ' · 有边框' : ' · 无边框'}`),
      ),
      report.issues.length
        ? h('span', { className: 'tag warn' },
          `${report.issues.length} 处低于 ${state.minWidthMM} mm${danger ? ` · ${danger} 处闭合` : ''}`)
        : h('span', { className: 'tag ok' }, '宽度达标'),
      h('div', { className: 'btn-row' },
        h('button', {
          className: 'small', onclick: (e: Event) => { e.stopPropagation(); openEditor(d); },
        }, '编辑'),
        h('button', {
          className: 'small primary', onclick: (e: Event) => {
            e.stopPropagation();
            selectDraft(d.id);
            navigate('carve');
          },
        }, '去刻制'),
        h('button', {
          className: 'small danger', onclick: async (e: Event) => {
            e.stopPropagation();
            if (!confirm(`删除印稿「${d.name}」？相关高度场会一并移除。`)) return;
            await deleteDraft(d.id);
            toast('已删除');
          },
        }, '删除'),
      ),
    );
    cards.append(card);
  }

  clear(root);
  root.append(head, toolbar, cards);
}

/** 新建/编辑弹窗 */
function openEditor(existing: DraftDesign | null): void {
  const d: DraftDesign = existing
    ? structuredClone(existing)
    : newDraft({
      name: '自定义印稿',
      mode: 'zhu',
      cols: 2,
      rows: 1,
      glyphs: [
        { id: 'ng1', charKey: '樂', label: '樂', col: 0, row: 0, mode: 'zhu' },
        { id: 'ng2', charKey: '之', label: '之', col: 1, row: 0, mode: 'zhu' },
      ],
    });

  const nameInput = h('input', { value: d.name }) as HTMLInputElement;
  const sizeInput = h('input', { type: 'number', min: '10', max: '80', step: '1', value: String(d.sizeMM) }) as HTMLInputElement;
  const strokeInput = h('input', {
    type: 'number', min: '0.2', max: '3', step: '0.05', value: String(d.strokeWidthMM),
  }) as HTMLInputElement;
  const borderWInput = h('input', {
    type: 'number', min: '0.2', max: '3', step: '0.05', value: String(d.borderWidthMM),
  }) as HTMLInputElement;
  const borderChk = h('input', { type: 'checkbox' }) as HTMLInputElement;
  borderChk.checked = d.border;

  const modeTabs = h('div', { className: 'mode-tabs' });
  const modes: [SealMode, string][] = [['zhu', '朱文'], ['bai', '白文'], ['mixed', '朱白相间']];
  for (const [m, label] of modes) {
    modeTabs.append(h('button', {
      className: d.mode === m ? 'on' : '',
      onclick: () => {
        d.mode = m;
        for (const g of d.glyphs) g.mode = m === 'mixed' ? g.mode : m;
        openEditor.refresh();
      },
    }, label));
  }

  const layoutSel = h('select') as HTMLSelectElement;
  for (const opt of ['1×1', '2×1', '1×2', '2×2', '3×1']) {
    const [c, r] = opt.split('×').map(Number);
    const o = h('option', { value: `${c}x${r}` }, opt) as HTMLOptionElement;
    o.selected = d.cols === c && d.rows === r;
    layoutSel.append(o);
  }

  const previewHost = h('div', { className: 'canvas-frame paper' });
  const issueHost = h('div', { className: 'issue-list' });
  const glyphHost = h('div', { className: 'glyph-editor' });

  function ensureGlyphSlots(): void {
    const total = d.cols * d.rows;
    const have = new Set(d.glyphs.map((g) => `${g.col}:${g.row}`));
    for (let r = 0; r < d.rows; r++) {
      for (let c = 0; c < d.cols; c++) {
        if (!have.has(`${c}:${r}`)) {
          d.glyphs.push({
            id: `ng-${c}-${r}-${Math.random().toString(36).slice(2, 7)}`,
            charKey: SEAL_GLYPHS[0].key,
            label: SEAL_GLYPHS[0].label,
            col: c, row: r, mode: d.mode === 'mixed' ? 'zhu' : d.mode,
          });
        }
      }
    }
    d.glyphs = d.glyphs.filter((g) => g.col < d.cols && g.row < d.rows).slice(0, total);
  }

  function refreshPreview(): void {
    previewHost.replaceChildren();
    issueHost.replaceChildren();
    const raster = rasterizeDraft(d, RES);
    const report = checkDraftWidth(raster, getState().minWidthMM);
    previewHost.append(draftRasterCanvas(raster, 240, report.issues.slice(0, 30)));
    if (report.issues.length === 0) {
      issueHost.append(h('div', { className: 'issue ok-item' }, '所有特征宽度均在阈值之上。'));
    } else {
      for (const iss of report.issues.slice(0, 12)) {
        issueHost.append(h('div', { className: 'issue' },
          h('b', {}, iss.level === 'draft' ? '印稿预警：' : ''), iss.message));
      }
      if (report.issues.length > 12) issueHost.append(h('div', { className: 'muted' }, `其余 ${report.issues.length - 12} 条略`));
    }
  }

  function refreshGlyphs(): void {
    ensureGlyphSlots();
    glyphHost.replaceChildren();
    const sorted = [...d.glyphs].sort((a, b) => a.row - b.row || a.col - b.col);
    for (const g of sorted) {
      const sel = h('select') as HTMLSelectElement;
      for (const gl of SEAL_GLYPHS) {
        const o = h('option', { value: gl.key }, gl.label) as HTMLOptionElement;
        o.selected = gl.key === g.charKey;
        sel.append(o);
      }
      sel.addEventListener('change', () => {
        g.charKey = sel.value;
        g.label = getGlyph(sel.value)?.label ?? sel.value;
        refreshPreview();
      });
      const modeSel = h('select') as HTMLSelectElement;
      for (const [m, label] of modes) {
        const o = h('option', { value: m }, label) as HTMLOptionElement;
        o.selected = g.mode === m;
        modeSel.append(o);
      }
      modeSel.disabled = d.mode !== 'mixed';
      modeSel.addEventListener('change', () => { g.mode = modeSel.value as SealMode; refreshPreview(); });

      const importBtn = h('button', { className: 'small' }, '导入字稿');
      const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true }) as HTMLInputElement;
      importBtn.append(fileInput);
      importBtn.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
          const mask = await fileToImportedMask(file, g.col, g.row, g.mode, g.label);
          d.importedMask = mask;
          g.charKey = `import:${g.col}:${g.row}`;
          g.label = mask.label;
          await prepareImportedMask(mask);
          toast('字稿已二值化并自动反字（180°）');
          refreshPreview();
        } catch (err) {
          toast('导入失败：' + String(err));
        }
      });

      glyphHost.append(h('div', { className: 'glyph-slot' },
        h('div', { className: 'muted' }, `第 ${g.row + 1} 行 · 第 ${g.col + 1} 列`),
        sel, modeSel, importBtn, fileInput,
      ));
    }
  }

  function refresh(): void {
    modeTabs.querySelectorAll('button').forEach((b, i) => {
      b.className = d.mode === modes[i][0] ? 'on' : '';
    });
    refreshGlyphs();
    refreshPreview();
  }
  openEditor.refresh = refresh;
  layoutSel.addEventListener('change', () => {
    const [c, r] = layoutSel.value.split('x').map(Number);
    d.cols = c;
    d.rows = r;
    refresh();
  });

  const modal = h('div', { className: 'modal-mask', onclick: (e: Event) => { if (e.target === modal) modal.remove(); } },
    h('div', { className: 'modal' },
      h('h3', {}, existing ? '编辑印稿' : '新建印稿'),
      h('div', { className: 'form-grid' },
        h('label', { className: 'field' }, '印稿名称', nameInput),
        h('label', { className: 'field' }, '印面边长 (mm)', sizeInput),
        h('label', { className: 'field' }, '设计线宽 (mm)', strokeInput),
        h('label', { className: 'field' }, '版式', layoutSel),
        h('label', { className: 'field' }, '模式', modeTabs),
        h('label', { className: 'field' }, '边框线宽 (mm)', borderWInput),
        h('label', { className: 'check-line' }, borderChk, '启用边框'),
      ),
      h('div', { className: 'split', style: 'margin-top:14px' },
        h('div', { className: 'panel' }, h('h3', {}, '字格排版（竖排从右至左）'), glyphHost),
        h('div', {},
          h('div', { className: 'panel' }, h('h3', {}, '设计预览'), previewHost),
          h('div', { className: 'panel' }, h('h3', {}, '细线检测'), issueHost),
        ),
      ),
      h('div', { className: 'btn-row' },
        h('button', { onclick: () => modal.remove() }, '取消'),
        h('button', {
          className: 'primary',
          onclick: async () => {
            d.name = nameInput.value.trim() || '未命名印稿';
            d.sizeMM = clampNum(sizeInput.value, 10, 80, 30);
            d.strokeWidthMM = clampNum(strokeInput.value, 0.2, 3, 0.8);
            d.borderWidthMM = clampNum(borderWInput.value, 0.2, 3, 0.8);
            d.border = borderChk.checked;
            ensureGlyphSlots();
            await saveDraft(d);
            modal.remove();
            toast('印稿已保存');
            renderDraftsPage(document.getElementById('view')!);
          },
        }, '保存印稿'),
      ),
    ),
  );
  document.body.append(modal);
  refresh();
}

/** 弹窗内部局部刷新句柄（实现在 openEditor 内赋值） */
namespace openEditor {
  // eslint-disable-next-line no-var
  export let refresh: () => void;
}

function clampNum(v: string, min: number, max: number, fallback: number): number {
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
