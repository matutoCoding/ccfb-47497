import { h } from './dom.ts';
import { store } from '../state/store.ts';

export interface PageModule {
  render(): HTMLElement;
  dispose?(): void;
}

const ROUTES: { hash: string; label: string; index: string; loader: () => Promise<PageModule> }[] = [
  { hash: '#/design', label: '印稿', index: '壹', loader: async () => (await import('./pages/designPage.ts')).createPage() },
  { hash: '#/stone', label: '石料', index: '贰', loader: async () => (await import('./pages/stonePage.ts')).createPage() },
  { hash: '#/knife', label: '刀法', index: '叁', loader: async () => (await import('./pages/knifePage.ts')).createPage() },
  { hash: '#/carve', label: '刻制', index: '肆', loader: async () => (await import('./pages/carvePage.ts')).createPage() },
  { hash: '#/impression', label: '钤印预览', index: '伍', loader: async () => (await import('./pages/impressionPage.ts')).createPage() },
  { hash: '#/orders', label: '订单', index: '陆', loader: async () => (await import('./pages/ordersPage.ts')).createPage() },
];

let current: PageModule | null = null;

async function navigate(): Promise<void> {
  const hash = location.hash || '#/design';
  const route = ROUTES.find((r) => r.hash === hash) ?? ROUTES[0];
  if (!location.hash) location.hash = route.hash;

  document.querySelectorAll('nav.side a').forEach((a) => {
    a.classList.toggle('active', a.getAttribute('data-hash') === route.hash);
  });

  current?.dispose?.();
  const main = document.querySelector('main.page') as HTMLElement;
  main.innerHTML = '<div class="muted" style="padding:40px">加载中…</div>';
  try {
    const mod = await route.loader();
    current = mod;
    main.innerHTML = '';
    main.append(mod.render());
  } catch (err) {
    main.innerHTML = '';
    main.append(h('div', { class: 'alert alert-danger' }, `页面加载失败：${(err as Error).message}`));
  }
}

export function mountRouter(root: HTMLElement): void {
  const nav = h('nav', { class: 'side' },
    h('div', { class: 'brand' }, '石语 · 篆刻预览'),
    ...ROUTES.map((r) =>
      h('a', {
        'data-hash': r.hash,
        href: r.hash,
      }, h('span', { class: 'nav-index' }, r.index), r.label),
    ),
    h('div', { class: 'foot' }, '高度场驱动\n印面与钤印同源'),
  );
  const main = h('main', { class: 'page' });
  root.append(nav, main, h('div', { id: 'toast-box' }));
  window.addEventListener('hashchange', navigate);
  // 订阅状态变化仅用于刷新导航角标等轻量场景，页面自行订阅重绘
  store.subscribe(() => {});
  navigate();
}
