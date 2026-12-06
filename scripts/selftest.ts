/**
 * 核心算法自测（node --experimental-strip-types，无 DOM 依赖）
 * 运行：npm run selftest
 */
import { carveHeightField, summarizeHeight } from '../src/core/carve.ts';
import { chamferDistance, erode, zhangSuenSkeleton } from '../src/core/distance.ts';
import { measureLineWidth } from '../src/core/lineWidth.ts';
import { simulateImpression } from '../src/core/impression.ts';
import { Rng, fbm2D } from '../src/core/random.ts';
import { DEFAULT_KNIFE, DEFAULT_IMPRESSION } from '../src/state/store.ts';
import type { KnifeSpec } from '../src/core/types.ts';

let failures = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    console.log(`  ✓ ${name}`);
  } else {
    failures++;
    console.error(`  ✗ ${name} ${detail}`);
  }
}

// —— 1. RNG 确定性 ——
console.log('随机数：');
{
  const a = new Rng(12345);
  const b = new Rng(12345);
  const seqA = Array.from({ length: 100 }, () => a.next());
  const seqB = Array.from({ length: 100 }, () => b.next());
  check('同种子序列一致', seqA.every((v, i) => v === seqB[i]));
  check('输出落在 [0,1)', seqA.every((v) => v >= 0 && v < 1));
  const c = new Rng(999);
  const seqC = Array.from({ length: 100 }, () => c.next());
  check('不同种子序列不同', seqC.some((v, i) => v !== seqA[i]));
  check('fbm 有界 [-1.5,1.5]', Math.abs(fbm2D(3.2, 7.1, 7)) <= 1.5);
}

// —— 2. 距离变换 ——
console.log('距离变换：');
{
  const N = 10;
  const bin = new Uint8Array(N * N);
  // 中间 6x6 实心块
  for (let y = 2; y < 8; y++) for (let x = 2; x < 8; x++) bin[y * N + x] = 1;
  const dist = chamferDistance(bin, N);
  check('背景距离为 0', dist[0] === 0 && dist[N * N - 1] === 0);
  // 中心 (5,5) 到最近背景 (2,5) 正交距离 3
  check('块中心距离为 3', dist[(5 * N) + 5] === 3, `got ${dist[5 * N + 5]}`);
  // 边缘像素 (2,5) 到最近背景恰为 1 格
  check('块边缘距离为 1', dist[(2 * N) + 5] === 1, `got ${dist[2 * N + 5]}`);
  const eroded = erode(bin, N, 1.5);
  check('腐蚀后块缩小', eroded[(2 * N) + 5] === 0 && eroded[(5 * N) + 5] === 1,
    `edge=${eroded[2 * N + 5]} center=${eroded[5 * N + 5]}`);
}

// —— 3. 骨架 ——
console.log('Zhang-Suen 骨架：');
{
  const N = 20;
  const bin = new Uint8Array(N * N);
  // 宽 4 的横条
  for (let y = 8; y < 12; y++) for (let x = 2; x < 18; x++) bin[y * N + x] = 1;
  const sk = zhangSuenSkeleton(bin, N);
  const n = sk.reduce((a, b) => a + b, 0);
  check('骨架像素远少于原图', n > 0 && n < bin.reduce((a, b) => a + b, 0) / 2);
  // 宽 4 条带的中线在 y=9/10 之间，骨架会落在其中一行
  check('骨架位于条带中线附近', sk[9 * N + 10] === 1 || sk[10 * N + 10] === 1,
    `y9=${sk[9 * N + 10]} y10=${sk[10 * N + 10]}`);
}

// —— 4. 构造合成掩码并刻制 ——
console.log('刻制高度场：');
const N = 64;
// 凸起十字：一条横笔画 + 一条竖笔画，宽度 8 格
const mask = new Uint8Array(N * N);
for (let y = 28; y < 36; y++) for (let x = 8; x < 56; x++) mask[y * N + x] = 1;
for (let x = 28; x < 36; x++) for (let y = 8; y < 56; y++) mask[y * N + x] = 1;

{
  const knifeChong: KnifeSpec = { ...DEFAULT_KNIFE, technique: 'chong', seed: 42 };
  const hChong = carveHeightField({ N, raisedMask: mask, knife: knifeChong, hardness: 2.5, texture: 0.3, grainScale: 5 });
  check('高度场长度正确', hChong.length === N * N);
  check('高度全部在 [0,1]', hChong.every((v) => v >= 0 && v <= 1));
  const s = summarizeHeight(hChong);
  check('凸起均高 > 0.7', s.meanRaised > 0.7, `meanRaised=${s.meanRaised}`);
  check('槽底均高 < 0.3', s.meanGroove < 0.3, `meanGroove=${s.meanGroove}`);
  // 凸起中心应保持接近 1
  check('笔画中心接近印面高度', hChong[32 * N + 16] > 0.9, `h=${hChong[32 * N + 16]}`);
  // 远离笔画处应为 0 附近
  check('空白区被刻到槽底', hChong[2 * N + 2] < 0.15, `h=${hChong[2 * N + 2]}`);

  // 切刀同种子结果应与冲刀不同
  const knifeQie: KnifeSpec = { ...DEFAULT_KNIFE, technique: 'qie', seed: 42 };
  const hQie = carveHeightField({ N, raisedMask: mask, knife: knifeQie, hardness: 2.5, texture: 0.3, grainScale: 5 });
  let diff = 0;
  for (let i = 0; i < N * N; i++) if (Math.abs(hChong[i] - hQie[i]) > 1e-4) diff++;
  check('冲刀与切刀形貌不同', diff > N, `diff pixels=${diff}`);

  // 同参数可复现
  const hChong2 = carveHeightField({ N, raisedMask: mask, knife: knifeChong, hardness: 2.5, texture: 0.3, grainScale: 5 });
  check('同参数刻制可精确复现', hChong.every((v, i) => v === hChong2[i]));

  // 崩口强度为 0 时，边界更规整（边缘带高度应严格等于斜坡值）
  const knifeClean: KnifeSpec = { ...DEFAULT_KNIFE, technique: 'chong', chipStrength: 0, chipDensity: 0, seed: 42 };
  const hClean = carveHeightField({ N, raisedMask: mask, knife: knifeClean, hardness: 2.5, texture: 0, grainScale: 5 });
  check('无崩口无纹理时槽底严格为 0', hClean[2 * N + 2] === 0);
}

// —— 5. 线宽测量 ——
console.log('细线测量：');
{
  // 8 格宽笔画，印面 32mm，每格 0.5mm → 期望线宽约 4mm
  const rep = measureLineWidth(mask, N, 32, 'raised');
  check('检测到骨架', rep.skeletonPixels > 0, `n=${rep.skeletonPixels}`);
  check('最小线宽接近 4mm', Math.abs(rep.minWidthMm - 4) < 0.6, `min=${rep.minWidthMm}`);
  check('平均线宽接近 4mm', Math.abs(rep.avgWidthMm - 4) < 0.6, `avg=${rep.avgWidthMm}`);

  const empty = new Uint8Array(N * N);
  const repEmpty = measureLineWidth(empty, N, 32, 'raised');
  check('空掩码安全返回 0', repEmpty.skeletonPixels === 0 && repEmpty.minWidthMm === 0);
}

// —— 6. 钤印：一一对应与压力单调性 ——
console.log('钤印模拟：');
{
  const knife: KnifeSpec = { ...DEFAULT_KNIFE, seed: 42 };
  const height = carveHeightField({ N, raisedMask: mask, knife, hardness: 2.5, texture: 0.3, grainScale: 5 });

  const low = simulateImpression(height, N, { ...DEFAULT_IMPRESSION, pressure: 0.1, dryness: 0, seed: 1 }, 128);
  const high = simulateImpression(height, N, { ...DEFAULT_IMPRESSION, pressure: 0.95, dryness: 0, seed: 1 }, 128);
  check('重按覆盖率 >= 轻按', high.coverage >= low.coverage,
    `low=${low.coverage.toFixed(3)} high=${high.coverage.toFixed(3)}`);
  check('覆盖率在 (0,1)', low.coverage > 0 && high.coverage < 1);

  // 一一对应：槽底格（高度<阈值）在任何压力下都不得出现印泥红色主导
  // 取一个确定为槽底的位置 (2,2)，检查其输出颜色接近宣纸
  const outN = low.outN;
  function pixelAt(res: ReturnType<typeof simulateImpression>, gx: number, gy: number) {
    const ox = Math.floor((gx + 0.5) / N * outN);
    const oy = Math.floor((gy + 0.5) / N * outN);
    const i = (oy * outN + ox) * 4;
    return [res.rgba[i], res.rgba[i + 1], res.rgba[i + 2]];
  }
  const [pr, pg, pb] = pixelAt(high, 2, 2);
  check('槽底位置不着红（接近宣纸色）', pr > 200 && pg > 190 && pb > 170, `rgb=(${pr},${pg},${pb})`);
  // 笔画中心应显著偏红
  const [hr, hg] = pixelAt(high, 32, 16);
  check('凸起位置着朱砂红', hr > 150 && hg < 110, `rgb=(${hr},${hg})`);

  // 飞白降低平均着墨
  const dry = simulateImpression(height, N, { ...DEFAULT_IMPRESSION, pressure: 0.6, dryness: 0.95, seed: 1 }, 128);
  const wet = simulateImpression(height, N, { ...DEFAULT_IMPRESSION, pressure: 0.6, dryness: 0, seed: 1 }, 128);
  check('干泥平均着墨低于湿泥', dry.meanInk < wet.meanInk,
    `dry=${dry.meanInk.toFixed(3)} wet=${wet.meanInk.toFixed(3)}`);

  // 同 seed 可复现
  const again = simulateImpression(height, N, { ...DEFAULT_IMPRESSION, seed: 1 }, 128);
  const ref = simulateImpression(height, N, { ...DEFAULT_IMPRESSION, seed: 1 }, 128);
  check('钤印同参数可复现', again.rgba.every((v, i) => v === ref.rgba[i]));
}

console.log(failures === 0 ? '\n全部自测通过 ✅' : `\n${failures} 项失败 ❌`);
if (failures > 0) process.exit(1);
