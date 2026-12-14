import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer as reserveSocket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { loadCompetition } from '../lib/competition.mjs';
import { eventually, launchBrowser } from './playwright.mjs';
import { exerciseCompetitionEditor } from './competition-editor.mjs';
import { exerciseCompetitionRoundtrip } from './competition-editor-roundtrip.mjs';
import { verifyPriorityLessons } from './competition-priority.mjs';
import { meters } from './court-checks.mjs';

const firstBatch = ['cba-post-double', 'cba-two-three-zone'];
const roster = ['d1', 'd2', 'd3', 'd4', 'd5', 'o1', 'o2', 'o3', 'o4', 'o5'];
const evidence = process.env.PLAYLINES_COMPETITION_EVIDENCE;
const execute = promisify(execFile);
const command = (page, name) => page.locator(`[data-command="${name}"]`);
const edit = (page, name) => page.locator(`[data-ed="${name}"]`);
const field = (page, name) => page.locator(`[data-field="${name}"]`);
const part = (page, name) => page.locator(`[data-ui="${name}"]`);
const listing = (page) => page.locator('[data-case-id]');
const openCase = (page, base, id) => page.goto(`${base}/#player?id=${id}`, { timeout: 15_000 });

async function openPort() {
  const reservation = reserveSocket().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  return port;
}

async function serve(mode, port) {
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), PLAYLINES_COMPETITION_MODE: mode,
      PLAYLINES_TEACHING_VERSION:'legacy' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let diagnostics = '';
  child.stderr.setEncoding('utf8').on('data', (line) => { diagnostics += line; });
  async function stop() {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const closed = once(child, 'exit');
    child.kill();
    await closed;
  }
  try {
    await eventually(async () => assert.equal((await fetch(origin)).status, 200), 10_000);
    return { origin, stop };
  } catch (error) {
    await stop();
    throw new Error(`${mode} failed to start: ${diagnostics || error.message}`);
  }
}

async function capture(page, filename, courtOnly = false) {
  if (!evidence) return;
  const path = join(evidence, filename);
  if (courtOnly) {
    await part(page, 'board').screenshot({ path, animations: 'disabled' });
  } else {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path, animations: 'disabled' });
  }
}

async function download(page, button, filename) {
  const pending = page.waitForEvent('download', { timeout: 20_000 });
  await button.click();
  const object = await pending;
  assert.equal(await object.failure(), null);
  if (evidence) await object.saveAs(join(evidence, filename));
  return await readFile(await object.path());
}

function png(bytes) {
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  assert.ok([1056,2040].includes(width) && height === 1152, 'Match the PNG dimensions for one of the two court types');
}

function verifyArchive(bytes, count) {
  let offset = 0;
  let found = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    found++;
    assert.equal(bytes.readUInt16LE(offset + 8), 0, 'ZIP contains uncompressed PNG');
    const size = bytes.readUInt32LE(offset + 18);
    const nameLength = bytes.readUInt16LE(offset + 26);
    const nameEnd = offset + 30 + nameLength;
    const start = nameEnd + bytes.readUInt16LE(offset + 28);
    assert.equal(bytes.subarray(offset + 30, nameEnd).toString(), `frame-${String(found).padStart(2, '0')}.png`);
    png(bytes.subarray(start, start + size));
    offset = start + size;
  }
  assert.equal(found, count);
}

async function register(page, base) {
  await page.goto(`${base}/#teaching`, { timeout: 15_000 });
  await page.locator('.library-tabs').waitFor();
  return page.evaluate(() => ({
    mode: PL.competition.mode,
    counts: PL.competition.counts,
    ids: PL.teaching.filter((play) => play.caseRef).map(({ id }) => id),
  }));
}

async function refreshBuild(page, origin) {
  const script = await (await fetch(`${origin}/sw.js`)).text();
  const revision = script.match(/cachePrefix \+ '([\da-f]+)'/)?.[1];
  assert.ok(revision, 'deployed worker exposes the new asset revision');
  await page.reload({ timeout: 15_000 });
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
  await page.waitForFunction(async (revision) => {
    const shells = (await caches.keys()).filter((key) => key.startsWith('playlines-shell-'));
    return shells.length === 1 && shells[0].endsWith(revision) && !!navigator.serviceWorker.controller;
  }, revision, { timeout: 15_000 });
}

async function checkRejectedImport(origin) {
  const getAsset = async (name) => (await fetch(`${origin}/${name}`)).text();
  const paths = ['match.js', 'sw.js'];
  const installed = await Promise.all(paths.map(getAsset));
  const folder = await mkdtemp(join(tmpdir(), 'playlines-invalid-manifest-'));
  try {
    const file = join(folder, 'invalid.json');
    await writeFile(file, JSON.stringify({ schemaVersion: 1, id: 'invalid-test', caseIds: ['missing-competition-test'] }));
    await assert.rejects(execute(process.execPath, ['scripts/build.mjs'], {
      cwd: new URL('..', import.meta.url),
      env: { ...process.env, PLAYLINES_COMPETITION_MODE: 'release', PLAYLINES_COMPETITION_MANIFEST: file },
    }), /missing-competition-test.*未知战术 ID/s);
    assert.deepEqual(await Promise.all(paths.map(getAsset)), installed);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function checkMountedRelease(browser, upstream, expected) {
  const prefix = '/app/playlines/';
  const proxy = createHttpServer(async (request, response) => {
    const path = request.url;
    if (!path?.startsWith(prefix)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const asset = await fetch(upstream + '/' + path.slice(prefix.length));
      response.writeHead(asset.status, Object.fromEntries(asset.headers))
        .end(Buffer.from(await asset.arrayBuffer()));
    } catch {
      response.writeHead(502).end();
    }
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const origin = `http://127.0.0.1:${proxy.address().port}`;
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${origin}${prefix}#teaching`);
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    assert.equal(scope, origin + prefix);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.reload();
    assert.deepEqual(await page.evaluate(() => PL.teaching.filter((play) => play.caseRef).map((play) => play.id)), expected);
  } finally {
    await context.close();
    await new Promise((resolve) => proxy.close(resolve));
  }
}

async function jump(page, index) {
  await command(page, 'jump').and(page.locator(`[data-index="${index}"]`)).click();
}

function possession(player) {
  return player ? `${player.startsWith('o') ? '进攻' : '防守'} ${player.slice(1)} 号持球` : '无持球';
}

async function measureLessons(page, base, plays) {
  let frames = 0;
  let transitions = 0;
  for (const play of plays) {
    await openCase(page, base, play.id);
    await part(page, 'board').locator('svg').waitFor();
    const expected = play.frames.map(({ id, ball }) => ({ id, ball: possession(ball) }));
    const observed = await page.evaluate((id) => {
      const lesson = PL.getPlay(id);
      const timeline = PL.makeTimeline(lesson);
      const buttons = [...document.querySelectorAll('[data-command="jump"]')];
      const samples = timeline.times.slice(1).map((end, index) => {
        const start = timeline.times[index];
        const points = [start, (start + end) / 2, end].map((time) => timeline.at(time).frame);
        return end > start && points.every((frame) =>
          frame.players.length === 10 && frame.players.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)));
      });
      const steps = buttons.map((button, index) => {
        button.click();
        const svg = document.querySelector('[data-ui="board"] svg');
        return {
          id: timeline.at(timeline.times[index]).frame.id,
          ball: document.querySelector('[data-ui="ball-state"]').textContent.trim(),
          roster: [...svg.querySelectorAll('[data-player]')].map((player) => player.dataset.player).sort(),
          screens: svg.querySelectorAll('[data-action-kind="screen"]').length,
        };
      });
      return { samples, steps, duration: timeline.duration };
    }, play.id);
    assert.deepEqual(observed.steps, expected.map((entry, index) => ({
      ...entry, roster, screens: play.frames[index].actions.filter(({ kind }) => kind === 'screen').length,
    })), play.id);
    assert.equal(observed.samples.length, play.frames.length - 1);
    assert.ok(observed.samples.every(Boolean), `${play.id}: invalid interpolated transition`);
    assert.ok(Math.abs(observed.duration - play.frames.at(-1).t) < 0.06, `${play.id}: source timing drift`);
    frames += observed.steps.length;
    transitions += observed.samples.length;
    const formal = await copyAndSave(page, play, `全库保真 ${play.id}`);
    await openCase(page, base, formal.id);
    await command(page, 'tab').and(page.locator('[data-value="steps"]')).click();
    assert.equal(await part(page, 'view').locator('.pl-steps-card').count(), play.frames.length);
  }
  return { frames, transitions };
}

async function checkSearch(page, base, cases) {
  for (const [side, source, query, id] of cases) {
    await page.goto(`${base}/#teaching?side=${side}`);
    await page.locator(`[data-tab="${side}"]`).click();
    await field(page, 'source').selectOption(source);
    await field(page, 'q').fill(query);
    assert.ok(await page.locator(`[data-case-id="${id}"]`).isVisible(), `missing result for ${query}`);
    assert.ok(await listing(page).count());
  }
}

async function copyAndSave(page, source, suffix) {
  await command(page, 'copy').click();
  await page.waitForURL('**#editor?*');
  const copyId = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
  const raw = await page.evaluate((id) => JSON.parse(localStorage.getItem('playlines-v1'))
    .find((row) => row.id === id)?.draft, copyId);
  assert.ok(raw?.id && raw.id !== source.id);
  assert.equal(raw.caseRef.id, source.id);
  assert.ok(raw.caseRef.dataVersion);
  assert.deepEqual(raw.caseRef.game, source.game);
  assert.deepEqual(raw.frames.map(({ id }) => id), source.frames.map(({ id }) => id));
  await edit(page, 'save').click();
  await page.locator('input[name="title"]').fill(suffix);
  await page.getByRole('button', { name: '保存战术', exact: true }).click();
  const formal = await page.evaluate((id) => JSON.parse(localStorage.getItem('playlines-v1')).find((row) => row.id === id).formal,
    raw.id);
  assert.deepEqual(formal.caseRef, raw.caseRef);
  const withoutPresentationTime = (frames) => frames.map(({ t, ...frame }) => frame);
  assert.deepEqual(withoutPresentationTime(formal.frames), withoutPresentationTime(raw.frames),
    'copy, then save without edits preserves frame content');
  assert.ok(formal.frames.every((frame, index) => Math.abs(frame.t - raw.frames[index].t) < 0.06));
  return formal;
}

async function openSource(page, label) {
  const source = part(page, 'case-source');
  assert.match(await source.locator('summary').innerText(), label);
  if (!(await source.evaluate((details) => details.open))) await source.locator('summary').click();
  assert.ok(await source.locator('a[href^="https://"]').count());
  return source;
}

async function checkFirstBatch(page, base, plays) {
  const expected = [
    [[3, 'o5'], [5, 'o5'], [6, 'o5'], [9, 'o1'], [10, 'o1']],
    [[7, 'o3'], [8, 'o3'], [9, null], [10, null]],
  ];
  for (const [item, caseId] of firstBatch.entries()) {
    const play = plays.find(({ id }) => id === caseId);
    assert.ok(play?.frames.length === 11);
    await openCase(page, base, caseId);
    const source = await openSource(page, /源于实战的教学编排/);
    assert.match(await source.innerText(), /来源可证实/);
    assert.match(await source.innerText(), /复原边界/);
    for (const [index, owner] of expected[item]) {
      await jump(page, index);
      assert.equal(await part(page, 'ball-state').innerText(), possession(owner));
      assert.match(await part(page, 'comment-trigger').innerText(), /\S/);
      assert.match(await part(page, 'comment-trigger').locator('..').innerText(), /触发与对位/);
      assert.match(await part(page, 'comment-note').innerText(), /\S/);
    }
    const formal = await copyAndSave(page, play, `首批核对 ${item + 21}`);
    await openCase(page, base, formal.id);
    const snapshot = await openSource(page, /案例出处/);
    assert.match(await snapshot.innerText(), item === 0 ? /广东/ : /北控/);
  }
  console.log('首批 PASS — 21/22，22 帧；出处、触发、球权、副本正式保存');
}

async function checkEventTimeline(page, base, play, index) {
  await openCase(page, base, play.id);
  await part(page, 'board').locator('svg').waitFor();
  const actual = await page.evaluate(({ id, index }) => {
    const lesson = PL.getPlay(id);
    const timeline = PL.makeTimeline(lesson);
    const event = lesson.frames[index].ballEvent;
    const start = timeline.times[index - 1];
    const duration = timeline.times[index] - start;
    const samples = [event.release / 2, (event.release + event.contact) / 2, event.contact,
      (event.contact + 1) / 2, 1].map((fraction) => {
      const { frame } = timeline.at(start + fraction * duration);
      return { ball: frame.ball, flying: frame.flying || null };
    });
    return { event, samples, end: timeline.times[index] };
  }, { id: play.id, index });
  const { event, samples } = actual;
  const owner = event.result === 'possession' ? event.receiver ?? event.target : null;
  assert.equal(samples[0].ball, event.from);
  assert.equal(samples[1].ball, null);
  assert.ok(samples[1].flying);
  for (const sample of samples.slice(2)) assert.equal(sample.ball, owner, play.id);
  await jump(page, index);
  assert.equal(await part(page, 'ball-state').innerText(), possession(owner));
  assert.equal(await part(page, 'board').locator(`[data-action-kind="${event.kind}"]`).count(), 1);
  assert.equal(await part(page, 'board').locator('[data-event-marker]').count(), 1);
  await part(page, 'step-select').selectOption('0.1');
  await command(page, 'back-step').click();
  const stepped = Number(await part(page, 'range').inputValue());
  assert.ok(Math.abs(stepped - (actual.end - 0.1)) < 0.002);
  const fromStep = await part(page, 'ball-state').innerText();
  await jump(page, index);
  await part(page, 'range').fill(String(stepped));
  assert.equal(await part(page, 'ball-state').innerText(), fromStep, 'step and scrub use the same possession state');
  await jump(page, index);
  png(await download(page, command(page, 'export-current'), `${play.id}.png`));
  return event;
}

async function checkCourtMarks(page, base, plays) {
  let anchors = 0;
  for (const play of plays.filter((play) => play.frames.some((frame) => frame.players.some(({ inbound }) => inbound)))) {
    await openCase(page, base, play.id);
    for (const [index, frame] of play.frames.entries()) {
      const inbound = frame.players.filter((player) => player.inbound);
      if (!inbound.length) continue;
      await jump(page, index);
      const court = part(page, 'board');
      for (const player of inbound) {
        const marker = court.locator(`[data-inbound-anchor="${player.id}"]`);
        assert.equal(await marker.count(), 1, frame.id);
        const [x, y] = (await marker.getAttribute('data-anchor')).split(/[, ]+/).map(Number);
        const [expectedX,expectedY] = meters([player.x,player.y], play.court);
        assert.ok(Math.hypot(x - expectedX, y - expectedY) < 0.002, `${frame.id}: line marker uses authored position`);
        anchors++;
      }
    }
  }
  assert.ok(anchors > 15, 'boundary review includes the imported inbound phases');
  await openCase(page, base, 'wnba-baseline-return-corner');
  await jump(page, 2);
  await capture(page, '08-inbound-mobile.png', true);
  png(await download(page, command(page, 'export-current'), '08-inbound.png'));

  await openCase(page, base, 'nba-suns-spain-roll');
  await jump(page, 5);
  const wall = part(page, 'board').locator('[data-action-kind="screen"][data-action-player="o2"]');
  assert.equal(await wall.count(), 1);
  assert.ok(await wall.locator('path, polygon').count());
  await capture(page, '06-screen-mobile.png', true);
  png(await download(page, command(page, 'export-current'), '06-screen.png'));

  await openCase(page, base, 'wnba-hedge-low-help');
  let wallMarkup;
  for (const index of [2, 3, 4]) {
    await jump(page, index);
    const structure = part(page, 'board').locator('[data-action-kind="screen"]');
    assert.equal(await structure.count(), 1);
    assert.equal(await structure.getAttribute('data-action-player'), 'o5');
    const observed = await structure.innerHTML();
    if (index === 2) wallMarkup = observed;
    else {
      assert.equal(observed, wallMarkup, 'continuation retains the same court anchor and wall angle');
      assert.match(await part(page, 'comment-teaching').innerText(), /同|延续/);
    }
  }
  await capture(page, '17-screen-continuation-mobile.png', true);
  png(await download(page, command(page, 'export-current'), '17-screen-continuation.png'));
  await jump(page, 5);
  assert.equal(await part(page, 'board').locator('[data-action-kind="screen"]').count(), 0);
  assert.match(await part(page, 'comment-trigger').innerText(), /顺下/);
  console.log(`T03/T05 PASS — ${anchors} imported inbound anchors; mobile screen and inbound PNG`);
}

async function run() {
  if (evidence) await mkdir(evidence, { recursive: true });
  const browser = await launchBrowser();
  const ports = await Promise.all([openPort(), openPort()]);
  const servers = [];
  try {
    const releaseManifest = await loadCompetition();
    const all = await loadCompetition({ mode: 'acceptance' });
    const acceptance = await serve('acceptance', ports[1]);
    servers.push(acceptance);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const library = await context.newPage();
    library.setDefaultTimeout(5000);
    if (process.argv.includes('--first-batch')) {
      await checkFirstBatch(library, acceptance.origin, all.plays);
      return;
    }
    if (process.argv.includes('--editor')) {
      await exerciseCompetitionEditor(library, acceptance.origin, all.plays);
      await exerciseCompetitionRoundtrip(library, acceptance.origin);
      return;
    }
    let release = await serve('release', ports[0]);
    servers.push(release);
    const failures = [];
    library.on('pageerror', (error) => failures.push(error.message));
    const releaseCatalog = await register(library, release.origin);
    assert.deepEqual(releaseCatalog.ids, releaseManifest.plays.map(({ id }) => id));
    assert.ok(firstBatch.every((id) => releaseCatalog.ids.includes(id)), 'first batch must be present in the distributable manifest');
    assert.equal(releaseCatalog.mode, 'release');
    const script = await (await fetch(`${release.origin}/match.js`)).text();
    const omitted = all.plays.filter(({ id }) => !releaseCatalog.ids.includes(id));
    for (const { id } of omitted) assert.ok(!script.includes(id), `release resource leaks ${id}`);
    assert.equal((await fetch(`${release.origin}/content/competition/playlines-competition-cases.json`)).status, 404);
    assert.equal((await fetch(`${release.origin}/test-results/competition-acceptance/match.js`)).status, 404);
    await checkRejectedImport(release.origin);
    await checkMountedRelease(browser, release.origin, releaseCatalog.ids);
    const registered = await register(library, acceptance.origin);
    assert.equal(registered.mode, 'acceptance');
    assert.deepEqual(registered.counts, all.counts);
    assert.equal(registered.ids.length, 24);
    assert.equal(registered.counts.frames, 271);
    console.log(`T01 PASS — release ${releaseCatalog.ids.length}; isolated ${registered.ids.length} lessons / ${registered.counts.frames} frames`);

    await checkSearch(library, acceptance.origin, [
      ['offense', 'NBA 案例', '圣安东尼奥马刺', 'nba-spurs-horns-backdoor'],
      ['offense', 'NBA 案例', 'San Antonio Spurs', 'nba-spurs-horns-backdoor'],
      ['defense', 'WNBA 案例', '明尼苏达山猫', 'wnba-inbound-lane-jump'],
      ['defense', 'FIBA 案例', '斯洛文尼亚', 'fiba-france-hedge-recover-block'],
      ['defense', 'CBA 案例', '北京北控', 'cba-two-three-zone'],
    ]);
    const zone = all.plays.find(({ id }) => id === 'cba-two-three-zone');
    await field(library, 'category').selectOption(zone.family);
    await field(library, 'tag').selectOption(zone.tags[0]);
    assert.equal(await listing(library).count(), 1);
    await library.locator('[data-case-id="cba-two-three-zone"] .card-open').click();
    await part(library, 'board').waitFor();
    assert.match(await library.locator('main').innerText(), /源于实战的教学编排/);
    assert.ok(await library.locator('main a[href^="https://"]').count());
    await command(library, 'back').click();
    assert.equal(await field(library, 'q').inputValue(), '北京北控');
    assert.equal(await field(library, 'source').inputValue(), 'CBA 案例');
    assert.equal(await field(library, 'category').inputValue(), zone.family);
    assert.equal(await field(library, 'tag').inputValue(), zone.tags[0]);
    const lesson = releaseManifest.plays.find(({ id }) => id === firstBatch[0]);
    await openCase(library, release.origin, lesson.id);
    await jump(library, 3);
    assert.equal(await part(library, 'ball-state').innerText(), '进攻 5 号持球');
    await capture(library, '21-low-post.png');
    png(await download(library, command(library, 'export-current'), '21-low-post-frame04.png'));
    const saved = await copyAndSave(library, lesson, '验收 · 低位夹击副本');
    await openCase(library, release.origin, saved.id);
    assert.match(await library.locator('main').innerText(), /案例出处/);
    assert.match(await (await openSource(library, /案例出处/)).innerText(), /广东/);
    await command(library, 'tab').and(library.locator('[data-value="images"]')).click();
    verifyArchive(await download(library, command(library, 'export-all'), '21-low-post.zip'), 11);
    await command(library, 'edit').click();
    await field(library, 'trigger').fill('回退前单独保留的触发与对位');
    await field(library, 'note').fill('回退前单独保留的讲解草稿');
    await library.waitForFunction((id) => JSON.parse(localStorage.getItem('playlines-v1'))
      .find((row) => row.id === id)?.draft?.frames?.[0]?.note === '回退前单独保留的讲解草稿', saved.id);
    await openCase(library, release.origin, saved.id);
    await library.evaluate(() => navigator.serviceWorker.ready);
    await library.waitForFunction(() => !!navigator.serviceWorker.controller);
    await library.context().setOffline(true);
    await library.reload();
    assert.match(await library.locator('main').innerText(), /案例出处/);
    await library.context().setOffline(false);
    await release.stop();
    release = await serve('rollback', ports[0]);
    servers.push(release);
    await refreshBuild(library, release.origin);
    const rolledBack = await register(library, release.origin);
    assert.equal(rolledBack.mode, 'rollback');
    assert.deepEqual(rolledBack.ids, (await loadCompetition({ mode: 'rollback' })).plays.map(({ id }) => id));
    const missing = firstBatch.find((id) => !rolledBack.ids.includes(id));
    assert.ok(missing, 'rollback fixture removes a newly imported class');
    await openCase(library, release.origin, missing);
    assert.match(await library.locator('main').innerText(), /找不到这套战术/);
    await openCase(library, release.origin, saved.id);
    assert.match(await library.locator('main').innerText(), /案例出处/);
    assert.match(await (await openSource(library, /案例出处/)).innerText(), /广东/);
    await command(library, 'edit').click();
    assert.equal(await field(library, 'note').inputValue(), '回退前单独保留的讲解草稿');
    assert.equal(await field(library, 'trigger').inputValue(), '回退前单独保留的触发与对位');
    await openCase(library, release.origin, 'roll');
    assert.match(await library.locator('main h1').innerText(), /挡拆顺下/);
    await library.evaluate(() => navigator.serviceWorker.ready);
    await library.waitForFunction(() => !!navigator.serviceWorker.controller);
    await library.context().setOffline(true);
    await openCase(library, release.origin, missing);
    assert.match(await library.locator('main').innerText(), /找不到这套战术/);
    await openCase(library, release.origin, saved.id);
    assert.match(await (await openSource(library, /案例出处/)).innerText(), /广东/);
    await library.context().setOffline(false);
    console.log('T02 PASS — source links, league/team search, copy, offline, old lessons and same-origin rollback');

    const visual = await measureLessons(library, acceptance.origin, all.plays);
    assert.deepEqual(visual, { frames: 271, transitions: 247 });
    await library.setViewportSize({ width: 390, height: 844 });
    await openCase(library, acceptance.origin, firstBatch[1]);
    await jump(library, 8);
    assert.match(await library.locator('main').innerText(), /弱侧/);
    await capture(library, '22-zone-phone.png');
    console.log('T03 PASS — 271 displayed frames, 247 sampled transitions, 24 formal copies and ordered steps');
    await checkCourtMarks(library, acceptance.origin, all.plays);

    await exerciseCompetitionEditor(library, acceptance.origin, all.plays);
    await exerciseCompetitionRoundtrip(library, acceptance.origin);
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: acceptance.origin });
    await verifyPriorityLessons(library, acceptance.origin);
    console.log('B 优先 PASS — 四课来源说明、补画帧、动作顺序、步骤和复制文字');
    await library.setViewportSize({ width: 390, height: 844 });
    let savedBlock;
    for (const [id, index, point] of [
      ['wnba-inbound-lane-jump', 6, [50, 77]],
      ['cba-full-court-press', 9, [34, 30]],
      ['fiba-france-hedge-recover-block', 11, [81, 56]],
    ]) {
      const eventCase = all.plays.find((play) => play.id === id);
      const event = await checkEventTimeline(library, acceptance.origin, eventCase, index);
      assert.deepEqual(event.points.at(-1), point);
      await capture(library, `${id}.screen.png`);
      const formal = await copyAndSave(library, eventCase, `验收 · ${eventCase.title}副本`);
      if (event.kind === 'block') savedBlock = formal;
      await openCase(library, acceptance.origin, formal.id);
      await library.reload();
      await jump(library, index);
      assert.equal(await part(library, 'board').locator(`[data-event-marker="${event.kind}"]`).count(), 1);
      assert.equal(await part(library, 'ball-state').innerText(), possession(formal.frames[index].ball));
      await command(library, 'tab').and(library.locator('[data-value="images"]')).click();
      verifyArchive(await download(library, command(library, 'export-all'), `${id}.zip`), eventCase.frames.length);
      const name = event.kind === 'block' ? /封盖/ : /抢断/;
      await command(library, 'tab').and(library.locator('[data-value="steps"]')).click();
      assert.match(await part(library, 'view').innerText(), name);
      await command(library, 'tab').and(library.locator('[data-value="text"]')).click();
      assert.match(await part(library, 'view').innerText(), name);
    }
    await acceptance.stop();
    const olderData = await serve('rollback', ports[1]);
    servers.push(olderData);
    await refreshBuild(library, olderData.origin);
    await openCase(library, olderData.origin, savedBlock.caseRef.id);
    assert.match(await library.locator('main').innerText(), /找不到这套战术/);
    await openCase(library, olderData.origin, savedBlock.id);
    await jump(library, 11);
    assert.equal(await part(library, 'board').locator('[data-event-marker="block"]').count(), 1);
    assert.equal(await part(library, 'ball-state').innerText(), '无持球');
    assert.match(await (await openSource(library, /案例出处/)).innerText(), /法国/);
    assert.deepEqual(failures, []);
    console.log('T06 PASS — three event timelines, markers, saved copies and PNG/ZIP; copied block and provenance survive data rollback');
  } finally {
    await browser.close();
    for (const server of servers) await server.stop();
  }
}

await run();
