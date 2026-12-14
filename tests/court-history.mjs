import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { assertCourt, courtLength, courtMeasure, measurePng, meters, near, resultFile, screenshot } from './court-checks.mjs';
import { courtFixture, fixtureIds, saveCourtFixtures, viewports } from './court-fixtures.mjs';
import { httpHost, legacyCheckout, localApp, project, switchableOrigin } from './court-host.mjs';
import { launchBrowser } from './playwright.mjs';
import { browserTimelineSource } from '../scripts/timeline-source.mjs';

const board = page => page.locator('[data-ui="board"] svg.pl-court');
const control = (page, name, value) => page.locator(`[data-command="${name}"]${value == null ? '' : `[data-value="${value}"]`}`);
const jump = (page,index) => control(page,'jump').and(page.locator(`[data-index="${index}"]`)).click();
const open = (page,url,id) => page.goto(`${url}/#player?id=${id}`);
const mode = (root, script, kind) => execFileSync(process.execPath,[script],{
  cwd:root,encoding:'utf8',env:{...process.env,PLAYLINES_COMPETITION_MODE:kind},
}).trim();
const data = value => JSON.parse(JSON.stringify(value));

async function engine(directory, mode) {
  const folder = mode === 'acceptance' ? 'test-results/competition-acceptance' : 'dist';
  const context = createContext({ window:{ PL:{} } });
  runInContext(await browserTimelineSource(), context);
  for (const script of ['court.js','match.js','player.js']) {
    runInContext(await readFile(join(directory,folder,script),'utf8'),context);
  }
  return context.window.PL;
}

function compareTimeline(previous,current,play,legacy,candidate) {
  const a = previous.makeTimeline(play,legacy);
  const b = current.makeTimeline(play,candidate);
  assert.deepEqual(data(a.times),data(b.times),play.id);
  let samples = 0;
  const maxByAxis = [0,0];
  for (const [index,end] of a.times.entries()) {
    const start = a.times[index - 1];
    const width = end - start;
    const source = legacy[index];
    const event = previous.transitionEvent(source);
    const movement = [...(source.actions || []), ...(source.motionActions || [])];
    const flight = source.ballAction || movement.find(action => previous.isBallRouteAction(action));
    const kind = flight && previous.actionKind(flight.kind);
    const points = index ? [start,start+width/2,end,...movement.flatMap(action =>
      action.points?.slice(1,-1).map(point => start+previous.courtPathProgress(action.points,point)*width) || [])] : [end];
    if (event) for (const phase of [event.release,event.contact]) for (const offset of [-.001,0,.001]) {
      const sample = start + width * phase + offset;
      if (sample >= start && sample <= end) points.push(sample);
    }
    for (const time of new Set(points)) {
      const before = a.at(time), after = b.at(time);
      assert.equal(before.frame.id,after.frame.id,`${play.id} ${time} frame ID`);
      assert.equal(before.index,after.index);
      assert.equal(before.frame.ball,after.frame.ball);
      assert.equal(before.frame.eventPhase,after.frame.eventPhase);
      near(a.clockAt(time) ?? -1,b.clockAt(time) ?? -1,.001,'Shot clock at same time');
      before.frame.players.forEach((player,i) => {
        const newPlayer = after.frame.players[i];
        assert.equal(player.id,newPlayer.id);
        [player.x,player.y].forEach((value,axis) => {
          const delta = Math.abs(value-(axis ? newPlayer.y : newPlayer.x));
          maxByAxis[axis] = Math.max(delta,maxByAxis[axis]);
          near(delta,0,1e-6,play.id + ' legacy player position');
        });
      });
      if (event || !['shot','pullup','rebound'].includes(kind) || current.courtGoal(flight,play) === 'fixed') {
        assert.deepEqual(data(before.frame.flying ?? null),data(after.frame.flying ?? null),play.id + ' authored ball path');
      }
      samples++;
    }
  }
  return { samples,maxByAxis,frames:legacy.length,segments:legacy.length-1 };
}

function fieldZone(point,court) {
  const L = courtLength(court);
  const [x,y] = meters(point,court);
  const rimX = L - 1.575;
  if (y < .9 || y > 14.1 || Math.hypot(x-rimX,y-7.5)>6.75) return '外线';
  if (x >= L-5.8 && y >= 5.05 && y <= 9.95) return '限制区';
  return '两分区';
}
const outside = new Set([
  'nba-warriors-drive-kick-extra-pass-11','nba-spurs-roll-skip-corner-11','nba-spurs-transition-give-back-three-11',
  'nba-nuggets-dho-pullup-11','wnba-baseline-return-corner-11','fiba-belgium-corner-reversal-11','nba-lakers-scram-switch-11',
  'wnba-hedge-low-help-11','cba-two-three-zone-10',
]);

async function continuity(baseline, browser, currentUrl) {
  const oldAcceptance = mode(baseline,'scripts/build.mjs','acceptance');
  const newAcceptance = mode(project,'scripts/build.mjs','acceptance');
  const previous = await engine(baseline,'acceptance');
  const current = await engine(project,'acceptance');
  const legacy = previous.teaching.filter(play => play.caseRef);
  const replacement = current.teaching.filter(play => play.caseRef);
  assert.deepEqual(data(replacement),data(legacy),'All authored content, roles, order and source snapshots are retained');
  const rows = [];
  let totalFrames = 0, totalSegments = 0, totalSamples = 0;
  for (const [index,play] of legacy.entries()) {
    const result = compareTimeline(previous,current,play,play.frames,replacement[index].frames);
    totalFrames += result.frames; totalSegments += result.segments; totalSamples += result.samples;
    rows.push({id:play.id,...result});
  }
  assert.deepEqual([rows.length,totalFrames,totalSegments],[24,271,247]);
  const branches = [];
  for (const id of fixtureIds) {
    const fixture = courtFixture(id);
    for (const timeMode of ['auto','duration','clock']) {
      const play = { ...fixture,timeMode };
      for (const branch of fixture.scenarios) {
        const frames = branch.frames.map((frame,index) => ({...frame,clock:index === 2 ? null : 24 - 2*index}));
        branches.push({id,branch:branch.id,timeMode,...compareTimeline(previous,current,play,frames,frames)});
      }
    }
  }
  const oldL = data(previous.sampleCourtPath([[20,20],[40,20],[40,40]],.5));
  const newL = data(current.sampleCourtPath([[20,20],[40,20],[40,40]],.5));
  near(newL[0],36.2222222222,1e-6,'Halfway through legacy L route');
  near(newL[1],20,1e-6,'L turn is not yet reached');
  assert.deepEqual(newL,oldL);

  const shots = replacement.flatMap(play => play.frames.flatMap(frame =>
    frame.actions.filter(action => ['shot','pullup'].includes(action.kind)).map(action => {
      const expected = outside.has(frame.id) ? '外线' : '限制区';
      const zone = fieldZone(action.points[0],play.court);
      assert.equal(zone,expected,frame.id);
      return {id:frame.id, title:frame.title, original:action.points[0], meters:meters(action.points[0],play.court), expected, zone};
    })));
  assert.equal(shots.length,18);
  const areaSamples = ['roll-paint','pop-catch','roll-high','roll-low'].map((id,index) => {
    const ending = current.actionLab.scenarios.find(item => item.id === id).frames.at(-1);
    const o4 = ending.players.find(p => p.id === 'o4');
    const point = [o4.x,o4.y];
    assert.deepEqual(data(point),[[69,51],[41,84],[49,50],[71,63]][index]);
    const [x,y] = meters(point,'half');
    const zone = fieldZone(point,'half');
    if (index < 2) assert.equal(zone,['限制区','外线'][index]);
    if (index === 2) assert.ok(x < 8.2);
    if (index === 3) assert.ok(Math.abs(9.95-y)<.35 && x>=8.2);
    return {id,point,meter:[x,y],zone};
  });
  const passes = [];
  for (const [id,i,from,to,time,owner] of [
    ['nba-spurs-horns-backdoor',4,[22,51],[43,79],[1.80,2.42],['o1','o5']],
    ['cba-baseline-lob',7,[1.6,68],[89,53],[2.50,3.75],['o4','o5']],
  ]) {
    const play = replacement.find(play => play.id === id);
    const frame = play.frames[i];
    const pass = frame.ballAction || frame.actions.find(action => current.actionKind(action.kind) === 'pass');
    const timeline = current.makeTimeline(play);
    assert.deepEqual(data(pass.points),[from,to]);
    assert.deepEqual([play.frames[i-1].ball,frame.ball],owner);
    time.forEach((seconds,offset) => near(timeline.times[i-1+offset],seconds,.001,'Recorded release segment'));
    if (i === 7) {
      assert.equal(play.frames[8].ball,'o5');
      const shot = play.frames[9].actions.find(item => item.kind === 'shot');
      const point = meters(current.resolveCourtAction(shot,play).points.at(-1),play.court);
      near(point[0],26.425,1e-6,'Long pass finish at the right basket');
    }
    passes.push({id:frame.id,from,to,time,owner});
  }

  const captures = [];
  for (const key of ['D','P']) {
    const context = await browser.newContext({ viewport:viewports[key], hasTouch:key === 'P', isMobile:key === 'P' });
    try {
      const page = await context.newPage();
      for (const [id,indices] of [
        ['roll',[0,1,2]], ['wnba-decoy-stagger-back-screen',[3,6,7]], ['nba-lakers-scram-switch',[7,9]],
        ['fiba-france-hedge-recover-block',[10,11]],
      ]) {
        await open(page,currentUrl,id);
        for (const index of indices) {
          await jump(page,index);
          const shape = board(page);
          await shape.scrollIntoViewIfNeeded();
          const frame = await page.evaluate(({id,index}) => PL.getPlay(id).frames[index],{id,index});
          const ball = await page.locator('[data-ui="ball-state"]').innerText();
          const filename = `CB-T11.4-${key}-${frame.id}.png`;
          await screenshot(page,filename);
          captures.push({viewport:key,id,frame:frame.id,label:frame.title,ball,filename,actions:frame.actions.map(a => [a.kind,a.player,a.target])});
        }
      }
    } finally { await context.close(); }
  }
  await resultFile('CB-T11.json',{
    points:['CB-T11.1','CB-T11.2','CB-T11.3'], manualEvidenceFor:'CB-T11.4',
    result:'PASS',oldAcceptance,newAcceptance,totals:{totalFrames,totalSegments,totalSamples},rows,branches,
    legacyMotionAtHalf:oldL,passes,areaSamples,shots,captures,
  });
}

async function waitWorker(page,url) {
  const sw = await (await fetch(url+'/sw.js')).text();
  const revision = sw.match(/cachePrefix \+ '([\da-f]+)'/)?.[1];
  assert.ok(revision);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const registration = await navigator.serviceWorker.getRegistration();
    try { await registration.update(); } catch {}
  });
  await page.waitForFunction(async id => navigator.serviceWorker.controller &&
    (await caches.keys()).filter(name => name.startsWith('playlines-shell-')).length === 1 &&
    (await caches.keys()).some(name => name.endsWith(id)),revision);
  return revision;
}

const editor = (page,name) => page.locator(`[data-ed="${name}"]`);
const records = page => page.evaluate(() => JSON.parse(localStorage.getItem('playlines-v1')));
const originMeasure = async (page,court,direction) => {
  const svg = board(page);
  const measured = assertCourt(await courtMeasure(svg),court);
  const pending = page.waitForEvent('download');
  await control(page,'export-current').click();
  const item = await pending;
  const raster = await measurePng(page,await readFile(await item.path()),measured,court,direction);
  return { court,direction,measured,raster };
};

async function checkUpgrade(browser, old, current, rollback) {
  const host = await switchableOrigin(old.url);
  const context = await browser.newContext({ viewport:viewports.D, acceptDownloads:true });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    await page.goto(host.url);
    await page.locator('[data-copy-example]').click();
    const id = await page.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('id'));
    await control(page,'scenario','under').click();
    await page.locator('[data-ui="step-select"]').selectOption('0.1');
    await control(page,'speed','1.5').click();
    await control(page,'filter','offense').click();
    await page.locator('[data-ui="range"]').fill('2.4');
    const oldDrawing = await courtMeasure(board(page),true);
    await screenshot(page,'CB-T19.3-before-half.png');
    assert.throws(() => assertCourt(oldDrawing,'half'), /Painted playing area ratio/);
    await control(page,'edit').click();
    await page.locator('[data-field="note"]').fill('F3 独立旧草稿，检查刷新与离线恢复');
    await page.waitForFunction(id => JSON.parse(localStorage.getItem('playlines-v1')).find(row => row.id === id)?.draft, id);
    const initial = (await records(page)).find(row => row.id === id);
    assert.ok(initial.formal && initial.draft);
    assert.equal(initial.formal.scenarios.length,2);
    const settingsBefore = await page.evaluate(id => JSON.parse(localStorage.getItem('playlines.player.'+id)),id);
    // Save a case from the actual old application before switching its origin.
    const caseId = 'fiba-france-hedge-recover-block';
    await open(page,host.url,caseId);
    await control(page,'copy').click();
    await page.waitForURL(/#editor\?id=play-/);
    const snapshotId = await page.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('id'));
    await editor(page,'save').click();
    await page.locator('input[name="title"]').fill('F3 旧版法国封盖副本');
    await page.getByRole('button',{name:'保存战术',exact:true}).click();
    await page.waitForURL(/#personal$/);
    const snapshot = (await records(page)).find(row => row.id === snapshotId);
    assert.equal(snapshot.formal.caseRef.id,caseId);
    await open(page,host.url,'wnba-inbound-lane-jump');
    const oldFull = await courtMeasure(board(page),true);
    await screenshot(page,'CB-T19.3-before-full.png');
    assert.throws(() => assertCourt(oldFull,'full'), /Painted playing area ratio/);
    const oldRevision = await waitWorker(page,host.url);

    host.switchTo(current.url);
    await open(page,host.url,id);
    await page.reload();
    const nextRevision = await waitWorker(page,host.url);
    assert.notEqual(nextRevision,oldRevision);
    const newHalf = assertCourt(await courtMeasure(board(page)),'half');
    await screenshot(page,'CB-T19.3-after-half.png');
    const settingsAfter = await page.evaluate(id => JSON.parse(localStorage.getItem('playlines.player.'+id)),id);
    assert.deepEqual(settingsAfter,settingsBefore);
    assert.deepEqual((await records(page)).find(row => row.id === id),initial);
    await control(page,'tab','images').click();
    const exportButton = control(page,'export-one').first();
    await exportButton.waitFor();
    const pending = page.waitForEvent('download');
    await exportButton.click();
    await pending;
    await page.reload();
    assert.deepEqual((await records(page)).find(row => row.id === id),initial);
    await open(page,host.url,'wnba-inbound-lane-jump');
    const newFull = assertCourt(await courtMeasure(board(page)),'full');
    await screenshot(page,'CB-T19.3-after-full.png');
    const settings = await page.evaluate(async () => {
      const cacheName = (await caches.keys()).find(name => name.startsWith('playlines-shell-'));
      const cache = await caches.open(cacheName);
      const requests = await cache.keys();
      const all = await Promise.all(requests.map(async request => {
        const online = await fetch(request.url);
        const cached = await cache.match(request);
        return [new URL(request.url).pathname, (await online.text()) === (await cached.text())];
      }));
      return {cacheName,all};
    });
    assert.ok(settings.all.every(([,matches]) => matches));
    assert.ok(settings.all.length >= 15);
    await context.setOffline(true);
    await open(page,host.url,id);
    await page.reload();
    assertCourt(await courtMeasure(board(page)),'half');
    assert.deepEqual((await records(page)).find(row => row.id === id),initial);
    await control(page,'edit').click();
    await page.locator('[data-field="note"]').fill('新版离线重开后继续编辑');
    await page.reload();
    assert.match(await page.locator('[data-field="note"]').inputValue(), /新版离线/);
    await editor(page,'save').click();
    await page.getByRole('button',{name:'保存战术',exact:true}).click();
    await page.waitForURL(/#personal$/);
    await open(page,host.url,id);
    await page.reload();
    assert.match(JSON.stringify((await records(page)).find(row => row.id === id).formal), /新版离线/);
    await context.setOffline(false);
    const distribution = await page.evaluate(() => ({
      current:PL.competition.counts, historical:(PL.historicalCompetition ?? PL.competition).counts
    }));
    assert.deepEqual([distribution.current.plays,distribution.current.frames],[15,170]);
    assert.deepEqual([distribution.historical.plays,distribution.historical.frames],[23,259]);
    await open(page,host.url,'fiba-spain-italy-blitz-rotate');
    assert.match(await page.locator('main').innerText(),/找不到这套战术/);
    for (const path of ['content/competition/playlines-competition-cases.json','test-results/competition-acceptance/match.js']) {
      assert.equal((await fetch(host.url+'/'+path)).status,404);
    }
    host.switchTo(rollback.url);
    await page.reload();
    const rollbackRevision = await waitWorker(page,host.url);
    assert.notEqual(rollbackRevision,nextRevision);
    assert.equal(await page.evaluate(() => PL.competition.counts.plays),0);
    await open(page,host.url,'roll');
    assertCourt(await courtMeasure(board(page)),'half');
    await open(page,host.url,snapshotId);
    await jump(page,11);
    assertCourt(await courtMeasure(board(page)),'half');
    assert.equal(await board(page).locator('[data-event-marker="block"]').count(),1);
    assert.equal(await page.locator('[data-ui="ball-state"]').innerText(),'无持球');
    assert.deepEqual((await records(page)).find(row => row.id === snapshotId),snapshot);
    await resultFile('CB-T13.1.json',{result:'PASS', historicalPlay:id, scenarioCount:2, settingsBefore, settingsAfter,
      noteBefore:initial.draft.frames[0].note, sourceCase:snapshot.formal.caseRef.id, formalAndDraftDeepEqual:true });
    await resultFile('CB-T19.3.json',{result:'PASS',oldDrawing,oldFull,newHalf,newFull,expected:{half:14/15,full:28/15},
      negativeStretch:'verified below with independent CTM test'});
    return { oldRevision,nextRevision,rollbackRevision,settings,distribution, historicalCopy:snapshotId, offlineSaved:true };
  } finally {
    await context.close();
    await host.close();
  }
}

const selected = new Set(process.argv.slice(2));
const run = name => !selected.size || selected.has(name);
const browser = await launchBrowser();
const closers = [() => browser.close()];
try {
  const baseline = await legacyCheckout();
  closers.push(baseline.close);
  const original = await localApp({ cwd:baseline.directory });
  closers.push(original.close);
  const current = await localApp();
  closers.push(current.close);
  if (run('CB-T11')) {
    await continuity(baseline.directory,browser,current.url);
    console.log('PASS CB-T11.1–.3, CB-T11.4 screenshots for manual review');
  }
  if (run('CB-T18')) {
    const build = mode(project,'scripts/build-worker.mjs','release');
    const { default: worker } = await import('../dist/server/index.js');
    const workerHost = await httpHost(async (request,response) => {
      const result = await worker.fetch(new Request('http://localhost'+request.url,{method:request.method}),{});
      response.writeHead(result.status,Object.fromEntries(result.headers));
      response.end(Buffer.from(await result.arrayBuffer()));
    });
    closers.push(workerHost.close);
    const results = [];
    const context = await browser.newContext({ viewport:viewports.D, acceptDownloads:true });
    try {
      for (const [name,host] of [['Node',current],['Worker',workerHost]]) {
        const page = await context.newPage();
        for (const [id,court] of [['roll','half'],['wnba-inbound-lane-jump','full']]) {
          const net = await open(page,host.url,id);
          assert.equal(net?.status() ?? 200,200);
          results.push({name,...await originMeasure(page,court,'right')});
        }
        await page.close();
      }
    } finally { await context.close(); }
    const rollback = await localApp({mode:'rollback'});
    closers.push(rollback.close);
    const upgrade = await checkUpgrade(browser,original,current,rollback);
    const acceptance = await localApp({mode:'acceptance'});
    closers.push(acceptance.close);
    const page = await browser.newPage();
    await open(page,acceptance.url,'fiba-spain-italy-blitz-rotate');
    const fullInventory = await page.evaluate(() => PL.competition.counts);
    assert.deepEqual([fullInventory.plays,fullInventory.frames],[24,271]);
    await board(page).evaluate(el => {
      el.setAttribute('preserveAspectRatio','none');
      el.style.height = '150px';
      el.style.width = '600px';
    });
    const stretched = await courtMeasure(board(page));
    assert.throws(() => assertCourt(stretched,'half'), /Painted playing area ratio|Screen axis scale/);
    assert.ok(Math.abs(stretched.axes[0] / stretched.axes[1] - 1) > .01);
    const negative = { ...stretched,screen:[14,15] };
    assert.throws(() => assertCourt(negative,'half'), /Screen axis scale/);
    await screenshot(page,'CB-T19.3-stretched-negative.png');
    await page.close();
    await resultFile('CB-T18.json',{points:['CB-T18.1','CB-T18.2','CB-T18.3'],result:'PASS',build,results,upgrade,fullInventory,stretched});
    console.log('PASS CB-T13.1 CB-T18 CB-T19.3');
  }
} finally { for (const close of closers.reverse()) await close(); }
