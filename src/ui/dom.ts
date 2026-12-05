/** 极简 DOM 构建工具 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { dataset?: Record<string, string>; style?: string } = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'dataset') {
      Object.assign(el.dataset, v);
    } else if (k === 'style' && typeof v === 'string') {
      el.setAttribute('style', v);
    } else if (k === 'class' || k === 'className') {
      el.className = String(v);
    } else if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else {
      (el as unknown as Record<string, unknown>)[k] = v;
    }
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

export function clear(el: HTMLElement): void {
  el.replaceChildren();
}

export function mount(root: HTMLElement, node: Node): void {
  root.replaceChildren(node);
}

let toastTimer = 0;
export function toast(msg: string): void {
  const t = document.getElementById('toast')!;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { t.hidden = true; }, 2400);
}

export function downloadDataURL(dataUrl: string, filename: string): void {
  const a = h('a', { href: dataUrl, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
}

export function modeTag(mode: string): HTMLSpanElement {
  const map: Record<string, [string, string]> = {
    zhu: ['zhu', '朱文'],
    bai: ['bai', '白文'],
    mixed: ['mixed', '朱白相间'],
  };
  const [cls, label] = map[mode] ?? ['mixed', mode];
  return h('span', { className: `tag ${cls}` }, label);
}

/** 把 ImageData/RGBA 数组渲染到一个独立 canvas 元素 */
export function pixelsCanvas(pixels: Uint8ClampedArray, N: number, displaySize = 220): HTMLCanvasElement {
  const c = h('canvas', { width: N, height: N });
  const ctx = c.getContext('2d')!;
  ctx.putImageData(new ImageData(pixels, N, N), 0, 0);
  c.style.width = `${displaySize}px`;
  c.style.height = `${displaySize}px`;
  return c;
}

export function issueBadge(count: number, dangerCount = 0): HTMLSpanElement {
  if (count === 0) return h('span', { className: 'tag ok' }, '宽度达标');
  return h('span', { className: `tag ${dangerCount ? 'warn' : 'warn'}` },
    `${count} 条宽度预警${dangerCount ? ` · ${dangerCount} 条糊合` : ''}`);
}
