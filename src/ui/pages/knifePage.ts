import { store } from '../../state/store.ts';
import { h, slider, toast } from '../dom.ts';
import type { KnifeTechnique } from '../../core/types.ts';
import type { PageModule } from '../router.ts';

export function createPage(): PageModule {
  const root = h('div');
  let unsub = () => {};

  function rerender(): void {
    root.innerHTML = '';
    const k = store.state.knife;

    const techPill = (value: KnifeTechnique, label: string, desc: string) =>
      h('label', {},
        h('input', {
          type: 'radio', name: 'tech',
          checked: k.technique === value,
          onchange: () => store.setKnife({ technique: value }),
        }),
        h('span', {}, label),
        h('div', { class: 'muted small', style: 'margin-top:4px' }, desc),
      );

    root.append(
      h('div', { class: 'page-head' },
        h('h2', {}, '刀法参数'),
        h('span', { class: 'sub' }, '同一印稿在冲刀/切刀下会得到完全不同的边缘崩口形貌'),
      ),
      h('div', { class: 'card' },
        h('h3', {}, '运刀方式'),
        h('div', { class: 'pill-radio', style: 'align-items:stretch' },
          techPill('chong', '冲刀', '刀刃直线推进，长向撕裂，崩口大而疏，斜坡较缓，线条爽利'),
          techPill('qie', '切刀', '一刀一刀切落，各向同性细碎锯齿，崩口小而密，线条苍劲'),
        ),
      ),
      h('div', { class: 'card' },
        h('h3', {}, '崩口与刀壁'),
        slider('崩口强度', {
          min: 0, max: 1, step: 0.05, value: k.chipStrength,
          format: (v) => `${(v * 100) | 0}%`,
          oninput: (v) => store.setKnife({ chipStrength: v }),
        }),
        slider('崩口密度', {
          min: 0, max: 1, step: 0.05, value: k.chipDensity,
          format: (v) => `${(v * 100) | 0}%`,
          oninput: (v) => store.setKnife({ chipDensity: v }),
        }),
        slider('刀壁斜坡宽度', {
          min: 1, max: 8, step: 0.5, value: k.wallWidth,
          format: (v) => `${v} 格`,
          oninput: (v) => store.setKnife({ wallWidth: v }),
        }),
        slider('随机种子', {
          min: 1, max: 99999999, step: 1, value: k.seed,
          format: (v) => String(v),
          oninput: (v) => store.setKnife({ seed: v }),
        }),
        h('div', { class: 'row', style: 'margin-top:12px' },
          h('button', {
            class: 'ghost',
            onclick: () => {
              const seed = Math.floor(Math.random() * 99999999) + 1;
              store.setKnife({ seed });
              toast(`已换种子 ${seed}，崩口形貌将完全重排`, 'info');
            },
          }, '换一组崩口（随机种子）'),
          h('span', { class: 'muted small' }, '种子固定时，同一印稿+石料+刀法的刻制结果可精确复现'),
        ),
      ),
      h('div', { class: 'card' },
        h('h3', {}, '两种刀法的几何含义'),
        h('div', { class: 'grid-2' },
          h('div', {},
            h('strong', { style: 'color:var(--accent-soft)' }, '冲刀模型'),
            h('ul', { class: 'muted' },
              h('li', {}, '沿 20° 推进方向做 4 倍拉伸的条带噪声 → 长撕裂痕'),
              h('li', {}, '随机崩点半径 1.5–5 格，数量随密度变化 → 大块崩落'),
              h('li', {}, '硬石（高摩氏度）崩口幅值再放大 1.35 倍'),
            ),
          ),
          h('div', {},
            h('strong', { style: 'color:var(--gold)' }, '切刀模型'),
            h('ul', { class: 'muted' },
              h('li', {}, '各向同性高频分形噪声 → 边缘均匀锯齿'),
              h('li', {}, '随机崩点半径 0.8–2.4 格，小而密'),
              h('li', {}, '刀壁斜坡同样作用，槽底保留石料纹理起伏'),
            ),
          ),
        ),
      ),
    );
  }

  unsub = store.subscribe(rerender);
  rerender();
  return { render: () => root, dispose: unsub };
}
