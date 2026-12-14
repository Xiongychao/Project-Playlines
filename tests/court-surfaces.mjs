import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchBrowser, eventually } from './playwright.mjs';
import { courtFixture, fixtureIds, saveCourtFixtures, viewports } from './court-fixtures.mjs';
import { assertCourt, courtMeasure, evidence, near, resultFile, screenshot } from './court-checks.mjs';
import { httpHost, legacyCheckout, localApp, switchableOrigin } from './court-host.mjs';
import { checkTactic } from '../lib/tactic-agent-rules.mjs';
import { plan, upstreamResult } from './model-fixture.mjs';

const board = '[data-ui="board"] svg.pl-court';
const command = (page, name, value) => page.locator(`[data-command="${name}"]${value === undefined ? '' : `[data-value="${value}"]`}`);
const open = (page, url, pageHash) => page.goto(`${url}/#${pageHash}`);
const dimensions = (court) => court === 'full' ? 28 : 14;
const ids = ['o1','o2','o3','o4','o5','d1','d2','d3','d4','d5'].sort();
async function roster(court) {
  const actual = await court.locator('text').evaluateAll(nodes =>
    nodes.map(node => [node.closest('[data-player]')?.dataset.player, node.textContent.trim()]));
  assert.deepEqual(actual.sort(), ids.map(id => [id,id[1]]));
  return actual;
}
async function courts(locator, label, rows, viewport) {
  assert.ok(await locator.count(), 'Expected visible drawings for ' + label);
  for (const [index, svg] of (await locator.all()).entries()) {
    const court = await svg.getAttribute('data-court-type');
    if (await svg.evaluate(node=>getComputedStyle(node.closest('.page-scroll') || document.body).overflowY === 'auto')) {
      await svg.scrollIntoViewIfNeeded();
    }
    const measure = assertCourt(await courtMeasure(svg), court);
    await roster(svg);
    rows.push({ viewport, label, index, court, expected: dimensions(court) / 15, actual: measure.screen, scale: measure.axes });
  }
}

async function lists(browser, url) {
  const rows = [];
  for (const key of ['D','P']) {
    const context = await browser.newContext({ viewport:viewports[key], hasTouch:key === 'P', isMobile:key === 'P' });
    try {
      const page = await context.newPage();
      await open(page,url,'personal');
      await saveCourtFixtures(page);
      await page.reload();
      await courts(page.locator('.card-court svg.pl-court'), '个人列表四组合', rows, key);
      const art = await courtMeasure(page.locator('.hero-art svg.pl-court'));
      near(art.screen[0] / art.screen[1], 14 / 15, .009, 'Decorative court still has correct intrinsic lines');
      for (const side of ['offense','defense']) {
        await open(page,url,'teaching');
        await page.locator(`[data-tab="${side}"]`).click();
        await courts(page.locator('.card-court svg.pl-court'), '教学列表 ' + side, rows, key);
      }
      for (const id of ['roll','wnba-inbound-lane-jump']) {
        await open(page,url,`player?id=${id}`);
        await courts(page.locator(board), id, rows, key);
      }
      await open(page,url,'legend');
      await courts(page.locator('.court-legend-card svg.pl-court'), '动作图例小图', rows, key);
      await page.locator('.court-legend-card').first().click();
      await courts(page.locator('dialog[open] svg.pl-court'), '动作图例大图', rows, key);
      for (const id of fixtureIds) {
        const play = courtFixture(id);
        await open(page,url,`player?id=${id}`);
        await command(page,'jump').nth(1).click();
        const svg = page.locator(board);
        const onCourt = async (node) => node.evaluate(el => ({
          anchors: [...el.querySelectorAll('[data-player]')].map(player => [player.dataset.player,player.dataset.anchor]),
          actions: [...el.querySelectorAll('[data-action-kind]')].map(a => a.dataset.actionKind),
        }));
        await command(page,'notes').click();
        assert.match(await page.locator('[data-ui="notes"]').innerText(), /球场验收/);
        assert.ok(!(await svg.textContent()).includes('球场验收'));
        await command(page,'notes').click();
        assert.equal(await page.locator('[data-ui="notes"]').isVisible(), false);
        await command(page,'filter','offense').click();
        const expectedFrame = await onCourt(svg);
        const holder = await page.locator('[data-ui="ball-state"]').innerText();
        await command(page,'tab','images').click();
        await courts(page.locator('.pl-image-court svg.pl-court'), id + ' 图片卡', rows, key);
        await command(page,'image-open').first().click();
        await command(page,'image-next').click();
        const modal = page.locator('dialog[open]');
        assert.match(await modal.locator('h2').innerText(), /折线跑位和掩护/);
        assert.deepEqual(await onCourt(modal.locator('svg.pl-court')), expectedFrame);
        await courts(modal.locator('svg.pl-court'), id + ' 单图', rows, key);
        await command(page,'image-close').click();
        await command(page,'image-group').click();
        assert.match(await modal.innerText(), /组图预览/);
        await courts(modal.locator('svg.pl-court'), id + ' 组图', rows, key);
        await command(page,'image-close').click();
        await command(page,'tab','steps').click();
        await courts(page.locator('.pl-steps-court svg.pl-court'), id + ' 步骤图', rows, key);
        const step = page.locator('.pl-steps-card').nth(1);
        assert.match(await step.innerText(), new RegExp(holder));
        await step.getByRole('button',{name:'看这一帧'}).click();
        assert.deepEqual(await onCourt(svg), expectedFrame);
        await command(page,'tab','text').click();
        const line = page.locator('.pl-textboard li').nth(1);
        assert.match(await line.innerText(), new RegExp(play.frames[1].title));
        assert.match(await line.innerText(), new RegExp(holder));
        rows.push({ viewport:key, id, expected:'同帧图片、球权、动作、讲解', actual:{frame:play.frames[1].id, holder, ...expectedFrame}, result:'PASS' });
      }
      await screenshot(page,`CB-T06-${key}-text.png`);
    } finally { await context.close(); }
  }
  await resultFile('CB-T06.json', { points:['CB-T06.1','CB-T06.2','CB-T06.3'], result:'PASS', rows });
}

function fixedPlan(court) {
  const raw = plan();
  const direction = court === 'full' ? 'left' : 'right';
  const positions = { ...raw.frames[0].positions, o1: { x:20,y:35 } };
  const action = kind => ({ kind, player: kind === 'rebound' ? 'd4' : 'o1', target:null, defender:null, via:[], label:kind === 'rebound' ? '防守4号抢到篮板' : '进攻1号出手' });
  return {
    ...raw, court, direction, title: `${court === 'full' ? '全场左攻' : '半场右攻'}出手与篮板`, frames:[
      { title:'开场', note:'进攻1号持球。', positions, actions:[], ball:'o1' },
      { title:'出手', note:'进攻1号出手。', positions, actions:[action('shot')], ball:null },
      { title:'篮板', note:'防守4号抢到篮板。', positions, actions:[action('rebound')], ball:'d4' },
    ],
  };
}

const previewSelector = 'iframe[title="战术应用预览"]';
const iframe = page => page.frameLocator(previewSelector);
const shortLandscapes = {
  L480: { width:480, height:240 },
  L568: { width:568, height:240 },
  L640: { width:640, height:240 },
  L750: { width:750, height:292 },
};
const previewViewports = { D:viewports.D, P:viewports.P, L:viewports.L, ...shortLandscapes };

async function compactPortable(view, agent = false) {
  const metrics = await view.locator(agent ? '.agent-replay-body' : '#ready').evaluate((root,agent) => {
    const range = node => {
      const { left,top,right,bottom,width,height } = node.getBoundingClientRect();
      return { left,top,right,bottom,width,height };
    };
    const field = root.querySelector('[data-court-field]');
    const { x,y,width,height } = field.getBBox();
    const matrix = field.getScreenCTM();
    const start = new DOMPoint(x,y).matrixTransform(matrix);
    const end = new DOMPoint(x+width,y+height).matrixTransform(matrix);
    return {
      viewport:[window.visualViewport.width,window.visualViewport.height],
      court:[start.x,start.y,end.x,end.y],
      transport:range(root.querySelector(agent ? '.agent-transport' : '.transport')),
      targets:[...root.querySelectorAll(agent
        ? '.agent-transport :is(input,select), [data-agent=play], [data-agent=previous-step], [data-agent=next-step], [data-agent=frames] button:first-child'
        : '.transport :is(button,input), #frames button:first-child')].map(range),
      inset:agent ? document.querySelector('.page-scroll').getBoundingClientRect().top : 0,
      xOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
    };
  }, agent);
  if (agent) assert.equal(metrics.targets.length,6,'Range, three playback controls, speed and first frame');
  const [width,height]=metrics.viewport;
  const [left,top,right,bottom]=metrics.court;
  assert.ok(left>=-1 && top>=metrics.inset-1 && right<=width+1 && bottom<=height+1, 'Full painted court visible in the landscape panel');
  assert.ok(right<=metrics.transport.left+1, 'Landscape controls sit beside the court');
  assert.ok(metrics.targets.every(target =>
    target.width>=44 && target.height>=44 && target.left>=-1 && target.top>=metrics.inset-1 &&
    target.right<=width+1 && target.bottom<=height+1), 'All primary touch controls and first frame are visible with 44 px targets');
  assert.ok(metrics.xOverflow<=1);
  return metrics;
}

async function compactPreview(page) {
  const scroll = () => page.locator('.page-scroll').evaluate(node => node.scrollTop);
  const initial = await scroll();
  const metrics = await compactPortable(page,true);
  await page.locator('[data-agent=next-step]').tap();
  near(Number(await page.locator('[data-agent=range]').inputValue()),.1,.002,'Short landscape touch step');
  near(await scroll(),initial,1,'Preview touch does not scroll its containing page');
  return metrics;
}

async function visiblePreview(page) {
  await page.locator('[data-agent=board] svg').waitFor();
  await page.locator('.agent-replay-body').evaluate(node => node.scrollIntoView({ block:'start', behavior:'instant' }));
}

async function submitAgent(page,prompt) {
  const wait = page.waitForResponse(response => response.url().endsWith('/api/tactic-agent') && response.request().method() === 'POST');
  await page.locator('[data-agent=input]').fill(prompt);
  await page.locator('[data-agent=send]').click();
  const response = await wait;
  assert.equal(response.status(),200);
  const data = await response.json();
  assert.equal(data.status,'ready',JSON.stringify(data.issues || data.error));
  await page.locator(`[data-agent=replay][data-version-id="${data.version.id}"]`).waitFor();
  await visiblePreview(page);
  return data;
}

async function generateLegacy(page, prompt) {
  const wait = page.waitForResponse(response => response.url().endsWith('/api/generate') && response.request().method() === 'POST');
  await page.getByLabel('你的战术需求').fill(prompt);
  await page.getByRole('button',{name:'生成战术应用'}).click();
  const response = await wait;
  assert.equal(response.status(),200);
  const data = await response.json();
  assert.equal(data.source,'ai');
  await iframe(page).locator('#ready').waitFor();
  return data.play;
}
async function download(page, filename) {
  await mkdir(evidence, {recursive:true});
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name:'下载 HTML', exact:true }).click();
  const path = resolve(evidence, filename);
  await (await pending).saveAs(path);
  return path;
}

async function selectReplayFrame(view, button, activate) {
  await view.locator('#ready,[data-agent=board] svg').first().waitFor();
  const title = await button.innerText();
  await button.scrollIntoViewIfNeeded();
  await activate(button);
  await eventually(async () => assert.equal(await button.getAttribute('aria-pressed'), 'true', `Selected replay frame ${title}`));
}

async function moveReplay(view, touch, exactDuration = 2) {
  const press = locator => touch ? locator.tap() : locator.click();
  const clock = view.locator('#clock,[data-agent=time]');
  const range = view.locator('#time,[data-agent=range]');
  const next = view.getByRole('button',{name:'前进 0.1 秒'});
  const previous = view.getByRole('button',{name:'后退 0.1 秒'});
  const main = view.locator('#toggle,[data-agent=play]');
  const frames = view.locator('#frames button,[data-agent=frames] button');
  await selectReplayFrame(view, frames.first(), press);
  await press(next);
  await press(next);
  near(Number(await range.inputValue()),.2,.002,'Two forward steps');
  await press(previous);
  near(Number(await range.inputValue()),.1,.002,'Back step');
  assert.match(await clock.innerText(), /^0\.1/);
  await selectReplayFrame(view, frames.last(), press);
  near(Number(await range.inputValue()),exactDuration,.002,'Last frame');
  assert.equal(await view.locator('#possession,[data-agent=possession]').innerText(),'防守 4 号持球');
  await press(main);
  await eventually(async () => assert.ok(Number(await range.inputValue()) > .04));
  await press(main);
  assert.equal(await main.innerText(),await main.getAttribute('data-agent') ? '继续' : '播放');
  const paused = Number(await range.inputValue());
  await range.evaluate(() => new Promise(resolve => setTimeout(resolve,90)));
  near(Number(await range.inputValue()),paused,.002,'Paused');
  return { forward:.2, back:.1, last:exactDuration, replayedTo:paused, lastHolder:'d4' };
}
async function checkBasket(view, court, agentPlay) {
  const goal = await view.locator('#court svg,[data-agent=board] svg').evaluate((node,input) => {
    const play = input ?? JSON.parse(document.getElementById('play-data').textContent).play;
    const shot = PL.resolveCourtAction(play.frames[1].actions[0],play);
    const rebound = PL.resolveCourtAction(play.frames[2].actions[0],play);
    return [shot.points.at(-1),rebound.points[0]];
  },agentPlay);
  for (const [x,y] of goal) {
    const px = (9*x-38)/824*dimensions(court);
    const py = (5.6*y-31)/498*15;
    near(px,court === 'full' ? 1.575 : 12.425,1e-6,'Shot/rebound hoop x');
    near(py,7.5,1e-6,'Shot/rebound hoop y');
  }
  const viaKeyboard = button => button.press('Enter');
  const frames = view.locator('#frames button,[data-agent=frames] button');
  await selectReplayFrame(view, frames.nth(1), viaKeyboard);
  const shotRoute = view.locator(':is(#court,[data-agent=board]) [data-action-kind="shot"]');
  assert.equal(await shotRoute.count(), 1, 'Shot route is painted after selecting the shot frame');
  const end = (await shotRoute.getAttribute('data-action-end')).split(',').map(Number);
  await selectReplayFrame(view, frames.nth(2), viaKeyboard);
  const reboundRoute = view.locator(':is(#court,[data-agent=board]) [data-action-kind="rebound"]');
  assert.equal(await reboundRoute.count(), 1, 'Rebound route is painted after selecting the rebound frame');
  const start = (await reboundRoute.getAttribute('data-action-start')).split(',').map(Number);
  for (const point of [end,start]) {
    near(point[0],court === 'full' ? 1.575 : 12.425,.002,'Painted hoop route anchor x');
    near(point[1],7.5,.002,'Painted hoop route anchor y');
  }
  return { end,start };
}
async function flightSamples(view, agentPlay) {
  return view.locator('#court svg,[data-agent=board] svg').evaluate((node,input) => {
    const play = input ?? JSON.parse(document.getElementById('play-data').textContent).play;
    const timeline = PL.makeTimeline(play);
    return [.4,.7,1,1.2,1.6,2].map(time => {
      const {frame} = timeline.at(time);
      return { time,id:frame.id,ball:frame.ball,flight:frame.flying ?? null };
    });
  },agentPlay);
}
async function verifyAI(browser, modelRequests, replacement, proxy) {
  const context = await browser.newContext({ viewport:viewports.D, acceptDownloads:true });
  const page = await context.newPage();
  const rows = [];
  try {
    await open(page,proxy.url,'generate');
    const priorPrompt = '旧版 F4 半场投篮和篮板';
    const oldPlay = await generateLegacy(page,priorPrompt);
    const legacyHtml = await download(page,'CB-T17-旧版.html');
    const oldDrawing = await courtMeasure(iframe(page).locator('#court svg'),true);
    assert.throws(() => assertCourt(oldDrawing,'half'), /Painted playing area ratio/);
    proxy.switchTo(replacement.url);
    await page.reload();
    await page.waitForURL(url=>url.hash==='#agent');
    const migrated = await page.evaluate(() => JSON.parse(localStorage.getItem('playlines-v1')).find(row=>row.importedCreatorResult));
    assert.deepEqual(migrated.draft.frames,oldPlay.frames);
    assert.deepEqual(migrated.draft.generation,{prompt:priorPrompt,source:'ai'});
    await open(page,proxy.url,'editor?id='+migrated.id);
    assertCourt(await courtMeasure(page.locator('.ed-court svg.pl-court')),'half');
    await open(page,proxy.url,'agent');

    // Use the deployed Agent protocol with a local model stand-in. Exercise both real tools
    // separately from the frame-level shot/rebound fixtures below.
    const reply = await submitAgent(page,'3号持球突破到禁区，分给外线的2号接球投三分。');
    assert.deepEqual(reply.trace.tools.map(({name})=>name),['record_intent','check_tactic']);
    assert.deepEqual(reply.version.play.frames.map(frame=>frame.ball),['o3','o3','o2',null]);
    assertCourt(await courtMeasure(page.locator('[data-agent=board] svg')),'half');
    assert.deepEqual(modelRequests.map(({ model }) => model), ['deepseek-flash','deepseek-flash','deepseek-flash']);

    // V3 has no rebound event. Preserve F4's exact controlled timeline, including the
    // checked defender rebound, and inject it only at the browser response boundary.
    const fixtures = new Map([[priorPrompt,oldPlay]]);
    for (const court of ['half','full']) {
      const raw = fixedPlan(court);
      const checked = checkTactic({ ...raw, mode:'create',
        frames:raw.frames.map((frame,t)=>({...frame,id:'f'+t,t})) },{animation:true});
      assert.ok(checked.passed,JSON.stringify(checked.issues));
      fixtures.set(`新版 F4 ${court} 投篮和篮板`,checked.play);
    }
    await page.route('**/api/tactic-agent',route=>{
      const {input,requestId,sessionId,stateRevision} = route.request().postDataJSON();
      return route.fulfill({json:{
        status:'ready', sessionId, requestId, stateRevision:stateRevision+1, stateToken:'controlled',
        version:{id:'v-'+requestId,play:fixtures.get(input)}
      }});
    });
    await page.locator('[data-agent-action=reset]').click();
    const restored = await submitAgent(page,priorPrompt);
    assert.deepEqual(restored.version.play,oldPlay);
    await checkBasket(page,'half',oldPlay);
    const files = [{
      kind:'half', sample:'旧记录帧经 Agent 重导', path:await download(page,'CB-T17-旧记录重导.html'),
      play:oldPlay, flight:await flightSamples(page,oldPlay),
    }];
    for (const court of ['half','full']) {
      const prompt = `新版 F4 ${court} 投篮和篮板`;
      await open(page,proxy.url,'agent');
      await page.locator('[data-agent-action=reset]').click();
      const {sessionId,version:{play}} = await submitAgent(page,prompt);
      assert.equal(play.court,court);
      assert.deepEqual(play.frames.map(({ball})=>ball),['o1',null,'d4']);
      await page.reload();
      await visiblePreview(page);
      assert.equal(await page.locator('.agent-thread .is-coach p').innerText(),prompt);
      assert.equal(await page.locator('[data-agent-session]').getAttribute('data-agent-session'),sessionId);
      const storageState = await context.storageState();
      const hoop = await checkBasket(page,court,play);
      for (const [key,viewport] of Object.entries(previewViewports)) {
        const check = await browser.newContext({ viewport, hasTouch:key !== 'D', isMobile:key !== 'D', acceptDownloads:true, storageState });
        const preview = await check.newPage();
        try {
          await open(preview,proxy.url,'agent');
          await preview.locator('[data-agent-action=history]').click();
          await preview.locator(`[data-agent-history="${sessionId}"]`).click();
          await visiblePreview(preview);
          const svg = preview.locator('[data-agent=board] svg');
          const drawn = assertCourt(await courtMeasure(svg),court);
          await roster(svg);
          const metrics = await preview.locator('.agent-transport').evaluate(node =>
            [...node.querySelectorAll('button,input,select')].map(element => [element.offsetWidth,element.offsetHeight]));
          if (key !== 'D') assert.ok(metrics.every(([width,height]) => width >= 44 && height >= 44), JSON.stringify(metrics));
          if (key === 'P') assert.ok(drawn.drawn[0] >= 330);
          const shortLayout=shortLandscapes[key] ? await compactPreview(preview) : undefined;
          const interaction = await moveReplay(preview,key !== 'D',8);
          await visiblePreview(preview);
          await screenshot(preview,`CB-T16-${court}-${key}.png`);
          rows.push({ viewport:key,court,prompt,source:'Agent 受控回包，真实 checkTactic 校验',expected:`${dimensions(court)}:15; 0.1 秒步进; d4 篮板`,drawn,metrics,shortLayout,interaction,hoop,result:'PASS' });
        } finally { await check.close(); }
      }
      files.push({
        kind:court, sample:'Agent 受控投篮与篮板', path:await download(page,`CB-T17-${court}.html`),
        play, flight:await flightSamples(page,play),
      });
      await page.getByRole('button',{name:'在画板中编辑'}).click();
      const row = await page.evaluate(() => {
        const id = new URLSearchParams(location.hash.split('?')[1]).get('id');
        return JSON.parse(localStorage.getItem('playlines-v1')).find(row=>row.id===id);
      });
      assert.deepEqual(row.draft.frames,play.frames);
      assert.equal(row.agentSessionId,sessionId);
      assertCourt(await courtMeasure(page.locator('.ed-court svg.pl-court')),court);
    }
    await resultFile('CB-T16.json',{points:['CB-T16.1','CB-T16.2','CB-T16.3'],result:'PASS', modelRequests, tools:reply.trace.tools, rows});

    const offlineRows = [];
    for (const sample of [...files,{ kind:'half', sample:'原版旧档', path:legacyHtml, play:oldPlay, legacy:true }]) {
      const scenarios=sample.legacy ? { D:viewports.D,P:viewports.P,L:viewports.L } : previewViewports;
      for (const [key,viewport] of Object.entries(scenarios)) {
        const offline = await browser.newContext({ viewport, hasTouch:key !== 'D', isMobile:key !== 'D', offline:true });
        const portable = await offline.newPage();
        const failures = [];
        portable.on('pageerror',error => failures.push(error.message));
        portable.on('console',message => { if (message.type() === 'error') failures.push(message.text()); });
        portable.on('request', request => { if (/^https?:/.test(request.url())) failures.push(request.url()); });
        try {
          await portable.goto(pathToFileURL(sample.path).href);
          await portable.locator('#ready').waitFor();
          assert.equal(await portable.locator('#title').innerText(),sample.play.title);
          assert.deepEqual(await portable.locator('#frames button').allTextContents(),sample.play.frames.map((frame,i) => `${i+1} · ${frame.title}`));
          await roster(portable.locator('#court svg'));
          const drawn = await courtMeasure(portable.locator('#court svg'),sample.legacy);
          const shortLayout=shortLandscapes[key] ? await compactPortable(portable) : undefined;
          if (sample.legacy) near(drawn.screen[0] / drawn.screen[1],824/498,.001,'Legacy HTML retains original drawing');
          else {
            assertCourt(drawn,sample.kind);
            assert.deepEqual(await flightSamples(portable),sample.flight);
            await checkBasket(portable,sample.kind);
          }
          const interaction = await moveReplay(portable,key !== 'D',sample.play.animationVersion ? 8 : 2);
          assert.deepEqual(failures,[]);
          offlineRows.push({viewport:key,court:sample.kind,sample:sample.sample,expected:sample.legacy ? 824/498 : dimensions(sample.kind)/15,drawn,shortLayout,interaction,result:'PASS'});
        } finally { await offline.close(); }
      }
    }
    await resultFile('CB-T17.json',{points:['CB-T17.1','CB-T17.2','CB-T17.3'],result:'PASS',rows:offlineRows});
  } finally { await context.close(); }
}
const selection = new Set(process.argv.slice(2));
const run = id => !selection.size || selection.has(id);
const browser = await launchBrowser();
const closers = [() => browser.close()];
try {
  let current;
  const seen = [];
  if (run('CB-T16') || run('CB-T17')) {
    const model = await httpHost(async (request,response) => {
      let text = '';
      for await (const chunk of request) text += chunk;
      const { model,input } = JSON.parse(text);
      // The historical baseline used text input. V3 accepts tool calls and a live snapshot ID.
      response.writeHead(200,{'content-type':'application/json'});
      if (typeof input === 'string') {
        seen.push({model,input});
        return response.end(JSON.stringify(upstreamResult(fixedPlan('half'))));
      }
      const last = input.at(-1);
      const state = JSON.parse(last.output ?? last.content);
      const name = input.length===1 ? 'record_intent' : 'check_tactic';
      const args = name==='record_intent' ? {operation:'create',claims:[
        {id:'c1',value:{kind:'hold',actors:{player:'o3'}},source:{quote:'3号持球'}},
        {id:'c2',value:{kind:'dribble',actors:{player:'o3'}},source:{quote:'3号持球突破到禁区'}},
        {id:'c3',value:{kind:'pass',actors:{from:'o3',to:'o2'}},source:{quote:'3号持球突破到禁区，分给外线的2号接球投三分。'}},
        {id:'c4',value:{kind:'shot',actors:{player:'o2'},finish:'three'},source:{quote:'2号接球投三分'}}
      ]} : {snapshotId:state.snapshotId,plan:{court:'half',direction:'right',events:[
        {id:'h',kind:'hold',actors:{player:'o3'}},
        {id:'d',kind:'dribble',actors:{player:'o3'},zone:'paint',after:['h']},
        {id:'p',kind:'pass',actors:{from:'o3',to:'o2'},after:['d']},
        {id:'s',kind:'shot',actors:{player:'o2'},finish:'three',after:['p']}
      ]}};
      seen.push({model,name});
      response.end(JSON.stringify({output:[{type:'function_call',name,call_id:'cb-'+seen.length,arguments:JSON.stringify(args)}]}));
    });
    closers.push(model.close);
    const baseline = await legacyCheckout();
    closers.push(baseline.close);
    const original = await localApp({cwd:baseline.directory,model:model.url});
    closers.push(original.close);
    current = await localApp({model:model.url});
    closers.push(current.close);
    const proxy = await switchableOrigin(original.url);
    closers.push(proxy.close);
    await verifyAI(browser,seen,current,proxy);
    console.log('PASS CB-T16 CB-T17');
  }
  if (run('CB-T06')) {
    if (!current) {
      current = await localApp();
      closers.push(current.close);
    }
    await lists(browser,current.url);
    console.log('PASS CB-T06');
  }
} finally { for (const close of closers.reverse()) await close(); }
