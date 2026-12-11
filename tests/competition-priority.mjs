import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { eventually, launchBrowser } from './playwright.mjs';

const command = (page, name) => page.locator(`[data-command="${name}"]`);
const part = (page, name) => page.locator(`[data-ui="${name}"]`);
const jump = (page, index) => command(page, 'jump').and(page.locator(`[data-index="${index}"]`)).click();
const token = (page, id) => part(page, 'board').locator(`[data-player="${id}"]`);
const holders = { o1: '进攻 1 号持球', o2: '进攻 2 号持球', o4: '进攻 4 号持球', o5: '进攻 5 号持球' };

async function open(page, origin, id) {
  await page.goto(new URL(`#player?id=${id}`, origin).href);
  await part(page, 'board').locator('svg.pl-court').waitFor({ state: 'visible' });
}

async function savePersonalCopy(page, title) {
  await command(page, 'copy').click();
  await page.waitForURL('**#editor?*');
  await page.locator('[data-ed="save"]').click();
  await page.locator('input[name="title"]').fill(title);
  await page.getByRole('button', { name: '保存战术', exact: true }).click();
  await page.waitForURL(/#personal(?:\?|$)/);
  await page.getByRole('link', { name: new RegExp(title) }).first().click();
  await page.waitForURL('**#player?*');
}

async function readFrameChecks(page, index, holder) {
  await jump(page, index);
  const expected = holder ? holders[holder] : '无持球';
  assert.equal((await part(page, 'ball-state').innerText()).trim(), expected);
  if (holder) assert.ok(await token(page, holder).locator('[stroke="#8e5821"]').count());
}

export async function verifyPriorityLessons(page, origin) {
  await open(page, origin, 'nba-spurs-horns-backdoor');
  for (const index of [2, 3]) {
    await readFrameChecks(page, index, 'o1');
    assert.equal(await part(page, 'board').locator('[data-action-kind="screen"],[data-screen-mark]').count(), 0);
  }
  for (const index of [5, 6, 7]) await readFrameChecks(page, index, 'o5');
  await readFrameChecks(page, 8, 'o2');
  assert.match(await part(page, 'comment-action').innerText(), /传/);

  await open(page, origin, 'nba-spurs-transition-give-back-three');
  await readFrameChecks(page, 6, 'o4');
  assert.match(await part(page, 'comment-title').innerText(), /退到左翼/);
  await readFrameChecks(page, 7, 'o4');
  assert.match(await part(page, 'comment-title').innerText(), /沿底线再突/);
  await readFrameChecks(page, 8, 'o4');
  assert.match(await part(page, 'comment-note').innerText(), /安德森.*刘易斯/);
  await readFrameChecks(page, 9, 'o2');
  assert.match(await part(page, 'comment-title').innerText(), /回传到左翼/);
  await readFrameChecks(page, 10, null);
  assert.equal(await part(page, 'board').locator('[data-action-kind="shot"][data-action-player="o2"]').count(), 1);

  await open(page, origin, 'fiba-serbia-box-one-reversal');
  await readFrameChecks(page, 7, 'o1');
  const serbiaTeaching = await part(page, 'comment-teaching').innerText();
  assert.match(serbiaTeaching, /教学补画.*\[60,48\].*下沉/);
  assert.match(await part(page, 'teaching-note').innerText(), /教学补画/);
  const release = await page.evaluate(() => {
    const play = PL.getPlay('fiba-serbia-box-one-reversal');
    const timeline = PL.makeTimeline(play);
    const segment = timeline.times[7] - timeline.times[6];
    const before = timeline.at(timeline.times[6] + segment * .19).frame;
    const flight = timeline.at(timeline.times[6] + segment * .20001).frame;
    return { before: before.players.find(player => player.id === 'o5'), flying: flight.flying };
  });
  assert.deepEqual([release.before.x, release.before.y], [60, 48]);
  assert.ok(Math.abs(release.flying[0] - 60) < .001 && Math.abs(release.flying[1] - 48) < .001);
  await savePersonalCopy(page, '塞尔维亚补画验收');
  await command(page, 'tab').and(page.locator('[data-value="steps"]')).click();
  assert.ok(await page.locator('.pl-steps-card').nth(7).getByText(serbiaTeaching, { exact: false }).isVisible());
  await command(page, 'tab').and(page.locator('[data-value="text"]')).click();
  await command(page, 'copy-text').click();
  await eventually(async () => assert.ok((await page.evaluate(() => navigator.clipboard.readText())).includes(serbiaTeaching)), 3000);

  await open(page, origin, 'fiba-belgium-corner-reversal');
  const source = part(page, 'case-source');
  await source.locator('summary').click();
  assert.match(await source.innerText(), /17\.8 秒.*65 比 64/);
  const snippets = [];
  for (const index of [0, 1, 2, 3, 4]) {
    await jump(page, index);
    assert.ok(await part(page, 'teaching-note').isVisible());
    snippets.push(await part(page, 'comment-teaching').innerText());
    assert.match(snippets.at(-1), /教学补画/);
  }
  await jump(page, 5);
  assert.equal(await part(page, 'teaching-note').isVisible(), false);
  await jump(page, 8);
  assert.match(await part(page, 'comment-title').innerText(), /直接分向右底角/);
  await jump(page, 10);
  assert.match(await part(page, 'comment-note').innerText(), /命中反超三分/);
  await savePersonalCopy(page, '比利时补画验收');
  await command(page, 'tab').and(page.locator('[data-value="steps"]')).click();
  for (const [index, snippet] of snippets.entries()) {
    assert.ok(await page.locator('.pl-steps-card').nth(index).getByText(snippet, { exact: false }).isVisible());
  }
  await command(page, 'tab').and(page.locator('[data-value="text"]')).click();
  await command(page, 'copy-text').click();
  await eventually(async () => {
    const contents = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(snippets.every(snippet => contents.includes(snippet)) && contents.includes('17.8 秒'));
  }, 3000);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const origin = process.env.PLAYLINES_URL || 'http://127.0.0.1:4317/';
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 1220, height: 980 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await context.newPage();
    await verifyPriorityLessons(page, origin);
    console.log('PASS 01/05/13/14 — 假墙、出球次序、补画边界、17.8 秒锚点及步骤与复制文字。');
  } finally {
    await browser.close();
  }
}
