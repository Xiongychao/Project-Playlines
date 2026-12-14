import assert from 'node:assert/strict';
import { branchFrames, ids, makeAction, makeFrame, sampleRecords, seed } from './navigation/fixtures.mjs';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eventually, launchBrowser } from './playwright.mjs';
import { assertCourt, courtMeasure, measurePng, near } from './court-checks.mjs';

const base = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4317');
const cases = [];
const test = (id, title, run, options = {}) => cases.push({ id, title, run, ...options });
function responsiveRecords() {
  const records = sampleRecords();
  records[0].formal.scenarios[0].name = '挤过后连续补防弱侧底角和上线接球点的防守变体';
  for (const direction of ['left', 'right']) {
    const hoop = [direction === 'left' ? 84 / 9 : 816 / 9, 50];
    const start = [direction === 'left' ? 32 : 68, 45];
    const finish = makeAction('shot', 'o1', [start, hoop], '进攻 1 号出手');
    const frames = branchFrames(true);
    frames[3].players[0] = { id: 'o1', x: start[0], y: start[1] };
    frames[4] = makeFrame('finish', '全场出手', null, [finish], { o1: start });
    frames[4].ballAction = finish;
    const id = `qa-full-${direction}`;
    const title = direction === 'left' ? '验收全场左攻与演示长标题换向检查' : '验收全场右攻';
    const formal = { id, title, side: 'personal', category: '个人攻防', court: 'full', direction, timeMode: 'auto', frames };
    records.push({ id, formal, draft: null, date: 1 });
  }
  return records;
}

const attr = (page, key, value) => page.locator(`[${key}="${value}"]`);
const ui = (page, name) => attr(page, 'data-ui', name);
const ed = (page, name) => name === 'add' ? attr(page, 'data-ed', name).first() : attr(page, 'data-ed', name);
const field = (page, name) => attr(page, 'data-field', name);
const command = (page, action, value) => {
  const target = attr(page, 'data-command', action);
  return value === undefined ? target : target.and(attr(page, 'data-value', value));
};
const playerBoard = (page) => ui(page, 'board').locator('svg.pl-court');
const editorBoard = (page) => page.locator('.ed-court svg.pl-court');
const cardOpen = (page, title) => page.locator('.card-open').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const menu = async (page, id, action) => {
  await attr(page, 'data-menu', id).click();
  await attr(page, 'data-action', action).click();
};
async function visit(page, hash = '') {
  await page.goto(new URL(hash, base).href, { waitUntil: 'domcontentloaded' });
}
async function onPlayer(page, title = '验收挡拆') {
  await cardOpen(page, title).click();
  await ui(page, 'board').waitFor();
}
const currentTeaching = page => page.evaluate(()=>PL.teachingCatalog?.dataVersion === 'half-court-v1');
async function openLesson(page,id) {
  await page.locator(`[data-case-id="${id}"] .card-open`).click();
  await ui(page,'board').waitFor();
}

async function visible(locator) {
  await locator.waitFor({ state: 'visible' });
}
async function count(locator, number) {
  await eventually(async () => assert.equal(await locator.count(), number));
}
async function content(locator, pattern) {
  await eventually(async () => assert.match(await locator.innerText({ timeout: 500 }), pattern));
}
async function listCount(page, number) {
  await content(page.locator('#list-meta strong'), new RegExp(`^${number}$`));
}
async function heading(page, name) {
  await visible(page.getByRole('heading', { name, exact: true }).first());
}
async function seek(page, time) {
  await ui(page, 'range').fill(String(time));
  await atTime(page, time);
}
async function atTime(page, time, total) {
  await eventually(async () => {
    const [current, end] = (await ui(page, 'progress').innerText()).match(/\d+(?:\.\d+)?/g).map(Number);
    assert.equal(current, time, 'current playback time');
    if (total !== undefined) assert.equal(end, total, 'total playback time');
  });
}
async function jump(page, index) {
  await command(page, 'jump').and(attr(page, 'data-index', index)).click();
}
const coordinates = (court) => court.locator('[data-player]').evaluateAll((nodes) =>
  Object.fromEntries(nodes.map((node) => [node.dataset.player, node.dataset.anchor.split(',').map(Number)])));
const routeInk = (court) => court.evaluate((svg) => svg.children[1].firstElementChild.innerHTML);
async function assertRoster(court) {
  const display = await court.locator('text').evaluateAll((nodes) =>
    nodes.map((node) => [node.closest('[data-player]')?.dataset.player || '', node.textContent.trim(), Number(node.getAttribute('font-size'))]));
  assert.deepEqual(display.map(([id, number]) => [id, number]).sort(), ids.map((id) => [id, id[1]]).sort());
  assert.ok(display.every((entry) => entry[2] > 0), 'each on-court label is a visible player number');
}
async function assertEachRoster(courts) {
  assert.ok(await courts.count() > 0, 'at least one court');
  for (const court of await courts.all()) await assertRoster(court);
}
async function teaching(page, side = 'offense') {
  await visit(page, '#teaching');
  await attr(page, 'data-tab', side).click();
}
async function startEditor(page, options = {}) {
  const { full = false, fill = true } = options;
  await visit(page, '#personal');
  await page.getByRole('link', { name: '开始画战术' }).last().click();
  if (full) {
    await ed(page, 'setup-court:full').click();
    await field(page, 'setup-direction').selectOption('left');
  }
  await ed(page, 'begin').click();
  if (fill) await ed(page, 'fill').click();
}
async function setBall(page, id) {
  await ed(page, 'tool:ball').click();
  await field(page, 'set-ball').selectOption(id);
}
function svgPoint(court, [x, y]) {
  return court.evaluate((svg, [x, y]) => {
    const bounds = svg.querySelector('[data-court-field]').getBBox();
    const point = new DOMPoint((9 * x - 38) * bounds.width / 824, (5.6 * y - 31) * 15 / 498);
    const viewport = point.matrixTransform(svg.getScreenCTM());
    return [viewport.x, viewport.y];
  }, [x, y]);
}
async function dragPlayer(page, id, destination) {
  const board = editorBoard(page);
  await board.scrollIntoViewIfNeeded();
  const player = attr(page, 'data-player', id).and(board.locator('[data-player]'));
  const box = await player.boundingBox();
  assert.ok(box, `missing editor player ${id}`);
  const target = await svgPoint(board, destination);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(...target, { steps: 5 });
  await page.mouse.up();
}
async function playableDraft(page, frames = 2) {
  await startEditor(page);
  await setBall(page, 'o1');
  for (let frame = 1; frame < frames; frame++) await ed(page, 'add').click();
  await setBall(page, 'o4');
}
async function save(page, title, category = '挡拆', tags = '验收新标签') {
  await ed(page, 'save').click();
  await page.locator('input[name="title"]').fill(title);
  await page.locator('select[name="category"]').selectOption(category);
  await page.locator('input[name="tags"]').fill(tags);
  await page.getByRole('button', { name: '保存战术', exact: true }).click();
}
const personal = { records: true };

test('A01', '首次空库和开始布阵', async ({ page }) => {
  await visit(page);
  await heading(page, '还没有个人战术');
  await page.getByRole('link', { name: '开始画战术' }).last().click();
  await visible(page.getByRole('dialog', { name: '开始画战术' }));
  await ed(page, 'begin').click();
  await visible(editorBoard(page));
});
test('A02', '名称、分类、标签和空结果', async ({ page }) => {
  await visit(page);
  await listCount(page, 3);
  await field(page, 'q').fill('挡拆');
  await listCount(page, 1);
  await field(page, 'category').selectOption('挡拆');
  await field(page, 'tag').selectOption('验收标签');
  await listCount(page, 1);
  await field(page, 'q').fill('没有这个战术');
  await heading(page, '没有符合条件的战术');
  await listCount(page, 0);
  await page.locator('[data-clear]').click();
  await listCount(page, 3);
}, personal);
test('A03', '草稿和正式版本的不同入口', async ({ page }) => {
  await visit(page);
  await cardOpen(page, '验收未完成草稿').click();
  await visible(editorBoard(page));
  await ed(page, 'back').click();
  await onPlayer(page, '验收空切');
  await command(page, 'back').click();
  await onPlayer(page);
  await content(ui(page, 'comment-note'), /正式开场说明/);
  await command(page, 'back').click();
  await menu(page, 'qa-pnr', 'edit');
  assert.equal(await field(page, 'note').inputValue(), '新草稿说明');
}, personal);
test('A04', '复制、重命名和删除确认', async ({ page }) => {
  await visit(page);
  await menu(page, 'qa-pnr', 'copy');
  await listCount(page, 4);
  const copy = page.locator('.tactic-card').filter({ hasText: '验收挡拆（副本）' });
  const copyId = await copy.locator('[data-menu]').getAttribute('data-menu');
  await cardOpen(page, '验收挡拆（副本）').click();
  await field(page, 'note').fill('副本独有说明');
  await ed(page, 'back').click();
  await menu(page, copyId, 'rename');
  await page.locator('#rename-form input').fill('验收已更名');
  await page.getByRole('button', { name: '保存名称' }).click();
  await visible(cardOpen(page, '验收已更名'));
  await menu(page, copyId, 'delete');
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await listCount(page, 4);
  await menu(page, copyId, 'delete');
  await page.getByRole('button', { name: '删除战术', exact: true }).click();
  await listCount(page, 3);
  await menu(page, 'qa-pnr', 'edit');
  assert.equal(await field(page, 'note').inputValue(), '新草稿说明');
}, personal);
test('A05', '中英文搜索与三种进攻示范', async ({ page }) => {
  await teaching(page);
  const halfCourt = await currentTeaching(page);
  for (const term of ['挡拆', 'Pick and Roll']) {
    await field(page, 'q').fill(term);
    await visible(halfCourt ? page.locator('[data-case-id="hc-v1-ar-01"] .card-open') : cardOpen(page, '挡拆顺下'));
  }
  await page.locator('[data-clear]').click();
  const samples = halfCourt ? ['hc-v1-ar-01','hc-v1-ct-11','hc-v1-nba-spurs-horns-backdoor'] : ['挡拆顺下', '挡拆外弹', '传球后空切'];
  for (const title of samples) {
    if (halfCourt) await openLesson(page,title);
    else await onPlayer(page,title);
    await assertRoster(playerBoard(page));
    await seek(page, 2.4);
    assert.notEqual(await routeInk(playerBoard(page)), '');
    await command(page, 'back').click();
  }
});
test('A06', '进攻、防守、基础示范和 NBA 来源', async ({ page }) => {
  await teaching(page);
  const halfCourt = await currentTeaching(page);
  await field(page, 'source').selectOption('基础示范');
  await listCount(page, 3);
  await count(cardOpen(page, '挡拆防守'), 0);
  await attr(page, 'data-tab', 'defense').click();
  await listCount(page, halfCourt ? 0 : 2);
  if (!halfCourt) await visible(cardOpen(page, '挡拆防守'));
  await field(page, 'source').selectOption('NBA 案例');
  const sources = page.locator('.tactic-card .source-label');
  assert.ok(await sources.count() > 0, 'NBA source contains at least one published defensive example');
  assert.ok((await sources.allTextContents()).every((label) => label.includes('NBA')));
  if (halfCourt) assert.deepEqual(await page.locator('[data-case-id]').evaluateAll(items=>items.map(item=>item.dataset.caseId)),
    ['hc-v1-nba-raptors-box-and-one','hc-v1-nba-lakers-scram-switch']);
  await count(cardOpen(page, '挡拆防守'), 0);
});
test('A07', '复制防守教学的当前情景并补编进攻', async ({ page }) => {
  await teaching(page, 'defense');
  const halfCourt = await currentTeaching(page);
  const open = halfCourt ? ()=>openLesson(page,'hc-v1-wnba-hedge-low-help') : ()=>onPlayer(page,'挡拆防守');
  await open();
  const alternate = halfCourt ? command(page,'compare-phase') : command(page, 'scenario').filter({ hasText: '绕后' });
  await alternate.click();
  const original = halfCourt ? await page.evaluate(()=>PL.getPlay('hc-v1-wnba-hedge-low-help').comparison)
    : await coordinates(playerBoard(page));
  await command(page, 'copy').click();
  await visible(editorBoard(page));
  await assertRoster(editorBoard(page));
  if (halfCourt) {
    const copied = await latestDraft(page);
    assert.equal(copied.sourceBranch,original.id);
    assert.deepEqual(copied.frames.find(frame=>frame.id===original.frameId).actions,original.frame.actions);
  } else assert.deepEqual(await coordinates(editorBoard(page)), original);
  await ed(page, 'add').click();
  await ed(page, 'tool:pass').click();
  await field(page, 'action-player').selectOption('o1');
  await field(page, 'action-target').selectOption('o4');
  await ed(page, 'confirm-action').click();
  await content(page.locator('.ed-inspector'), /进攻 1 号传球/);
  await teaching(page, 'defense');
  await open();
  if (halfCourt) await count(command(page,'compare-phase'),1);
  else await count(command(page, 'filter'), 0);
});

test('A08', '播放、暂停和继续', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  await atTime(page, 0, 4);
  await command(page, 'play').click();
  await eventually(async () => assert.ok(Number(await ui(page, 'range').inputValue()) > 0.2));
  await command(page, 'play').click();
  const before = [await ui(page, 'progress').innerText(), await ui(page, 'ball-state').innerText(), await coordinates(playerBoard(page))];
  await page.waitForTimeout(150);
  assert.deepEqual([await ui(page, 'progress').innerText(), await ui(page, 'ball-state').innerText(), await coordinates(playerBoard(page))], before);
  await command(page, 'play').click();
  await eventually(async () => assert.notEqual(await ui(page, 'progress').innerText(), before[0]));
}, personal);
test('A09', '六个精细步长可正反定位', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  await seek(page, 2.4);
  for (const [step, expected] of [[0.1, 2.5], [0.2, 2.6], [0.3, 2.7], [0.5, 2.9], [0.8, 3.2], [1, 3.4]]) {
    await ui(page, 'step-select').selectOption(String(step));
    await atTime(page, 2.4);
    await command(page, 'next-step').click();
    await atTime(page, expected);
    await command(page, 'back-step').click();
    await atTime(page, 2.4);
  }
}, personal);
test('A10', '连续步进产生连续走位', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  await seek(page, 2.4);
  await ui(page, 'step-select').selectOption('0.1');
  const x = [];
  for (const time of [2.5, 2.6, 2.7]) {
    await command(page, 'next-step').click();
    await atTime(page, time);
    x.push((await coordinates(playerBoard(page))).o4[0]);
  }
  assert.ok(x[0] < x[1] && x[1] < x[2], `ordered x positions: ${x}`);
  await command(page, 'back-step').click();
  await atTime(page, 2.6);
  assert.equal((await coordinates(playerBoard(page))).o4[0], x[1]);
}, personal);
test('A11', '倍速与单步互不影响', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  await command(page, 'play').click();
  await eventually(async () => assert.ok(Number(await ui(page, 'range').inputValue()) > 0.2));
  await command(page, 'next-step').click();
  await content(command(page, 'play'), /继续/);
  await seek(page, 2.4);
  await ui(page, 'step-select').selectOption('0.2');
  for (const speed of ['0.5', '1.5']) {
    await command(page, 'speed', speed).click();
    await command(page, 'next-step').click();
    await atTime(page, 2.6);
    await seek(page, 2.4);
  }
}, personal);
test('A12', '每个战术记住独立步长', async ({ page }) => {
  await visit(page);
  for (const [title, step] of [['验收挡拆', '0.2'], ['验收空切', '0.8']]) {
    await onPlayer(page, title);
    await ui(page, 'step-select').selectOption(step);
    await command(page, 'back').click();
  }
  for (const [title, step] of [['验收挡拆', '0.2'], ['验收空切', '0.8']]) {
    await onPlayer(page, title);
    assert.equal(await ui(page, 'step-select').inputValue(), step);
    if (title === '验收挡拆') {
      await command(page, 'scenario', 'qa-under').click();
      assert.equal(await ui(page, 'step-select').inputValue(), step);
    }
    await command(page, 'back').click();
  }
}, personal);
test('A13', '开场与结尾边界及重播', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  assert.ok(await command(page, 'back-step').isDisabled());
  await seek(page, 3.8);
  await ui(page, 'step-select').selectOption('1');
  await command(page, 'next-step').click();
  await atTime(page, 4);
  assert.ok(await command(page, 'next-step').isDisabled());
  await content(command(page, 'play'), /重播/);
  await command(page, 'play').click();
  assert.ok(Number(await ui(page, 'range').inputValue()) < 1);
}, personal);
test('A14', '关键帧前后跳转和步骤入口一致', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  await seek(page, 2.4);
  await command(page, 'mode', 'frames').click();
  await command(page, 'next-step').click();
  await atTime(page, 3);
  const expected = [await coordinates(playerBoard(page)), await ui(page, 'comment-title').innerText()];
  await seek(page, 2.4);
  await command(page, 'back-step').click();
  await atTime(page, 2);
  await command(page, 'tab', 'steps').click();
  await jump(page, 3);
  await atTime(page, 3);
  assert.deepEqual([await coordinates(playerBoard(page)), await ui(page, 'comment-title').innerText()], expected);
}, personal);
test('A15', '进度与步进定位到同一画面', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  await seek(page, 2.4);
  const status = async () => [await coordinates(playerBoard(page)), await routeInk(playerBoard(page)), await ui(page, 'ball-state').innerText(), await ui(page, 'comment-action').innerText()];
  const expected = await status();
  await ui(page, 'step-select').selectOption('0.2');
  await command(page, 'next-step').click();
  await command(page, 'back-step').click();
  await atTime(page, 2.4);
  assert.deepEqual(await status(), expected);
  await content(command(page, 'play'), /继续/);
}, personal);

async function stageFit(page, { tight = false, minWidth = 0, maxWidth = Infinity } = {}) {
  if (tight) await playerBoard(page).scrollIntoViewIfNeeded();
  const measure = await playerBoard(page).evaluate((svg) => {
    const view = svg.viewBox.baseVal;
    const matrix = svg.getScreenCTM();
    const stage = svg.closest('[data-ui="board"]');
    const box = stage.getBoundingClientRect();
    const points = [[view.x, view.y], [view.x + view.width, view.y],
      [view.x, view.y + view.height], [view.x + view.width, view.y + view.height]]
      .map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix));
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    return {
      viewBox: [view.width, view.height],
      window: [innerWidth, innerHeight],
      horizontal: Math.hypot(matrix.a, matrix.b), vertical: Math.hypot(matrix.c, matrix.d),
      drawn: { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) },
      stage: box.toJSON(),
      overflow: [document.documentElement, svg.closest('.pl-page')].some((element) =>
        element.scrollWidth > element.clientWidth + 1)
    };
  });
  const { drawn, stage } = measure;
  const width = drawn.right - drawn.left;
  const height = drawn.bottom - drawn.top;
  const court = playerBoard(page);
  assertCourt(await courtMeasure(court), await court.getAttribute('data-court-type'));
  assert.ok(width > 0 && height > 0 && Math.abs(measure.horizontal / measure.vertical - 1) <= 0.01, 'SVG axes use the same scale');
  assert.ok(drawn.left >= stage.left - 1 && drawn.right <= stage.right + 1 &&
    drawn.top >= stage.top - 1 && drawn.bottom <= stage.bottom + 1, 'all four corners of the court are visible');
  assert.ok(width >= minWidth && width <= maxWidth,
    `projected court width ${width.toFixed(1)} px at ${measure.window.join(' × ')} (expected ${minWidth}–${maxWidth})`);
  if (tight) {
    assert.ok(Math.abs(stage.width - width) <= 2, 'court fills the available stage width');
    assert.ok(Math.abs(stage.height - height) <= 2, `stage differs from drawn court by ${(stage.height - height).toFixed(1)} px`);
  }
  assert.equal(measure.overflow, false, 'no horizontal overflow');
  return drawn;
}

async function captureResponsive(page, file) {
  const folder = process.env.PLAYLINES_SCREENSHOTS;
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: join(folder, file), animations: 'disabled' });
}

async function assertTouchControls(page) {
  for (const name of ['present', 'back-step', 'play', 'next-step']) {
    const box = await command(page, name).boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `${name} supplies a 44 px touch target`);
  }
  const range = await ui(page, 'range').boundingBox();
  assert.ok(range && range.height >= 44, 'progress supplies a 44 px touch area');
}

test('A16', '切换情景与演示模式连续', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await visit(page);
  await onPlayer(page);
  await seek(page, 2.4);
  await command(page, 'scenario', 'qa-under').click();
  await atTime(page, 0);
  await ui(page, 'step-select').selectOption('0.3');
  await seek(page, 1.3);
  const note = await ui(page, 'comment-title').innerText();
  await command(page, 'present').click();
  await visible(page.locator('.pl-present'));
  await page.waitForFunction(() => document.fullscreenElement?.classList.contains('pl-present'));
  await atTime(page, 1.3);
  const screen = await stageFit(page);
  assert.ok(Math.abs((screen.left + screen.right) / 2 - 720) <= 3, 'desktop presentation court is centered');
  await below(page.locator('.pl-controls'), playerBoard(page));
  await captureResponsive(page, 'desktop-presentation.png');
  await page.evaluate(() => document.exitFullscreen());
  await count(page.locator('.pl-present'), 0);
  assert.ok(await command(page, 'present').evaluate((button) => document.activeElement === button), 'native exit restores focus');
  await atTime(page, 1.3);
  assert.equal(await ui(page, 'step-select').inputValue(), '0.3');
  assert.equal(await ui(page, 'comment-title').innerText(), note);
  await command(page, 'back').click();
  await onPlayer(page);
  await atTime(page, 1.3);
  assert.equal(await ui(page, 'step-select').inputValue(), '0.3');
  assert.equal(await command(page, 'scenario', 'qa-under').getAttribute('aria-pressed'), 'true');

  await page.locator('.pl-page').evaluate((element) => {
    element.requestFullscreen = () => Promise.reject(new DOMException('Test denied fullscreen', 'NotAllowedError'));
  });
  await command(page, 'present').click();
  await visible(page.locator('.pl-present'));
  assert.equal(await page.evaluate(() => document.fullscreenElement), null);
  await page.keyboard.press('Escape');
  await count(page.locator('.pl-present'), 0);
  assert.ok(await command(page, 'present').evaluate((button) => document.activeElement === button), 'Escape restores focus');
  await atTime(page, 1.3);

  await page.setViewportSize({ width: 390, height: 844 });
  await command(page, 'back').click();
  await onPlayer(page, '验收全场左攻与演示长标题换向检查');
  await page.locator('.pl-page').evaluate((element) => { element.requestFullscreen = undefined; });
  await seek(page, 2.4);
  await ui(page, 'step-select').selectOption('0.1');
  await command(page, 'speed', '0.5').click();
  await command(page, 'filter', 'offense').click();
  const before = await coordinates(playerBoard(page));
  const routes = await routeInk(playerBoard(page));
  await command(page, 'present').tap();
  await visible(page.locator('.pl-present'));
  await eventually(() => stageFit(page, { tight: true, minWidth: 360, maxWidth: 368 }));
  await assertTouchControls(page);
  await captureResponsive(page, 'phone-portrait.png');
  await page.setViewportSize({ width: 844, height: 390 });
  const landscape = await eventually(() => stageFit(page, { minWidth: 400 }));
  const controls = await page.locator('.pl-controls').boundingBox();
  const lowerControl = await command(page, 'next-step').boundingBox();
  assert.ok(controls.x >= landscape.right - 1 && landscape.top >= 0 && landscape.bottom <= 391 &&
    lowerControl.y + lowerControl.height <= 391, 'court and main controls are visible side by side');
  await atTime(page, 2.4);
  assert.deepEqual(await coordinates(playerBoard(page)), before);
  assert.equal(await routeInk(playerBoard(page)), routes);
  await assertRoster(playerBoard(page));
  await assertTouchControls(page);
  await captureResponsive(page, 'phone-landscape.png');
  await command(page, 'next-step').tap();
  await atTime(page, 2.5);
  await page.setViewportSize({ width: 390, height: 844 });
  await atTime(page, 2.5);
  await command(page, 'present').tap();
  await atTime(page, 2.5);
  assert.equal(await ui(page, 'step-select').inputValue(), '0.1');
  for (const [group, option] of [['mode', 'time'], ['speed', '0.5'], ['filter', 'offense']]) {
    assert.equal(await command(page, group, option).getAttribute('aria-pressed'), 'true');
  }
  await command(page, 'next-step').tap();
  await atTime(page, 2.6);

  await seek(page, 0.5);
  await command(page, 'play').tap();
  await command(page, 'present').tap();
  await page.setViewportSize({ width: 844, height: 390 });
  await content(command(page, 'play'), /暂停/);
  await eventually(async () => assert.ok(Number(await ui(page, 'range').inputValue()) > 0.65, 'playback continues across presentation and rotation'));
  await command(page, 'present').tap();
  await content(command(page, 'play'), /暂停/);
  await command(page, 'play').tap();
}, { records: responsiveRecords, touch: true });
test('A17', '持球环、飞行状态和球点', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  const board = playerBoard(page);
  await assertRoster(board);
  await count(board.locator('[data-player="o1"] > circle'), 3);
  await seek(page, 3.6);
  await content(ui(page, 'ball-state'), /球在飞行/);
  await count(board.locator(':scope > circle'), 0);
  await command(page, 'ball').click();
  await count(board.locator(':scope > circle'), 1);
  await jump(page, 4);
  await content(ui(page, 'ball-state'), /进攻 4 号持球/);
  await count(board.locator('[data-player="o4"] > circle'), 4);
  await assertRoster(board);
}, personal);

const actionOn = (court, kind, player) => court.locator(`[data-action-kind="${kind}"]${player ? `[data-action-player="${player}"]` : ''}`);
const actionTeams = (court) => court.locator('[data-action-team]').evaluateAll((routes) => [...new Set(routes.map((route) => route.dataset.actionTeam))].sort());
async function openActionLab(page) {
  await teaching(page);
  await page.getByRole('link', { name: /动作图例/ }).first().click();
  await page.getByRole('link', { name: /打开动作练习/ }).click();
  await visible(playerBoard(page));
}
const frameCount = (page) => page.locator('.pl-frame-list [data-command="jump"]').count();
const lastFrame = async (page) => jump(page, (await frameCount(page)) - 1);
const latestDraft = (page, id) => page.evaluate((id) => {
  const records = JSON.parse(localStorage.getItem('playlines-v1') || '[]');
  return id ? records.find((record) => record.id === id)?.draft : records.at(-1)?.draft;
}, id);
function testFrame(draft, index, branchIndex = 0) {
  assert.ok(draft, 'expected an actual persisted draft');
  return (draft.scenarios?.[branchIndex]?.frames || draft.frames)[index];
}
async function canvasClick(page, position) {
  const court = editorBoard(page);
  await court.scrollIntoViewIfNeeded();
  await page.mouse.click(...await svgPoint(court, position));
}
async function action(page, tool, kind, player, { target, landing, waypoints = [] } = {}) {
  await ed(page, `tool:${tool}`).click();
  await field(page, 'action-kind').selectOption(kind);
  await field(page, 'action-player').selectOption(player);
  if (target) await field(page, 'action-target').selectOption(target);
  if (landing) await field(page, 'action-landing').selectOption(landing);
  if (waypoints.length) {
    await ed(page, 'action-draw').click();
    for (const point of waypoints) await canvasClick(page, point);
    await ed(page, 'action-draw').click();
  }
  await ed(page, 'confirm-action').click();
}
test('A18', '弯路线插值、交叉线路及重画替换', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  await seek(page, 2);
  const origin = (await coordinates(playerBoard(page))).o4;
  await seek(page, 3);
  const endpoint = (await coordinates(playerBoard(page))).o4;
  await seek(page, 2.5);
  const midpoint = (await coordinates(playerBoard(page))).o4;
  assert.ok(origin[0] < midpoint[0] && midpoint[0] < endpoint[0], 'player moves continuously between keyframes');
  assert.ok(midpoint[1] > Math.max(origin[1], endpoint[1]), 'interpolation follows the drawn curved route');
  await jump(page, 2);
  await count(actionOn(playerBoard(page), 'over', 'd1'), 1);
  await count(actionOn(playerBoard(page), 'dribble', 'o1'), 1);
  await command(page, 'back').click();
  await menu(page, 'qa-pnr', 'edit');
  await ed(page, 'frame:3').click();
  const before = await routeInk(editorBoard(page));
  await ed(page, 'edit-action:0').click();
  await ed(page, 'action-clear').click();
  await ed(page, 'action-draw').click();
  await canvasClick(page, [61, 28]);
  await ed(page, 'action-draw').click();
  await ed(page, 'confirm-action').click();
  await count(actionOn(editorBoard(page), 'roll', 'o4'), 1);
  assert.notEqual(await routeInk(editorBoard(page)), before);
  const updated = testFrame(await latestDraft(page, 'qa-pnr'), 3);
  assert.equal(updated.actions.filter((item) => item.kind === 'roll').length, 1);
  assert.ok(Math.abs(updated.actions[0].points[1][0] - 61) < 1);
}, personal);
test('A19', '挡拆防守同开场、同短墙和不同线路', async ({ page }) => {
  await teaching(page, 'defense');
  if (await currentTeaching(page)) {
    await openLesson(page,'hc-v1-wnba-hedge-low-help');
    const board = playerBoard(page);
    const originalOpening = await coordinates(board);
    const read = async variant => {
      await jump(page,3);
      await assertRoster(board);
      return {
        screen:await board.locator('[data-review-screen]').getAttribute('transform'),
        route:await actionOn(board,variant,'d1').innerHTML(),
        defender:(await coordinates(board)).d1
      };
    };
    const over=await read('over');
    await command(page,'compare-phase').click();
    const under=await read('under');
    assert.equal(over.screen,under.screen);
    assert.notEqual(over.route,under.route);
    assert.notDeepEqual(over.defender,under.defender);
    await command(page,'compare-phase').click();
    await command(page,'whole-play').click();
    await jump(page,0);
    assert.deepEqual(await coordinates(board),originalOpening);
    return;
  }
  await onPlayer(page, '挡拆防守');
  const board = playerBoard(page);
  const open = await coordinates(board);
  const states = [];
  for (const [variant, label] of [['over', '挤过'], ['under', '绕后']]) {
    await command(page, 'scenario', variant).click();
    await assertRoster(board);
    assert.deepEqual(await coordinates(board), open);
    await jump(page, 2);
    const screen = await actionOn(board, 'screen').innerHTML();
    const route = await actionOn(board, variant, 'd1').innerHTML();
    await content(ui(page, 'comment-note'), new RegExp(label));
    assert.equal(await board.locator('[data-action-team="offense"]:not([data-action-kind="screen"])').count(), 0);
    states.push({ screen, route, d1: (await coordinates(board)).d1 });
  }
  assert.equal(states[0].screen, states[1].screen);
  assert.notEqual(states[0].route, states[1].route);
  assert.notDeepEqual(states[0].d1, states[1].d1);
});
test('A20', '后撤、干拔、溜底线与卡位依次出现', async ({ page }) => {
  await openActionLab(page);
  const board = playerBoard(page);
  const drawings = [];
  for (const [index, kind, player] of [[1, 'stepback', 'o1'], [2, 'pullup', 'o1'], [3, 'baseline', 'o3'], [3, 'boxout', 'd4']]) {
    await jump(page, index);
    await assertRoster(board);
    const item = actionOn(board, kind, player);
    await count(item, 1);
    drawings.push(await item.innerHTML());
  }
  assert.equal(new Set(drawings).size, drawings.length);
  await content(ui(page, 'comment-title'), /溜底线与卡位/);
  assert.match(drawings.at(-1), /Q-34/);
});
test('A21', '高位、低位、禁区和外线的不同落点', async ({ page }) => {
  await openActionLab(page);
  const court = playerBoard(page);
  const landings = [];
  for (const [scenario, explanation] of [['roll-high', '高位'], ['roll-low', '低位'], ['roll-paint', '禁区'], ['pop-catch', '外线']]) {
    await command(page, 'scenario', scenario).click();
    await lastFrame(page);
    await assertRoster(court);
    await content(ui(page, 'comment-note'), new RegExp(explanation));
    await count(actionOn(court, scenario.startsWith('roll-') ? 'roll' : 'pop', 'o4'), 1);
    landings.push((await coordinates(court)).o4.join(','));
  }
  assert.equal(new Set(landings).size, 4);
});
test('A22', '外弹接球、外弹投篮与持球者投篮', async ({ page }) => {
  await openActionLab(page);
  const court = playerBoard(page);
  await command(page, 'scenario', 'pop-catch').click();
  await lastFrame(page);
  await content(ui(page, 'ball-state'), /进攻 4 号持球/);
  await count(actionOn(court, 'shot'), 0);
  await command(page, 'scenario', 'pop-shot').click();
  await jump(page, (await frameCount(page)) - 2);
  await content(ui(page, 'ball-state'), /进攻 4 号持球/);
  await lastFrame(page);
  await count(actionOn(court, 'shot', 'o4'), 1);
  await command(page, 'scenario', 'pop-handler').click();
  await jump(page, (await frameCount(page)) - 2);
  await content(ui(page, 'ball-state'), /进攻 1 号持球/);
  await lastFrame(page);
  await count(actionOn(court, 'shot', 'o1'), 1);
});
test('A23', '动作切换与线路滤镜保留球权', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  const court = playerBoard(page);
  await jump(page, 1);
  await count(actionOn(court, 'screen'), 1);
  await jump(page, 2);
  await count(actionOn(court, 'dribble'), 1);
  const lineup = await coordinates(court);
  const ball = await ui(page, 'ball-state').innerText();
  for (const side of ['offense', 'defense']) {
    await command(page, 'filter', side).click();
    assert.equal(await court.locator(`[data-action-team]:not([data-action-team="${side}"]):not([data-action-kind="screen"])`).count(), 0);
    assert.deepEqual(await coordinates(court), lineup);
    assert.equal(await ui(page, 'ball-state').innerText(), ball);
  }
  await jump(page, 4);
  await content(ui(page, 'ball-state'), /进攻 4 号持球/);
  await count(actionOn(court, 'dribble'), 0);
}, personal);

test('A24', '全场左篮、十人布阵和向下一帧继承', async ({ page }) => {
  await startEditor(page, { full: true });
  assert.equal(await field(page, 'direction').inputValue(), 'left');
  assertCourt(await courtMeasure(editorBoard(page)), 'full');
  await assertRoster(editorBoard(page));
  await setBall(page, 'o1');
  const before = testFrame(await latestDraft(page), 0);
  await ed(page, 'add').click();
  const copied = testFrame(await latestDraft(page), 1);
  assert.deepEqual(copied.players, before.players);
  assert.equal(copied.ball, 'o1');
  await ed(page, 'tool:move').click();
  await dragPlayer(page, 'o4', [45, 52]);
  const changed = testFrame(await latestDraft(page), 1);
  assert.notDeepEqual(changed.players, before.players);
  await ed(page, 'frame:0').click();
  assert.deepEqual(testFrame(await latestDraft(page), 0).players, before.players);
});
test('A25', '插入、复制、调序、删除、撤销和重做', async ({ page }) => {
  await visit(page);
  await menu(page, 'qa-pnr', 'edit');
  await ed(page, 'frame:2').click();
  const frames = () => page.locator('.ed-frame-select');
  const manage = async (name) => {
    await ed(page, 'frame-menu').click();
    await ed(page, name).click();
  };
  await count(frames(), 5);
  await manage('insert');
  await count(frames(), 6);
  await ed(page, 'frame:2').click();
  await manage('duplicate');
  await count(frames(), 7);
  const before = testFrame(await latestDraft(page, 'qa-pnr'), 3);
  await manage('earlier');
  assert.equal(testFrame(await latestDraft(page, 'qa-pnr'), 2).id, before.id);
  await visible(page.getByText('待复核', { exact: true }).first());
  await manage('delete');
  await count(frames(), 6);
  await ed(page, 'undo').click();
  await count(frames(), 7);
  assert.equal(testFrame(await latestDraft(page, 'qa-pnr'), 2).id, before.id);
  await ed(page, 'redo').click();
  await count(frames(), 6);
}, personal);
async function startHistoricalEditor(page) {
  await visit(page,'#personal');
  const id=await page.evaluate(()=>{
    const id=PL.newId();
    PL.saveDraft({id,title:'',side:'personal',court:'half',direction:'right',category:'',tags:[],timeMode:'auto',
      frames:[{id:'historical-opening',title:'开场阵型',players:PL.opening(),ball:null,actions:[]}]});
    return id;
  });
  await visit(page,`#editor?id=${id}`);
  await visible(editorBoard(page));
}
async function startScreen(page, first = 'o4') {
  await startHistoricalEditor(page);
  await setBall(page, 'o1');
  await ed(page, 'add').click();
  await ed(page, 'tool:move').click();
  await dragPlayer(page, first, [36, 50]);
}
async function assertScreen(page, player) {
  const frame = testFrame(await latestDraft(page), 1);
  const screens = frame.actions.filter(({ kind }) => kind === 'screen');
  assert.equal(screens.length, 1);
  assert.deepEqual([screens[0].player, screens[0].target, screens[0].defender], [player, 'o1', 'd1']);
  await count(actionOn(editorBoard(page), 'screen', player), 1);
  await content(page.locator('.ed-inspector'), new RegExp(`${player[1]} 号.*1 号设掩护`));
}
test('A26', '唯一候选识别 4 号掩护', async ({ page }) => {
  await startScreen(page);
  await ed(page, 'tool:screen').click();
  await assertScreen(page, 'o4');
});
test('A27', '2 号唯一候选及多人候选确认', async ({ page }) => {
  await startScreen(page, 'o2');
  await ed(page, 'tool:screen').click();
  await assertScreen(page, 'o2');
  await ed(page, 'remove-action:0').click();
  await ed(page, 'tool:move').click();
  await dragPlayer(page, 'o4', [37, 56]);
  await ed(page, 'tool:screen').click();
  await visible(ed(page, 'candidate:o2'));
  await visible(ed(page, 'candidate:o4'));
  assert.equal(testFrame(await latestDraft(page), 1).actions.filter(({ kind }) => kind === 'screen').length, 0);
  await ed(page, 'candidate:o4').click();
  await ed(page, 'confirm-screen').click();
  await assertScreen(page, 'o4');
});
test('A28', '确认绕后与顺下建议，再编辑为外弹', async ({ page }) => {
  await startScreen(page);
  await ed(page, 'tool:screen').click();
  await ed(page, 'add').click();
  await ed(page, 'tool:move').click();
  await dragPlayer(page, 'd1', [57, 35]);
  await action(page, 'route', 'under', 'd1', { waypoints: [[43, 40]] });
  await count(actionOn(editorBoard(page), 'under', 'd1'), 1);
  await ed(page, 'tool:move').click();
  await dragPlayer(page, 'o4', [56, 25]);
  await content(page.locator('.ed-inspector'), /建议顺下到高位/);
  await ed(page, 'confirm-suggest').click();
  await ed(page, 'edit-action:1').click();
  await field(page, 'action-kind').selectOption('pop');
  await field(page, 'action-landing').selectOption('外线');
  await ed(page, 'confirm-action').click();
  await content(page.locator('.ed-inspector'), /外弹到外线/);
  const actions = testFrame(await latestDraft(page), 2).actions;
  assert.deepEqual(actions.map(({ kind }) => kind), ['under', 'pop']);
  assert.equal(testFrame(await latestDraft(page), 2).ball, 'o1');
});
test('A29', '仅移动或改球权不会虚构确认动作', async ({ page }) => {
  await playableDraft(page);
  await ed(page, 'tool:move').click();
  await dragPlayer(page, 'o3', [50, 20]);
  const frame = testFrame(await latestDraft(page), 1);
  assert.equal(frame.ball, 'o4');
  assert.equal(frame.actions.length, 0);
  assert.notDeepEqual(frame.players, testFrame(await latestDraft(page), 0).players);
  await ed(page, 'preview-current').click();
  await content(ui(page, 'ball-state'), /进攻 4 号持球/);
  assert.doesNotMatch(await ui(page, 'comment-action').innerText(), /传球|后撤步/);
});
async function timingEditor(page, mode, frames = 4) {
  await playableDraft(page, frames);
  await ed(page, 'time-toggle').click();
  await ed(page, `time-mode:${mode}`).click();
}
const timeInput = (page, index) => field(page, `time:${index}`);
test('A30', '四帧留空的新版默认 8 秒，历史稿保留 1 秒过渡', async ({ page }) => {
  await startEditor(page);
  await setBall(page,'o1');
  for (let i=0;i<3;i++) await ed(page,'add').click();
  await action(page,'pass','pass','o1',{target:'o4'});
  await ed(page, 'preview').click();
  await atTime(page, 0, 8);
  await command(page, 'play').click();
  await eventually(async () => assert.ok(Number(await ui(page, 'range').inputValue()) > 0.1));
  await command(page, 'play').click();
  await content(command(page, 'play'), /继续/);
  await command(page, 'play').click();
  await command(page, 'back').last().click();
  await save(page, '四帧自动节奏');
  await visible(cardOpen(page, '四帧自动节奏'));
  await startHistoricalEditor(page);
  await setBall(page,'o1');
  for (let i=0;i<3;i++) await ed(page,'add').click();
  await setBall(page,'o4');
  await ed(page,'preview').click();
  await atTime(page,0,3);
});
test('A31', '混合过渡时间、默认值和修改后总时长', async ({ page }) => {
  await timingEditor(page, 'duration');
  await timeInput(page, 1).fill('2');
  await timeInput(page, 2).fill('1');
  await content(page.locator('.ed-use-time'), /演示 4 秒/);
  await ed(page, 'preview').click();
  await atTime(page, 0, 4);
  await jump(page, 1);
  await atTime(page, 2, 4);
  await command(page, 'back').last().click();
  await timeInput(page, 1).fill('3');
  await content(page.locator('.ed-use-time'), /演示 5 秒/);
  await ed(page, 'preview').click();
  await jump(page, 1);
  await atTime(page, 3, 5);
});
test('A32', '24、23、空、10 与 16.5 秒间隔', async ({ page }) => {
  await timingEditor(page, 'clock');
  for (const [index, value] of [[0, '24'], [1, '23'], [3, '10']]) await timeInput(page, index).fill(value);
  await ed(page, 'preview').click();
  await atTime(page, 0, 14);
  await content(ui(page, 'clock'), /24\.0 秒/);
  await jump(page, 1);
  await atTime(page, 1, 14);
  await content(ui(page, 'clock'), /23\.0 秒/);
  await jump(page, 2);
  await atTime(page, 7.5, 14);
  await content(ui(page, 'clock'), /16\.5 秒/);
  if (await ui(page,'step-select').isVisible()) await ui(page,'step-select').selectOption('0.1');
  await command(page, 'next-step').click();
  await atTime(page, 7.6, 14);
  await content(ui(page, 'clock'), /16\.4 秒/);
});
test('A33', '错误的进攻钟先提示，修正或清空可预览', async ({ page }) => {
  await timingEditor(page, 'clock', 2);
  await timeInput(page, 0).fill('12');
  await timeInput(page, 1).fill('15');
  await ed(page, 'preview').click();
  await content(page.locator('.ed-inspector'), /读数需小于/);
  await count(playerBoard(page), 0);
  await timeInput(page, 1).fill('10');
  await ed(page, 'preview').click();
  await atTime(page, 0, 2);
  await command(page, 'back').last().click();
  await timeInput(page, 1).fill('');
  await ed(page, 'preview').click();
  await atTime(page, 0, 1);
});
test('A34', '单个进攻钟读数或全空均保留精细步进', async ({ page }) => {
  await timingEditor(page, 'clock', 2);
  await timeInput(page, 1).fill('10');
  for (const recorded of [true, false]) {
    await ed(page, 'preview').click();
    await atTime(page, 0, 1);
    assert.equal(await ui(page, 'clock').isVisible(), false);
    await jump(page, 1);
    assert.equal(await ui(page, 'clock').isVisible(), recorded);
    if (recorded) await content(ui(page, 'clock'), /10\.0 秒/);
    const legacy = await ui(page,'step-select').isVisible();
    if (legacy) await ui(page,'step-select').selectOption('0.2');
    await command(page, 'back-step').click();
    await atTime(page, legacy ? 0.8 : 0.9, 1);
    if (recorded) {
      await command(page, 'back').last().click();
      await timeInput(page, 1).fill('');
    }
  }
});

test('A35', '从当前帧或开场预览并返回续编', async ({ page }) => {
  await playableDraft(page, 3);
  await field(page, 'note').fill('预览后恢复的备注');
  await ed(page, 'preview-current').click();
  await atTime(page, 8, 8);
  await content(ui(page, 'comment-note'), /预览后恢复/);
  await command(page, 'back').last().click();
  assert.equal(await field(page, 'note').inputValue(), '预览后恢复的备注');
  await ed(page, 'add').click();
  await ed(page, 'preview').click();
  await atTime(page, 0, 8);
  await command(page, 'back').last().click();
  await count(page.locator('.ed-frame-select'), 4);
  await content(page.locator('.ed-frame-index'), /第 4 帧/);
});
test('A36', '名称必填，保存后名称和标签可搜索', async ({ page }) => {
  await startEditor(page);
  await setBall(page,'o1');
  await ed(page,'add').click();
  await action(page,'pass','pass','o1',{target:'o4'});
  await ed(page, 'save').click();
  await page.getByRole('button', { name: '保存战术', exact: true }).click();
  await content(page.getByRole('dialog'), /请输入战术名称/);
  await page.locator('input[name="title"]').fill('从界面保存的测试战术');
  await page.locator('select[name="category"]').selectOption('其他');
  await page.locator('input[name="tags"]').fill('训练备查、续编');
  await page.getByRole('button', { name: '保存战术', exact: true }).click();
  await field(page, 'q').fill('从界面保存');
  await field(page, 'category').selectOption('其他');
  await field(page, 'tag').selectOption('训练备查');
  await listCount(page, 1);
  await onPlayer(page, '从界面保存的测试战术');
  await assertRoster(playerBoard(page));
});
test('A37', '回放读正式版，刷新后可续编独立草稿', async ({ page }) => {
  await visit(page);
  await menu(page, 'qa-pnr', 'edit');
  await field(page, 'note').fill('刷新恢复的未发布修改');
  await ed(page, 'back').click();
  await page.reload();
  await onPlayer(page);
  await content(ui(page, 'comment-note'), /正式开场说明/);
  await command(page, 'back').click();
  await menu(page, 'qa-pnr', 'edit');
  assert.equal(await field(page, 'note').inputValue(), '刷新恢复的未发布修改');
  await save(page, '验收挡拆');
  await onPlayer(page);
  await content(ui(page, 'comment-note'), /刷新恢复的未发布修改/);
  for (const tab of ['images', 'steps', 'text']) {
    await command(page, 'tab', tab).click();
    await content(ui(page, 'view'), /刷新恢复的未发布修改/);
  }
  assert.equal(await latestDraft(page, 'qa-pnr'), null);
}, personal);
test('A38', '实际存储异常触发重试并保留正式版', async ({ context, page }) => {
  await context.addInitScript(() => {
    const original = Storage.prototype.setItem;
    window.failFormalOnce = true;
    Storage.prototype.setItem = function (key, value) {
      const publishesNewNote = key === 'playlines-v1' && JSON.parse(value).some((row) =>
        row.formal?.scenarios?.[0]?.frames?.[0]?.note === '写入失败后的重试备注');
      if (window.failFormalOnce && publishesNewNote) {
        window.failFormalOnce = false;
        throw new DOMException('deterministic write failure', 'QuotaExceededError');
      }
      return original.call(this, key, value);
    };
  });
  await visit(page);
  await menu(page, 'qa-pnr', 'edit');
  await field(page, 'note').fill('写入失败后的重试备注');
  await save(page, '验收挡拆');
  await content(page.getByRole('alert'), /保存暂未完成/);
  const current = await page.evaluate(() => JSON.parse(localStorage.getItem('playlines-v1')).find((row) => row.id === 'qa-pnr'));
  assert.equal(current.formal.scenarios[0].frames[0].note, '正式开场说明');
  assert.equal(current.draft.scenarios[0].frames[0].note, '写入失败后的重试备注');
  await page.getByRole('button', { name: '重试保存' }).click();
  await onPlayer(page);
  await content(ui(page, 'comment-note'), /写入失败后的重试备注/);
}, personal);
async function downloadBytes(page, button, extension) {
  const pending = page.waitForEvent('download', { timeout: 10000 });
  await button.click();
  const download = await pending;
  assert.ok(download.suggestedFilename().endsWith(extension));
  assert.equal(await download.failure(), null);
  return readFile(await download.path());
}
function assertPng(bytes) {
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.ok(bytes.readUInt32BE(16) >= 1000 && bytes.readUInt32BE(20) >= 700, 'full-size tactical PNG');
}
function zipFiles(bytes) {
  const files = [];
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const method = bytes.readUInt16LE(offset + 8);
    const length = bytes.readUInt32LE(offset + 18);
    const nameLength = bytes.readUInt16LE(offset + 26);
    const extraLength = bytes.readUInt16LE(offset + 28);
    const name = bytes.subarray(offset + 30, offset + 30 + nameLength).toString('utf8');
    const dataStart = offset + 30 + nameLength + extraLength;
    assert.equal(method, 0, 'exporter writes uncompressed PNG files');
    files.push([name, bytes.subarray(dataStart, dataStart + length)]);
    offset = dataStart + length;
  }
  return files;
}
test('A39', '单图、组图和真实 PNG、ZIP 下载', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  await jump(page, 1);
  const board = playerBoard(page);
  const expected = [await coordinates(board), await routeInk(board)];
  await command(page, 'tab', 'images').click();
  await content(ui(page, 'view'), /第 2 帧/);
  await page.getByRole('button', { name: '放大第 2 帧' }).click();
  const modal = page.locator('dialog[open]');
  const image = modal.locator('.pl-lightbox-image svg');
  await assertRoster(image);
  assert.deepEqual([await coordinates(image), await routeInk(image)], expected);
  const geometry = assertCourt(await courtMeasure(image), 'half');
  await measurePng(page, await downloadBytes(page, modal.locator('[data-command="export-one"]'), '.png'), geometry, 'half');
  await command(page, 'image-close').click();
  await command(page, 'image-group').click();
  await content(modal, /组图预览/);
  await command(page, 'image-next').click();
  await content(modal, /2 \/ 5/);
  const files = zipFiles(await downloadBytes(page, modal.locator('[data-command="export-all"]'), '.zip'));
  assert.equal(files.length, 5);
  for (const [name, bytes] of files) {
    assert.ok(name.endsWith('.png'));
    await measurePng(page, bytes, geometry, 'half');
  }
}, personal);
test('A40', '步骤卡描述球权和讲解，跳转画面一致', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  await command(page, 'tab', 'steps').click();
  const step = page.locator('.pl-steps-card').nth(1);
  await content(step, /正式掩护说明/);
  await content(step, /进攻 1 号持球/);
  await content(step, /进攻 4 号.*掩护/);
  const image = await routeInk(step.locator('svg.pl-court'));
  await step.getByRole('button', { name: '看这一帧' }).click();
  await atTime(page, 1);
  assert.equal(await routeInk(playerBoard(page)), image);
}, personal);
test('A41', '复制完整文字，更新确认动作后同步三种结果', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base.origin });
  await visit(page);
  await onPlayer(page);
  await command(page, 'tab', 'text').click();
  await command(page, 'copy-text').click();
  await content(page.locator('#toast'), /已复制/);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /正式开场说明/);
  assert.match(copied, /进攻 4 号.*掩护/);
  assert.ok(copied.indexOf('开场阵型') < copied.indexOf('建立掩护'));
  await command(page, 'edit').click();
  await ed(page, 'frame:3').click();
  await ed(page, 'edit-action:0').click();
  await field(page, 'action-kind').selectOption('pop');
  await field(page, 'action-landing').selectOption('底角');
  await ed(page, 'confirm-action').click();
  await save(page, '验收挡拆');
  await onPlayer(page);
  await command(page, 'tab', 'images').click();
  await count(actionOn(ui(page, 'view'), 'pop', 'o4'), 1);
  for (const tab of ['steps', 'text']) {
    await command(page, 'tab', tab).click();
    await content(ui(page, 'view'), /外弹到底角/);
  }
}, personal);
test('A42', '断网继续教学、编辑、预览、保存和重开', async ({ context, page }) => {
  await visit(page);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), undefined, { timeout: 10000 });
  await context.setOffline(true);
  await teaching(page);
  if (await currentTeaching(page)) await openLesson(page,'hc-v1-ar-01');
  else await onPlayer(page, '挡拆顺下');
  await jump(page, 2);
  await assertRoster(playerBoard(page));
  await startEditor(page);
  await setBall(page,'o1');
  await ed(page,'add').click();
  await action(page,'pass','pass','o1',{target:'o4'});
  await ed(page, 'preview').click();
  await atTime(page, 0, 8);
  await command(page, 'back').last().click();
  await save(page, '断网保存练习');
  const reopened = await context.newPage();
  await visit(reopened);
  await onPlayer(reopened, '断网保存练习');
  await assertRoster(playerBoard(reopened));
});
test('A43', '新建完整挡拆、挤过、顺下接球并产出三种版本', async ({ page }) => {
  await startScreen(page);
  await ed(page, 'tool:screen').click();
  await assertScreen(page, 'o4');
  await ed(page, 'add').click();
  await ed(page, 'tool:move').click();
  await dragPlayer(page, 'd1', [34, 70]);
  await action(page, 'route', 'over', 'd1', { waypoints: [[29, 57]] });
  await ed(page, 'add').click();
  await ed(page, 'tool:move').click();
  await dragPlayer(page, 'o4', [69, 47]);
  await action(page, 'route', 'roll', 'o4', { landing: '禁区' });
  await action(page, 'pass', 'pass', 'o1', { target: 'o4' });
  const ending = testFrame(await latestDraft(page), 3);
  assert.equal(ending.ball, 'o4');
  assert.deepEqual(ending.actions.map(({ kind }) => kind), ['roll', 'pass']);
  await ed(page, 'preview').click();
  await seek(page, 0.9);
  await ui(page, 'step-select').selectOption('0.1');
  await command(page, 'next-step').click();
  await atTime(page, 1);
  await count(actionOn(playerBoard(page), 'screen', 'o4'), 1);
  await command(page, 'back-step').click();
  await atTime(page, 0.9);
  await command(page, 'back').last().click();
  await save(page, '新编完整挡拆');
  await onPlayer(page, '新编完整挡拆');
  await command(page, 'tab', 'images').click();
  await count(actionOn(ui(page, 'view'), 'screen', 'o4'), 1);
  await count(actionOn(ui(page, 'view'), 'over', 'd1'), 1);
  for (const tab of ['steps', 'text']) {
    await command(page, 'tab', tab).click();
    await content(ui(page, 'view'), /掩护/);
    await content(ui(page, 'view'), /挤过/);
    await content(ui(page, 'view'), /顺下/);
  }
});
test('A44', '课程卡、画板、播放器、缩略图和图例只有 1–5 号', async ({ page }) => {
  await teaching(page);
  await assertEachRoster(page.locator('.card-court svg.pl-court'));
  for (const court of await page.locator('.card-court svg.pl-court').all()) {
    assertCourt(await courtMeasure(court), await court.getAttribute('data-court-type'));
  }
  await page.getByRole('link', { name: /动作图例/ }).first().click();
  await assertEachRoster(page.locator('.court-legend-card svg.pl-court'));
  await page.locator('.court-legend-card').first().click();
  await assertRoster(page.locator('dialog[open] svg.pl-court'));
  const legend = page.locator('dialog[open] svg.pl-court');
  assertCourt(await courtMeasure(legend), await legend.getAttribute('data-court-type'));
  assertPng(await downloadBytes(page, page.locator('[data-legend-save]'), '.png'));
  await visit(page, '#personal');
  await menu(page, 'qa-pnr', 'edit');
  await assertRoster(editorBoard(page));
  await assertEachRoster(page.locator('.ed-frame-court svg.pl-court'));
  await ed(page, 'back').click();
  await onPlayer(page);
  for (const time of [0, 1.4, 4]) {
    await seek(page, time);
    await assertRoster(playerBoard(page));
  }
}, personal);
test('A45', '场外边注可收展，导出不带文字和引线', async ({ page }) => {
  await visit(page);
  await onPlayer(page);
  await jump(page, 2);
  const board = playerBoard(page);
  await command(page, 'notes').click();
  await visible(ui(page, 'notes'));
  const note = await ui(page, 'notes').innerText();
  assert.ok(note.length > 10);
  assert.ok(!(await board.textContent()).includes(note));
  const leader = board.locator('[data-note-leader] path');
  await count(leader, 1);
  assert.ok(await leader.getAttribute('stroke-dasharray'), 'rendered leader is dashed');
  const intersections = await leader.evaluate((path) => {
    const svg = path.ownerSVGElement;
    const line = path.getBoundingClientRect();
    const throughLeader = (x, y) => Math.abs(x - line.x) < 3 && y >= line.top - 3 && y <= line.bottom + 3;
    const playerBoxes = [...svg.querySelectorAll('[data-player]')].map((token) => token.getBoundingClientRect());
    const hitsPlayer = playerBoxes.some((box) => line.x >= box.left - 3 && line.x <= box.right + 3 && line.top <= box.bottom + 3 && line.bottom >= box.top - 3);
    const hitsAction = [...svg.querySelectorAll('[data-action-kind] :is(path, circle, polygon)')].some((shape) => {
      const length = shape.getTotalLength();
      const matrix = shape.getScreenCTM();
      const samples = Math.max(2, Math.ceil(length * Math.hypot(matrix.a, matrix.b) / 3));
      return Array.from({ length: samples }, (_, i) => i / (samples - 1))
        .some((ratio) => {
          const point = shape.getPointAtLength(ratio * length).matrixTransform(matrix);
          return throughLeader(point.x, point.y);
        });
    });
    return { hitsPlayer, hitsAction };
  });
  assert.deepEqual(intersections, { hitsPlayer: false, hitsAction: false });
  await command(page, 'notes').click();
  assert.equal(await ui(page, 'notes').isVisible(), false);
  await count(board.locator('[data-note-leader]'), 0);
  await command(page, 'tab', 'images').click();
  await count(ui(page, 'view').locator('[data-note-leader]'), 0);
  await assertEachRoster(ui(page, 'view').locator('svg.pl-court'));
  await command(page, 'back').click();
  await onPlayer(page, '验收无引线间隙');
  await jump(page, 1);
  await command(page, 'notes').click();
  await visible(ui(page, 'notes'));
  await content(ui(page, 'notes'), /途经路线挡住底边/);
  await count(playerBoard(page).locator('[data-note-leader]'), 0);
}, { records: () => {
  const fixtures = sampleRecords();
  const play = structuredClone(fixtures[1].formal);
  Object.assign(play, { id: 'qa-no-leader', title: '验收无引线间隙' });
  const route = makeAction('run', 'o4', [[3, 91], [97, 91]], '进攻 4 号横向移动');
  play.frames[1] = makeFrame('obstacle', '边注碰撞测试', 'o1', [route], { o4: [97, 91] }, '途经路线挡住底边');
  fixtures.push({ id: play.id, formal: play, draft: null, date: 4 });
  return fixtures;
} });
async function below(later, earlier) {
  const next = await later.boundingBox();
  const prev = await earlier.boundingBox();
  assert.ok(next && prev && next.y >= prev.y + prev.height - 2, 'narrow screen places controls after court');
}

async function assertFullCourt(court) {
  const geometry = await court.evaluate((svg) => {
    const inverse = svg.getCTM().inverse();
    const circles = (name) => [...svg.querySelectorAll(`[data-court-line="${name}"]`)].map((circle) => {
      const matrix = inverse.multiply(circle.getCTM());
      const radius = circle.r.baseVal.value;
      const center = new DOMPoint(circle.cx.baseVal.value, circle.cy.baseVal.value).matrixTransform(matrix);
      return [center.x, center.y, radius * Math.hypot(matrix.a, matrix.b), radius * Math.hypot(matrix.c, matrix.d)];
    }).sort((a, b) => a[0] - b[0]);
    const arcs = [...svg.querySelectorAll('[data-court-line="free-throw"], [data-court-line="free-throw-back"]')]
      .map((arc) => {
        const { width, height } = arc.getBBox();
        const matrix = inverse.multiply(arc.getCTM());
        return width * 2 * Math.hypot(matrix.a, matrix.b) / (height * Math.hypot(matrix.c, matrix.d));
      });
    return { rings: circles('rim'), center: circles('center'), arcs };
  });
  assert.equal(geometry.rings.length, 2);
  geometry.rings.forEach(([x,y,rx,ry], index) => {
    near(x, [1.575,26.425][index], .01, 'hoop position');
    near(y, 7.5, .01, 'hoop centerline');
    assert.ok(rx > 0 && Math.abs(rx - ry) <= .01, 'both hoops are round');
  });
  assert.equal(geometry.center.length, 1);
  const [[x, y, rx, ry]] = geometry.center;
  near(x, 14, .01, 'center circle x');
  near(y, 7.5, .01, 'center circle y');
  assert.ok(rx > 0 && Math.abs(rx - ry) <= .01, 'the center circle is round');
  assert.equal(geometry.arcs.length, 4);
  assert.ok(geometry.arcs.every((ratio) => Math.abs(ratio - 1) < 0.01), 'each free-throw half-circle is round');
}

test('A46', '响应式顺序、返回保留过滤和草稿恢复', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await visit(page);
  await field(page, 'q').fill('挡拆');
  await onPlayer(page);
  await stageFit(page);
  const wideBoard = await playerBoard(page).boundingBox();
  const wideRail = await page.locator('.pl-rail').boundingBox();
  assert.ok(wideRail.x > wideBoard.x + wideBoard.width - 4);
  await captureResponsive(page, 'desktop-player.png');
  for (const [width, height] of [[320, 568], [390, 844], [430, 932]]) {
    await page.setViewportSize({ width, height });
    await stageFit(page, { tight: true, minWidth: width - 30, maxWidth: width - 22 });
    await below(page.locator('.pl-controls'), playerBoard(page));
    await below(page.locator('.pl-rail-frames'), page.locator('.pl-controls'));
    await below(page.locator('.pl-commentary'), page.locator('.pl-rail-frames'));
    await assertRoster(playerBoard(page));
    await assertTouchControls(page);
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await page.locator('.pl-page').evaluate((element) => { element.requestFullscreen = undefined; });
  await command(page, 'present').tap();
  await stageFit(page, { tight: true, minWidth: 290 });
  await assertTouchControls(page);
  await command(page, 'present').tap();
  await stageFit(page, { tight: true, minWidth: 290 });
  await command(page, 'back').click();
  assert.equal(await field(page, 'q').inputValue(), '挡拆');
  await menu(page, 'qa-pnr', 'edit');
  await assertRoster(editorBoard(page));
  await below(page.locator('.ed-timeline'), editorBoard(page));
  await field(page, 'note').fill('窄屏草稿自动保存');
  await page.reload();
  assert.equal(await field(page, 'note').inputValue(), '窄屏草稿自动保存');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no horizontal document overflow');

  await visit(page);
  await field(page, 'q').fill('');
  for (const [title, hoop, direction] of [['验收全场左攻与演示长标题换向检查', 1.575, 'left'], ['验收全场右攻', 26.425, 'right']]) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await onPlayer(page, title);
    const court = playerBoard(page);
    await stageFit(page);
    await assertFullCourt(court);
    await page.setViewportSize({ width: 320, height: 568 });
    await stageFit(page, { tight: true, minWidth: 290 });
    await assertFullCourt(court);
    await assertRoster(court);
    await content(ui(page, 'ball-state'), /进攻 1 号持球/);
    await lastFrame(page);
    const tip = await actionOn(court, 'shot', 'o1').locator('polygon').evaluate((arrow) => {
      const point = arrow.points.getItem(0);
      const root = arrow.ownerSVGElement;
      const projected = new DOMPoint(point.x,point.y).matrixTransform(root.getCTM().inverse().multiply(arrow.getCTM()));
      return [projected.x, projected.y];
    });
    assert.ok(Math.hypot(tip[0] - hoop, tip[1] - 7.5) < .3, 'release arrow terminates near the corresponding real hoop');
    await command(page, 'tab', 'images').click();
    const finalCourt = ui(page, 'view').locator('svg.pl-court').last();
    await assertFullCourt(finalCourt);
    await assertRoster(finalCourt);
    const png = await downloadBytes(page, command(page, 'export-one').last(), '.png');
    await measurePng(page, png, assertCourt(await courtMeasure(finalCourt), 'full'), 'full', direction);
    await command(page, 'back').click();
  }

  await startEditor(page, { full: true });
  await setBall(page, 'o1');
  await ed(page, 'add').click();
  await ed(page, 'preview').click();
  await stageFit(page, { tight: true, minWidth: 290 });
  await assertFullCourt(playerBoard(page));
  await assertRoster(playerBoard(page));
  await page.locator('.pl-page').evaluate((element) => { element.requestFullscreen = undefined; });
  await command(page, 'present').tap();
  await stageFit(page, { tight: true, minWidth: 290 });
  await assertFullCourt(playerBoard(page));
  await assertTouchControls(page);
  await captureResponsive(page, 'phone-preview-320.png');
}, { records: responsiveRecords, touch: true });
async function checkAllFrames(page) {
  for (let frame = 0; frame < await frameCount(page); frame++) {
    await jump(page, frame);
    await assertRoster(playerBoard(page));
  }
}
test('A47', '四类战术的每帧及分支都保持五对五号码', async ({ page }) => {
  await teaching(page);
  const halfCourt = await currentTeaching(page);
  if (halfCourt) await openLesson(page,'hc-v1-ar-01');
  else await onPlayer(page, '挡拆顺下');
  await checkAllFrames(page);
  await teaching(page, 'defense');
  if (halfCourt) await openLesson(page,'hc-v1-wnba-hedge-low-help');
  else await onPlayer(page, '挡拆防守');
  await checkAllFrames(page);
  await (halfCourt ? command(page,'compare-phase') : command(page, 'scenario', 'under')).click();
  await checkAllFrames(page);
  await command(page, 'back').click();
  if (halfCourt) await openLesson(page,'hc-v1-cba-two-three-zone');
  else await onPlayer(page, '2–3 联防随球移动');
  await checkAllFrames(page);
  await visit(page, '#personal');
  await onPlayer(page);
  await checkAllFrames(page);
  await command(page, 'scenario', 'qa-under').click();
  await checkAllFrames(page);
  await command(page, 'tab', 'images').click();
  assertPng(await downloadBytes(page, command(page, 'export-one').first(), '.png'));
}, personal);
const lengthBetween = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
test('A48', '五对位、持球侧防守与真实掩护位置', async ({ page }) => {
  await teaching(page);
  const halfCourt = await currentTeaching(page);
  if (halfCourt) await openLesson(page,'hc-v1-ar-01');
  else await onPlayer(page, '挡拆顺下');
  const board = playerBoard(page);
  const openingPositions = await coordinates(board);
  const svgWidth = await board.evaluate((svg) => svg.viewBox.baseVal.width);
  assert.ok(openingPositions.d1[0] > openingPositions.o1[0], 'd1 begins on the basket side of o1');
  for (let player = 1; player <= 5; player++) {
    assert.ok(lengthBetween(openingPositions[`d${player}`], openingPositions[`o${player}`]) < svgWidth * 0.17);
  }
  await jump(page, 1);
  const screen = halfCourt ? board.locator('[data-review-screen][data-screen-by="o4"]') : actionOn(board,'screen','o4');
  await count(screen,1);
  const screenAt = halfCourt ? await screen.evaluate(node=>{
    const transform=node.transform.baseVal.getItem(0).matrix;
    return [transform.e,transform.f];
  }) : (await screen.getAttribute('data-anchor')).split(',').map(Number);
  const screenPositions = await coordinates(board);
  assert.ok(lengthBetween(screenAt, screenPositions.d1) < svgWidth * 0.12);
  assert.ok(lengthBetween(screenPositions.d4, screenPositions.o4) < svgWidth * 0.17);
  await jump(page, halfCourt ? 3 : 2);
  await count(actionOn(board, 'dribble', 'o1'), 1);
  assert.ok(lengthBetween((await coordinates(board)).o1, openingPositions.o1) > svgWidth * 0.1);
}, { manual: '教练核对其余球员的接应、盯防和协防任务，以及短墙角度是否确实构成有意义的追防障碍。' });
test('A49', '教学视角过滤线路、讲解和导出', async ({ page }) => {
  await teaching(page);
  if (await currentTeaching(page)) {
    await openLesson(page,'hc-v1-ar-01');
    const board=playerBoard(page);
    await jump(page,1);
    const position=await coordinates(board), ball=await ui(page,'ball-state').innerText();
    await count(board.locator('[data-review-screen]'),1);
    await command(page,'routes').click();
    await count(board.locator('[data-review-screen]'),1);
    await count(board.locator('[data-action-team]'),0);
    assert.deepEqual(await coordinates(board),position);
    assert.equal(await ui(page,'ball-state').innerText(),ball);
    await command(page,'routes').click();
    await jump(page,3);
    assert.deepEqual(await actionTeams(board),['defense','offense']);
    assertPng(await downloadBytes(page,command(page,'export-current'),'.png'));
    await command(page,'related').click();
    await heading(page,'挡拆外弹 · 红 2 拉到三分线外接球');
    await teaching(page,'defense');
    await openLesson(page,'hc-v1-wnba-hedge-low-help');
    await command(page,'compare-phase').click();
    await content(page.locator('[data-ui="phase-test"]'),/靠篮.*一侧/);
    await assertRoster(playerBoard(page));
    return;
  }
  await onPlayer(page, '挡拆顺下');
  const board = playerBoard(page);
  for (let index = 1; index < await frameCount(page); index++) {
    await jump(page, index);
    assert.deepEqual(await actionTeams(board), ['offense']);
  }
  assertPng(await downloadBytes(page, command(page, 'export-current'), '.png'));
  await command(page, 'related').click();
  await heading(page, '挡拆防守');
  await count(command(page, 'scenario'), 2);
  await jump(page, 2);
  assert.equal(await board.locator('[data-action-team="offense"]:not([data-action-kind="screen"])').count(), 0);
  await content(ui(page, 'comment-note'), /防守 1 号.*挤过/);
  await assertRoster(board);
});
test('A50', '2–3 联防开场与侧翼轮转', async ({ page }) => {
  await teaching(page, 'defense');
  const halfCourt = await currentTeaching(page);
  if (halfCourt) await openLesson(page,'hc-v1-cba-two-three-zone');
  else await onPlayer(page, '2–3 联防随球移动');
  const board = playerBoard(page);
  const start = await coordinates(board);
  assert.ok(Math.max(start.d1[0], start.d2[0]) < Math.min(start.d3[0], start.d4[0], start.d5[0]));
  await jump(page, halfCourt ? 3 : 1);
  const shifted = await coordinates(board);
  assert.ok(lengthBetween(shifted.d2, shifted.o2) < lengthBetween(start.d2, start.o2));
  assert.ok(shifted.d4[0] > shifted.d1[0], 'd4 continues to protect the basket side');
  await count(actionOn(board, 'defend'), 5);
  await content(ui(page, 'ball-state'), /进攻 2 号持球/);
  await content(ui(page, 'comment-note'), halfCourt ? /强侧|侧翼/ : /补高位.*护筐.*往篮下收/);
});
test('A51', '个人例共享起始十人，挤过顺下与绕后出手', async ({ page }) => {
  await visit(page);
  await page.locator('[data-copy-example]').click();
  if (await currentTeaching(page)) {
    await heading(page,'示例 · 挡拆顺下');
    const board=playerBoard(page);
    await assertRoster(board);
    const copied=await page.evaluate(()=>{
      const id=new URLSearchParams(location.hash.split('?')[1]).get('id');
      const play=PL.getPlay(id);
      return {source:play.caseRef.sourceKey,frames:play.frames.length,owners:play.frames.map(frame=>frame.ball)};
    });
    assert.deepEqual(copied,{source:'AR-01',frames:7,owners:['o1','o1','o1','o1','o1','o4',null]});
    await jump(page,3);
    assert.deepEqual(await actionTeams(board),['defense','offense']);
    for (const side of ['offense','defense','all']) {
      const previous=await coordinates(board), ball=await ui(page,'ball-state').innerText();
      await command(page,'filter',side).click();
      assert.deepEqual(await coordinates(board),previous);
      assert.equal(await ui(page,'ball-state').innerText(),ball);
    }
    await jump(page,5);
    await content(ui(page,'ball-state'),/进攻 4 号持球/);
    await lastFrame(page);
    await count(actionOn(board,'shot','o4'),1);
    await assertRoster(board);
    return;
  }
  await heading(page, '示例 · 本队挡拆应对');
  await visible(playerBoard(page));
  const board = playerBoard(page);
  const start = await coordinates(board);
  await jump(page, 2);
  assert.deepEqual(await actionTeams(board), ['defense', 'offense']);
  for (const side of ['offense', 'defense', 'all']) {
    const previous = await coordinates(board);
    const ball = await ui(page, 'ball-state').innerText();
    await command(page, 'filter', side).click();
    assert.deepEqual(await coordinates(board), previous);
    assert.equal(await ui(page, 'ball-state').innerText(), ball);
  }
  await jump(page, 3);
  await count(actionOn(board, 'roll', 'o4'), 1);
  await content(ui(page, 'ball-state'), /进攻 4 号持球/);
  await command(page, 'scenario', 'under').click();
  await atTime(page, 0);
  assert.deepEqual(await coordinates(board), start);
  await jump(page, 3);
  await content(ui(page, 'ball-state'), /进攻 1 号持球/);
  await lastFrame(page);
  await count(actionOn(board, 'shot', 'o1'), 1);
  await assertRoster(board);
});

const requested = process.argv.slice(2);
assert.equal(new Set(cases.map(({ id }) => id)).size, 51);
assert.ok(requested.every((id) => cases.some((item) => item.id === id)), 'test case IDs are A01 through A51');
const selected = cases.filter(({ id }) => requested.length === 0 || requested.includes(id));
const browser = await launchBrowser();
const results = [];
try {
  for (const item of selected) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 970 }, acceptDownloads: true, hasTouch: item.touch === true });
    context.setDefaultTimeout(2500);
    context.setDefaultNavigationTimeout(20_000);
    try {
      if (item.records) await seed(context, typeof item.records === 'function' ? item.records() : undefined);
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await item.run({ context, page });
      assert.deepEqual(pageErrors, [], 'no uncaught page errors');
      const status = item.manual ? 'PARTIAL' : 'PASS';
      results.push({ id: item.id, status });
      process.stdout.write(`${status} ${item.id} ${item.title}${item.manual ? ` | 人工待核 ${item.manual}` : ''}\n`);
    } catch (error) {
      results.push({ id: item.id, status: 'FAIL' });
      process.stdout.write(`FAIL ${item.id} ${item.title} | ${error.message.trim().replace(/\s+/g, ' ')}\n`);
      if (process.env.PLAYLINES_TRACE) console.error(error.stack);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
const totals = Object.fromEntries(['PASS', 'PARTIAL', 'FAIL'].map((status) => [status, results.filter((result) => result.status === status).length]));
process.stdout.write(`TOTAL ${results.length} | PASS ${totals.PASS} | PARTIAL ${totals.PARTIAL} | FAIL ${totals.FAIL}\n`);
process.exitCode = totals.FAIL > 0 ? 1 : 0;
