import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { eventually, launchBrowser } from '../playwright.mjs';
import { seed } from './fixtures.mjs';

const environments = {
  D: { width: 1440, height: 900 },
  P: { width: 390, height: 844 },
  L: { width: 844, height: 390 },
};
const historyItem = (page) => page.evaluate(() => ({ url: location.href, length: history.length, state: history.state }));
const storedRecords = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('playlines-v1')));
const ed = (page, command) => page.locator(`[data-ed="${command}"]`);
const expectFocus = (locator) => eventually(async () => assert.ok(await locator.evaluate(node => node === document.activeElement)));

async function buildRevision(origin) {
  const response = await fetch(new URL('sw.js', origin));
  assert.equal(response.status, 200);
  const buildId = (await response.text()).match(/const cacheName = cachePrefix \+ '([^']+)'/)?.[1];
  assert.ok(buildId, 'Read the candidate build revision');
  return buildId;
}

async function legend({ page, hit, origin, environmentId, shot }) {
  await page.goto(new URL('#teaching', origin).href);
  await hit(page.getByRole('link', { name: '动作图例', exact: true }));
  const filter = page.getByRole('button', { name: '防守动作', exact: true });
  await hit(filter);
  const marker = page.locator('[data-legend-item]').filter({ has: page.getByText('绕后', { exact: true }) });
  await marker.scrollIntoViewIfNeeded();
  const before = await historyItem(page);
  const beforeScroll = await page.evaluate(() => scrollY);
  const markerId = await marker.getAttribute('data-legend-item');
  const samples = [];
  const methods = environmentId === 'D' ? ['button', 'Escape'] : ['button'];
  for (const method of methods) {
    await hit(marker);
    const modal = page.getByRole('dialog', { name: '绕后', exact: true });
    await modal.waitFor();
    assert.equal(await modal.locator('.court-legend-large svg').count(), 1);
    assert.equal(await modal.locator('[data-legend-code]').innerText(), '短墙的靠篮侧');
    await shot(`legend-${method}-open`);
    if (method === 'Escape') await page.keyboard.press('Escape');
    else await hit(modal.getByRole('button', { name: '关闭图示', exact: true }));
    await modal.waitFor({ state: 'hidden' });
    const after = await historyItem(page);
    assert.deepEqual(after, before);
    assert.equal(await filter.getAttribute('aria-pressed'), 'true');
    assert.equal(await marker.getAttribute('data-legend-item'), markerId);
    if (environmentId === 'D') await expectFocus(marker);
    const afterScroll = await page.evaluate(() => scrollY);
    assert.ok(Math.abs(afterScroll - beforeScroll) <= 2, `Legend scroll: ${beforeScroll} → ${afterScroll}`);
    samples.push({ method, beforeScroll, afterScroll, history: after, filter: 'defense', markerId,
      focused: await marker.evaluate(node => node === document.activeElement) });
    await shot(`legend-${method}-closed`);
  }
  await page.evaluate(() => history.back());
  await page.getByRole('heading', { name: '教学库', exact: true, level: 1 }).waitFor();
  assert.equal(new URL(page.url()).hash, '#teaching');
  return { samples, oneHistoryBack: page.url() };
}

async function personal({ page, hit, origin, environmentId, shot }) {
  await page.goto(new URL('#personal', origin).href);
  const query = page.getByRole('searchbox', { name: '搜索', exact: true });
  await query.fill('验收');
  const saved = page.getByRole('button', { name: '已保存', exact: true });
  await hit(saved);
  const trigger = page.getByRole('button', { name: '管理 验收挡拆', exact: true });
  await trigger.scrollIntoViewIfNeeded();
  const before = await historyItem(page);
  const records = await storedRecords(page);
  const visibleIds = () => page.locator('#library-results [data-menu]').evaluateAll(cards => cards.map(card => card.dataset.menu));
  const ids = await visibleIds();
  assert.deepEqual(ids, ['qa-pnr', 'qa-second']);
  const samples = [];
  const methods = environmentId === 'D' ? ['button', 'Escape'] : ['button'];
  for (const action of ['delete', 'rename']) {
    for (const method of methods) {
      await hit(trigger);
      const menu = page.getByRole('menu');
      assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
      await hit(menu.getByRole('menuitem', { name: action === 'delete' ? '删除' : '重命名', exact: true }));
      const modal = page.getByRole('dialog', { name: action === 'delete' ? '删除战术' : '重命名战术', exact: true });
      await modal.waitFor();
      assert.equal(await menu.count(), 0);
      if (action === 'rename') {
        const input = modal.getByRole('textbox', { name: '战术名称' });
        assert.equal(await input.inputValue(), '验收挡拆');
        await input.fill(`取消试填 ${environmentId} ${method}`);
      } else {
        assert.match(await modal.innerText(), /验收挡拆/);
        assert.ok(await modal.getByRole('button', { name: '删除战术', exact: true }).isEnabled());
      }
      await shot(`personal-${action}-${method}-open`);
      if (method === 'Escape') await page.keyboard.press('Escape');
      else await hit(modal.getByRole('button', { name: '取消', exact: true }));
      await modal.waitFor({ state: 'hidden' });
      assert.deepEqual(await historyItem(page), before);
      assert.deepEqual(await storedRecords(page), records);
      assert.deepEqual(await visibleIds(), ids);
      assert.equal(await query.inputValue(), '验收');
      assert.equal(await saved.getAttribute('aria-pressed'), 'true');
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
      if (environmentId === 'D') await expectFocus(trigger);
      samples.push({ action, method, history: before, visibleIds: ids, query: '验收', filter: 'saved',
        recordsUnchanged: true, focused: await trigger.evaluate(node => node === document.activeElement) });
      await shot(`personal-${action}-${method}-closed`);
    }
  }
  return samples;
}

async function editor({ page, hit, origin, environmentId, shot }) {
  await page.goto(new URL('#personal', origin).href);
  await hit(page.locator('.card-open[href="#player?id=qa-pnr"]'));
  await hit(page.getByRole('button', { name: '继续编辑', exact: true }));
  await ed(page, 'frame:1').waitFor();
  await hit(ed(page, 'frame:1'));
  await hit(ed(page, 'select:o4'));
  const before = await historyItem(page);
  const records = await storedRecords(page);
  const editorState = () => page.locator('.pl-editor').evaluate(root => ({
    frame: root.querySelector('[data-ed^="frame:"][aria-current="step"]').dataset.ed,
    player: root.querySelector('[data-roster].active').dataset.roster,
    tool: root.querySelector('[data-ed^="tool:"][aria-pressed="true"]').dataset.ed,
    title: root.querySelector('h1').innerText,
  }));
  const original = await editorState();
  assert.equal(original.frame, 'frame:1');
  assert.equal(original.player, 'o4');
  const samples = [];
  const methods = environmentId === 'D' ? ['button', 'Escape'] : ['button'];
  const layers = [
    { command: 'save', title: '保存战术', close: '返回画板' },
    { command: 'branch', title: '新增防守情景', close: '取消' },
  ];
  for (const layer of layers) {
    const trigger = ed(page, layer.command);
    for (const method of methods) {
      await hit(trigger);
      const modal = page.getByRole('dialog', { name: layer.title, exact: true });
      await modal.waitFor();
      await shot(`editor-${layer.command}-${method}-open`);
      if (method === 'Escape') await page.keyboard.press('Escape');
      else await hit(modal.getByRole('button', { name: layer.close, exact: true }));
      await modal.waitFor({ state: 'hidden' });
      assert.deepEqual(await editorState(), original);
      assert.deepEqual(await historyItem(page), before);
      assert.deepEqual(await storedRecords(page), records);
      if (environmentId === 'D') await expectFocus(trigger);
      samples.push({ layer: layer.command, method, state: original, history: before, recordsUnchanged: true,
        focused: await trigger.evaluate(node => node === document.activeElement) });
      await shot(`editor-${layer.command}-${method}-closed`);
    }
  }
  return samples;
}

export async function runModalSupplement({ origin = process.env.PLAYLINES_URL || 'http://127.0.0.1:4392/',
  output = process.env.PLAYLINES_QA_OUT || 'test-results/navigation', browser: shared } = {}) {
  await mkdir(output, { recursive: true });
  const buildId = await buildRevision(origin);
  const browser = shared || await launchBrowser();
  const rows = [];
  try {
    for (const [environmentId, viewport] of Object.entries(environments)) {
      const mobile = environmentId !== 'D';
      const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
      await seed(context);
      const page = await context.newPage();
      page.setDefaultTimeout(7000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const evidence = [];
      const shot = async name => {
        const file = `modal-supplement-${environmentId}-${name}.png`;
        await page.screenshot({ path: join(output, file) });
        evidence.push(file);
      };
      const args = { origin, page, environmentId, shot, hit: node => mobile ? node.tap() : node.click() };
      const row = { caseId: 'NAV-T16', checkpointId: 'NAV-T16.1', environmentId, buildId, evidence,
        expected: '编辑保存和新增情景、图例放大、个人删除确认和重命名可关闭，恢复页面状态和桌面触发焦点，历史和存档不变' };
      const actual = {};
      try {
        actual.legend = await legend(args);
        actual.personal = await personal(args);
        actual.editor = await editor(args);
        assert.deepEqual(errors, []);
        rows.push({ ...row, actual, status: 'PASS' });
      } catch (error) {
        await shot('fail').catch(() => {});
        rows.push({ ...row, actual: { ...actual, error: error.stack, errors, url: page.url() }, status: 'FAIL' });
      } finally {
        await context.close();
      }
    }
  } finally {
    if (!shared) await browser.close();
    await writeFile(join(output, 'modal-supplement-results.json'), `${JSON.stringify(rows, null, 2)}\n`);
  }
  assert.equal(await buildRevision(origin), buildId, 'The candidate stayed fixed during this run');
  return rows;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const result = await runModalSupplement();
  for (const row of result) console.log(`${row.status} ${row.checkpointId} ${row.environmentId} ${row.buildId}${row.actual.error ? `\n${row.actual.error}` : ''}`);
  assert.ok(result.every(row => row.status === 'PASS'));
}
