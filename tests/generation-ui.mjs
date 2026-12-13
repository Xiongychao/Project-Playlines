import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchBrowser, eventually } from './playwright.mjs';
import { mockModel } from './model-fixture.mjs';
import { assertCourt, courtMeasure } from './court-checks.mjs';

const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const screenshots = process.env.PLAYLINES_SCREENSHOTS;

async function checkCourt(svg, minimumWidth) {
  assertCourt(await courtMeasure(svg), 'half');
  const layout = await svg.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const stage = element.parentElement.getBoundingClientRect();
    const { x, y, width, height } = element.viewBox.baseVal;
    const transform = element.getScreenCTM();
    const corners = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]]
      .map(([left, top]) => new DOMPoint(left, top).matrixTransform(transform));
    const scaleX = Math.hypot(transform.a, transform.b);
    const scaleY = Math.hypot(transform.c, transform.d);
    const root = element.ownerDocument.documentElement;
    const input = element.ownerDocument.querySelector('.transport input');
    return {
      width: width * scaleX,
      height: height * scaleY,
      scaleDifference: Math.abs(scaleX - scaleY) / Math.max(scaleX, scaleY),
      contained: corners.every(({ x: left, y: top }) =>
        left >= box.left - 1 && left <= box.right + 1 && top >= box.top - 1 && top <= box.bottom + 1),
      heightDifference: Math.abs(stage.height - height * scaleY),
      horizontalOverflow: root.scrollWidth - root.clientWidth,
      touchTargets: [input, ...element.ownerDocument.querySelectorAll('.transport button')].map((control) => {
        const rect = control.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }),
    };
  });
  assert.ok(layout.width >= minimumWidth, `drawn court is ${layout.width.toFixed(1)} px wide`);
  assert.ok(layout.scaleDifference <= .01, 'court scales equally along both axes');
  assert.ok(layout.contained, 'all four projected viewBox corners fit within the visible SVG');
  assert.ok(layout.heightDifference <= 2, 'court stage height follows the drawn court');
  assert.ok(layout.horizontalOverflow <= 1, 'no horizontal overflow in the replay');
  return layout;
}

function checkTouchTargets(layout) {
  for (const { width, height } of layout.touchTargets) {
    assert.ok(width >= 44 && height >= 44, `touch target is ${width.toFixed(1)} × ${height.toFixed(1)} px`);
  }
}

async function checkPhoneIframe(page) {
  const frames = await page.locator('.creator-result').evaluate((result) => {
    const card = result.getBoundingClientRect();
    const frame = result.querySelector('iframe').getBoundingClientRect();
    const title = result.querySelector('h2').getBoundingClientRect();
    const style = getComputedStyle(result);
    const innerLeft = card.left + parseFloat(style.borderLeftWidth);
    const innerRight = card.right - parseFloat(style.borderRightWidth);
    return { frameLeft: frame.left - innerLeft, frameRight: innerRight - frame.right, titleLeft: title.left - innerLeft };
  });
  assert.ok(Math.abs(frames.frameLeft) <= 1 && Math.abs(frames.frameRight) <= 1, 'iframe spans both inner edges of the result card');
  assert.ok(frames.titleLeft >= 12, 'result title retains its inset');
}

const prompt = '左侧底线反切，让进攻 2 号在近侧接到 1 号的回传。不做挡拆。';
const seen = [];
const model = await mockModel((request, body) => seen.push({ request: request.url, prompt: body.input }));
const reservation = createServer().listen(0, '127.0.0.1');
await once(reservation, 'listening');
const port = reservation.address().port;
await new Promise((resolve) => reservation.close(resolve));
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('..', import.meta.url),
  env: {
    ...process.env, PORT: String(port), HOST: '127.0.0.1',
    PLAYLINES_AI_BASE_URL: model.url, PLAYLINES_AI_API_KEY: 'browser-test-only'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});
const diagnostics = [];
server.stderr.on('data', (chunk) => diagnostics.push(String(chunk)));
const temporary = await mkdtemp(join(tmpdir(), 'playlines-generation-'));
let browser;
try {
  await eventually(async () => assert.equal((await fetch(base)).status, 200), 10_000);
  if (screenshots) await mkdir(screenshots, { recursive: true });
  browser = await launchBrowser();
  const context = await browser.newContext({ viewport: desktop, acceptDownloads: true });
  let page = await context.newPage();
  const issues = [];
  page.on('pageerror', (error) => issues.push(error.message));
  await page.goto(base);
  await page.getByRole('link', { name: 'AI 生成' }).click();
  await page.getByLabel('你的战术需求').fill(prompt);
  await page.getByRole('button', { name: '生成战术应用' }).click();
  const frame = page.frameLocator('iframe[title="战术应用预览"]');
  await frame.locator('#ready').waitFor();
  const third = frame.getByRole('button', { name: '3 · 反切接球' });
  await third.click();
  await eventually(async () => {
    assert.equal(await third.getAttribute('aria-pressed'), 'true');
    assert.equal(await frame.locator('[data-player]').count(), 10);
    assert.match(await frame.locator('#possession').innerText(), /2 号持球/);
    assert.match(await frame.locator('#clock').innerText(), /8\.000 \/ 8\.000 s/);
  });
  await frame.getByRole('button', { name: '后退 0.1 秒' }).click();
  assert.match(await frame.locator('#clock').innerText(), /7\.900 \/ 8\.000 s/);
  const desktopPreview = await checkCourt(frame.locator('#court svg'), 500);
  if (screenshots) await page.locator('.creator-result').screenshot({ path: join(screenshots, 'ai-preview-1440.png') });
  await page.setViewportSize(phone);
  await checkPhoneIframe(page);
  const phonePreview = await checkCourt(frame.locator('#court svg'), 330);
  checkTouchTargets(phonePreview);
  await page.locator('iframe[title="战术应用预览"]').evaluate(node => node.scrollIntoView({ block:'center' }));
  const next = frame.getByRole('button', { name: '前进 0.1 秒' });
  await next.scrollIntoViewIfNeeded();
  await next.click();
  await eventually(async () => assert.match(await frame.locator('#clock').innerText(), /8\.000 \/ 8\.000 s/));
  if (screenshots) await page.locator('.creator-result').screenshot({ path: join(screenshots, 'ai-preview-390.png') });
  assert.deepEqual(seen, [{ request: '/responses', prompt }]);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 HTML' }).click();
  const archive = await downloaded;
  const portablePath = join(temporary, archive.suggestedFilename());
  await archive.saveAs(portablePath);
  const portableContext = await browser.newContext({ viewport: desktop, offline: true });
  const portable = await portableContext.newPage();
  await portable.goto(pathToFileURL(portablePath).href);
  await portable.getByRole('button', { name: '2 · 沿底线反切' }).click();
  assert.equal(await portable.locator('[data-player]').count(), 10);
  assert.match(await portable.locator('#source').innerText(), /AI 生成/);
  const desktopExport = await checkCourt(portable.locator('#court svg'), 500);
  await portable.getByRole('button', { name: '前进 0.1 秒' }).click();
  assert.match(await portable.locator('#clock').innerText(), /4\.100 \/ 8\.000 s/);
  if (screenshots) await portable.screenshot({ path: join(screenshots, 'ai-export-1440.png'), fullPage: true });
  await portable.setViewportSize(phone);
  const phoneExport = await checkCourt(portable.locator('#court svg'), 330);
  checkTouchTargets(phoneExport);
  await portable.getByRole('button', { name: '后退 0.1 秒' }).click();
  assert.match(await portable.locator('#clock').innerText(), /4\.000 \/ 8\.000 s/);
  if (screenshots) await portable.screenshot({ path: join(screenshots, 'ai-export-390.png'), fullPage: true });
  await portableContext.close();
  await page.getByRole('button', { name: '在画板中编辑' }).click();
  await page.waitForURL('**#editor?*');
  assert.equal(await page.locator('.ed-court [data-player]').count(), 10);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.close();
  await context.setOffline(true);
  page = await context.newPage();
  await page.goto(`${base}/#generate`);
  assert.equal(await page.getByLabel('你的战术需求').inputValue(), prompt);
  await page.frameLocator('iframe').getByRole('button', { name: '3 · 反切接球' }).click();
  await page.getByRole('button', { name: '查看离线示例' }).click();
  await page.frameLocator('iframe').getByRole('button', { name: '前进 0.1 秒' }).click();
  assert.match(await page.locator('.creator-result small').innerText(), /离线示例/);
  assert.deepEqual(issues, []);
  const measured = ({ width, height }) => `${width.toFixed(1)} × ${height.toFixed(1)} px`;
  console.log(`AI preview desktop ${measured(desktopPreview)}, phone ${measured(phonePreview)}. Offline HTML desktop ${measured(desktopExport)}, phone ${measured(phoneExport)}.`);
  console.log('PASS — fresh prompt, real server with model test double, sandbox interaction, standalone HTML, editor import, offline reopen, labeled example');
} catch (error) {
  if (diagnostics.length) console.error(diagnostics.join(''));
  throw error;
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill();
    await once(server, 'exit');
  }
  await model.close();
  await rm(temporary, { recursive: true, force: true });
}
