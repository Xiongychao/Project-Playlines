import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { assertCourt, courtMeasure, measurePng, meters } from '../court-checks.mjs';
import { launchBrowser } from '../playwright.mjs';

const run = resolve(process.argv[2] || 'test-results/tactic-agent/current');
const candidate = process.argv[4] ? { build: process.argv[4], sourceTree: process.argv[5] } :
  JSON.parse(await readFile(join(run, 'candidate.json'), 'utf8'));
const base = new URL(process.argv[3] || process.env.PLAYLINES_URL);
const output = join(run, 'a48');
const courtSelector = '[data-ui="board"] svg';

async function servedBuild() {
  const response = await fetch(new URL('sw.js', base), { cache: 'no-store' });
  assert.equal(response.status, 200);
  const build = (await response.text()).match(/cacheName\s*=\s*cachePrefix\s*\+\s*'([a-f\d]+)'/)?.[1];
  assert.equal(build, candidate.build, 'Served worker build must match the report candidate');
  return build;
}

const press = (locator, touch) => touch ? locator.tap() : locator.click();
const jump = (page, index, touch) => press(page.locator('.pl-frame-list [data-command="jump"]').nth(index), touch);
const screenshot = (page, name) => page.screenshot({ path: join(output, name), fullPage: true, animations: 'disabled' });

async function captureFrames(page, id, variant, touch) {
  const play = await page.evaluate(id => PL.getPlay(id), id);
  const frames = play.scenarios?.find(scenario => scenario.id === 'over')?.frames ?? play.frames;
  const rows = [];
  assert.equal(frames.length, 5);
  for (const [index, original] of frames.entries()) {
    await jump(page, index, touch);
    const time = Number(await page.locator('[data-ui="range"]').inputValue());
    assert.ok(Math.abs(time - original.t) <= .002, `${original.id} timeline position`);
    const board = page.locator(courtSelector);
    await board.scrollIntoViewIfNeeded();
    const court = assertCourt(await courtMeasure(board), 'half');
    const visible = await board.evaluate(svg => {
      const pair = value => value?.split(',').map(Number);
      const action = svg.querySelector('[data-action-kind="screen"]');
      const mark = svg.querySelector('[data-screen-mark]');
      const glyph = (mark || action)?.querySelector('[data-screen-glyph]');
      const matrix = glyph && svg.getScreenCTM().inverse().multiply(glyph.getScreenCTM());
      const mapped = (x, y) => {
        const point = new DOMPoint(x, y).matrixTransform(matrix);
        return [point.x, point.y];
      };
      return {
        players: [...svg.querySelectorAll('[data-player]')].map(node => ({
          id: node.dataset.player, label: node.querySelector('text').textContent.trim(), position: pair(node.dataset.anchor),
        })),
        holder: svg.querySelector('[data-court-holder]')?.dataset.player ?? null,
        actions: [...svg.querySelectorAll('[data-action-kind]')].map(node => ({
          kind: node.dataset.actionKind, player: node.dataset.actionPlayer,
          start: pair(node.dataset.actionStart), end: pair(node.dataset.actionEnd),
        })),
        wall: action && matrix ? {
          logical: pair(action.dataset.anchor), displayCenter: mapped(0, 0), displayAxis: [mapped(0, -18), mapped(0, 18)],
          tether: mark?.querySelector('path')?.getAttribute('d') ?? null,
        } : null,
      };
    });
    assert.equal(visible.players.length, 10);
    assert.deepEqual(visible.players.map(player => player.id).sort(), original.players.map(player => player.id).sort());
    assert.equal(visible.holder, original.ball);
    const caption = Object.fromEntries(await Promise.all(['frame-title', 'progress', 'ball-state', 'comment-action', 'comment-note']
      .map(async part => [part, await page.locator(`[data-ui="${part}"]`).innerText()])));
    assert.equal(caption['frame-title'], original.title);
    const filename = `${variant}-${original.id}.png`;
    await screenshot(page, filename);
    rows.push({ id: original.id, index, time, court, visible, caption, original, screenshot: filename });
  }
  return rows;
}

async function captureNotes(page, variant, touch) {
  await jump(page, 2, touch);
  const board = page.locator(courtSelector);
  const toggle = page.locator('[data-command="notes"]');
  const notes = page.locator('[data-ui="notes"]');
  const holder = board.locator('[data-court-holder]');
  assert.equal(await holder.getAttribute('data-player'), 'o1');
  assert.equal(await notes.isVisible(), false);
  await press(toggle, touch);
  const text = await notes.innerText();
  const related = await board.evaluate(svg => ({
    courtBottom: svg.getBoundingClientRect().bottom,
    noteTop: document.querySelector('[data-ui="notes"]').getBoundingClientRect().top,
    leader: svg.querySelector('[data-note-leader] path')?.getAttribute('stroke-dasharray'),
    textOnCourt: svg.textContent.includes(document.querySelector('[data-ui="notes"]').innerText),
  }));
  assert.match(text, /底角和弱侧空间保持/);
  assert.ok(related.noteTop >= related.courtBottom - 1 && related.leader && !related.textOnCourt);
  assert.equal(await holder.getAttribute('data-player'), 'o1');
  const filename = `${variant}-k-3-notes.png`;
  await screenshot(page, filename);
  let download;
  if (!touch) {
    const event = page.waitForEvent('download');
    await page.locator('[data-command="export-current"]').click();
    const name = 'D-k-3-pure.png';
    await (await event).saveAs(join(output, name));
    download = { name, measured: await measurePng(page, await readFile(join(output, name)), await courtMeasure(board), 'half', 'right') };
  }
  await press(toggle, touch);
  assert.equal(await notes.isVisible(), false);
  assert.equal(await board.locator('[data-note-leader]').count(), 0);
  return { text, ...related, screenshot: filename, download };
}

function inspectGeometry([opening, screen, drive, roll]) {
  const locate = (row, player) => row.visible.players.find(entry => entry.id === player).position;
  const subtract = (a, b) => a.map((value, index) => value - b[index]);
  const sum = (a, b) => a.map((value, index) => value + b[index]);
  const scale = (point, factor) => point.map(value => value * factor);
  const cross = ([x, y], [u, v]) => x * v - y * u;
  const distance = (a, b) => Math.hypot(...subtract(a, b));
  const wall = screen.visible.wall;
  assert.ok(wall && drive.visible.wall);
  assert.deepEqual(wall.logical, drive.visible.wall.logical);
  const span = subtract(wall.displayAxis[1], wall.displayAxis[0]);
  const start = subtract(wall.logical, scale(span, .5));
  const d1 = locate(screen, 'd1');
  const dribbleBend = meters(drive.original.actions.find(action => action.kind === 'dribble').points[1], 'half');
  const chase = subtract(dribbleBend, d1);
  const relative = subtract(start, d1);
  const denominator = cross(chase, span);
  const pursuitFraction = cross(relative, span) / denominator;
  const wallFraction = cross(relative, chase) / denominator;
  assert.ok(pursuitFraction >= 0 && pursuitFraction <= 1 && wallFraction >= 0 && wallFraction <= 1,
    'Direct pursuit to the first dribble bend intersects the logical wall axis');
  return {
    matchups: Object.fromEntries([1, 2, 3, 4, 5].map(n => [n, distance(locate(opening, `o${n}`), locate(opening, `d${n}`))])),
    d1BasketSide: subtract(locate(opening, 'd1'), locate(opening, 'o1')),
    displayTilt: Math.atan2(-span[0], span[1]) * 180 / Math.PI,
    logicalWallAxis: [start, sum(start, span)], wallDistanceToD1: distance(wall.logical, d1),
    d4NearScreener: distance(locate(screen, 'd4'), locate(screen, 'o4')),
    crossing: sum(d1, scale(chase, pursuitFraction)), pursuitFraction, wallFraction,
    weakSideHelp: distance(locate(drive, 'd5'), locate(roll, 'd5')),
  };
}

const build = await servedBuild();
await mkdir(output, { recursive: true });
const browser = await launchBrowser();
const result = { check: 'A48', build, commit: candidate.commit, sourceTree: candidate.sourceTree, url: base.href,
  browser: browser.version(), observations: {}, notes: {}, contexts: [] };
try {
  for (const [label, viewport] of Object.entries({ D: { width: 1440, height: 900 }, P: { width: 390, height: 844 } })) {
    const touch = label === 'P';
    const context = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1,
      acceptDownloads: true, serviceWorkers: 'block' });
    try {
      const page = await context.newPage();
      await page.goto(new URL('#teaching', base).href);
      assert.equal(await page.locator('meta[name="playlines-build"]').getAttribute('content'), build);
      await press(page.getByRole('link', { name: '挡拆顺下，查看演示', exact: true }), touch);
      await page.locator(courtSelector).waitFor();
      const actual = await page.evaluate(() => ({ visual: [visualViewport.width, visualViewport.height], ua: navigator.userAgent }));
      result.contexts.push({ label, touch, viewport, ...actual });
      result.observations[label] = await captureFrames(page, 'roll', label, touch);
      result.notes[label] = await captureNotes(page, label, touch);
      if (!touch) {
        await page.locator('#toast span').waitFor({ state: 'hidden', timeout: 5000 });
        await page.locator('[data-command="related"]').click();
        await page.getByRole('heading', { name: '挡拆防守', exact: true }).waitFor();
        await page.locator('[data-command="scenario"][data-value="over"]').click();
        result.observations.defense = await captureFrames(page, 'defense', 'defense', false);
      }
    } finally {
      await context.close();
    }
  }
  result.geometry = inspectGeometry(result.observations.D);
  await servedBuild();
  result.capture = 'complete';
} catch (error) {
  result.capture = 'failed';
  result.error = error.message;
  throw error;
} finally {
  await writeFile(join(output, 'observations.json'), JSON.stringify(result, null, 2) + '\n');
  await browser.close();
}
