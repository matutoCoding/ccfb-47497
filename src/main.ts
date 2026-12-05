import './styles.css';
import { initStore, getState, setMinWidthMM, subscribe } from './state/store';
import { renderRoute } from './ui/router';

function bindGlobalControls(): void {
  const input = document.getElementById('min-width') as HTMLInputElement;
  input.value = String(getState().minWidthMM);
  input.addEventListener('change', () => {
    const v = parseFloat(input.value);
    if (Number.isFinite(v)) setMinWidthMM(v);
  });
  subscribe(() => {
    if (document.activeElement !== input) input.value = String(getState().minWidthMM);
  });
}

async function bootstrap(): Promise<void> {
  bindGlobalControls();
  await initStore();
  window.addEventListener('hashchange', renderRoute);
  await renderRoute();
}

bootstrap().catch((err) => {
  const view = document.getElementById('view')!;
  view.innerHTML = `<div class="panel"><h3>启动失败</h3><pre style="white-space:pre-wrap">${String(err?.stack ?? err)}</pre></div>`;
});
