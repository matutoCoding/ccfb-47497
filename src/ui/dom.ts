/** 极简 DOM 构造助手，避免引入框架 */

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | undefined | null>;

const EVENT_KEYS = new Set([
  'onclick', 'onchange', 'oninput', 'onsubmit', 'onpointerdown', 'onpointermove',
  'onpointerup', 'onwheel', 'onmouseenter', 'onmouseleave', 'onkeydown', 'onkeyup',
]);

export function h(tag: string, attrs: Attrs = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (EVENT_KEYS.has(k) && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else if (k === 'class') {
      el.className = String(v);
    } else if (k === 'html') {
      el.innerHTML = String(v);
    } else if (k === 'value') {
      (el as HTMLInputElement).value = String(v);
    } else if (k === 'checked') {
      (el as HTMLInputElement).checked = Boolean(v);
    } else {
      el.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function clear(el: HTMLElement): void {
  el.innerHTML = '';
}

export interface SliderOpts {
  min: number;
  max: number;
  step: number;
  value: number;
  oninput: (v: number) => void;
  format?: (v: number) => string;
}

/** 带数值标签的滑杆 */
export function slider(label: string, opts: SliderOpts): HTMLElement {
  const valueLabel = h('span', { class: 'slider-value' }, opts.format ? opts.format(opts.value) : String(opts.value));
  const input = h('input', {
    type: 'range',
    min: opts.min,
    max: opts.max,
    step: opts.step,
    value: opts.value,
    oninput: () => {
      const v = Number((input as HTMLInputElement).value);
      opts.oninput(v);
      valueLabel.textContent = opts.format ? opts.format(v) : String(v);
    },
  }) as HTMLInputElement;
  return h('label', { class: 'slider' }, h('span', { class: 'slider-label' }, label), input, valueLabel);
}

export function select(
  value: string,
  options: { value: string; label: string }[],
  onchange: (v: string) => void,
): HTMLSelectElement {
  const sel = document.createElement('select');
  for (const o of options) {
    const opt = document.createElement('option');
    opt.value = o.value;
    opt.textContent = o.label;
    if (o.value === value) opt.selected = true;
    sel.append(opt);
  }
  sel.addEventListener('change', () => onchange(sel.value));
  return sel;
}

export function toast(message: string, kind: 'info' | 'warn' | 'error' | 'ok' = 'info'): void {
  const box = document.getElementById('toast-box')!;
  const item = h('div', { class: `toast toast-${kind}` }, message);
  box.append(item);
  setTimeout(() => {
    item.classList.add('toast-out');
    setTimeout(() => item.remove(), 350);
  }, 3200);
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

export function canvasToDataUrl(canvas: HTMLCanvasElement, type = 'image/png', quality = 0.92): string {
  return canvas.toDataURL(type, quality);
}
