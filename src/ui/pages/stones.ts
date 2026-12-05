/** 石料页：青田/寿山等石料的硬度、脆性、纹理参数管理 */
import type { Stone } from '../../core/types';
import { deleteStone, getState, saveStone, selectStone } from '../../state/store';
import { uid } from '../../core/db';
import { h, clear, toast } from '../dom';

export function renderStonesPage(root: HTMLElement): void {
  const state = getState();
  const head = h('div', { className: 'page-head' },
    h('h2', {}, '石料'),
    h('p', {}, '硬度影响进刀阻力，脆性决定崩口规模，纹理进入高度场表面起伏与三维着色'),
  );
  const toolbar = h('div', { className: 'toolbar' },
    h('button', {
      className: 'primary',
      onclick: () => openStoneEditor(null),
    }, '＋ 录入石料'),
  );

  const cards = h('div', { className: 'cards' });
  for (const s of state.stones) {
    const [r, g, b] = s.baseColor;
    const swatch = h('div', {
      style: `height:54px;border-radius:8px;background:rgb(${r * 255},${g * 255},${b * 255});box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)`,
    });
    cards.append(h('div', {
      className: `card ${s.id === state.selectedStoneId ? 'selected' : ''}`,
      onclick: () => { selectStone(s.id); },
    },
      swatch,
      h('h3', {}, s.name),
      h('div', { className: 'meta' },
        h('div', {}, `莫氏硬度 ${s.hardness.toFixed(1)}`),
        h('div', {}, `崩口倾向 ${(s.brittleness * 100).toFixed(0)}% · 纹理强度 ${(s.grain * 100).toFixed(0)}%`),
        h('div', { style: 'color:#7a6a58' }, s.note),
        s.builtin ? h('span', { className: 'tag ok' }, '内置石品') : h('span', { className: 'tag mixed' }, '自定义'),
      ),
      h('div', { className: 'btn-row' },
        h('button', { className: 'small', onclick: (e: Event) => { e.stopPropagation(); openStoneEditor(s); } }, '编辑'),
        h('button', {
          className: 'small danger', onclick: async (e: Event) => {
            e.stopPropagation();
            if (!confirm(`删除石料「${s.name}」？`)) return;
            await deleteStone(s.id);
            toast('已删除');
          },
        }, '删除'),
      ),
    ));
  }

  clear(root);
  root.append(head, toolbar, cards);
}

function openStoneEditor(existing: Stone | null): void {
  const s: Stone = existing ? structuredClone(existing) : {
    id: uid('stone'),
    name: '新石料',
    hardness: 2.5,
    brittleness: 0.45,
    grain: 0.4,
    grainScale: 4,
    baseColor: [0.68, 0.6, 0.5],
    note: '',
  };

  const nameIn = h('input', { value: s.name }) as HTMLInputElement;
  const noteIn = h('textarea', { rows: 2, value: s.note }) as HTMLTextAreaElement;
  const hardIn = numInput(s.hardness, 1, 7, 0.1);
  const britIn = numInput(s.brittleness, 0, 1, 0.05);
  const grainIn = numInput(s.grain, 0, 1, 0.05);
  const scaleIn = numInput(s.grainScale, 1, 10, 0.2);
  const rIn = numInput(s.baseColor[0], 0, 1, 0.02);
  const gIn = numInput(s.baseColor[1], 0, 1, 0.02);
  const bIn = numInput(s.baseColor[2], 0, 1, 0.02);
  const swatch = h('div', { style: 'height:44px;border-radius:8px' });
  const paintSwatch = () => {
    swatch.style.background = `rgb(${rIn.valueAsNumber * 255},${gIn.valueAsNumber * 255},${bIn.valueAsNumber * 255})`;
  };
  [rIn, gIn, bIn].forEach((i) => i.addEventListener('input', paintSwatch));
  paintSwatch();

  const modal = h('div', { className: 'modal-mask', onclick: (e: Event) => { if (e.target === modal) modal.remove(); } },
    h('div', { className: 'modal' },
      h('h3', {}, existing ? '编辑石料' : '录入石料'),
      h('div', { className: 'form-grid' },
        h('label', { className: 'field' }, '名称', nameIn),
        h('label', { className: 'field' }, '莫氏硬度 (1~7)', hardIn),
        h('label', { className: 'field' }, '崩口倾向 (0~1)', britIn),
        h('label', { className: 'field' }, '纹理强度 (0~1)', grainIn),
        h('label', { className: 'field' }, '纹理尺度 (1~10)', scaleIn),
        h('label', { className: 'field' }, '基色 R', rIn),
        h('label', { className: 'field' }, '基色 G', gIn),
        h('label', { className: 'field' }, '基色 B', bIn),
      ),
      swatch,
      h('label', { className: 'field', style: 'margin-top:10px' }, '产地/石品备注', noteIn),
      h('p', { className: 'muted' }, `实际崩口 = 刀法崩口强度 × (0.4 + 脆性 ${britIn.value})，刻制时自动参与计算`),
      h('div', { className: 'btn-row' },
        h('button', { onclick: () => modal.remove() }, '取消'),
        h('button', {
          className: 'primary',
          onclick: async () => {
            s.name = nameIn.value.trim() || '未命名石料';
            s.hardness = hardIn.valueAsNumber;
            s.brittleness = britIn.valueAsNumber;
            s.grain = grainIn.valueAsNumber;
            s.grainScale = scaleIn.valueAsNumber;
            s.baseColor = [rIn.valueAsNumber, gIn.valueAsNumber, bIn.valueAsNumber];
            s.note = noteIn.value;
            await saveStone(s);
            modal.remove();
            toast('石料已保存');
            renderStonesPage(document.getElementById('view')!);
          },
        }, '保存'),
      ),
    ),
  );
  document.body.append(modal);
}

function numInput(value: number, min: number, max: number, step: number): HTMLInputElement {
  return h('input', { type: 'number', min: String(min), max: String(max), step: String(step), value: String(value) }) as HTMLInputElement;
}
