import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchBrowser, eventually } from './playwright.mjs';
import { mockModel } from './model-fixture.mjs';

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
  browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 960 }, acceptDownloads: true });
  let page = await context.newPage();
  const issues = [];
  page.on('pageerror', (error) => issues.push(error.message));
  await page.goto(base);
  await page.getByRole('link', { name: 'AI 生成' }).click();
  await page.getByLabel('你的战术需求').fill(prompt);
  await page.getByRole('button', { name: '生成战术应用' }).click();
  const frame = page.frameLocator('iframe[title="战术应用预览"]');
  await frame.getByRole('button', { name: '3 · 反切接球' }).click();
  assert.equal(await frame.locator('[data-player]').count(), 10);
  assert.match(await frame.locator('#possession').innerText(), /2 号持球/);
  assert.match(await frame.locator('#clock').innerText(), /2\.0 \/ 2\.0 s/);
  await frame.getByRole('button', { name: '后退 0.1 秒' }).click();
  assert.match(await frame.locator('#clock').innerText(), /1\.9 \/ 2\.0 s/);
  assert.deepEqual(seen, [{ request: '/responses', prompt }]);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 HTML' }).click();
  const archive = await downloaded;
  const portablePath = join(temporary, archive.suggestedFilename());
  await archive.saveAs(portablePath);
  const portable = await context.newPage();
  await portable.goto(pathToFileURL(portablePath).href);
  await portable.getByRole('button', { name: '2 · 沿底线反切' }).click();
  assert.equal(await portable.locator('[data-player]').count(), 10);
  assert.match(await portable.locator('#source').innerText(), /AI 生成/);
  await portable.close();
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
