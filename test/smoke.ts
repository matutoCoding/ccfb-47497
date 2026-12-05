/**
 * 端到端冒烟测试：自启 Vite + 真实 Chromium 加载应用，遍历六个页面，
 * 完成一次"刻制 → 三维渲染 → 钤印 → 订单"全流程，抓取控制台错误。
 * 运行：npm run smoke（或 npx tsx test/smoke.ts）
 */
import { chromium, type ConsoleMessage } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'vite';

const PORT = 5191;
const BASE = `http://localhost:${PORT}`;
const errors: string[] = [];
const routeNames: Record<string, string> = {
  drafts: '印稿', stones: '石料', knives: '刀法',
  carve: '刻制', seal: '钤印预览', orders: '订单',
};

/** 依次尝试本机可用的 Chromium 内核浏览器 */
function resolveExecutable(): string | undefined {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of candidates) if (existsSync(p)) return p;
  return undefined; // 回退到 Playwright 自带 Chromium
}

const server = await createServer({
  root: process.cwd(),
  server: { port: PORT },
  logLevel: 'error',
});
await server.listen();

const browser = await chromium.launch({
  executablePath: resolveExecutable(),
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox',
    '--no-sandbox',
  ],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
page.on('console', (m: ConsoleMessage) => {
  if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('crash', () => errors.push('page crash: 渲染进程崩溃（通常是 GPU/内存）'));

async function shot(name: string) {
  mkdirSync('tmp-shots', { recursive: true });
  await page.screenshot({ path: `tmp-shots/${name}.png` });
}
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForSelector('.card');
await shot('01-drafts');

// 1. 印稿页应有 20 张卡片
const cardCount = await page.locator('.card').count();
console.log('印稿卡片数 =', cardCount);
if (cardCount !== 20) throw new Error(`期望 20 方印稿，实际 ${cardCount}`);

// 细线预警应至少出现在一张卡片上（测试数据里有 0.35/0.45mm 细线）
const warnCount = await page.locator('.tag.warn').count();
console.log('细线预警标签数 =', warnCount);
if (warnCount < 1) throw new Error('细线预警未触发');

// 2. 遍历其余只读页面
for (const r of ['stones', 'knives']) {
  await page.goto(`${BASE}/#/${r}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.card');
  await shot(`02-${r}`);
  console.log(`${routeNames[r]}页卡片数 =`, await page.locator('.card').count());
}

// 3. 刻制页：执行刻制
await page.goto(`${BASE}/#/carve`, { waitUntil: 'networkidle' });
await page.waitForSelector('#btn-carve');
await shot('03-carve-before');
await page.click('#btn-carve');
await page.waitForFunction(
  () => document.querySelector('#carve-issues')?.textContent?.includes('宽度') ?? false,
  { timeout: 15000 },
);
await page.waitForTimeout(800); // 等 WebGL 出帧
await shot('04-carve-after');
const glOk = await page.evaluate(() => {
  const c = document.querySelector('#gl-canvas') as HTMLCanvasElement;
  return c && c.width > 0 && c.height > 0;
});
console.log('WebGL canvas 尺寸正常 =', glOk);
if (!glOk) throw new Error('WebGL 画布未初始化');

// 4. 钤印页
await page.goto(`${BASE}/#/seal`, { waitUntil: 'networkidle' });
await page.waitForSelector('.compare-grid .tile');
await page.waitForTimeout(500);
await shot('05-seal');
const tiles = await page.locator('.compare-grid .tile').count();
console.log('压力对比方块数 =', tiles);
if (tiles !== 4) throw new Error('应生成 4 方压力对比');

// 调滑杆：把压力拉到最高，应出现糊合或预警变化
await page.locator('input[type="range"]').first().fill('0.99');
await page.waitForTimeout(300);
const issueText = await page.locator('.issue-list').innerText();
console.log('高压预警区文本片段 =', issueText.slice(0, 80).replace(/\n/g, ' '));
await shot('06-seal-high-pressure');

// 5. 订单页：新建并保存
await page.goto(`${BASE}/#/orders`, { waitUntil: 'networkidle' });
await page.click('button.primary');
await page.waitForSelector('.modal');
await page.fill('input[placeholder="客户称呼"]', '冒烟测试客户');
await shot('07-order-modal');
await page.locator('.modal button.primary').click();
await page.waitForTimeout(400);
const orderRow = await page.locator('tbody tr').count();
console.log('订单行数 =', orderRow);
if (orderRow < 1) throw new Error('订单未保存成功');
await shot('08-orders');

// 6. 回到印稿页验证 IndexedDB 持久化（刷新后数据仍在）
await page.goto(`${BASE}/#/drafts`, { waitUntil: 'networkidle' });
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('.card');
const afterReload = await page.locator('.card').count();
console.log('刷新后印稿卡片数 =', afterReload);
if (afterReload !== 20) throw new Error(`刷新后期望 20 方，实际 ${afterReload}`);

if (errors.length) {
  console.error('控制台错误：');
  for (const e of errors) console.error(' -', e);
  await browser.close();
  await server.close();
  throw new Error(`发现 ${errors.length} 个控制台错误`);
}
console.log('\n✅ 冒烟测试全部通过，无控制台错误');
await browser.close();
await server.close();
