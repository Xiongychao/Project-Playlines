import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eventually, launchBrowser } from '../playwright.mjs';

const base = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4391/');
const original = process.env.PLAYLINES_N04_ORIGINAL || new URL(
  '../../test-results/tactics-qa/2026-12-11-0e53220/new/N04-formal.json', import.meta.url,
);
assert.ok(process.env.PLAYLINES_QA_OUT, 'Set PLAYLINES_QA_OUT to the new evidence directory');
const out = join(process.env.PLAYLINES_QA_OUT, 'legacy-n04');
await mkdir(out, { recursive: true });

const bytes = await readFile(original);
const record = JSON.parse(bytes);
const hash = (value) => createHash('sha256').update(value).digest('hex');
const response = await fetch(new URL('sw.js', base));
assert.ok(response.ok, 'Load candidate service worker');
const worker = await response.text();
const buildId = worker.match(/const cacheName = cachePrefix \+ '([^']+)'/)?.[1];
assert.ok(buildId, 'Read candidate build ID');

const raw = record.formal.frames.map(({ id, t, clock }) => ({ id, t, clock }));
assert.equal(record.id, 'play-acabf522-0d62-4e41-88a5-41d39d2d1a82');
assert.deepEqual(raw.map(({ t, clock }) => [t, clock]), [[0, 24], [1, 23], [3, null], [5, 19]]);

const viewport = { width: 1440, height: 900 };
const labels = ['进攻钟 24.0 秒', '进攻钟 23.0 秒', '进攻钟 21.0 秒', '进攻钟 19.0 秒'];
const editorInputs = ['24', '23', '', '19'];
const note = record.formal.frames[2].note;
const browser = await launchBrowser();
try {
  const context = await browser.newContext({ viewport, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const part = (name) => page.locator(`[data-ui="${name}"]`);
  const tab = (name) => page.locator(`[data-command="tab"][data-value="${name}"]`).click();
  const screenshot = (name, options) => page.screenshot({ path: join(out, `${name}.png`), ...options });
  const readText = () => page.locator('.pl-textboard ol > li').evaluateAll(items => items.map(item => ({
    heading: item.querySelector('strong').innerText,
    clocks: [...item.querySelectorAll('[data-ui="text-clock"]')].map(clock => clock.innerText),
    content: item.innerText,
  })));
  const readReplay = async () => ({
    slider: await part('range').inputValue(),
    progress: await part('progress').innerText(),
    clock: await part('clock').innerText(),
    holder: await part('board').locator('svg [data-court-holder]').getAttribute('data-player'),
    note: await part('comment-note').innerText(),
    defense: await part('board').locator('svg [data-action-kind="defend"]').evaluateAll(routes =>
      routes.map(route => route.dataset.actionPlayer).sort()),
  });
  const readEditor = async () => {
    const toggle = page.locator('[data-ed="time-toggle"]');
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    return Promise.all(raw.map((_, index) => page.locator(`[data-field="time:${index}"]`).inputValue()));
  };

  await page.goto(base.href);
  await page.evaluate(row => localStorage.setItem('playlines-v1', JSON.stringify([row])), record);
  await page.goto(new URL(`#player?id=${record.id}`, base).href);
  await page.locator('[data-command="filter"][data-value="defense"]').click();
  await tab('steps');
  await page.locator('.pl-steps-card').nth(2).locator('[data-command="jump"]').click();
  const replay = await readReplay();
  assert.deepEqual(replay, {
    slider: '3', progress: '3.0 / 5.0 秒', clock: labels[2], holder: 'o2', note, defense: ['d1', 'd4'],
  });
  await screenshot('legacy-replay-F03', { fullPage: true });

  await page.reload();
  const replayAfterRefresh = await readReplay();
  assert.deepEqual(replayAfterRefresh, replay);
  await tab('text');
  const textAfterRefresh = await readText();
  assert.deepEqual(textAfterRefresh.map(({ clocks }) => clocks), labels.map(label => [label]));
  for (const [index, { heading, content }] of textAfterRefresh.entries()) {
    assert.equal(heading, `第 ${index + 1} 帧 · ${raw[index].t.toFixed(1)} 秒 · ${record.formal.frames[index].title}`);
    assert.match(content, /球权 · 进攻 [12] 号持球/);
  }
  assert.ok(textAfterRefresh[2].content.includes(note));
  await screenshot('legacy-text-after-refresh', { fullPage: true });
  await page.locator('[data-command="copy-text"]').click();
  const clipboard = await eventually(async () => {
    const value = await page.evaluate(() => navigator.clipboard.readText());
    for (const label of labels) assert.ok(value.includes(label), label);
    assert.ok(value.includes(note));
    return value;
  });

  await page.locator('[data-nav-back]:visible, .pl-crumb [data-command="back"]:visible').click();
  await page.locator(`.card-open[href*="${record.id}"]`).click();
  await tab('text');
  const textAfterReopen = await readText();
  assert.deepEqual(textAfterReopen, textAfterRefresh);
  await tab('play');
  assert.deepEqual(await readReplay(), replay);
  await page.locator('[data-command="edit"]').click();
  const rawEditor = await readEditor();
  assert.deepEqual(rawEditor, editorInputs);
  await screenshot('legacy-editor-clock', { fullPage: true });
  await page.reload();
  assert.deepEqual(await readEditor(), editorInputs);
  const saved = await page.evaluate(id =>
    JSON.parse(localStorage.getItem('playlines-v1')).find(row => row.id === id).formal, record.id);
  assert.deepEqual(saved, record.formal);

  const variations = [
    { name: 'single-anchor', mode: 'clock', raw: [null, 23, null, null], values: [null, 23, null, null] },
    { name: 'bounded-interval', mode: 'clock', raw: [null, 23, 21, null], values: [null, 23, 21, null] },
    { name: 'zero-anchor', mode: 'clock', raw: [24, null, null, 0], values: [24, 16, 8, 0] },
    { name: 'no-anchor', mode: 'clock', raw: [null, null, null, null], values: [null, null, null, null] },
    { name: 'automatic-mode', mode: 'auto', raw: [24, 23, null, 19], values: [null, null, null, null] },
  ];
  for (const variation of variations) {
    const id = `qa-n04-${variation.name}`;
    const formal = { ...record.formal, id, timeMode: variation.mode,
      frames: record.formal.frames.map((frame, index) => ({ ...frame, clock: variation.raw[index] })) };
    await page.evaluate(row => localStorage.setItem('playlines-v1', JSON.stringify([row])), { id, formal, draft: null });
    await page.goto(new URL(`#player?id=${id}`, base).href);
    await tab('text');
    variation.observed = (await readText()).map(({ clocks }) => clocks);
    const expected = variation.values.map(value => value === null ? [] : [`进攻钟 ${value.toFixed(1)} 秒`]);
    assert.deepEqual(variation.observed, expected, variation.name);
  }
  assert.deepEqual(errors, []);
  const result = {
    checkpointId: 'NEW-04.V06', status: 'PASS', buildId, workerSha256: hash(worker),
    browser: browser.version(), viewport, originalId: record.id, originalSha256: hash(bytes),
    rawFrames: raw, formalRecordUnchanged: true, replay, replayAfterRefresh, textAfterRefresh, textAfterReopen,
    clipboard, rawEditor, variations,
    evidence: ['legacy-replay-F03.png', 'legacy-text-after-refresh.png', 'legacy-editor-clock.png'],
  };
  await writeFile(join(out, 'results.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(`PASS NEW-04.V06 original ${record.id} | ${buildId} | ${labels.join('、')} | F03 blank | ${variations.length} clock edge cases`);
} finally {
  await browser.close();
}
