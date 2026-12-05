/** hash 路由：#/drafts #/stones #/knives #/carve #/seal #/orders */
import { clear, h } from './dom';
import { renderDraftsPage } from './pages/drafts';
import { renderStonesPage } from './pages/stones';
import { renderKnivesPage } from './pages/knives';
import { renderCarvePage } from './pages/carve';
import { renderSealPage } from './pages/seal';
import { renderOrdersPage } from './pages/orders';

export type Route = 'drafts' | 'stones' | 'knives' | 'carve' | 'seal' | 'orders';

const ROUTES: { id: Route; label: string }[] = [
  { id: 'drafts', label: '印稿' },
  { id: 'stones', label: '石料' },
  { id: 'knives', label: '刀法' },
  { id: 'carve', label: '刻制' },
  { id: 'seal', label: '钤印预览' },
  { id: 'orders', label: '订单' },
];

export function currentRoute(): Route {
  const r = location.hash.replace('#/', '') as Route;
  return ROUTES.some((x) => x.id === r) ? r : 'drafts';
}

export function navigate(route: Route): void {
  location.hash = `#/${route}`;
}

export function renderNav(): HTMLElement {
  const nav = document.getElementById('nav')!;
  const route = currentRoute();
  nav.replaceChildren(
    ...ROUTES.map((r, i) =>
      h('a', {
        className: `nav-item ${r.id === route ? 'active' : ''}`,
        onclick: () => navigate(r.id),
      },
        h('span', { className: 'idx' }, String(i + 1)),
        h('span', {}, r.label)),
    ),
  );
  return nav;
}

export async function renderRoute(): Promise<void> {
  renderNav();
  const view = document.getElementById('view')!;
  clear(view);
  const route = currentRoute();
  switch (route) {
    case 'drafts': await renderDraftsPage(view); break;
    case 'stones': renderStonesPage(view); break;
    case 'knives': renderKnivesPage(view); break;
    case 'carve': await renderCarvePage(view); break;
    case 'seal': await renderSealPage(view); break;
    case 'orders': await renderOrdersPage(view); break;
  }
}
