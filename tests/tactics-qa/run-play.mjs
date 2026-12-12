import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { crc32 } from 'node:zlib';
import { launchBrowser } from '../playwright.mjs';
import { measurePng } from '../court-checks.mjs';

assert.ok(process.env.PLAYLINES_QA_OUT, 'Set PLAYLINES_QA_OUT to the new evidence directory.');
const runDir = resolve(process.env.PLAYLINES_QA_OUT);
const archive = resolve('test-results/tactics-qa/2026-12-11-0e53220');
assert.ok(runDir !== archive && !runDir.startsWith(archive + sep), 'Original playback evidence is read-only.');
const fixtureDir = resolve(process.env.PLAYLINES_QA_FIXTURES ?? join(runDir,'new'));
const preflight = fixtureDir !== join(runDir,'new');
const baseUrl = new URL(process.env.PLAYLINES_URL ?? 'http://127.0.0.1:4391/');
if (!baseUrl.pathname.endsWith('/')) baseUrl.pathname += '/';
const base=baseUrl.href;
const suitePath = 'docs/Playlines 战术播放与演示测试用例 v1.1.json';
const suiteBytes = await readFile(new URL(`../../${suitePath}`,import.meta.url));
const { schemaVersion, cases } = JSON.parse(suiteBytes);
const metadata = { version:schemaVersion, sha256:createHash('sha256').update(suiteBytes).digest('hex'), spec:suitePath };
const newCases = JSON.parse(await readFile(new URL('../../docs/Playlines 新建个人战术测试用例 v1.0.json',import.meta.url))).cases;
const workerResponse = await fetch(new URL('sw.js',baseUrl), { signal:AbortSignal.timeout(10000) });
assert.equal(workerResponse.status,200, 'candidate Service Worker available');
const build = (await workerResponse.text()).match(/cachePrefix \+ '([a-f0-9]+)'/i)?.[1];
assert.ok(build,'candidate Service Worker declares a build identifier');
const fixtures = {
  ROLL: 'roll', WNBA: 'wnba-inbound-lane-jump', FR: 'fiba-france-hedge-recover-block',
};
const environments = {D: [1440, 900], P: [390, 844], L: [844, 390]};
const roster = ['d1','d2','d3','d4','d5','o1','o2','o3','o4','o5'];
const ui = (page, name) => page.locator(`[data-ui="${name}"]`);
const cmd = (page, name, value) => page.locator(`[data-command="${name}"]${value == null ? '' : `[data-value="${value}"]`}`);
const board = (page) => ui(page,'board').locator('svg');
const near = (x, y, tolerance = .002) => assert.ok(Number.isFinite(x) && Math.abs(x-y) <= tolerance, `实测 ${x}，期望 ${y} ±${tolerance}`);
const time = async (page) => Number(await ui(page,'range').inputValue());
const seek = async (page, t) => {
  await ui(page,'range').fill(String(Number(t.toFixed(3))));
  near(await time(page),t,.000499);
};
const project = ([x,y], court) => [(9*x-38)*(court==='full'?28:14)/824,(5.6*y-31)*15/498];
function pointAlongOldPath(points,fraction) {
  const lengths=points.slice(1).map(([x,y],i)=>Math.hypot(9*(x-points[i][0]),5.6*(y-points[i][1])));
  let distance=lengths.reduce((sum,n)=>sum+n,0)*fraction;
  for (const [i,length] of lengths.entries()) {
    if (length>0 && distance<=length) return points[i].map((v,axis)=>v+(points[i+1][axis]-v)*distance/length);
    distance-=length;
  }
  return points.at(-1);
}
function pointNear(actual, expected, tolerance) {
  assert.equal(actual?.length, 2);
  for (let i=0;i<2;i++) near(actual[i],expected[i],tolerance);
}
const has = (state,kind,player) => state.routes.some(route=>route.kind===kind && (!player || route.player===player));
const routeAt = (state,kind,player) => state.routes.find(route=>route.kind===kind&&route.player===player);
const bounds = async (page) => page.evaluate(() => ({
  css: [innerWidth,innerHeight], visualViewport: [visualViewport.width,visualViewport.height,visualViewport.offsetLeft,visualViewport.offsetTop],
  dpr: devicePixelRatio, ua: navigator.userAgent, secureContext: isSecureContext,
  maxTouchPoints: navigator.maxTouchPoints, orientation: screen.orientation.type, visibility: document.visibilityState,
}));
const pickState = ({t,frame,holder,players,routes,ball,comment,notes,clock})=>({t,frame,holder,players,routes,ball,comment,notes,clock});
const pickMotion = ({t,frame,holder,players,ball,timeline,clock})=>({t,frame,holder,players,ball,timeline,clock});
const ballText = (holder, flying) => flying ? '球在飞行' : holder ? `${holder[0]==='o'?'进攻':'防守'} ${holder[1]} 号持球` : '无持球';
const blocked = (why) => Object.assign(new Error(why),{qaBlocked:true});
const getRecord = async (key) => {
  const filename = join(fixtureDir,`${key}-formal.json`);
  if (!existsSync(filename)) return null;
  const parsed = JSON.parse(await readFile(filename));
  const row = parsed.formal ? parsed : parsed.record?.formal ? parsed.record : null;
  return row?.formal?.id ? row : null;
};

async function snapshot(page) {
  return page.evaluate(() => {
    const el = name=>document.querySelector(`[data-ui="${name}"]`);
    const txt = name=>el(name)?.textContent.trim() ?? null;
    const command = name=>document.querySelector(`[data-command="${name}"]`);
    const selected = name=>document.querySelector(`[data-command="${name}"][aria-pressed="true"]`)?.dataset.value ?? null;
    const svg = el('board').querySelector('svg');
    const read = (node, attr) => node.getAttribute(attr)?.split(',').map(Number) ?? null;
    const range = el('range'), t = Number(range.value);
    const id = new URLSearchParams(location.hash.split('?')[1]).get('id');
    const play = PL.getPlay(id);
    const branch = play.scenarios?.find(s=>s.id===selected('scenario'));
    const timeline = PL.makeTimeline(play,branch?.frames);
    const sample = timeline.at(t);
    const marker = svg.querySelector('[data-court-ball]');
    const svgBox = svg.getBoundingClientRect();
    const caption = el('notes');
    const section = el('comment-title').getBoundingClientRect();
    const field = svg.querySelector('[data-court-field]').getBBox();
    const ct = svg.getScreenCTM();
    const at = (p)=>new DOMPoint(...p).matrixTransform(ct);
    const hasVisibleBox = node => !node.closest('[visibility="hidden"]') && node.getBBox().width > 0;
    const topLeft = at([field.x,field.y]), bottomRight = at([field.x+field.width,field.y+field.height]);
    const activeFrame = document.querySelector('.pl-frame-list [aria-current="step"]');
    return {
      t, rangeValue:range.value, max: Number(range.max), rangeStep:Number(range.step), title:document.querySelector('.pl-head h1').textContent,
      frame: [txt('frame-number'),txt('frame-title'),txt('frame-status'),activeFrame?.dataset.index ?? null],
      activeFrameTitle:activeFrame?.querySelector('.pl-frame-name')?.textContent ?? null,
      activeFrameTime:activeFrame?.querySelector('.pl-frame-t')?.textContent ?? null,
      play: command('play').dataset.label, backDisabled: command('back-step').disabled, nextDisabled: command('next-step').disabled,
      court:svg.dataset.courtType, direction: play.direction, id, scenario:selected('scenario'), mode:selected('mode'),
      speed:Number(selected('speed')), step:Number(el('step-select').value), filter:selected('filter') ?? play.side,
      showBall:command('ball').getAttribute('aria-pressed')==='true',
      holder:svg.querySelector('[data-court-holder]')?.dataset.player ?? null, holders:svg.querySelectorAll('[data-court-holder]').length,
      holderOutlines:svg.querySelector('[data-court-holder]')?.querySelectorAll('circle,rect').length ?? 0,
      ball: marker ? [Number(marker.getAttribute('cx')),Number(marker.getAttribute('cy'))] : null, phase:svg.getAttribute('data-event-phase'),
      ballText:txt('ball-state'), players:[...svg.querySelectorAll('[data-player]')].map(n=>({id:n.dataset.player,anchor:read(n,'data-anchor'),number:n.querySelector('text')?.textContent})).sort((a,b)=>a.id.localeCompare(b.id)),
      comment: [txt('comment-title'),txt('comment-action'),txt('comment-note'),txt('comment-trigger'),txt('comment-teaching')],
      notes: caption.hidden ? null : txt('notes'), noteLeader:svg.querySelectorAll('[data-note-leader]').length,
      clock:el('clock').hidden ? null : txt('clock'), progress: txt('progress'), present:!!document.querySelector('.pl-present'),
      field: [field.width,field.height], axes:[Math.hypot(ct.a,ct.b),Math.hypot(ct.c,ct.d)],
      fieldScreen: [[topLeft.x,topLeft.y],[bottomRight.x,bottomRight.y]],
      boardBox: svgBox.toJSON(), noteBox: caption.hidden ? null : caption.getBoundingClientRect().toJSON(),
      commentBox: section.toJSON(), visible: document.visibilityState, wallClock: performance.now(),
      routes:[...svg.querySelectorAll('[data-action-kind]')].map(n=>({
        kind:n.dataset.actionKind, player:n.dataset.actionPlayer, team:n.dataset.actionTeam,
        start: read(n,'data-action-start'), end: read(n,'data-action-end'), control: read(n,'data-action-control'),
        drawn:hasVisibleBox(n), path:[...n.querySelectorAll('path,polyline,line')].map(p=>p.getAttribute('d') || p.getAttribute('points') || [p.getAttribute('x1'),p.getAttribute('y1'),p.getAttribute('x2'),p.getAttribute('y2')]),
      })),
      eventMarkers:[...svg.querySelectorAll('[data-event-marker]')].map(n=>({kind:n.dataset.eventMarker,at:read(n,'data-contact'),drawn:hasVisibleBox(n)})),
      screenWalls:[...svg.querySelectorAll('[data-screen-wall], [data-screen-display]')].map(n=>n.outerHTML),
      timeline: {
        t, frameId:sample.frame.id ?? null, index:sample.index, atNode:sample.atNode, times:timeline.times,
        holder:sample.frame.ball ?? null, flying:sample.frame.flying ?? null, phase:sample.frame.eventPhase ?? null,
        actions:sample.frame.actions, event:sample.frame.ballEvent ?? null,
        points:sample.frame.players.map(({id,x,y})=>[id,x,y]).sort((a,b)=>a[0].localeCompare(b[0])),
      },
    };
  });
}
const getPState = (state) => ({t:state.t, mode:state.mode, speed:state.speed, step:state.step, filter:state.filter, clock:state.clock, play:state.play, present:state.present});
function assertBall(state, holder, flying) {
  assert.equal(state.holder, holder);
  assert.equal(state.holders, Number(Boolean(holder)));
  assert.equal(state.timeline.holder, holder);
  assert.equal(Boolean(state.timeline.flying), flying);
  assert.equal(Boolean(state.ball), flying && state.showBall);
  assert.equal(state.ballText, ballText(holder, flying));
  if (holder) assert.ok(state.holderOutlines >= 3, '持球人有实绘的双轮廓');
}
function assertRoster(state) {
  assert.deepEqual(state.players.map(x=>x.id),roster);
  assert.ok(state.players.every(x=>x.number===x.id.slice(1)));
  for (const itm of state.players) {
    const coords=state.timeline.points.find(x=>x[0]===itm.id)?.slice(1);
    pointNear(itm.anchor,project(coords,state.court),Math.max(.05,...state.axes.map(x=>1/x)));
  }
}
function assertSameScene(a,b,{timeTolerance=.000499,anchorTolerance=1e-8}={}) {
  near(a.t,b.t,timeTolerance);
  for (const name of ['frame','holder','routes','comment','notes','clock']) assert.deepEqual(a[name],b[name],`同一时刻的 ${name}`);
  if (a.ball && b.ball) pointNear(a.ball,b.ball,anchorTolerance);
  else assert.equal(a.ball,b.ball);
  assert.equal(a.players.length,10);
  assert.equal(b.players.length,10);
  for (let index=0;index<10;index++){
    assert.equal(a.players[index].id,b.players[index].id);
    pointNear(a.players[index].anchor,b.players[index].anchor,anchorTolerance);
  }
}

async function dragRangeToEnd(page, touch) {
  const slider=ui(page,'range');
  await slider.scrollIntoViewIfNeeded();
  const {x,y,width,height}=await slider.boundingBox();
  const viewport=page.viewportSize();
  const [start,end,center]=[Math.round(x+width*.62),Math.floor(Math.min(x+width+5,viewport.width-1)),Math.round(y+height/2)];
  await slider.evaluate((input)=>{
    window.qaSliderEvents=[];
    for (const type of ['pointerdown','pointermove','pointerup','input']) {
      input.addEventListener(type,event=>window.qaSliderEvents.push({type,trusted:event.isTrusted,t:input.value}));
    }
  });
  if (touch) {
    const cdp=await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y:center}]});
      for (let step=1;step<=8;step++) {
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:Math.round(start+(end-start)*step/8),y:center}]});
      }
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } finally {
      await cdp.detach();
    }
  } else {
    await page.mouse.move(start,center);
    await page.mouse.down();
    await page.mouse.move(end,center,{steps:8});
    await page.mouse.up();
  }
  const events=await page.evaluate(()=>window.qaSliderEvents);
  assert.ok(events.some(event=>event.type==='pointerdown'&&event.trusted));
  assert.ok(events.some(event=>event.type==='pointermove'&&event.trusted));
  assert.ok(events.some(event=>event.type==='input'&&event.trusted&&event.t==='5'));
  return {pointer:touch?'touch':'mouse',events};
}

const caseHandlers = {};

function caseHelper(page, environmentId, dir, caseInfo, output, rows, missing) {
  const touch = environmentId !== 'D';
  const evidenceDir = `play/${caseInfo.id}/${environmentId}`;
  const press = async (button) => touch ? button.tap() : button.click();
  const hit = (name,value)=>press(cmd(page,name,value));
  const step = (value)=>ui(page,'step-select').selectOption(String(value));
  const jump = (index, prefix = '.pl-frame-list')=>press(page.locator(`${prefix} [data-command="jump"][data-index="${index}"]`));
  const tab = value=>hit('tab',value);
  const shot = async (name, fullPage = false) => {
    const relative = `${evidenceDir}/${name}.png`;
    await page.screenshot({path:join(runDir,relative),fullPage,animations:'disabled'});
    return relative;
  };
  const navigate = async (sample, {search=false}={}) => {
    const id = fixtures[sample] ?? rows[sample]?.id;
    if (!id) throw blocked(`缺少 NEW-${sample.slice(1)} 由当前候选界面正式保存的记录。`);
    const teaching=Object.hasOwn(fixtures,sample);
    const home=page.locator('[data-nav-home]:visible').first();
    const library=page.locator('nav a[data-route="teaching"]:visible').first();
    if (!teaching || !await library.count()) await press(home);
    if (teaching) await press(library);
    if (['WNBA','FR'].includes(sample)) await press(page.locator('[data-tab="defense"]'));
    if (search) await page.locator('input[data-field="q"]').fill(rows[sample].formal.title);
    const link = page.locator(`a.card-open[href="#player?id=${id}"]`);
    const entry = await link.getAttribute('aria-label');
    await press(link);
    await board(page).waitFor();
    output.entries.push({sample,id,entry,location:page.url()});
    const data = await page.evaluate(id=>{
      const saved=PL.getPlay(id);
      const ls=localStorage.getItem('playlines-v1');
      return {id,title:saved.title,court:saved.court,direction:saved.direction,side:saved.side,
        capture:!!JSON.parse(ls||'[]').find(r=>r.id===id)?.formal,
        frames:saved.frames?.map(f=>({id:f.id,title:f.title})),
        scenarios:saved.scenarios?.map(s=>({id:s.id,name:s.name,frames:s.frames.map(f=>({id:f.id,title:f.title}))})),
        caseRef:saved.caseRef?.id ?? null};
    },id);
    output.samples[sample]=data;
    return data;
  };
  const result = async (id, perform) => {
    const evidence = [];
    const actual = {};
    let status = 'PASS', error = null;
    try {
      await perform(actual,evidence);
    } catch (err) {
      error = err;
      status = err.qaBlocked ? 'BLOCKED' : 'FAIL';
      actual.reason = err.message;
      actual.assertionStack = err.stack?.split('\n').slice(0,7);
      try { evidence.push(await shot(`${id}-${status.toLowerCase()}`)); }
      catch (screenError) { actual.screenshotError = screenError.message; }
    }
    output.checks[id] = {status,actual,evidence,error:error?.message};
    console.log(`${caseInfo.id} ${environmentId} ${id} ${status}${error ? ' ' + error.message.split('\n')[0] : ''}`);
  };
  const snap = ()=>snapshot(page);
  const seekAt = async t=>{await seek(page,t);return snap();};
  const ball = async enabled=>{
    const b = cmd(page,'ball');
    if ((await b.getAttribute('aria-pressed')==='true')!==enabled) await press(b);
  };
  const notes = async enabled=>{
    const b = cmd(page,'notes');
    if ((await b.getAttribute('aria-pressed')==='true')!==enabled) await press(b);
  };
  return {page,press,hit,step,jump,tab,shot,navigate,result,snap,seekAt,ball,notes,missing,evidenceDir,dir,output};
}

caseHandlers['PLAY-01'] = async h => {
  const {page, navigate, result, snap, shot, hit, step, seekAt}=h;
  let opening;
  async function open() {
    if (!opening) {
      await navigate('N03');
      opening=await snap();
    }
    return opening;
  }
  await result('V01',async (a,e)=>{
    a.opening=await open();
    e.push(await shot('V01-opening',true));
    near(opening.t,0);near(opening.max,3.2);
    assert.equal(opening.play,'播放');assert.equal(opening.court,'full');assert.equal(opening.direction,'left');
    assert.equal(opening.frame[0],'第 1 帧');assert.equal(opening.backDisabled,true);assert.equal(opening.nextDisabled,false);
    assertRoster(opening);assertBall(opening,null,false);
  });
  await result('V02',async (a)=>{
    await open();
    await seekAt(0);
    a.start=await snap();
    await hit('play');
    await page.waitForFunction(()=>+document.querySelector('[data-ui="range"]').value>.2);
    await hit('play');
    a.paused=await snap();
    await page.waitForTimeout(250);
    a.held=await snap();
    await hit('play');
    await page.waitForFunction(t=>+document.querySelector('[data-ui="range"]').value>t+.12,a.paused.t);
    await hit('play');
    a.resumed=await snap();
    assert.ok(a.paused.t>.2 && a.paused.t>a.start.t);
    assert.ok(a.held.wallClock-a.paused.wallClock>=200);
    assert.equal(a.held.visible,'visible');assert.equal(a.paused.visible,'visible');
    assert.equal(a.held.play,'继续');
    assertSameScene(a.paused,a.held);
    assert.ok(a.resumed.t>a.paused.t);
  });
  await result('V03',async (a,e)=>{
    await open();
    await hit('mode','time');await step(1);
    a.before=await seekAt(3);
    await hit('next-step');a.ended=await snap();
    e.push(await shot('V03-end',true));
    near(a.ended.t,3.2);
    assert.equal(a.ended.frame[0],'第 4 帧');assertBall(a.ended,null,false);
    assert.equal(a.ended.nextDisabled,true);assert.equal(a.ended.play,'重播');
    pointNear(routeAt(a.ended,'shot','d2')?.end,[1.575,7.5],.05);
  });
  await result('V04',async (a)=>{
    await open();
    await seekAt(3.2);
    await page.evaluate(()=>{
      const range=document.querySelector('[data-ui="range"]');
      window.qaReplay=[];
      document.addEventListener('click',()=>{
        const svg=document.querySelector('[data-ui="board"] svg');
        window.qaReplay.push({t:Number(range.value),frame:document.querySelector('[data-ui="frame-number"]').textContent,
          players:[...svg.querySelectorAll('[data-player]')].map(n=>[n.dataset.player,n.dataset.anchor.split(',').map(Number)]).sort((a,b)=>a[0].localeCompare(b[0]))});
      },{once:true});
    });
    await hit('play');
    await page.waitForFunction(()=>+document.querySelector('[data-ui="range"]').value>.08);
    a.firstClick = await page.evaluate(()=>window.qaReplay);
    a.advancing=await snap();a.initial=opening;
    await hit('play');
    assert.equal(a.firstClick.length,1);
    near(a.firstClick[0].t,0);assert.equal(a.firstClick[0].frame,opening.frame[0]);
    assert.deepEqual(a.firstClick[0].players,opening.players.map(({id,anchor})=>[id,anchor]));
    assert.ok(a.advancing.t>.08&&a.advancing.t<1.5);
  });
};

caseHandlers['PLAY-02'] = async h => {
  const {page,navigate,result,snap,shot,hit,step,seekAt,jump}=h;
  await navigate('ROLL');
  await result('V01',async a=>{
    a.steps=[];
    await hit('mode','time');
    for(const size of [.1,.2,.3,.5,.8,1]) {
      const before=await seekAt(2.4);
      await step(size);const selected=await snap();
      await hit('next-step');const next=await snap();
      await hit('back-step');const previous=await snap();
      a.steps.push({size,before:before.t,selected:selected.t,next:next.t,previous:previous.t});
    }
    for(const x of a.steps){
      near(x.before,2.4);near(x.selected,2.4);near(x.next,2.4+x.size);near(x.previous,2.4);
    }
  });
  await result('V02',async a=>{
    await seekAt(2.4);await hit('mode','frames');
    await hit('next-step'); a.next=await snap(); await jump(2);a.directNext=await snap();
    await seekAt(2.4);await hit('back-step');a.previous=await snap();await jump(1);a.directPrevious=await snap();
    near(a.next.t,2.8);near(a.previous.t,1.2);
    assertRoster(a.next);assertRoster(a.previous);
    assertSameScene(a.next,a.directNext);assertSameScene(a.previous,a.directPrevious);
  });
  await result('V03',async (a,e)=>{
    await hit('mode','time');await step(.1);await seekAt(3.2);
    a.samples=[];
    for(let i=0;i<3;i++){await hit('next-step');a.samples.push(await snap());}
    await hit('back-step');a.back=await snap();e.push(await shot('V03-step-3.4',true));
    a.seek=await seekAt(3.4);e.push(await shot('V03-slider-3.4',true));
    assertRoster(a.seek);
    a.x=a.samples.map(s=>s.players.find(p=>p.id==='o4').anchor[0]);
    a.samples.forEach((s,i)=>near(s.t,3.3+i*.1));
    assert.ok(a.x[0]<a.x[1]&&a.x[1]<a.x[2],`o4 X 采样 ${a.x.join(', ')}`);
    assertSameScene(a.samples[1],a.back);assertSameScene(a.back,a.seek);
  });
  await result('V04',async a=>{
    await seekAt(3.1);await hit('play');
    await page.waitForFunction(()=>+document.querySelector('[data-ui="range"]').value>3.32);
    await hit('play');a.paused=await snap();
    a.seek=await seekAt(a.paused.t);
    assert.ok(a.paused.t>3.32);
    assertRoster(a.paused);assertSameScene(a.paused,a.seek,{anchorTolerance:.05});
  });
  await result('V05',async a=>{
    a.speedTests=[];
    for(const speed of [.5,1.5]){
      await hit('speed',speed);await hit('mode','time');await step(.2);await seekAt(2.4);await hit('play');
      const interval=await page.evaluate(async()=>{
        const range=document.querySelector('[data-ui="range"]');
        const pick=()=>({ms:performance.now(),t:+range.value,visibility:document.visibilityState});
        const first=pick();
        return new Promise(resolve=>setTimeout(()=>resolve([first,pick()]),650));
      });
      await hit('play');
      const from=await seekAt(2.4);await hit('next-step');const to=await snap();
      const rate=(interval[1].t-interval[0].t)*1000/(interval[1].ms-interval[0].ms);
      a.speedTests.push({speed,interval,rate,step:to.step,from:from.t,to:to.t});
    }
    for(const x of a.speedTests){
      assert.ok(x.interval.every(s=>s.visibility==='visible'&&s.t>0&&s.t<5.4));
      near(x.rate,x.speed,.15);
      near(x.from,2.4);near(x.to,2.6);near(x.step,.2);
    }
  });
};

caseHandlers['PLAY-03'] = async h=>{
  const {navigate,result,shot,seekAt,ball,snap}=h;
  let loaded=false, shown=[];
  async function open(){
    if(!loaded){await navigate('N02');loaded=true;}
  }
  async function samples(){
    if(shown.length===3)return shown;
    await open();await ball(true);shown=[];
    for(const t of [1.1,1.5,2])shown.push(await seekAt(t));
    return shown;
  }
  await result('V01',async(a,e)=>{
    await open();await ball(true);a.frame=await seekAt(2);
    e.push(await shot('V01-F03-pass',true));
    const path=routeAt(a.frame,'pass','o3');
    a.projected={from:project([63,2],'half'),to:project([86,9],'half')};
    const fine=Math.max(.05,...a.frame.axes.map(x=>1/x));
    pointNear(path?.start,a.projected.from,fine);pointNear(path?.end,a.projected.to,fine);
    assert.ok(path.start[1]<0 && path.end[1]>0 && path.drawn && path.path.length);
    const data=a.frame.timeline.actions.find(x=>x.kind==='pass'&&x.player==='o3');
    assert.equal(data?.target,'o2');
    assertRoster(a.frame);
  });
  await result('V02',async(a,e)=>{
    a.samples=await samples();
    await seekAt(1.5);e.push(await shot('V02-flight',true));
    const checks=[['o3',false],[null,true],['o2',false]];
    checks.forEach(([holder,flying],i)=>assertBall(a.samples[i],holder,flying));
  });
  await result('V03',async a=>{
    a.samples=await samples();
    a.expectedBall=project([71.625,4.625],'half');
    pointNear(a.samples[1].ball,a.expectedBall,Math.max(.05,...a.samples[1].axes.map(x=>1/x)));
    for(const [i,t] of [1.1,1.5,2].entries()){near(a.samples[i].t,t);assertRoster(a.samples[i]);}
  });
  await result('V04',async(a,e)=>{
    a.shown=await samples();await ball(false);
    a.hidden=[];
    for(const t of [1.1,1.5,2])a.hidden.push(await seekAt(t));
    a.entry=await seekAt(3);
    e.push(await shot('V04-F04-entry',true));
    for(const [i,s] of a.hidden.entries()){
      assert.equal(s.ball,null);
      assert.deepEqual(pickMotion(s),{...pickMotion(a.shown[i]),ball:null});
      assert.deepEqual(s.routes,a.shown[i].routes);
    }
    const path=routeAt(a.entry,'run','o3');
    pointNear(path?.end,project([58,18],'half'),Math.max(.05,...a.entry.axes.map(x=>1/x)));
    assert.ok(path.start[1]<0&&path.end[1]>0&&path.drawn);
    assertBall(a.entry,'o2',false);
    assert.equal((await snap()).frame[0],'第 4 帧');
  });
};

caseHandlers['PLAY-04'] = async h=>{
  const {page,navigate,result,shot,seekAt,hit,step,snap}=h;
  let branchIds, filtered;
  async function openN01() {
    if(!branchIds){
      const data=await navigate('N01');
      branchIds=[data.scenarios?.[0]?.id,data.scenarios?.find(x=>x.name==='绕后后干拔')?.id];
    }
    return branchIds;
  }
  await result('V01',async(a,e)=>{
    const [main,alt]=await openN01();
    assert.ok(main&&alt,'主情景和绕后情景存在');
    await hit('scenario',main);
    a.opening=await seekAt(0);await step(.3);
    a.before=await seekAt(2);
    await hit('scenario',alt);a.after=await snap();
    e.push(await shot('V01-alt-opening',true));
    near(a.after.t,0);assert.equal(a.after.play,'播放');assert.equal(a.after.scenario,alt);
    near(a.after.step,.3);assertRoster(a.after);assertBall(a.after,'o1',false);
    assert.deepEqual(a.after.players,a.opening.players);
  });
  await result('V02',async(a,e)=>{
    const [main,alt]=await openN01();
    assert.ok(main&&alt,'主情景和绕后情景存在');
    a.branches=[];
    for(const [branch,id] of [['main',main],['alt',alt]]){
      await hit('scenario',id);
      const samples=[];
      for(const t of [1,2,3]){samples.push(await seekAt(t));e.push(await shot(`V02-${branch}-t${t}`,true));}
      a.branches.push({branch,id,samples});
    }
    for(const {samples} of a.branches){
      const wall=samples[0].timeline.actions.find(x=>x.kind==='screen'&&x.player==='o4');
      assert.equal(wall?.target,'o1');assert.equal(wall?.defender,'d1');
      assert.ok(has(samples[0],'screen','o4'));
    }
    const [,main2,main3]=a.branches[0].samples;
    const [,alt2,alt3]=a.branches[1].samples;
    assert.ok(has(main2,'over','d1'));assertBall(main3,'o4',false);
    assert.ok(has(alt2,'under','d1'));
    assert.ok(has(alt3,'pullup','o1'));assertBall(alt3,null,false);
  });
  async function filters(e) {
    if(filtered)return filtered;
    await navigate('N04');
    const f=[];
    for(const t of [1,3,5]){
      await seekAt(t);
      const states={};
      for(const filter of ['all','offense','defense','all']){
        await hit('filter',filter);
        const key=Object.hasOwn(states,filter)?'restored':filter;
        states[key]=await snap();
        if (filter!=='all' || key==='all') e.push(await shot(`filters-t${t}-${key}`,true));
      }
      f.push({t,states});
    }
    filtered=f;
    return f;
  }
  await result('V03',async(a,e)=>{
    a.tests=await filters(e);
    const [first,third,last]=a.tests.map(x=>x.states);
    assert.ok(has(first.all,'pass','o1')&&has(first.offense,'pass','o1')&&!has(first.defense,'pass','o1'));
    assert.equal(first.all.timeline.actions.find(x=>x.kind==='pass'&&x.player==='o1')?.target,'o2');
    for(const [states,players] of [[third,['d1','d4']],[last,['d5']]]){
      for(const p of players) assert.ok(has(states.all,'defend',p)&&has(states.defense,'defend',p)&&!has(states.offense,'defend',p),p);
    }
  });
  await result('V04',async(a,e)=>{
    a.tests=await filters(e);
    for(const {t,states} of a.tests){
      for(const s of Object.values(states)){
        near(s.t,t);assertRoster(s);assertBall(s,'o2',false);
        assert.deepEqual(pickMotion(s),pickMotion(states.all));
      }
      assert.deepEqual(states.restored.routes,states.all.routes);
    }
  });
};

caseHandlers['PLAY-05'] = async h=>{
  const {page,navigate,result,shot,seekAt,press,hit,step,tab,jump,snap}=h;
  const phaseSamples = cases.find(({id})=>id==='PLAY-05').testData.phaseSamples;
  let configured, setupError, second;
  const targetA={t:3.1,mode:'time',speed:1.5,step:.1,filter:'defense',clock:'进攻钟 20.9 秒',play:'继续',present:false};
  const targetB={t:1.5,mode:'frames',speed:.5,step:.8,filter:'all',clock:null,play:'继续',present:false};
  async function configure(){
    if(configured)return configured;
    if(setupError)throw setupError;
    try{
      await navigate('N04');
      await hit('mode','time');await step(.1);await hit('speed',1.5);await hit('filter','defense');
      await tab('steps');await jump(2,'.pl-step-board');
      const jumped=await snap();
      await hit('next-step');
      const stepped=await snap(); return configured={jumped,stepped};
    }catch(err){setupError=err;throw err;}
  }
  await result('V01',async(a,e)=>{
    Object.assign(a,await configure());
    e.push(await shot('V01-F03-to-F04-3.100',true));
    assert.deepEqual(getPState(a.stepped),targetA);

    await hit('back-step'); a.back=await snap();
    e.push(await shot('V01-F03-node-3.000',true));
    assertSameScene(a.back,a.jumped);
    const beforeFinish=await seekAt(4.9); await hit('next-step');
    a.finishStep=await snap();
    e.push(await shot('V01-F04-node-5.000-step',true));
    assert.equal(beforeFinish.timeline.atNode,false);

    const [f03,between,f04]=[a.jumped,a.stepped,a.finishStep];
    const points=[f03,between,f04];
    for (const [i,s] of points.entries()) {
      const expected=phaseSamples[i];
      near(s.t, expected.t, .000499);
      assert.equal(s.rangeValue, String(expected.t));
      assert.equal(s.timeline.atNode,expected.phase==='node');
      assert.deepEqual(s.timeline.times,[0,1,3,5]);
      assert.equal(s.clock,`进攻钟 ${expected.clock.toFixed(1)} 秒`);
      assertBall(s,expected.holder,false);
      assertRoster(s);
      assert.deepEqual(s.routes.filter(route=>route.drawn).map(({kind,player})=>`${kind}:${player}`),expected.routes);
    }
    const phases=[['第 3 帧','上线扑防，中路补位','第 3 帧','2'],
      ['进行中','下线回收护筐','第 3 → 4 帧','3'],['第 4 帧','下线回收护筐','第 4 帧','3']];
    assert.deepEqual(points.map(({frame})=>frame),phases);
    assert.equal(f03.timeline.frameId,h.output.samples.N04.frames[2].id);
    for (const s of [between,f04]) {
      assert.equal(s.timeline.frameId,h.output.samples.N04.frames[3].id);
      assert.equal(s.activeFrameTitle,'下线回收护筐');
      assert.equal(s.activeFrameTime,'5.0 秒');
      assert.equal(s.comment[0],'下线回收护筐');
      assert.match(s.comment[1],/防守 5 号/);
    }
    assert.match(f03.comment[1],/防守 1 号.*防守 4 号/);
    assert.match(f03.comment[2],/防守1号扑侧翼，防守4号补到中路/);
    const [origin,sample,finish]=points.map(s=>s.players.find(({id})=>id==='d5').anchor);
    const [oldOrigin,oldFinish]=[f03,f04].map(s=>s.timeline.points.find(([id])=>id==='d5').slice(1));
    const authoredVia=f04.timeline.actions.find(action=>action.kind==='defend'&&action.player==='d5').points.slice(1,-1);
    const expected=project(pointAlongOldPath([oldOrigin,...authoredVia,oldFinish],.05),f04.court);
    a.defenderFive={origin,sample,finish,authoredVia,expected};
    assert.notDeepEqual(sample,origin);
    assert.notDeepEqual(sample,finish);
    pointNear(sample,expected,.001);

    await seekAt(3.1);
    a.drag=await dragRangeToEnd(page,h.output.environmentId!=='D');
    a.finishDrag=await snap();
    e.push(await shot('V01-F04-node-5.000-drag',true));
    assertSameScene(f04,a.finishDrag);

    await seekAt(3.1);await hit('play');
    await page.waitForFunction(()=>Number(document.querySelector('[data-ui="range"]').value)>3.2);
    a.advancing=await snap();
    assert.equal(a.advancing.play,'暂停');
    await page.waitForFunction(()=>document.querySelector('[data-command="play"]').dataset.label==='重播');
    a.finishPlay=await snap();
    e.push(await shot('V01-F04-node-5.000-play',true));
    assertSameScene(f04,a.finishPlay);
    assert.equal(a.finishPlay.timeline.atNode,true);

    a.restoredTarget=await seekAt(3.1);
    assertSameScene(a.restoredTarget,a.stepped);
  });
  await result('V02',async(a,e)=>{
    const {stepped}=await configure();
    await seekAt(stepped.t);
    await page.reload();await board(page).waitFor();a.refresh=await snap();
    e.push(await shot('V02-refresh',true));
    await navigate('N04',{search:true});a.reopened=await snap();
    e.push(await shot('V02-library-reopen',true));
    for(const s of [a.refresh,a.reopened]){
      assert.deepEqual(getPState(s),targetA);
      assert.equal(s.id,stepped.id);assertSameScene(s,stepped);
    }
  });
  async function configureB(){
    if(second)return second;
    await navigate('N03',{search:true});
    await hit('mode','time');await step(.8);
    await hit('speed',.5);await hit('filter','all');await hit('mode','frames');
    second=await seekAt(1.5);
    await press(page.locator('.page-navigation [data-nav-back]'));return second;
  }
  await result('V03',async(a,e)=>{
    a.before=await configureB();
    await navigate('N03',{search:true});a.reopened=await snap();
    e.push(await shot('V03-second-reopen',true));
    assert.deepEqual(getPState(a.reopened),targetB);near(a.reopened.max,3.2);
    assert.equal(a.reopened.progress,'1.5 / 3.2 秒');
  });
  await result('V04',async a=>{
    await configureB();
    await navigate('N04',{search:true});a.first=await snap();
    await navigate('N03',{search:true});a.second=await snap();
    a.storage=await page.evaluate(ids=>ids.map(id=>({id,settings:JSON.parse(localStorage.getItem('playlines.player.'+id))})),[a.first.id,a.second.id]);
    await configure();
    assert.notEqual(a.first.id,a.second.id);
    assert.deepEqual(getPState(a.first),targetA);assert.deepEqual(getPState(a.second),targetB);
    assert.equal(a.storage[0].settings.t,3.1);assert.equal(a.storage[1].settings.t,1.5);
  });
};

const events = {
  WNBA:{kind:'interception',points:[50,77],release:[46,98],t:[3.659,3.66,4.099,4.1,4.3],prior:3.5,from:'o1',target:'d5',receiver:'d5',flight:[false,true,true,false,false]},
  FR:{kind:'block',points:[81,56],release:[78,59],t:[4.889,4.89,5.159,5.16,5.25],prior:4.8,from:'o2',target:'d2',receiver:null,flight:[false,true,true,false,false]},
  N05:{kind:'interception',points:[53,62],prior:0,end:1,from:'o1',target:'d5',before:.6,contact:.7,samples:newCases.find(x=>x.id==='NEW-05').testData.eventSamples},
  N06:{kind:'block',points:[75,51],prior:0,end:1,from:'o2',target:'d3',before:.7,contact:.8,samples:newCases.find(x=>x.id==='NEW-06').testData.eventSamples},
};
caseHandlers['PLAY-06'] = async h=>{
  const {navigate,result,shot,seekAt,hit,step,snap,ball,missing}=h;
  const setups={}, coverage={};
  async function open(key) {
    const data=await navigate(key);
    await ball(true);return data;
  }
  for(const [key,checkpoint] of [['WNBA','V01'],['FR','V02']])await result(checkpoint,async(a,e)=>{
    const ev=events[key];
    setups[key]=await open(key);a.samples=[];
    for(const t of ev.t)a.samples.push(await seekAt(t));
    coverage[key]=a.samples;
    const holders=[ev.from,null,null,ev.receiver,ev.receiver];
    assert.equal(a.samples[0].rangeStep,.001);
    for(const [i,s] of a.samples.entries()){
      near(s.t,ev.t[i],.000499);assertBall(s,holders[i],ev.flight[i]);assertRoster(s);
    }
    pointNear(a.samples[1].ball,project(ev.release,a.samples[1].court),.05);
    await seekAt(ev.t[2]);e.push(await shot(`${checkpoint}-${key}-precontact`,true));
    await seekAt(ev.t[3]);e.push(await shot(`${checkpoint}-${key}-contact`,true));
  });
  await result('V03',async(a,e)=>{
    a.personal={};
    for(const key of ['N05','N06']){
      if(missing.includes(key))continue;
      const ev=events[key];setups[key]=await open(key);await hit('mode','time');await step(.1);
      const samples=[];
      for(const expected of ev.samples)samples.push(await seekAt(expected.t));
      await seekAt(ev.before);await hit('next-step');const stepTarget=await snap();
      const sliderTarget=await seekAt(ev.contact);
      a.personal[key]={samples,stepTarget,sliderTarget};
      coverage[key]=samples;
      e.push(await shot(`V03-${key}-step`,true));
    }
    for(const [key,{samples,stepTarget,sliderTarget}] of Object.entries(a.personal)){
      const ev=events[key];
      for(const [i,s] of samples.entries()){
        const expected=ev.samples[i];
        near(s.t,expected.t,.000499);assertBall(s,expected.holder,expected.flying);assertRoster(s);
        if(expected.ballPoint)pointNear(s.ball,project(expected.ballPoint,s.court),Math.max(.05,...s.axes.map(x=>1/x)));
      }
      near(stepTarget.t,ev.contact,.000499);assertSameScene(stepTarget,sliderTarget);
    }
    if(missing.some(x=>['N05','N06'].includes(x)))throw blocked(`NEW 正式作品缺失：${missing.filter(x=>['N05','N06'].includes(x)).join('、')}。`);
  });
  await result('V04',async(a,e)=>{
    a.frames={};
    for(const key of ['WNBA','FR','N05','N06']){
      if(missing.includes(key))continue;
      const ev=events[key];
      await open(key);
      const adjacent=await seekAt(ev.prior), event=await seekAt(ev.end ?? ev.t.at(-1));
      const laterTime=event.timeline.times[event.timeline.index+1];
      const later=laterTime===undefined ? null : await seekAt(laterTime);
      await seekAt(event.t);
      e.push(await shot(`V04-${key}-event`,true));
      a.frames[key]={adjacent,event,later,expectedContact:project(ev.points,event.court)};
    }
    for(const [key,{adjacent,event,later,expectedContact}] of Object.entries(a.frames)){
      const ev=events[key];
      assert.equal(event.eventMarkers.length,1);assert.equal(event.eventMarkers[0].kind,ev.kind);
      assert.ok(event.eventMarkers[0].drawn);
      pointNear(event.eventMarkers[0].at,expectedContact,Math.max(.05,...event.axes.map(x=>1/x)));
      assert.equal(event.routes.filter(r=>r.kind===ev.kind&&r.drawn).length,1);
      assert.ok(!event.routes.some(r=>['pass','shot','pullup'].includes(r.kind)));
      assert.equal(adjacent.eventMarkers.length,0);
      if(later)assert.equal(later.eventMarkers.length,0);
      assert.equal(event.timeline.event?.kind,ev.kind);
      assert.equal(event.timeline.event?.from,ev.from);
      assert.equal(event.timeline.event?.target,ev.target);
      assert.match(event.comment.slice(0,3).join(' '),ev.kind==='block'?/封盖|盖帽/:/抢断|抄截|切断|截断/);
    }
    if(missing.some(x=>['N05','N06'].includes(x)))throw blocked(`NEW 正式作品缺失：${missing.filter(x=>['N05','N06'].includes(x)).join('、')}。独立实战样本已测。`);
  });
};

async function readRenderedCourt(locator) {
  return locator.evaluate(svg=>({
    markup:svg.outerHTML,
    anchors:[...svg.querySelectorAll('[data-player]')].map(n=>[n.dataset.player,n.dataset.anchor,n.querySelector('text')?.textContent]).sort(),
    routes:[...svg.querySelectorAll('[data-action-kind]')].map(n=>[n.dataset.actionKind,n.dataset.actionPlayer,n.dataset.actionStart,n.dataset.actionEnd]),
    noteLeader:svg.querySelectorAll('[data-note-leader]').length,
    labels:[...svg.querySelectorAll('text')].map(n=>n.textContent),
    court:svg.dataset.courtType, field:!!svg.querySelector('[data-court-field]'), view:svg.getAttribute('viewBox').split(' ').map(Number),
  }));
}
async function decodePNG(page, bytes, svg) {
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const visual=await page.evaluate(async ({encoded,markup})=>{
    const element=new DOMParser().parseFromString(markup,'image/svg+xml').documentElement;
    element.setAttribute('width',Number(element.dataset.unitWidth)*60);
    element.setAttribute('height',Number(element.dataset.unitHeight)*60);
    const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), ch=>ch.charCodeAt(0))],{type:'image/png'}));
    const width=bitmap.width,height=bitmap.height;
    const canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0);
    const actual=ctx.getImageData(0,0,width,height).data;
    ctx.clearRect(0,0,width,height);
    const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(element)],{type:'image/svg+xml;charset=utf-8'}));
    try{
      const frame = new Image();frame.src=url;await frame.decode();
      ctx.drawImage(frame,0,0,width,height);
      const expected=ctx.getImageData(0,0,width,height).data;
      let differingPixels=0, largestChannelDifference=0, sum=0, above15=0, above50=0;
      for(let i=0;i<actual.length;i+=4){
        let dif=0;
        for(let j=0;j<4;j++)dif=Math.max(dif,Math.abs(actual[i+j]-expected[i+j]));
        if(dif){differingPixels++;largestChannelDifference=Math.max(dif,largestChannelDifference);}
      }
      return {width,height,differingPixels,largestChannelDifference,meanMaxChannelDifference:sum/(width*height),above15,above50,matchPercent:100*(1-differingPixels/(width*height)),
        fieldRatio:Number(element.querySelector('[data-court-field]').getAttribute('width'))/Number(element.querySelector('[data-court-field]').getAttribute('height')),
        pureFrameOnly: !element.querySelector('[data-note-leader],foreignObject,button'),
        numberLabels:[...element.querySelectorAll('[data-player] text')].map(x=>x.textContent)};
    }finally{bitmap.close();URL.revokeObjectURL(url);}
  },{encoded:bytes.toString('base64'),markup:svg.markup});
  return {...visual,lineMeasurement:await measurePng(page,bytes,{view:svg.view},svg.court)};
}
function assertPurePng(decoded) {
  assert.ok(decoded.width>800 && decoded.height>800);
  near(decoded.fieldRatio,14/15,.01);
  assert.deepEqual([...decoded.numberLabels].sort(),['1','1','2','2','3','3','4','4','5','5']);
  assert.equal(decoded.pureFrameOnly,true);
  assert.ok(decoded.matchPercent>90&&decoded.meanMaxChannelDifference<2,`下载图与同帧 SVG 的像素吻合率是 ${decoded.matchPercent}%`);
}
function unzip(bytes) {
  const files=[];
  let offset=0;
  while(offset+30<=bytes.length&&bytes.readUInt32LE(offset)===0x04034b50){
    const method=bytes.readUInt16LE(offset+8), sum=bytes.readUInt32LE(offset+14), size=bytes.readUInt32LE(offset+18);
    const length=bytes.readUInt16LE(offset+26), extra=bytes.readUInt16LE(offset+28);
    assert.equal(method,0);
    const start=offset+30+length+extra;
    const content=bytes.subarray(start,start+size);
    assert.equal(crc32(content),sum);
    files.push({name:bytes.toString('utf8',offset+30,offset+30+length),content,crc32:sum});
    offset=start+size;
  }
  assert.equal(bytes.readUInt32LE(offset),0x02014b50);
  assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
  assert.equal(bytes.readUInt16LE(bytes.length-12),files.length);
  return files;
}
async function download(h,picker,filename,evidence) {
  const pending=h.page.waitForEvent('download',{timeout:7000});
  await h.press(picker);
  const item=await pending;
  const relative=`${h.evidenceDir}/${filename}`;
  await item.saveAs(join(runDir,relative));
  evidence.push(relative);
  assert.equal(await item.failure(),null);
  const bytes=await readFile(join(runDir,relative));
  return {relative,name:item.suggestedFilename(),length:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),bytes};
}
function downloadMeta({bytes,...others}){return others;}
function svgMeta({markup,...info}){return info;}
caseHandlers['PLAY-07']=async h=>{
  const {page,navigate,result,shot,seekAt,hit,tab,jump,snap,notes}=h;
  let loaded=false, opening, gallery;
  async function openN04(){
    if(!loaded){await navigate('N04');loaded=true;}
    return loaded;
  }
  async function openGallery(){
    await openN04();
    await tab('images');
    const courts=page.locator('.pl-gallery .pl-image-court svg');
    await courts.first().waitFor();
    gallery=[];
    for(let i=0;i<await courts.count();i++)gallery.push(await readRenderedCourt(courts.nth(i)));
    return gallery;
  }
  await result('V01',async(a,e)=>{
    await openN04();await notes(true);
    a.before=opening=await seekAt(3);e.push(await shot('V01-F03-court-note',true));
    await tab('steps');
    const stepCard=page.locator('.pl-steps-card').nth(2);
    await stepCard.scrollIntoViewIfNeeded();
    a.stepText=await stepCard.innerText();a.stepSvg=svgMeta(await readRenderedCourt(stepCard.locator('svg.pl-court')));
    e.push(await shot('V01-F03-steps',true));
    await jump(2,'.pl-step-board');a.after=await snap();
    near(a.after.t,3);assert.equal(a.after.clock,'进攻钟 21.0 秒');assertBall(a.after,'o2',false);
    assert.ok(has(a.after,'defend','d1')&&has(a.after,'defend','d4'));
    assert.deepEqual(a.stepSvg.routes.map(x=>x.slice(0,2)),a.after.routes.map(r=>[r.kind,r.player]));
    assert.ok(a.before.noteBox&&a.before.noteBox.top>=a.before.boardBox.bottom-1);
    assert.ok(a.before.notes.includes('防守1号')&&a.before.notes.includes('防守4号'));
    assert.match(a.stepText,/3\.0.*秒/);assert.match(a.stepText,/进攻 2 号持球/);
    assertSameScene(a.before,a.after);
  });
  await result('V02',async(a,e)=>{
    await openN04();await tab('text');
    a.text=await page.locator('.pl-textboard').innerText();e.push(await shot('V02-text',true));
    a.clockRows=await ui(page,'text-clock').allTextContents();
    const images=await openGallery();a.gallery=svgMeta(images[2]);
    await h.press(page.getByRole('button',{name:'放大第 3 帧'}));
    const modal=page.locator('dialog[open]');
    const enlarged=await readRenderedCourt(modal.locator('.pl-lightbox-image svg'));
    a.modal=svgMeta(enlarged);a.modalLabel=await modal.locator('.pl-lightbox-head').innerText();
    e.push(await shot('V02-F03-enlarged'));
    const item=await download(h,modal.locator('[data-command="export-one"]'),'N04-F03.png',e);
    a.download=downloadMeta(item);a.decode=await decodePNG(page,item.bytes,images[2]);
    await h.press(modal.locator('[data-command="image-close"]'));
    assert.match(a.text,/球转到2号所在侧翼/);assert.match(a.text,/防守1号扑侧翼，防守4号补到中路/);assert.match(a.text,/下线回收护筐/);
    assert.deepEqual(a.clockRows,[24,23,21,19].map(clock=>`进攻钟 ${clock.toFixed(1)} 秒`));
    assert.deepEqual(a.gallery,a.modal);assert.match(a.modalLabel,/第 3 帧.*3\.0 秒/);
    assert.deepEqual(a.gallery.routes.map(x=>x.slice(0,2)),[['defend','d1'],['defend','d4']]);
    assert.match(a.download.name,/-03\.png$/);assertPurePng(a.decode);
  });
  await result('V03',async(a,e)=>{
    if(await page.locator('dialog[open]').count())await h.press(page.locator('dialog[open] [data-command="image-close"]'));
    const images=gallery??await openGallery();
    const item=await download(h,cmd(page,'export-all'),'N04-all-frames.zip',e);
    a.download=downloadMeta(item);
    const files=unzip(item.bytes);a.files=[];
    for(const [i,f] of files.entries()){
      const relative=`${h.evidenceDir}/zip-${f.name}`;
      await writeFile(join(runDir,relative),f.content);e.push(relative);
      a.files.push({name:f.name,crc32:f.crc32,decode:await decodePNG(page,f.content,images[i]),ui:svgMeta(images[i])});
    }
    assert.deepEqual(a.files.map(x=>x.name),['frame-01.png','frame-02.png','frame-03.png','frame-04.png']);
    a.files.forEach(f=>assertPurePng(f.decode));
  });
  await result('V04',async(a,e)=>{
    let personalUnavailable=false;
    try{
      await openN04();
      if(!opening){await tab('play');opening=await seekAt(3);await tab('steps');}
      await tab('play');a.returned=await snap();
      e.push(await shot('V04-personal-resumed',true));
    }catch(err){
      if(!err.qaBlocked)throw err;
      personalUnavailable=true;
    }
    a.teaching=await navigate('ROLL');
    a.teachingState=await seekAt(3.4);
    const svg=await readRenderedCourt(board(page));
    const item=await download(h,cmd(page,'export-current'),'ROLL-3.4.png',e);
    a.teachingDownload=downloadMeta(item);a.teachingDecode=await decodePNG(page,item.bytes,svg);
    a.teachingControls={filters:await cmd(page,'filter').count(),present:await cmd(page,'present').count(),play:await cmd(page,'play').count(),tabs:await cmd(page,'tab').count(),export:await cmd(page,'export-current').count()};
    e.push(await shot('V04-teaching-ordinary',true));
    assert.equal(a.teachingState.present,false);assert.equal(a.teachingState.id,'roll');assertRoster(a.teachingState);
    assert.deepEqual(a.teachingControls,{filters:0,present:1,play:1,tabs:0,export:1});
    assert.ok(a.teachingState.routes.every(r=>r.team==='offense'||r.kind==='screen'));assertPurePng(a.teachingDecode);
    if(personalUnavailable)throw blocked('独立 ROLL 已实测。缺少 NEW-04 正式作品，无法验证个人回放返回。');
    assertSameScene(a.returned,opening);near(a.returned.t,3);
  });
};

const filters=process.argv.slice(2);
assert.ok(filters.every(filter=>Object.hasOwn(caseHandlers,filter)||Object.hasOwn(environments,filter)), 'Unknown PLAY case or environment filter.');
const targetCases=filters.filter(x=>Object.hasOwn(caseHandlers,x));
const targetEnvs=filters.filter(x=>Object.hasOwn(environments,x));
const selected=cases.filter(x=>x.id.startsWith('PLAY') && (!targetCases.length||targetCases.includes(x.id)));
const recordMap={};
for(const key of ['N01','N02','N03','N04','N05','N06']){
  const row=await getRecord(key);
  if(row)recordMap[key]=row;
}
const manifest=JSON.parse(await readFile(new URL('../../content/competition/import-manifest.json',import.meta.url))).id;
const browser=await launchBrowser();
async function execute(testCase,run,environmentId,fixtureSet){
  const dir=join(runDir,'play',testCase.id,environmentId);
  await mkdir(dir,{recursive:true});
  const [width,height]=environments[environmentId];
  const touch=environmentId!=='D';
  const input=touch?'Chromium 触控模拟（tap 和真实表单输入）':'桌面鼠标和真实表单输入';
  const context=await browser.newContext({viewport:{width,height},screen:{width,height},hasTouch:touch,isMobile:touch,
    deviceScaleFactor:1,acceptDownloads:true});
  const rows=Object.fromEntries(Object.entries(recordMap).filter(([key])=>fixtureSet.includes(key)));
  const missing=fixtureSet.filter(key=>key.startsWith('N')&&!rows[key]);
  const resultPath=`play/${testCase.id}/${environmentId}/observations.json`;
  const output={
    caseId:testCase.id, variant:run.id, environmentId, fixtureSet, priority:testCase.priority, browser:`Chromium ${browser.version()}`,
    input, viewport:[width,height], manifest, candidate:base, build, metadata, fixtureDir, preflight, entries:[], pageErrors:[], checks:{},
    samples:{},
  };
  try{
    await context.addInitScript(({origin,entries})=>{
      if(location.origin!==origin || localStorage.getItem('playlines-v1') || !entries.length)return;
      localStorage.setItem('playlines-v1',JSON.stringify(entries));
    },{origin:new URL(base).origin,entries:Object.values(rows)});
    const page=await context.newPage();page.setDefaultTimeout(5500);
    page.on('pageerror',err=>output.pageErrors.push(err.message));
    await page.goto(base+'#personal');
    await page.waitForFunction(()=>typeof PL.makeTimeline==='function'&&document.querySelector('[data-nav-home]'));
    output.environment=await bounds(page);
    const h=caseHelper(page,environmentId,dir,testCase,output,rows,missing);
    try{await caseHandlers[testCase.id](h);}catch(err){
      output.harnessError={message:err.message,stack:err.stack,blocked:!!err.qaBlocked};
      try{output.harnessScreenshot=await h.shot('execution-failure',true);}catch{}
    }
    output.finalEnvironment=await bounds(page);
  }catch(err){
    output.harnessError={message:err.message,stack:err.stack,blocked:!!err.qaBlocked};
  }finally{
    await context.close();
  }
  await writeFile(join(runDir,resultPath),JSON.stringify(output,null,2)+'\n');
  const dataRecords=testCase.expectedResults.map(expected=>{
    const datum=output.checks[expected.id];
    const steps=testCase.steps.filter(s=>s.expectedResultIds.includes(expected.id)).map(s=>s.action);
    const status=datum?.status ?? (output.harnessError?.blocked?'BLOCKED':'FAIL');
    const detail=datum?.error ?? output.harnessError?.message;
    const actual=datum?.actual??{reason:detail||'执行未生成有效观测'};
    return {
      caseId:testCase.id,variant:run.id,environmentId,fixtureSet,checkpointId:expected.id,steps,
      viewport:output.environment??[width,height],browser:output.browser,input,samples:output.samples,
      expected:expected.assertion,actual,status,build,metadata,preflight,
      evidence:[resultPath,...(datum?.evidence??(output.harnessScreenshot?[output.harnessScreenshot]:[]))],
      ...(status==='FAIL'?{reproduction:[...steps,`记录实测差异：${detail||'请查看实测数据'}`]}:{}),
      ...(status==='BLOCKED'?{blockedReason:detail||'未完成前置条件'}:{}),
    };
  });
  await writeFile(join(dir,'results.json'),JSON.stringify(dataRecords,null,2)+'\n');
  return dataRecords;
}

const records=[];
try{
  for(const c of selected)for(const run of c.runs)for(const fixtureSet of run.fixtureSets){
    const envs=run.environmentIds.filter(x=>!targetEnvs.length||targetEnvs.includes(x));
    for(const env of envs)records.push(...await execute(c,run,env,fixtureSet));
  }
}finally{
  await browser.close();
}
const statusCounts=Object.fromEntries(['PASS','FAIL','BLOCKED'].map(status=>[status,records.filter(row=>row.status===status).length]));
const summary={
  candidate:base, build, metadata, fixtureDir, preflight,
  cases:[...new Set(records.map(row=>row.caseId))], environments:[...new Set(records.map(row=>row.environmentId))],
  combinations:new Set(records.map(row=>JSON.stringify([row.caseId,row.variant,row.environmentId,row.fixtureSet]))).size,
  checkpoints:records.length, statusCounts,
};
await writeFile(join(runDir,'play-results.json'),JSON.stringify(records,null,2)+'\n');
await writeFile(join(runDir,'play-summary.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary));
process.exitCode= statusCounts.FAIL || statusCounts.BLOCKED ? 1 : 0;
