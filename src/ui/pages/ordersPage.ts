import { countOrders, deleteOrder, listOrders, saveOrder } from '../../core/db.ts';
import { simulateImpression, impressionToCanvas } from '../../core/impression.ts';
import { measureLineWidth } from '../../core/lineWidth.ts';
import { effectiveStone, findDesign, store } from '../../state/store.ts';
import { h, toast, downloadDataUrl, canvasToDataUrl } from '../dom.ts';
import type { OrderRecord } from '../../core/types.ts';
import type { PageModule } from '../router.ts';

function surfaceThumbnail(height: Float32Array, N: number, size = 256): string {
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  for (let i = 0; i < N * N; i++) {
    const v = height[i];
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
  octx.drawImage(c, 0, 0, size, size);
  return canvasToDataUrl(out);
}

export function createPage(): PageModule {
  const root = h('div');
  let unsub = () => {};

  async function refresh(): Promise<void> {
    const orders = await listOrders();
    store.setOrders(orders);
  }

  function rerender(): void {
    root.innerHTML = '';
    const state = store.state;
    const carve = state.carve;
    const design = findDesign(state.designId);
    const stone = effectiveStone();

    const customerInput = h('input', { type: 'text', placeholder: '客户称呼', style: 'width:160px' }) as HTMLInputElement;
    const noteInput = h('textarea', {
      placeholder: '备注（款式要求、交期等）', rows: 2, style: 'width:100%',
    }) as HTMLTextAreaElement;

    async function submit(): Promise<void> {
      if (!carve) return toast('请先完成刻制再下单', 'warn');
      if (!customerInput.value.trim()) return toast('请填写客户称呼', 'warn');

      const impression = simulateImpression(carve.height, carve.gridN, state.impression);
      const impressionCanvas = impressionToCanvas(impression);

      // 刻后实测线宽随订单存档
      const binary = new Uint8Array(carve.gridN * carve.gridN);
      for (let i = 0; i < carve.gridN * carve.gridN; i++) binary[i] = carve.height[i] >= 0.85 ? 1 : 0;
      const report = measureLineWidth(binary, carve.gridN, state.sealSizeMm, 'raised');

      const n = await countOrders();
      const record: OrderRecord = {
        orderNo: `ZK-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(n + 1).padStart(3, '0')}`,
        customer: customerInput.value.trim(),
        designId: state.designId,
        designName: design?.name ?? state.designId,
        stoneId: stone.id,
        stoneName: stone.name,
        knifeSnapshot: { ...state.knife },
        impression: { ...state.impression },
        thumbnail: canvasToDataUrl(impressionCanvas),
        surfaceThumb: surfaceThumbnail(carve.height, carve.gridN),
        sealSizeMm: state.sealSizeMm,
        minLineWidthMm: report.minWidthMm,
        note: noteInput.value.trim(),
        createdAt: Date.now(),
      };
      try {
        await saveOrder(record);
        toast(`订单 ${record.orderNo} 已存入 IndexedDB`, 'ok');
        await refresh();
      } catch (err) {
        toast(`保存失败：${(err as Error).message}`, 'error');
      }
    }

    const formCard = h('div', { class: 'card' },
      h('h3', {}, '新建订单'),
      carve
        ? h('div', { class: 'kv', style: 'margin-bottom:12px' },
            h('span', { class: 'k' }, '印稿'), h('span', {}, design?.name ?? '—'),
            h('span', { class: 'k' }, '石料'), h('span', {}, stone.name),
            h('span', { class: 'k' }, '刀法'), h('span', {},
              `${state.knife.technique === 'chong' ? '冲刀' : '切刀'} · 种子 ${state.knife.seed}`),
            h('span', { class: 'k' }, '钤印参数'), h('span', {},
              `压力 ${(state.impression.pressure * 100) | 0}% · 泥量 ${(state.impression.inkAmount * 100) | 0}% · 飞白 ${(state.impression.dryness * 100) | 0}%`),
            h('span', { class: 'k' }, '印面规格'), h('span', {}, `${state.sealSizeMm} mm 方印`),
          )
        : h('div', { class: 'alert alert-warn', style: 'margin-bottom:12px' }, '尚未刻制，无法下单。'),
      h('div', { class: 'row', style: 'margin-bottom:10px' }, customerInput,
        h('button', { class: 'gold', disabled: !carve, onclick: submit }, '生成订单并存档')),
      noteInput,
      h('div', { class: 'muted small', style: 'margin-top:8px' },
        '订单含钤印图、印面高度场缩略图与全部参数快照，可凭参数在刻制页精确复现。'),
    );

    const rows = state.orders.map((o) => {
      const d = new Date(o.createdAt);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const thin = o.minLineWidthMm < state.minLineThresholdMm;
      return h('tr', {},
        h('td', {}, h('img', { class: 'thumb', src: o.thumbnail, alt: '钤印缩略图' })),
        h('td', {}, h('img', { class: 'thumb', src: o.surfaceThumb, alt: '印面缩略图' })),
        h('td', {},
          h('div', { style: 'font-weight:600' }, o.orderNo),
          h('div', { class: 'muted small' }, dateStr),
        ),
        h('td', {}, o.customer),
        h('td', {},
          h('div', {}, o.designName),
          h('div', { class: 'muted small' }, `${o.stoneName} · ${o.knifeSnapshot.technique === 'chong' ? '冲刀' : '切刀'}`),
        ),
        h('td', {},
          h('span', { style: thin ? 'color:var(--warn);font-weight:600' : '' },
            `${o.minLineWidthMm.toFixed(2)} mm`, thin ? ' ⚠' : ''),
          h('div', { class: 'muted small' }, `${o.sealSizeMm} mm 方`),
        ),
        h('td', { class: 'small muted' }, o.note || '—'),
        h('td', {}, h('div', { class: 'row' },
          h('button', {
            class: 'row-btn ghost',
            onclick: () => {
              downloadDataUrl(o.thumbnail, `${o.orderNo}-钤印.png`);
              toast('钤印图已导出', 'ok');
            },
          }, '出图'),
          h('button', {
            class: 'row-btn ghost',
            onclick: () => {
              downloadDataUrl(o.surfaceThumb, `${o.orderNo}-印面.png`);
            },
          }, '印面图'),
          h('button', {
            class: 'row-btn',
            onclick: async () => {
              if (!o.id) return;
              if (!confirm(`确认删除订单 ${o.orderNo}？`)) return;
              await deleteOrder(o.id);
              await refresh();
              toast('订单已删除', 'info');
            },
          }, '删除'),
        )),
      );
    });

    const listCard = h('div', { class: 'card' },
      h('h3', {}, `订单记录（IndexedDB · 共 ${state.orders.length} 方）`),
      state.orders.length
        ? h('div', { style: 'overflow-x:auto' },
            h('table', { class: 'orders' },
              h('thead', {}, h('tr', {},
                h('th', {}, '钤印'), h('th', {}, '印面'), h('th', {}, '单号'),
                h('th', {}, '客户'), h('th', {}, '内容'), h('th', {}, '实测线宽'),
                h('th', {}, '备注'), h('th', {}, '操作'))),
              h('tbody', {}, ...rows)))
        : h('div', { class: 'muted' }, '暂无订单。完成一次刻制与钤印后即可存档。'),
    );

    root.append(
      h('div', { class: 'page-head' },
        h('h2', {}, '订单管理'),
        h('span', { class: 'sub' }, '浏览器本地 IndexedDB 持久化，刷新不丢失'),
      ),
      formCard,
      listCard,
    );
  }

  unsub = store.subscribe(rerender);
  refresh().then(rerender);
  return { render: () => root, dispose: unsub };
}
