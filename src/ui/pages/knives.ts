/** 刀法页：冲刀/切刀参数管理，刃角决定 V 槽侧壁，步进决定切刀斑驳程度 */
import type { KnifeProfile } from '../../core/types';
import { deleteKnife, getState, saveKnife, selectKnife } from '../../state/store';
import { uid } from '../../core/db';
import { h, clear, toast } from '../dom';

export function renderKnivesPage(root: HTMLElement): void {
  const state = getState();
  const head = h('div', { className: 'page-head' },
    h('h2', {}, '刀法'),
    h('p', {}, '冲刀长程平滑、崩口少而大；切刀短切分段、侧壁呈阶梯，崩口密而碎。刃角越小槽壁越陡。'),
  );
  const toolbar = h('div', { className: 'toolbar' },
    h('button', { className: 'primary', onclick: () => openKnifeEditor(null) }, '＋ 新建刀法'),
  );

  const cards = h('div', { className: 'cards' });
  for (const k of state.knives) {
    cards.append(h('div', {
      className: `card ${k.id === state.selectedKnifeId ? 'selected' : ''}`,
      onclick: () => selectKnife(k.id),
    },
      h('h3', {}, k.name),
      h('div', { className: 'meta' },
        h('div', {}, h('span', { className: `tag ${k.kind === 'chong' ? 'zhu' : 'bai'}` },
          k.kind === 'chong' ? '冲刀' : '切刀')),
        h('div', {}, `刃角 ${k.edgeAngleDeg}° · 进刀深 ${k.biteDepthMM} mm`),
        h('div', {}, `崩口强度 ${(k.chipStrength * 100).toFixed(0)}%${k.kind === 'qie' ? ` · 步进 ${k.stepMM} mm` : ''}`),
        k.builtin ? h('span', { className: 'tag ok' }, '内置刀法') : h('span', { className: 'tag mixed' }, '自定义'),
      ),
      h('div', { className: 'btn-row' },
        h('button', { className: 'small', onclick: (e: Event) => { e.stopPropagation(); openKnifeEditor(k); } }, '编辑'),
        h('button', {
          className: 'small danger', onclick: async (e: Event) => {
            e.stopPropagation();
            if (!confirm(`删除刀法「${k.name}」？`)) return;
            await deleteKnife(k.id);
            toast('已删除');
          },
        }, '删除'),
      ),
    ));
  }

  clear(root);
  root.append(head, toolbar, cards);
}

function openKnifeEditor(existing: KnifeProfile | null): void {
  const k: KnifeProfile = existing ? structuredClone(existing) : {
    id: uid('knife'),
    name: '新刀法',
    kind: 'chong',
    edgeAngleDeg: 26,
    biteDepthMM: 1.6,
    chipStrength: 0.5,
    stepMM: 0.8,
  };

  const nameIn = h('input', { value: k.name }) as HTMLInputElement;
  const kindSel = h('select') as HTMLSelectElement;
  for (const [v, label] of [['chong', '冲刀'], ['qie', '切刀']] as const) {
    const o = h('option', { value: v }, label) as HTMLOptionElement;
    o.selected = k.kind === v;
    kindSel.append(o);
  }
  const angleIn = h('input', { type: 'number', min: '12', max: '60', step: '1', value: String(k.edgeAngleDeg) }) as HTMLInputElement;
  const biteIn = h('input', { type: 'number', min: '0.4', max: '3', step: '0.1', value: String(k.biteDepthMM) }) as HTMLInputElement;
  const chipIn = h('input', { type: 'number', min: '0', max: '1', step: '0.05', value: String(k.chipStrength) }) as HTMLInputElement;
  const stepIn = h('input', { type: 'number', min: '0.3', max: '3', step: '0.1', value: String(k.stepMM) }) as HTMLInputElement;

  const modal = h('div', { className: 'modal-mask', onclick: (e: Event) => { if (e.target === modal) modal.remove(); } },
    h('div', { className: 'modal' },
      h('h3', {}, existing ? '编辑刀法' : '新建刀法'),
      h('div', { className: 'form-grid' },
        h('label', { className: 'field' }, '名称', nameIn),
        h('label', { className: 'field' }, '类型', kindSel),
        h('label', { className: 'field' }, '刃夹角 (度)', angleIn),
        h('label', { className: 'field' }, '进刀深度 (mm)', biteIn),
        h('label', { className: 'field' }, '崩口强度 (0~1)', chipIn),
        h('label', { className: 'field' }, '切刀步进 (mm)', stepIn),
      ),
      h('p', { className: 'muted' }, 'V 槽半宽 ≈ 进刀深 / tan(刃角/2)；切刀步进越大，槽底阶梯越明显、印面越斑驳。'),
      h('div', { className: 'btn-row' },
        h('button', { onclick: () => modal.remove() }, '取消'),
        h('button', {
          className: 'primary',
          onclick: async () => {
            k.name = nameIn.value.trim() || '未命名刀法';
            k.kind = kindSel.value as KnifeProfile['kind'];
            k.edgeAngleDeg = clamp(angleIn.valueAsNumber, 12, 60);
            k.biteDepthMM = clamp(biteIn.valueAsNumber, 0.4, 3);
            k.chipStrength = clamp(chipIn.valueAsNumber, 0, 1);
            k.stepMM = clamp(stepIn.valueAsNumber, 0.3, 3);
            await saveKnife(k);
            modal.remove();
            toast('刀法已保存');
            renderKnivesPage(document.getElementById('view')!);
          },
        }, '保存'),
      ),
    ),
  );
  document.body.append(modal);
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(n) ? n : min));
}
