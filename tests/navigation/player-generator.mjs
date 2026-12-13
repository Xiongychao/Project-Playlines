import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { normalizePlan } from '../../lib/generation.mjs';
import { plan } from '../model-fixture.mjs';
import { eventually, launchBrowser } from '../playwright.mjs';
import { seed } from './fixtures.mjs';

const base = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4392/');
const output = process.env.PLAYLINES_QA_OUT;
assert.ok(output, 'Set PLAYLINES_QA_OUT to the new navigation evidence directory');
const devices = {
  D: { viewport: { width: 1440, height: 900 } },
  P: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  L: { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true },
};
const labels = { play: '回放', images: '图片', steps: '步骤', text: '文字' };
const rows = [];
const temporary = await mkdtemp(join(tmpdir(), 'playlines-nav-player-'));
await mkdir(output, { recursive: true });
const readBuild = async () => {
  const worker = await fetch(new URL('sw.js', base));
  assert.equal(worker.status, 200);
  const revision = (await worker.text()).match(/const cacheName = cachePrefix \+ '([^']+)'/)?.[1];
  assert.ok(revision, 'Read the candidate build revision');
  return revision;
};
const buildId = await readBuild();
console.log(`Navigation player and generator | build ${buildId}`);
const browser = await launchBrowser();

const command = (page, action, value) => page.locator(`[data-command="${action}"]${value == null ? '' : `[data-value="${value}"]`}`);
const home = (page) => page.locator('[data-nav-home]:visible').first();
const back = (page) => page.locator('[data-nav-back]:visible').first();
const card = (page, id) => page.locator(`.card-open[href="#player?id=${id}"]`);
const heading = (page) => page.locator('main h1').first();
const currentId = (page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
const hashRoute = (page, route) => page.waitForURL(url => (url.hash.slice(1).split('?')[0] || 'personal') === route);
const statusIs = (page, pattern) => eventually(async () => assert.match(await page.locator('.creator-status').innerText(), pattern));
const readSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('playlines-creator-v1')));
const nextPaint = (page) => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function playerState(page) {
  return page.locator('.pl-page').evaluate(root => {
    const selected = action => root.querySelector(`[data-command="${action}"][aria-pressed="true"]`)?.dataset.value ?? null;
    return {
      t: Number(root.querySelector('[data-ui="range"]').value),
      scenario: selected('scenario'), filter: selected('filter'), mode: selected('mode'),
      step: Number(root.querySelector('[data-ui="step-select"]').value), speed: Number(selected('speed')),
      ball: root.querySelector('[data-command="ball"]').getAttribute('aria-pressed'),
      notes: root.querySelector('[data-command="notes"]').getAttribute('aria-pressed'),
      comparison: root.querySelector('[data-command="compare-phase"]')?.getAttribute('aria-pressed') ?? null,
      routes: root.querySelector('[data-command="routes"]')?.getAttribute('aria-pressed') ?? null,
      play: root.querySelector('[data-command="play"]').dataset.label,
      court: root.querySelector('[data-ui="board"] svg').dataset.courtType,
    };
  });
}

async function configure(page, hit, scenario, personal = false) {
  await hit(command(page, 'scenario', scenario));
  await hit(command(page, 'mode', 'time'));
  const step = page.locator('[data-ui="step-select"]');
  await step.selectOption('0.5');
  for (let i = 0; i < 2; i++) await hit(command(page, 'next-step'));
  await step.selectOption('0.1');
  for (let i = 0; i < 3; i++) await hit(command(page, 'next-step'));
  await hit(command(page, 'speed', '1.5'));
  if (personal) {
    await hit(command(page, 'filter', 'defense'));
    await hit(command(page, 'ball'));
    await hit(command(page, 'notes'));
  }
  const state = await playerState(page);
  assert.equal(state.t, 1.3);
  assert.equal(state.scenario, scenario);
  assert.equal(state.step, .1);
  assert.equal(state.mode, 'time');
  assert.equal(state.speed, 1.5);
  assert.equal(state.play, '继续');
  if (personal) assert.deepEqual([state.filter, state.ball, state.notes], ['defense', 'true', 'true']);
  return state;
}

async function verifyPaused(page, expected) {
  const first = await playerState(page);
  await nextPaint(page);
  const second = await playerState(page);
  assert.deepEqual(second, first);
  assert.deepEqual(first, expected);
  return { beforePaint: first, afterPaint: second };
}

async function checkPlayer({ page, hit, pass, shot }) {
  await page.goto(new URL('#teaching', base).href);
  await hit(page.locator('[data-tab="defense"]'));
  const halfCourt = await page.evaluate(()=>PL.teachingCatalog?.dataVersion === 'half-court-v1');
  const defenseId = halfCourt ? 'hc-v1-wnba-hedge-low-help' : 'defense';
  await hit(card(page, defenseId));
  let expected;
  if (halfCourt) {
    await hit(command(page,'compare-phase'));
    await hit(command(page,'speed','1.5'));
    await hit(command(page,'routes'));
    await page.locator('[data-ui="range"]').fill('1.7');
    await hit(command(page,'next-step'));
    expected = await playerState(page);
    assert.deepEqual([expected.t,expected.speed,expected.comparison,expected.routes],[1.8,1.5,'true','false']);
  } else expected = await configure(page, hit, 'under');
  await hit(command(page, 'related'));
  assert.equal(currentId(page), halfCourt ? 'hc-v1-nba-suns-spain-roll' : 'roll');
  assert.equal(await back(page).innerText(), '返回上一战术');
  const relatedEvidence = await shot('T05-related-source');
  await hit(back(page));
  await page.waitForURL(url => url.hash === `#player?id=${defenseId}`);
  pass('NAV-T05.1', `返回上一战术回到绕后 ${halfCourt ? '1.8' : '1.3'} s、0.1 s 步长、1.5× 和暂停`, await verifyPaused(page, expected),
    [relatedEvidence, await shot('T05-return-defense')]);

  await hit(home(page));
  await hit(card(page, 'qa-pnr'));
  const personal = await configure(page, hit, 'qa-under', true);
  const tabResults = [];
  const identities = [];
  for (const [id, label] of Object.entries(labels)) {
    const before = page.url();
    const historyLength = await page.evaluate(() => history.length);
    await hit(command(page, 'tab', id));
    assert.equal(await page.evaluate(() => history.length), historyLength);
    assert.equal(page.url(), before);
    await hit(command(page, 'edit'));
    await hashRoute(page, 'editor');
    assert.equal(currentId(page), 'qa-pnr');
    assert.equal(await back(page).innerText(), '返回战术回放');
    const evidence = await shot(`T05-editor-from-${id}`);
    await hit(back(page));
    await page.waitForURL(before);
    assert.equal(await page.getByRole('tab', { name: label }).getAttribute('aria-selected'), 'true');
    assert.equal(await back(page).innerText(), '返回我的战术');
    identities.push({ id, url: page.url(), historyLength, afterTab: historyLength, back: '返回我的战术' });
    await hit(command(page, 'tab', 'play'));
    tabResults.push({ id, evidence, ...(await verifyPaused(page, personal)) });
  }
  pass('NAV-T05.2', '从画板回到同一个战术及原标签，保留各项回放设置并暂停', tabResults, tabResults.map(result => result.evidence));
  await hit(back(page));
  await hashRoute(page, 'personal');
  assert.equal(await heading(page).innerText(), '我的战术');
  pass('NAV-T05.3', '四个标签同 URL、切换不写历史，返回原个人列表', { identities, landing: page.url() }, [await shot('T05-personal-return')]);

  await page.goto(new URL('#player?id=defense', base).href);
  await page.evaluate(() => {
    document.querySelector('.pl-related').addEventListener('click', () => {
      window.navigationDeparture = Number(document.querySelector('[data-ui="range"]').value);
    }, { capture: true, once: true });
  });
  await hit(command(page, 'play'));
  const start = (await playerState(page)).t;
  await eventually(async () => assert.ok((await playerState(page)).t > start + .08));
  await hit(command(page, 'related'));
  const departed = await page.evaluate(() => window.navigationDeparture);
  await hit(back(page));
  await page.waitForURL(url => url.hash.startsWith('#player?id=defense'));
  const afterReturn = await playerState(page);
  assert.ok(Math.abs(afterReturn.t - departed) <= .002, `${afterReturn.t} vs ${departed}`);
  assert.equal(afterReturn.play, '继续');
  await verifyPaused(page, afterReturn);
  pass('NAV-T05.4', '离开播放中的战术后，返回停在离开时刻', { departed, returned: afterReturn }, [await shot('T05-departure-paused')]);
}

async function checkPlayerLayers({ page, hit, pass, shot, environmentId }) {
  await page.goto(base.href);
  await hit(card(page, 'qa-pnr'));
  const origin = await configure(page, hit, 'qa-under', true);
  const url = page.url();
  const length = await page.evaluate(() => history.length);
  await hit(command(page, 'tab', 'images'));
  const single = page.locator('[data-command="image-open"][data-index="1"]').first();
  const dialog = page.getByRole('dialog', { name: '关键帧图片预览' });
  const layerEvidence = [];
  await hit(single);
  assert.match(await dialog.innerText(), /2 \/ 5/);
  layerEvidence.push(await shot('T16-single-image'));
  if (environmentId === 'D') await page.keyboard.press('Escape');
  else await hit(command(page, 'image-close'));
  await dialog.waitFor({ state: 'hidden' });
  if (environmentId === 'D') await eventually(async () => assert.ok(await single.evaluate(node => document.activeElement === node)));
  const group = command(page, 'image-group');
  await hit(group);
  await hit(command(page, 'image-next'));
  assert.match(await dialog.innerText(), /组图预览[\s\S]*2 \/ 5/);
  layerEvidence.push(await shot('T16-group-image'));
  await hit(command(page, 'image-close'));
  await dialog.waitFor({ state: 'hidden' });
  if (environmentId === 'D') await eventually(async () => assert.ok(await group.evaluate(node => document.activeElement === node)));
  assert.equal(page.url(), url);
  assert.equal(await page.evaluate(() => history.length), length);
  assert.equal(await page.getByRole('tab', { name: '图片' }).getAttribute('aria-selected'), 'true');
  await hit(command(page, 'tab', 'play'));
  pass('NAV-T16.1', '单图/组图关闭保留页面和相关控件，桌面恢复触发焦点',
    { url, length, selectedTabAfterClose: 'images', focusChecked: environmentId === 'D', player: await verifyPaused(page, origin) }, layerEvidence);

  if (environmentId !== 'D') {
    await page.evaluate(() => {
      Element.prototype.requestFullscreen = undefined;
    });
  }
  const fullscreen = () => page.evaluate(() => document.fullscreenElement?.classList.contains('pl-page') ?? false);
  await hit(command(page, 'present'));
  await page.locator('.pl-present').waitFor();
  if (environmentId === 'D') await eventually(async () => assert.ok(await fullscreen()));
  const pausedType = await fullscreen() ? 'native-fullscreen' : 'in-page-presentation';
  await verifyPaused(page, origin);
  const presentation = await shot('T16-presentation-paused');
  if (environmentId === 'D') await page.evaluate(() => document.exitFullscreen());
  else await hit(command(page, 'present'));
  await page.locator('.pl-present').waitFor({ state: 'hidden' });
  await verifyPaused(page, origin);

  if (environmentId === 'D') {
    await page.evaluate(() => {
      window.navigationNativeFullscreen = Element.prototype.requestFullscreen;
      Element.prototype.requestFullscreen = () => Promise.reject(new DOMException('Test cancellation', 'NotAllowedError'));
    });
  }
  await hit(command(page, 'play'));
  await hit(command(page, 'present'));
  assert.equal(await fullscreen(), false);
  const playing = await playerState(page);
  assert.equal(playing.play, '暂停');
  await hit(command(page, 'present'));
  await eventually(async () => assert.ok((await playerState(page)).t > playing.t + .03));
  const after = await playerState(page);
  assert.equal(after.play, '暂停');
  assert.deepEqual({ ...after, t: origin.t, play: '继续' }, origin);
  pass('NAV-T16.2', '暂停演示退出保留时点；播放中退出继续播放，设置和场型保持',
    { pausedType, afterNativeExit: !await fullscreen(), playing, after }, [presentation, await shot('T16-presentation-exit')]);

  if (environmentId === 'D') {
    await page.evaluate(() => { Element.prototype.requestFullscreen = window.navigationNativeFullscreen; });
  }
  await hit(command(page, 'present'));
  await page.locator('.pl-present').waitFor();
  assert.equal(await page.locator('.page-navigation').isVisible(), false);
  if (environmentId === 'D') await eventually(async () => assert.ok(await fullscreen()));
  await page.evaluate(() => history.back());
  await hashRoute(page, 'personal');
  assert.equal(await page.locator('.pl-present, .pl-lightbox, [data-ui="board"]').count(), 0);
  assert.equal(await fullscreen(), false);
  await hit(card(page, 'qa-pnr'));
  await hit(command(page, 'tab', 'images'));
  await hit(page.locator('[data-command="image-open"][data-index="0"]').first());
  await dialog.waitFor();
  await page.evaluate(() => history.back());
  await hashRoute(page, 'personal');
  assert.equal(await page.locator('.pl-lightbox, [data-ui="board"]').count(), 0);
  await hit(card(page, 'qa-pnr'));
  await hit(command(page, 'tab', 'play'));
  await hit(command(page, 'present'));
  await hit(command(page, 'present'));
  await hit(back(page));
  await hashRoute(page, 'personal');
  pass('NAV-T16.3', '真实浏览器历史切换清理旧演示和弹层，普通页可按页级返回',
    { landing: page.url(), fullScreen: await fullscreen(), playerElements: await page.locator('.pl-page').count() }, [await shot('T16-clean-history')]);
}

async function checkCreator({ page, context, hit, pass, shot, environmentId }) {
  const names = { original: '首个生成战术', wait: '继续等待后生成的战术', stopped: '已停止旧回包', last: '新请求确认结果', browser: '浏览器后退旧请求' };
  const prompts = { original: '首次半场底线反切需求', wait: '继续等待的受控战术需求', stopped: '停止的旧请求战术需求', last: '重进后新提交的战术需求', browser: '原生后退确认战术需求' };
  await context.addInitScript((stalePrompt) => {
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = async (url, options) => {
      if (!String(url).endsWith('/api/generate') || JSON.parse(options.body).prompt !== stalePrompt) return fetchOriginal(url, options);
      const { signal, ...body } = options;
      signal.addEventListener('abort', () => { window.stoppedRequestAborted = true; }, { once: true });
      // Deliver this one response despite cancellation to exercise the obsolete-request guard.
      const response = await fetchOriginal(url, body);
      return { ok: response.ok, json: async () => {
        const data = await response.json();
        window.stoppedResponseDecoded = true;
        return data;
      } };
    };
  }, prompts.stopped);
  const requests = new Map();
  const gates = new Map();
  for (const key of ['wait', 'stopped', 'browser']) {
    const gate = Promise.withResolvers();
    gates.set(prompts[key], gate);
  }
  await context.route('**/api/generate', async route => {
    const { prompt } = route.request().postDataJSON();
    requests.set(prompt, (requests.get(prompt) || 0) + 1);
    await gates.get(prompt)?.promise;
    const key = Object.keys(prompts).find(key => prompts[key] === prompt);
    const play = normalizePlan({ ...plan(), title: names[key] });
    try { await route.fulfill({ json: { source: 'ai', play } }); } catch (error) {
      if (key !== 'browser') throw error;
    }
  });
  const creatorLink = page.getByRole('link', { name: /^(单次 )?AI 生成$/ });
  const idea = page.getByLabel('你的战术需求');
  const submit = page.getByRole('button', { name: /^(生成战术应用|生成中…)$/ });
  const open = page.getByRole('button', { name: '在画板中编辑' });
  const result = page.locator('.creator-result h2');
  const resultSource = page.locator('.creator-result small');
  const promptModal = page.getByRole('dialog', { name: '战术仍在生成' });
  const currentTitle = (key) => eventually(async () => assert.equal(await result.innerText(), names[key]));
  const request = async key => {
    await idea.fill(prompts[key]);
    await hit(submit);
    await eventually(() => assert.equal(requests.get(prompts[key]), 1));
    return gates.get(prompts[key]);
  };
  const drafts = [];
  const evidence = [];

  try {
    await page.goto(base.href);
    await hit(creatorLink);
    await request('original');
    await currentTitle('original');
    assert.equal(await resultSource.innerText(), '在线 AI 生成');
    for (const source of ['ai', 'example']) {
      if (source === 'example') await hit(page.getByRole('button', { name: '查看离线示例' }));
      const title = await result.innerText();
      const mark = await resultSource.innerText();
      await hit(open);
      await hashRoute(page, 'editor');
      const id = currentId(page);
      assert.equal(await back(page).innerText(), '返回 AI 生成');
      await hit(back(page));
      await hashRoute(page, 'generate');
      assert.equal(await idea.inputValue(), prompts.original);
      assert.equal(await result.innerText(), title);
      assert.equal(await resultSource.innerText(), mark);
      await page.reload();
      assert.equal(await idea.inputValue(), prompts.original);
      assert.equal((await readSaved(page)).result.draftId, id);
      await hit(open);
      await hashRoute(page, 'editor');
      assert.equal(currentId(page), id);
      await hit(back(page));
      await hashRoute(page, 'generate');
      drafts.push({ source, title, mark, id });
      evidence.push(await shot(`T15-${source}-restored`));
    }
    assert.notEqual(drafts[0].id, drafts[1].id);
    assert.match(drafts[1].mark, /离线示例/);
    pass('NAV-T15.1', '在线和示例结果、原输入和对应稿 ID 返回与刷新后仍可恢复', drafts, evidence);

    const waiting = await request('wait');
    const generatorUrl = page.url();
    await hit(home(page));
    await promptModal.waitFor();
    assert.equal(page.url(), generatorUrl);
    const pendingEvidence = await shot('T15-held-request');
    await hit(promptModal.getByRole('button', { name: '继续等待' }));
    await promptModal.waitFor({ state: 'hidden' });
    assert.equal(page.url(), generatorUrl);
    assert.equal(await submit.isDisabled(), true);
    assert.equal(requests.get(prompts.wait), 1);
    await statusIs(page, /正在编排/);
    waiting.resolve();
    await currentTitle('wait');
    pass('NAV-T15.2', '继续等待保持地址、请求与禁用状态；按原请求返回结果',
      { url: generatorUrl, requestCount: requests.get(prompts.wait), result: await result.innerText() }, [pendingEvidence]);

    const stopped = await request('stopped');
    await hit(home(page));
    await promptModal.waitFor();
    await page.evaluate(() => {
      const push = history.pushState;
      const count = [];
      history.pushState = function (...args) {
        count.push(args[2]);
        return push.apply(this, args);
      };
      window.readStopNavigations = () => {
        history.pushState = push;
        return count;
      };
    });
    await hit(promptModal.getByRole('button', { name: '停止生成并离开' }));
    await hashRoute(page, 'personal');
    const stoppedNavigations = await page.evaluate(() => window.readStopNavigations());
    assert.deepEqual(stoppedNavigations, ['#personal']);
    assert.equal(await page.evaluate(() => window.stoppedRequestAborted), true);
    await hit(creatorLink);
    assert.equal(await idea.inputValue(), prompts.stopped);
    await currentTitle('wait');
    assert.equal((await readSaved(page)).result.play.title, names.wait);
    await request('last');
    await currentTitle('last');
    stopped.resolve();
    await page.waitForFunction(() => window.stoppedResponseDecoded === true);
    await nextPaint(page);
    await currentTitle('last');
    assert.equal((await readSaved(page)).result.play.title, names.last);
    const native = {};
    if (environmentId === 'D') {
      const previous = await request('browser');
      await page.evaluate(() => history.back());
      await promptModal.waitFor();
      await hashRoute(page, 'generate');
      await hit(promptModal.getByRole('button', { name: '继续等待' }));
      await promptModal.waitFor({ state: 'hidden' });
      await hashRoute(page, 'generate');
      assert.equal(await submit.isDisabled(), true);
      await page.evaluate(() => history.back());
      await promptModal.waitFor();
      await hashRoute(page, 'generate');
      await hit(promptModal.getByRole('button', { name: '停止生成并离开' }));
      await hashRoute(page, 'personal');
      previous.resolve();
      assert.equal(requests.get(prompts.browser), 1);
      Object.assign(native, { landing: page.url(), prompt: (await readSaved(page)).prompt });
      await hit(creatorLink);
      await currentTitle('last');
    }
    pass('NAV-T15.3', '停止只离开一次，保留已有结果；旧响应晚到也不能覆盖新结果',
      { stopped: true, stoppedNavigations, lateReplyDecoded: true, freshTitle: await result.innerText(), persisted: (await readSaved(page)).result.play.title,
        requests: Object.fromEntries(requests), desktopNative: native }, [await shot('T15-late-response-rejected')]);

    const downloaded = page.waitForEvent('download');
    await hit(page.getByRole('button', { name: '下载 HTML' }));
    const archive = await downloaded;
    const filename = join(temporary, `${environmentId}.html`);
    await archive.saveAs(filename);
    const offlineContext = await browser.newContext({ ...devices[environmentId], offline: true });
    try {
      const portable = await offlineContext.newPage();
      await portable.goto(pathToFileURL(filename).href);
      const press = devices[environmentId].hasTouch ? 'tap' : 'click';
      await portable.getByRole('button', { name: '2 · 沿底线反切' })[press]();
      const frame = await portable.locator('#clock').innerText();
      assert.equal(frame, '1.0 / 2.0 s');
      await portable.getByRole('button', { name: '前进 0.1 秒' })[press]();
      const stepped = await portable.locator('#clock').innerText();
      assert.equal(stepped, '1.1 / 2.0 s');
      assert.match(await portable.locator('#source').innerText(), /AI 生成/);
      assert.equal(await portable.locator('.page-navigation, [data-route], [data-nav-home]').count(), 0);
      const file = `NAV-${environmentId}-T15-offline-html.png`;
      await portable.screenshot({ path: join(output, file), fullPage: true });
      pass('NAV-T15.4', 'AI 和离线示例来源准确；下载 HTML 脱网可选帧和步进',
        { sources: drafts.map(draft => draft.mark), frame, stepped, filename: archive.suggestedFilename() }, [...evidence, file]);
    } finally {
      await offlineContext.close();
    }
  } finally {
    for (const gate of gates.values()) gate.resolve();
  }
}

const groups = [['NAV-T05', 4, checkPlayer], ['NAV-T15', 4, checkCreator], ['NAV-T16', 3, checkPlayerLayers]];
const selectedDevices = process.argv.slice(2).filter(value => Object.hasOwn(devices, value));
const selectedCases = process.argv.slice(2).filter(value => value.startsWith('NAV-T'));
try {
  for (const [environmentId, options] of Object.entries(devices)) {
    if (selectedDevices.length && !selectedDevices.includes(environmentId)) continue;
    for (const [caseId, checkpoints, check] of groups) {
      if (selectedCases.length && !selectedCases.includes(caseId)) continue;
      const context = await browser.newContext({ ...options, acceptDownloads: true });
      if (caseId !== 'NAV-T15') await seed(context);
      const page = await context.newPage();
      page.setDefaultTimeout(9000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const shot = async name => {
        const filename = `NAV-${environmentId}-${name}.png`;
        await page.screenshot({ path: join(output, filename) });
        return filename;
      };
      const pass = (checkpointId, expected, actual, evidence) => {
        rows.push({ caseId, checkpointId, environmentId, buildId, expected, actual, status: 'PASS', evidence });
        console.log(`PASS ${checkpointId} ${environmentId}`);
      };
      const hit = node => options.hasTouch ? node.tap() : node.click();
      try {
        await check({ page, context, hit, pass, shot, environmentId });
        assert.deepEqual(errors, []);
      } catch (error) {
        const file = await shot(`${caseId}-failure`).catch(() => null);
        const completed = rows.filter(row => row.caseId === caseId && row.environmentId === environmentId);
        const done = new Set(completed.map(row => row.checkpointId));
        const actual = { error: error.stack, console: errors, url: page.url() };
        if (done.size === checkpoints) {
          for (const row of completed) {
            row.actual = { observed: row.actual, ...actual };
            row.status = 'FAIL';
            if (file) row.evidence.push(file);
          }
        }
        for (let i = 1; i <= checkpoints; i++) {
          const checkpointId = `${caseId}.${i}`;
          if (!done.has(checkpointId)) rows.push({ caseId, checkpointId, environmentId, buildId, expected: caseId,
            actual, status: 'FAIL', evidence: file ? [file] : [] });
        }
        console.error(error.stack);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await writeFile(join(output, 'player-generator-results.json'), `${JSON.stringify(rows, null, 2)}\n`);
  await browser.close();
  await rm(temporary, { recursive: true, force: true });
}
assert.equal(await readBuild(), buildId, 'The candidate build stayed fixed during this run');
assert.ok(rows.length > 0 && rows.every(row => row.status === 'PASS'));
