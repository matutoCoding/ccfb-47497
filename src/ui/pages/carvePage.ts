import { carveHeightField, summarizeHeight } from '../../core/carve.ts';
import { getDesignMask, getDesignReports } from './designPage.ts';
import { findDesign, effectiveStone, store } from '../../state/store.ts';
import { h, toast } from '../dom.ts';
import { SurfaceRenderer } from '../../webgl/surface3d.ts';
import { renderMaskPreview } from '../../core/glyph.ts';
import { measureLineWidth } from '../../core/lineWidth.ts';
import type { LineWidthReport } from '../../core/types.ts';
import type { PageModule } from '../router.ts';

export function createPage(): PageModule {
  const root = h('div');
  let renderer: SurfaceRenderer | null = null;
  let unsub = () => {};
  let disposed = false;

  function doCarve(): void {
    const design = findDesign(store.state.designId);
    if (!design) return toast('请先在印稿页选择印稿', 'warn');
    const stone = effectiveStone();
    const mask = getDesignMask(design);
    const height = carveHeightField({
      N: design.gridN,
      raisedMask: mask,
      knife: { ...store.state.knife },
      hardness: stone.hardness,
      texture: stone.texture,
      grainScale: stone.grainScale,
    });
    store.setCarve({
      designId: design.id,
      stoneId: stone.id,
      knife: { ...store.state.knife },
      gridN: design.gridN,
      height,
      raisedMask: mask,
      createdAt: Date.now(),
      paramsSnapshot: {
        design: { ...design },
        stone: { ...stone },
        sealSizeMm: store.state.sealSizeMm,
      },
    });
    toast('刻制完成，高度场已生成（三维与钤印共用此数据）', 'ok');
  }

  function rerender(): void {
    if (disposed) return;
    root.innerHTML = '';
    const state = store.state;
    const design = findDesign(state.designId);
    const stone = effectiveStone();
    const carve = state.carve;
    const stale = carve != null && carve.designId !== state.designId;

    const head = h('div', { class: 'page-head' },
      h('h2', {}, '刻制'),
      h('span', { class: 'sub' }, '印稿掩码 → 冲/切刀扰动 + 距离场斜坡 → 唯一高度场'),
    );

    const info = h('div', { class: 'card' },
      h('h3', {}, '刻制工单'),
      h('div', { class: 'kv' },
        h('span', { class: 'k' }, '印稿'), h('span', {}, design?.name ?? '—'),
        h('span', { class: 'k' }, '石料'), h('span', {}, stone.name),
        h('span', { class: 'k' }, '刀法'), h('span', {}, state.knife.technique === 'chong' ? '冲刀' : '切刀'),
        h('span', { class: 'k' }, '崩口'), h('span', {}, `强度 ${(state.knife.chipStrength * 100) | 0}% · 密度 ${(state.knife.chipDensity * 100) | 0}%`),
        h('span', { class: 'k' }, '种子'), h('span', {}, String(state.knife.seed)),
      ),
      h('div', { class: 'row', style: 'margin-top:14px' },
        h('button', { class: 'gold', onclick: doCarve }, carve ? '重新刻制' : '开始刻制'),
        h('a', { href: '#/design' }, h('button', { class: 'ghost' }, '去换印稿')),
        h('a', { href: '#/knife' }, h('button', { class: 'ghost' }, '去调刀法')),
        stale ? h('span', { class: 'alert alert-warn', style: 'padding:4px 10px' }, '参数已变更，请重新刻制') : null,
      ),
    );

    if (!carve || stale) {
      root.append(head, info, h('div', { class: 'card muted' }, '尚未刻制或参数已过期，点击「开始刻制」生成高度场。'));
      return;
    }

    // —— 刻后细线复检：在实际高度场上按接触阈值二值化后测量 ——
    const threshold = state.minLineThresholdMm;
    const contactBinary = new Uint8Array(carve.gridN * carve.gridN);
    for (let i = 0; i < carve.gridN * carve.gridN; i++) {
      contactBinary[i] = carve.height[i] >= 0.85 ? 1 : 0;
    }
    const raisedReport = measureLineWidth(contactBinary, carve.gridN, state.sealSizeMm, 'raised');
    const grooveBinary = new Uint8Array(carve.gridN * carve.gridN);
    for (let i = 0; i < carve.gridN * carve.gridN; i++) grooveBinary[i] = contactBinary[i] ? 0 : 1;
    const grooveReport = measureLineWidth(grooveBinary, carve.gridN, state.sealSizeMm, 'groove');

    const designReports = design ? getDesignReports(design) : null;
    const warnLines: string[] = [];
    if (design && designReports) {
      if (design.mode !== 'bai' && raisedReport.skeletonPixels && raisedReport.minWidthMm < threshold) {
        warnLines.push(`刻后凸起笔画最细处 ${raisedReport.minWidthMm.toFixed(2)}mm（稿面 ${designReports.raised.minWidthMm.toFixed(2)}mm），崩口已让细线低于阈值 ${threshold.toFixed(1)}mm`);
      }
      if (design.mode !== 'zhu' && grooveReport.skeletonPixels && grooveReport.minWidthMm < threshold) {
        warnLines.push(`刻后刻槽最细处 ${grooveReport.minWidthMm.toFixed(2)}mm（稿面 ${designReports.groove.minWidthMm.toFixed(2)}mm），低于阈值 ${threshold.toFixed(1)}mm，白文可能糊连`);
      }
    }

    const stats = summarizeHeight(carve.height);
    const maskView = renderMaskPreview(carve.raisedMask, carve.gridN, 240);

    // 2D 高度场热力图：canvas 双线性放大，正俯视时干净无条纹
    const heatCanvas = document.createElement('canvas');
    heatCanvas.id = 'heat-canvas';
    heatCanvas.width = carve.gridN;
    heatCanvas.height = carve.gridN;
    heatCanvas.style.cssText = 'width:100%;aspect-ratio:1;display:none;border-radius:8px';
    const hctx = heatCanvas.getContext('2d')!;
    const himg = hctx.createImageData(carve.gridN, carve.gridN);
    const [sr, sg, sb] = stone.baseColor;
    for (let i = 0; i < carve.gridN * carve.gridN; i++) {
      const v = carve.height[i];
      const t = Math.max(0, Math.min(1, (v - 0.12) / 0.85));
      // 深褐槽底 → 石料本色凸起
      himg.data[i * 4] = 30 + t * (sr * 255 - 30);
      himg.data[i * 4 + 1] = 23 + t * (sg * 255 - 23);
      himg.data[i * 4 + 2] = 16 + t * (sb * 255 - 16);
      himg.data[i * 4 + 3] = 255;
    }
    hctx.putImageData(himg, 0, 0);
    // 放大到显示尺寸（双线性，平滑）
    const heatBig = document.createElement('canvas');
    heatBig.id = 'heat-big';
    heatBig.width = 480;
    heatBig.height = 480;
    heatBig.style.cssText = 'width:100%;aspect-ratio:1;border-radius:8px';
    const hbctx = heatBig.getContext('2d')!;
    hbctx.imageSmoothingEnabled = true;
    hbctx.imageSmoothingQuality = 'high';
    hbctx.drawImage(heatCanvas, 0, 0, 480, 480);

    const surfaceCard = h('div', { class: 'card' },
      h('h3', {}, '印面三维（高度场）'),
      h('div', { class: 'row', style: 'margin-bottom:10px' },
        h('button', { class: 'row-btn', id: 'view-top' }, '正俯视（看深浅）'),
        h('button', { class: 'row-btn ghost', id: 'view-persp' }, '斜视（看立体）'),
      ),
      h('div', { class: 'canvas-frame', id: 'gl-wrap' },
        h('canvas', { id: 'gl-canvas', style: 'height:420px;display:none' }),
        heatBig,
        h('span', { class: 'hint' }, '斜视可拖拽旋转 · 滚轮调起伏 · 亮色=凸起印面 暗色=槽底')),
    );

    const sideCard = h('div', { class: 'card' },
      h('h3', {}, '高度场与线宽复检'),
      h('div', { class: 'kv' },
        h('span', { class: 'k' }, '分辨率'), h('span', {}, `${carve.gridN}² = ${carve.gridN * carve.gridN} 格`),
        h('span', { class: 'k' }, '凸起均高'), h('span', {}, stats.meanRaised.toFixed(3)),
        h('span', { class: 'k' }, '槽底均高'), h('span', {}, stats.meanGroove.toFixed(3)),
        h('span', { class: 'k' }, '最大深度'), h('span', {}, `${((1 - stats.min) * state.sealSizeMm * 0.08).toFixed(2)} mm（视觉折算）`),
        h('span', { class: 'k' }, '刻后凸起最细'), h('span', {}, `${raisedReport.minWidthMm.toFixed(2)} mm`),
        h('span', { class: 'k' }, '刻后刻槽最细'), h('span', {}, `${grooveReport.minWidthMm.toFixed(2)} mm`),
      ),
      h('div', { style: 'margin-top:12px;max-width:240px' },
        h('div', { class: 'muted small', style: 'margin-bottom:4px' }, '凸起掩码（刻制依据）'),
        maskView,
      ),
      warnLines.length
        ? h('div', { class: 'alert alert-danger', style: 'margin-top:12px' },
            h('strong', {}, '⚠ 刻后细线报警：'),
            h('div', {}, warnLines.join('；')),
          )
        : h('div', { class: 'alert alert-ok', style: 'margin-top:12px' },
            `刻后线宽全部高于阈值 ${threshold.toFixed(1)}mm，可进入钤印预览`),
      h('div', { class: 'row', style: 'margin-top:12px' },
        h('a', { href: '#/impression' }, h('button', { class: 'gold' }, '前往钤印预览 →')),
      ),
    );

    root.append(head, info, h('div', { class: 'grid-2' }, surfaceCard, sideCard));

    // 初始化 WebGL2（DOM 挂载后）
    requestAnimationFrame(() => {
      const canvas = document.getElementById('gl-canvas') as HTMLCanvasElement | null;
      if (!canvas || disposed) return;
      try {
        renderer?.dispose();
        renderer = new SurfaceRenderer(canvas, stone);
        renderer.setPerspectiveView();
        renderer.updateHeight(carve.height, carve.gridN);
        renderer.startLoop();

        const glWrap = document.getElementById('gl-canvas') as HTMLCanvasElement;
        const heatEl = document.getElementById('heat-big') as HTMLCanvasElement;
        const topBtn = document.getElementById('view-top') as HTMLButtonElement;
        const perspBtn = document.getElementById('view-persp') as HTMLButtonElement;
        topBtn.addEventListener('click', () => {
          glWrap.style.display = 'none';
          heatEl.style.display = 'block';
          topBtn.className = 'row-btn';
          perspBtn.className = 'row-btn ghost';
        });
        perspBtn.addEventListener('click', () => {
          glWrap.style.display = 'block';
          heatEl.style.display = 'none';
          perspBtn.className = 'row-btn';
          topBtn.className = 'row-btn ghost';
          renderer?.setPerspectiveView();
        });
      } catch (err) {
        toast(`WebGL2 初始化失败：${(err as Error).message}`, 'error');
      }
    });
  }

  unsub = store.subscribe(rerender);
  rerender();

  return {
    render: () => root,
    dispose: () => {
      disposed = true;
      unsub();
      renderer?.dispose();
      renderer = null;
    },
  };
}

export type { LineWidthReport };
