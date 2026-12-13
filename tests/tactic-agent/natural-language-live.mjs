import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchBrowser } from '../playwright.mjs';

const origin = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4469/');
const out = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/tactic-agent/natural-language-live');
const exact = '画一个电梯门战术，4号位持球，3、5号位给1号位挡拆掩护，1号位接球三分';
const cases = [
  { id: 'exact-desktop', viewport: { width: 1440, height: 900 }, input: exact },
  { id: 'exact-portrait', viewport: { width: 390, height: 844 }, input: exact },
  { id: 'paraphrase-landscape', viewport: { width: 844, height: 390 }, direction: 'left',
    input: '攻左篮，老四在外围拿着球，老三老五先分开让一号从俩人中间钻过去，等他跑出来再关门，老四给他，接了就投个三分。' },
  { id: 'clarification', viewport: { width: 390, height: 844 },
    input: '画一个电梯门吧。4号在高位拿球，3号和5号让1号从中间穿过去再合上。', answer: '就让1号接球投三分。' },
];

await mkdir(out, { recursive: true });
const browser = await launchBrowser();

async function run(scenario) {
  const { id, viewport, input, answer, direction } = scenario;
  const mobile = id !== 'exact-desktop';
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile });
  const evidence = { ...scenario, build: null, turns: [], screenshots: [], passed: false };
  const screenshot = async (step) => {
    const filename = `${id}-${step}.png`;
    await page.screenshot({ path: join(out, filename), fullPage: true });
    evidence.screenshots.push(filename);
  };
  const submit = async (text) => {
    const wait = page.waitForResponse(response => response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/api/tactic-agent'), { timeout: 36_000 });
    await page.locator('[data-agent="input"]').fill(text);
    await page.locator('[data-agent="send"]').click();
    const response = await wait;
    const { stateToken: _stateToken, ...data } = await response.json();
    evidence.turns.push({ http: response.status(), data });
    assert.equal(response.status(), 200);
    return data;
  };
  try {
    await page.goto(new URL('#agent', origin).href);
    evidence.build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
    let result = await submit(input);
    if (answer) {
      assert.equal(result.status, 'awaiting_coach', result.error);
      assert.equal(result.question.field, 'finish');
      assert.equal(result.requirements.openingBall, 'o4');
      await page.locator('[data-agent="question"] section').waitFor();
      await screenshot('question');
      await page.reload();
      await page.getByText(result.question.text, { exact: true }).first().waitFor();
      result = await submit(answer);
    }
    assert.equal(result.status, 'ready', result.error);
    assert.equal(result.question, undefined);
    const { play } = result.version;
    const gate = result.trace.checks.find(({ rule }) => rule === 'geometry.elevator-gate');
    const arc = result.trace.checks.find(({ rule }) => rule === 'geometry.three-point-release');
    assert.ok(gate && arc?.actual.outside);
    assert.deepEqual([...gate.actual.screeners].sort(), ['o3', 'o5']);
    assert.equal(gate.actual.receiver, 'o1');
    if (direction) assert.equal(play.direction, direction);
    assert.deepEqual(play.frames.map(({ ball }) => ball).filter((ball, index, values) => index === 0 || ball !== values[index - 1]), ['o4', 'o1', null]);
    assert.ok(play.frames.find(({ id: frameId }) => frameId === gate.actual.shotFrameId).actions.some(({ kind, player, finish }) =>
      kind === 'shot' && player === 'o1' && finish === 'three'));
    await page.locator('[data-agent="board"] svg').waitFor();
    await page.locator('[data-agent-action="step-forward"]').click();
    await page.waitForFunction(() => document.querySelector('[data-agent="time"]')?.textContent.startsWith('0.1 '));
    await page.reload();
    await page.waitForFunction(() => document.querySelector('[data-agent="time"]')?.textContent.startsWith('0.1 '));
    await screenshot('replay');
    evidence.passed = true;
  } catch (error) {
    evidence.error = error.message;
    await screenshot('failure').catch(() => {});
  } finally {
    await writeFile(join(out, `${id}.json`), JSON.stringify(evidence, null, 2) + '\n');
    await page.close();
  }
  return evidence;
}

try {
  const selected = (process.env.PLAYLINES_TA_CASES || '').split(',').filter(Boolean);
  const results = await Promise.all(cases.filter(({ id }) => !selected.length || selected.includes(id)).map(run));
  console.log(JSON.stringify(results.map(({ id, build, passed, error }) => ({ id, build, passed, error }))));
  assert.ok(results.length && results.every(({ passed }) => passed));
} finally {
  await browser.close();
}
