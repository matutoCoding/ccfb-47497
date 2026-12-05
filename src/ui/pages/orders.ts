/** 订单页：客户定制记录，关联印稿/刻制参数/钤印参数与出图，全部存 IndexedDB */
import type { Order } from '../../core/types';
import {
  currentDraft, currentHeightField, deleteOrder, getState, saveOrder,
} from '../../state/store';
import { uid } from '../../core/db';
import { h, clear, toast, downloadDataURL, modeTag } from '../dom';
import { navigate } from '../router';

const STATUS_LABEL: Record<Order['status'], string> = {
  draft: '草稿',
  carving: '刻制中',
  proofed: '已出稿',
  done: '已交付',
};

export async function renderOrdersPage(root: HTMLElement): Promise<void> {
  const state = getState();
  const head = h('div', { className: 'page-head' },
    h('h2', {}, '订单'),
    h('p', {}, `共 ${state.orders.length} 单；钤印参数与出图随订单存档，可随时按记录复现同一方印`),
  );

  const pendingRaw = sessionStorage.getItem('pending-imprint');
  const toolbar = h('div', { className: 'toolbar' },
    h('button', {
      className: 'primary',
      onclick: () => openOrderEditor(null),
    }, '＋ 新建订单'),
    h('div', { className: 'spacer' }),
    pendingRaw ? h('span', { className: 'tag ok' }, '检测到钤印页送来的出图，新建订单将自动挂接') : null,
  );

  const panel = h('div', { className: 'panel' });
  if (state.orders.length === 0) {
    panel.append(h('p', { className: 'muted' }, '暂无订单。'));
  } else {
    const table = h('table');
    table.append(h('thead', {}, h('tr', {},
      h('th', {}, '单号'), h('th', {}, '客户'), h('th', {}, '印稿'),
      h('th', {}, '状态'), h('th', {}, '钤印'), h('th', {}, '金额'), h('th', {}, '操作'))));
    const tbody = h('tbody');
    for (const o of [...state.orders].sort((a, b) => b.createdAt - a.createdAt)) {
      const draft = state.drafts.find((d) => d.id === o.draftId);
      tbody.append(h('tr', {},
        h('td', {}, h('div', {}, o.code), h('div', { className: 'muted' }, fmtDate(o.createdAt))),
        h('td', {}, h('div', {}, o.customer || '—'), h('div', { className: 'muted' }, o.contact)),
        h('td', {}, draft ? h('span', {}, draft.name, ' ', modeTag(draft.mode)) : h('span', { className: 'muted' }, '印稿已删除')),
        h('td', {}, statusSelect(o)),
        h('td', {},
          o.proofDataUrl
            ? h('img', { src: o.proofDataUrl, style: 'width:54px;height:54px;border-radius:6px;image-rendering:pixelated' })
            : h('span', { className: 'muted' }, '未出图')),
        h('td', {}, `¥${o.price.toFixed(0)}`),
        h('td', {}, h('div', { className: 'btn-row' },
          h('button', { className: 'small', onclick: () => openOrderEditor(o) }, '编辑'),
          h('button', {
            className: 'small', onclick: () => {
              if (o.proofDataUrl) downloadDataURL(o.proofDataUrl, `${o.code}-钤印.png`);
              else toast('该订单尚无出图');
            },
          }, '下载图'),
          h('button', {
            className: 'small danger', onclick: async () => {
              if (!confirm(`删除订单 ${o.code}？`)) return;
              await deleteOrder(o.id);
              toast('已删除');
            },
          }, '删除'),
        )),
      ));
    }
    table.append(tbody);
    panel.append(table);
  }

  clear(root);
  root.append(head, toolbar, panel);
}

function statusSelect(o: Order): HTMLElement {
  const sel = h('select') as HTMLSelectElement;
  for (const [v, label] of Object.entries(STATUS_LABEL)) {
    const op = h('option', { value: v }, label) as HTMLOptionElement;
    op.selected = v === o.status;
    sel.append(op);
  }
  sel.addEventListener('change', async () => {
    o.status = sel.value as Order['status'];
    await saveOrder(o);
    toast('状态已更新');
  });
  return sel;
}

function openOrderEditor(existing: Order | null): void {
  const state = getState();
  const draft = currentDraft();
  const hf = currentHeightField();
  const pendingRaw = sessionStorage.getItem('pending-imprint');
  const pending = pendingRaw ? JSON.parse(pendingRaw) as {
    params: Order['imprintParams']; dataUrl: string; compareUrl: string;
  } : null;

  const o: Order = existing ? structuredClone(existing) : {
    id: uid('order'),
    code: `YK-${new Date().getFullYear()}-${String(state.orders.length + 1).padStart(3, '0')}`,
    customer: '',
    contact: '',
    note: '',
    status: 'draft',
    draftId: draft?.id ?? state.drafts[0]?.id ?? '',
    carveParams: hf?.params,
    imprintParams: pending?.params,
    proofDataUrl: pending?.dataUrl,
    compareDataUrl: pending?.compareUrl,
    price: 680,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  if (!existing && pending) sessionStorage.removeItem('pending-imprint');

  const codeIn = h('input', { value: o.code }) as HTMLInputElement;
  const customerIn = h('input', { value: o.customer, placeholder: '客户称呼' }) as HTMLInputElement;
  const contactIn = h('input', { value: o.contact, placeholder: '电话/微信' }) as HTMLInputElement;
  const priceIn = h('input', { type: 'number', min: '0', step: '10', value: String(o.price) }) as HTMLInputElement;
  const noteIn = h('textarea', { rows: 3, value: o.note, placeholder: '备注：石品、交付时间、特殊要求' }) as HTMLTextAreaElement;
  const draftSel = h('select') as HTMLSelectElement;
  for (const d of state.drafts) {
    const op = h('option', { value: d.id }, d.name) as HTMLOptionElement;
    op.selected = d.id === o.draftId;
    draftSel.append(op);
  }
  const statusSel = h('select') as HTMLSelectElement;
  for (const [v, label] of Object.entries(STATUS_LABEL)) {
    const op = h('option', { value: v }, label) as HTMLOptionElement;
    op.selected = v === o.status;
    statusSel.append(op);
  }

  const proofBox = h('div', {});
  const paintProof = () => {
    proofBox.replaceChildren();
    if (o.proofDataUrl) {
      proofBox.append(
        h('img', { src: o.proofDataUrl, style: 'width:180px;image-rendering:pixelated;border-radius:8px' }),
        h('div', { className: 'btn-row', style: 'margin-top:8px' },
          h('button', { className: 'small', onclick: () => downloadDataURL(o.proofDataUrl!, `${o.code}.png`) }, '下载'),
          h('button', {
            className: 'small danger', onclick: () => { o.proofDataUrl = undefined; o.compareDataUrl = undefined; paintProof(); },
          }, '移除出图'),
        ),
      );
    } else {
      proofBox.append(h('p', { className: 'muted' }, '尚无出图，可在钤印预览页调好后"送订单存档"。'));
    }
  };
  paintProof();

  const modal = h('div', { className: 'modal-mask', onclick: (e: Event) => { if (e.target === modal) modal.remove(); } },
    h('div', { className: 'modal' },
      h('h3', {}, existing ? '编辑订单' : '新建订单'),
      h('div', { className: 'form-grid' },
        h('label', { className: 'field' }, '单号', codeIn),
        h('label', { className: 'field' }, '客户', customerIn),
        h('label', { className: 'field' }, '联系方式', contactIn),
        h('label', { className: 'field' }, '金额 (元)', priceIn),
        h('label', { className: 'field' }, '关联印稿', draftSel),
        h('label', { className: 'field' }, '状态', statusSel),
      ),
      h('label', { className: 'field', style: 'margin-top:10px' }, '备注', noteIn),
      h('div', { className: 'split', style: 'margin-top:12px' },
        h('div', { className: 'panel' },
          h('h3', {}, '工艺存档'),
          h('dl', { className: 'kv' },
            h('dt', {}, '刻制'), h('dd', {}, o.carveParams
              ? `种子 ${o.carveParams.seed} · ${o.carveParams.resolution}² · ${new Date(o.carveParams.carvedAt).toLocaleString()}`
              : '未记录'),
            h('dt', {}, '钤印'), h('dd', {}, o.imprintParams
              ? `压力 ${o.imprintParams.pressure} · 印泥 ${o.imprintParams.inkLoad} · 飞白 ${o.imprintParams.dryness}`
              : '未记录'),
          ),
          h('div', { className: 'btn-row', style: 'margin-top:8px' },
            h('button', { className: 'small', onclick: () => navigate('seal') }, '去钤印页调整')),
        ),
        h('div', { className: 'panel' }, h('h3', {}, '出图'), proofBox),
      ),
      h('div', { className: 'btn-row' },
        h('button', { onclick: () => modal.remove() }, '取消'),
        h('button', {
          className: 'primary',
          onclick: async () => {
            o.code = codeIn.value.trim() || o.code;
            o.customer = customerIn.value;
            o.contact = contactIn.value;
            o.price = Number.isFinite(priceIn.valueAsNumber) ? priceIn.valueAsNumber : 0;
            o.note = noteIn.value;
            o.draftId = draftSel.value;
            o.status = statusSel.value as Order['status'];
            await saveOrder(o);
            modal.remove();
            toast('订单已保存');
            renderOrdersPage(document.getElementById('view')!);
          },
        }, '保存订单'),
      ),
    ),
  );
  document.body.append(modal);
}

function fmtDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
