import { STONE_CATALOG } from '../../core/seed.ts';
import { effectiveStone, store } from '../../state/store.ts';
import { h, slider } from '../dom.ts';
import type { PageModule } from '../router.ts';

export function createPage(): PageModule {
  const root = h('div');
  let unsub = () => {};

  function rerender(): void {
    root.innerHTML = '';
    const state = store.state;
    const stone = effectiveStone();

    const cards = STONE_CATALOG.map((s) => {
      const [r, g, b] = s.baseColor;
      const swatch = h('div', {
        class: 'stone-swatch',
        style: `background:linear-gradient(135deg, rgb(${r * 255},${g * 255},${b * 255}), rgb(${r * 180},${g * 180},${b * 180}))`,
      });
      return h('div', {
        class: `stone-card ${s.id === state.stoneId ? 'selected' : ''}`,
        onclick: () => store.selectStone(s.id),
      },
        swatch,
        h('h4', {}, s.name),
        h('div', { class: 'stat' }, h('span', {}, '摩氏硬度'), h('span', {}, s.hardness.toFixed(1))),
        h('div', { class: 'stat' }, h('span', {}, '纹理强度'), h('span', {}, `${(s.texture * 100) | 0}%`)),
        h('div', { class: 'stat' }, h('span', {}, '颗粒尺度'), h('span', {}, String(s.grainScale))),
        h('div', { class: 'muted small', style: 'margin-top:8px' }, s.note),
      );
    });

    const tuned = state.stoneTune != null;

    root.append(
      h('div', { class: 'page-head' },
        h('h2', {}, '石料选择'),
        h('span', { class: 'sub' }, '硬度影响崩口剧烈程度，纹理进入刀痕与槽底粗糙感'),
      ),
      h('div', { class: 'card' },
        h('h3', {}, '石料目录'),
        h('div', { class: 'grid-3' }, ...cards),
      ),
      h('div', { class: 'card' },
        h('h3', {}, `当前石料：${stone.name}（刻制参数微调）`),
        tuned
          ? h('div', { class: 'alert alert-warn' }, '已偏离产地标准参数；订单会记录实际生效值。恢复标准参数请点右侧按钮。')
          : h('div', { class: 'alert alert-info' }, '当前为产地标准参数。拖动滑杆即产生微调副本，刻制结果随之改变。'),
        h('div', { class: 'grid-2' },
          slider('摩氏硬度', {
            min: 1, max: 5, step: 0.1, value: stone.hardness,
            format: (v) => v.toFixed(1),
            oninput: (v) => store.setStoneTune({ hardness: v }),
          }),
          slider('纹理强度', {
            min: 0, max: 1, step: 0.05, value: stone.texture,
            format: (v) => `${(v * 100) | 0}%`,
            oninput: (v) => store.setStoneTune({ texture: v }),
          }),
          slider('颗粒尺度', {
            min: 1, max: 12, step: 1, value: stone.grainScale,
            format: (v) => `${v} 格`,
            oninput: (v) => store.setStoneTune({ grainScale: v }),
          }),
          h('div', { class: 'row', style: 'align-items:center' },
            h('button', {
              class: 'ghost',
              disabled: !tuned,
              onclick: () => store.selectStone(state.stoneId),
            }, '恢复标准参数'),
          ),
        ),
      ),
    );
  }

  unsub = store.subscribe(rerender);
  rerender();
  return { render: () => root, dispose: unsub };
}
