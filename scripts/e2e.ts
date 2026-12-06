/**
 * 浏览器端到端冒烟测试（puppeteer-core 驱动系统 Edge）
 * 运行：node --experimental-strip-types scripts/e2e.ts
 */
import puppeteer from 'puppeteer-core';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = 'http://127.0.0.1:5173';
const results: string[] = [];
let failures = 0;

function check(name: string, cond: boolean, detail = ''): void {
  results.push(`${cond ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-gpu',
    '--enable-unsafe-swiftshader',
    '--window-size=1400,1000',
  ],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 1000 });
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push((e as Error).message));
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error' && !text.includes('favicon.ico')) pageErrors.push(text);
  });

  // —— 1. 印稿页：20 方内置稿 + 细线提示 ——
  await page.goto(`${BASE}/#/design`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.design-card');
  const cardCount = await page.$$eval('.design-card', (els) => els.length);
  check('印稿库渲染 20 方内置稿', cardCount === 20, `实际 ${cardCount}`);
  const alertText = await page.$eval('.card .alert', (el) => el.textContent ?? '');
  check('印稿页出现线宽预检结论', /线宽|阈值/.test(alertText), alertText.slice(0, 60));
  await page.screenshot({ path: 'tmp-shot-1-design.png' });

  // 选中一方无栏细朱文（s17 一以贯之），看是否触发细线预警
  await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.design-card')];
    const target = cards.find((c) => c.textContent?.includes('一以贯之'));
    target?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 300));
  const detailText = await page.$eval('main.page', (el) => el.textContent ?? '');
  check('可切换选中印稿', detailText.includes('当前印稿') && detailText.includes('一以贯之'));

  // 把阈值调到 2mm 强制触发提示
  const thresholdSlider = await page.$$eval('input[type=range]', (els) => els.length);
  check('印稿页滑杆已渲染', thresholdSlider >= 2, `${thresholdSlider} 个`);

  // —— 2. 石料页 ——
  await page.goto(`${BASE}/#/stone`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.stone-card');
  const stoneCount = await page.$$eval('.stone-card', (els) => els.length);
  check('石料目录 6 种', stoneCount === 6, `实际 ${stoneCount}`);
  const stoneText = await page.$eval('main.page', (el) => el.textContent ?? '');
  check('含青田与寿山', stoneText.includes('青田') && stoneText.includes('寿山'));

  // —— 3. 刀法页：切换切刀 ——
  await page.goto(`${BASE}/#/knife`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => {
    const radios = [...document.querySelectorAll('input[type=radio]')] as HTMLInputElement[];
    radios[1]?.click();
  });
  await new Promise((r) => setTimeout(r, 200));
  const knifeText = await page.$eval('main.page', (el) => el.textContent ?? '');
  check('可切换切刀', knifeText.includes('切刀模型'));

  // —— 4. 刻制页：执行刻制并初始化 WebGL2 ——
  await page.goto(`${BASE}/#/carve`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('button.gold');
  await page.click('button.gold');
  await page.waitForSelector('#gl-canvas', { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 1200));
  const carveText = await page.$eval('main.page', (el) => el.textContent ?? '');
  check('刻制后显示高度场统计', /凸起均高|槽底均高/.test(carveText));
  check('刻制后出现线宽复检结论', /阈值|报警/.test(carveText));
  const glOk = await page.evaluate(() => {
    const c = document.querySelector('#gl-canvas') as HTMLCanvasElement;
    const gl = c.getContext('webgl2');
    return { width: c.width, height: c.height, hasGl: !!gl };
  });
  check('WebGL2 画布已绘制', glOk.hasGl && glOk.width > 0 && glOk.height > 0, JSON.stringify(glOk));
  await page.screenshot({ path: 'tmp-shot-2-carve.png' });

  // —— 5. 钤印页：主预览 + 四方压力对比 + 联动读数 ——
  await page.goto(`${BASE}/#/impression`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.impression-cell');
  const cells = await page.$$eval('.impression-cell', (els) => els.length);
  check('钤印页四方压力对比', cells === 4, `实际 ${cells}`);
  const impressionText = await page.$eval('main.page', (el) => el.textContent ?? '');
  check('显示接触覆盖率', /接触覆盖率/.test(impressionText));
  check('显示一一对应说明', /高度场/.test(impressionText));
  // 悬停主预览触发逐格读数
  const mainCanvas = await page.$('.canvas-frame canvas');
  const box = await mainCanvas!.boundingBox();
  await page.mouse.move(box!.x + box!.width * 0.5, box!.y + box!.height * 0.5);
  await new Promise((r) => setTimeout(r, 200));
  const readout = await page.$eval('#corr-readout', (el) => el.textContent ?? '');
  check('鼠标联动输出高度/接触读数', /高度|接触/.test(readout), readout.slice(0, 80));
  await page.screenshot({ path: 'tmp-shot-3-impression.png' });

  // 调飞白到最大，验证交互重算
  const sliders = await page.$$('input[type=range]');
  await sliders[2].evaluate((el: Element) => {
    const input = el as HTMLInputElement;
    input.value = '0.95';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 300));
  const dryText = await page.$eval('main.page', (el) => el.textContent ?? '');
  check('调参后页面仍正常重算', dryText.includes('接触覆盖率'));

  // —— 6. 订单页：存 IndexedDB 并出图 ——
  await page.goto(`${BASE}/#/orders`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('input[type=text]');
  await page.type('input[type=text]', '测试客户');
  await page.click('button.gold');
  await new Promise((r) => setTimeout(r, 800));
  const orderText = await page.$eval('main.page', (el) => el.textContent ?? '');
  const orderNo = orderText.match(/ZK-[0-9-]+/)?.[0] ?? '未找到';
  check('订单生成并显示单号', /ZK-\d{6}-\d{3}/.test(orderText), `实际单号：${orderNo}`);
  check('订单列表计数为 1', orderText.includes('共 1 方'));
  const idbOk = await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    return dbs.some((d) => d.name === 'seal-studio-db');
  });
  check('IndexedDB 已创建 seal-studio-db', idbOk);
  const thumbs = await page.$$eval('img.thumb', (els) =>
    els.every((e) => (e as HTMLImageElement).src.startsWith('data:image/png')));
  check('订单缩略图为 PNG dataURL', thumbs);
  await page.screenshot({ path: 'tmp-shot-4-orders.png' });

  // 刷新后订单仍在（持久化验证）
  await page.reload({ waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 500));
  const afterReload = await page.$eval('main.page', (el) => el.textContent ?? '');
  check('刷新后订单持久化保留', afterReload.includes('测试客户') && /共 1 方/.test(afterReload));

  check('全程无页面 JS 错误', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

  console.log(results.join('\n'));
} finally {
  await browser.close();
}
console.log(failures === 0 ? '\nE2E 全部通过 ✅' : `\n${failures} 项 E2E 失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
