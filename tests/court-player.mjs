import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { courtFixture, fixtureIds, legacyRim, saveCourtFixtures, viewports } from './court-fixtures.mjs';
import { eventually, launchBrowser } from './playwright.mjs';

const base = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4317/');
const evidence = process.env.PLAYLINES_COURT_EVIDENCE;
const roster = ['o1','o2','o3','o4','o5','d1','d2','d3','d4','d5'];
const command = (page, name, value) => page.locator(`[data-command="${name}"]${value == null ? '' : `[data-value="${value}"]`}`);
const part = (page, name) => page.locator(`[data-ui="${name}"]`);
const board = (page) => part(page, 'board').locator('svg');
const field = (page, name) => page.locator(`[data-field="${name}"]`);
const editor = (page, name) => page.locator(`[data-ed="${name}"]`);
const round = (number) => Number(number.toFixed(4));
const time = async (page) => Number(await part(page, 'range').inputValue());
const near = (actual, expected, tolerance, label) =>
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance, `${label}: ${actual}, expected ${expected} ±${tolerance}`);
const project = ([x, y], court) => [(court === 'full' ? 28 : 14) * (9*x - 38) / 824, 15 * (5.6*y - 31) / 498];
const norm = ([x, y], court) => [(38 + 824*x/(court === 'full' ? 28 : 14))/9, (31 + 498*y/15)/5.6];
const rim = (court, direction) => [direction === 'left' ? 1.575 : court === 'full' ? 26.425 : 12.425, 7.5];
function nearPoint(actual, expected, tolerance, label) {
  assert.ok(Array.isArray(actual) && actual.length === 2, `${label}: actual point required`);
  for (const axis of [0, 1]) near(actual[axis], expected[axis], tolerance, `${label} axis ${axis}`);
}

async function session(browser, size, { fallback = true } = {}) {
  const touch = size !== 'D';
  const context = await browser.newContext({ viewport: viewports[size], acceptDownloads: true, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  if (fallback) await context.addInitScript(() => { Element.prototype.requestFullscreen = undefined; });
  const page = await context.newPage();
  await page.goto(base.href);
  await page.waitForFunction(() => typeof PL.saveFormal === 'function');
  return { context, page };
}

async function player(page, id, params = {}) {
  const url = new URL(base);
  url.hash = `player?${new URLSearchParams({ id, ...params })}`;
  await page.goto(url.href);
  await board(page).waitFor();
}

async function seek(page, target) {
  await part(page, 'range').fill(String(Number(target.toFixed(3))));
  near(await time(page), target, 0.002, 'range time');
}

async function jump(page, index) {
  await page.locator(`.pl-frame-list [data-command="jump"][data-index="${index}"]`).click();
}

async function capture(page, file) {
  if (evidence) await page.screenshot({path:join(evidence, file), animations:'disabled'});
}

async function presentation(page, touch = false) {
  const button = command(page,'present');
  if (touch) await button.tap();
  else await button.click();
}

async function stage(page, court, size, presenting, assertRoster = true) {
  const result = await board(page).evaluate((svg) => {
    const bounds = (left, top, right, bottom) => ({ left, top, right, bottom, width:right-left, height:bottom-top });
    const svgBox = (box, matrix) => {
      const p = [[box.x,box.y],[box.x+box.width,box.y],[box.x,box.y+box.height],[box.x+box.width,box.y+box.height]]
        .map(([x,y]) => new DOMPoint(x,y).matrixTransform(matrix));
      return bounds(Math.min(...p.map(item=>item.x)), Math.min(...p.map(item=>item.y)),
        Math.max(...p.map(item=>item.x)), Math.max(...p.map(item=>item.y)));
    };
    const box = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
    const screen = (element) => svgBox(element.getBBox(), element.getScreenCTM());
    const matrix = svg.getScreenCTM();
    const drawn = svgBox(svg.viewBox.baseVal, matrix);
    return {
      axes: [Math.hypot(matrix.a,matrix.b), Math.hypot(matrix.c,matrix.d)], drawn,
      viewBox: [svg.viewBox.baseVal.width, svg.viewBox.baseVal.height],
      field: screen(svg.querySelector('[data-court-field]')),
      center: screen(svg.querySelector('[data-court-line="center"]')),
      rims: [...svg.querySelectorAll('[data-court-line="rim"]')].map(screen),
      tokens: [...svg.querySelectorAll('[data-player]')].map(element=>({
        id:element.dataset.player, label:element.querySelector('text').textContent,
        box:screen(element), shape:screen(element.querySelector(element.dataset.player[0] === 'o' ? 'circle' : 'rect')),
        circles:[...element.querySelectorAll('circle')].map(screen),
      })),
      inbounds:[...svg.querySelectorAll('[data-inbound-anchor]')].map(screen),
      holder:svg.querySelector('[data-court-holder]')?.getAttribute('data-player'),
      available:box('[data-ui="board"]'), controls:box('.pl-controls'), rail:box('.pl-rail'),
      targets:['present','back-step','play','next-step'].map(name=>box(`[data-command="${name}"]`)),
      range:box('[data-ui="range"]'), viewport:[innerWidth,innerHeight],
      overflow: Math.max(...[document.documentElement, svg.closest('.pl-page')].map(item=>item.scrollWidth-item.clientWidth)),
    };
  });
  const { axes, drawn, viewBox, field: lines, center, rims, tokens, inbounds, available, controls, rail, targets, range, viewport, overflow } = result;
  const length = court === 'full' ? 28 : 14;
  near(lines.width/lines.height/(length/15), 1, 0.01, 'painted competition boundaries ratio');
  near(axes[0]/axes[1], 1, 0.01, 'equal viewport CTM axes');
  near(center.width/center.height, court === 'full' ? 1 : .5, 0.015, 'full or half central circle');
  for (const [i, mark] of rims.entries()) near(mark.width/mark.height, 1, .01, `rim ${i} is circular`);
  assert.ok(overflow <= 1, `page overflows horizontally by ${overflow} px`);
  const contains = (outer, inner) => inner.left >= outer.left-1 && inner.right <= outer.right+1 &&
    inner.top >= outer.top-1 && inner.bottom <= outer.bottom+1;
  assert.ok(contains(available, drawn) && contains(drawn, lines), 'all four painted corners fit inside stage');
  if (assertRoster) {
    assert.deepEqual(tokens.map(({id})=>id).sort(), [...roster].sort());
    for (const token of tokens) {
      assert.equal(token.label.trim(), token.id.slice(1));
      assert.ok(contains(drawn, token.box), `${token.id} is visible in full`);
      near(token.shape.width/token.shape.height, 1, .01, `${token.id} is a circle or square`);
      for (const circle of token.circles) near(circle.width/circle.height, 1, .01, `${token.id} holding ring is round`);
    }
    if (result.holder === 'o1') assert.ok(tokens.find(({id})=>id==='o1').circles.length>=3, 'held offense marker includes its two drawn rings');
    for (const anchor of inbounds) assert.ok(contains(drawn, anchor), 'full inbound marker remains visible');
  }
  const maxScale = Math.min(available.width/viewBox[0], available.height/viewBox[1]);
  near(drawn.width, maxScale*viewBox[0], 2, 'maximum available proportional width');
  near(drawn.height, maxScale*viewBox[1], 2, 'maximum available proportional height');
  if (size.startsWith('P')) near(available.height, drawn.height, 2, 'portrait stage fits the actual SVG height');
  if (size === 'L') {
    assert.ok(controls.left >= available.right-1, 'short landscape control rail follows the court horizontally');
    if (presenting) {
      assert.ok(drawn.top >= -1 && drawn.bottom <= viewport[1]+1 && range.top >= -1 &&
        targets.slice(1).every(({bottom})=>bottom <= viewport[1]+1), 'landscape court and main controls are on screen together');
    }
  } else {
    assert.ok(controls.top >= drawn.bottom-1, 'controls below the court');
  }
  if (size === 'D' && !presenting) assert.ok(rail.left >= available.right-1, 'desktop rail remains outside court');
  if (size !== 'D') {
    assert.ok(targets.every(({width,height})=>width >= 44 && height >= 44), 'touch buttons at least 44 by 44 px');
    assert.ok(range.height >= 44, 'touch scrubber at least 44 px high');
  }
  return { size, presenting, ratio:round(lines.width/lines.height), scales:axes.map(round),
    courtPixels:[drawn.width,drawn.height].map(round), fieldPixels:[lines.width,lines.height].map(round),
    available:[available.width,available.height].map(round), tokens:tokens.length, inbound:inbounds.length, overflow,
    targetMin:Math.min(...targets.flatMap(({width,height})=>[width,height])), rangeHeight:range.height };
}

async function stageMatrix(browser) {
  const measured = [];
  for (const size of ['D','P','L','Pmin','Pwide']) {
    const { context, page } = await session(browser,size);
    try {
      await saveCourtFixtures(page);
      const ids = size === 'Pmin' || size === 'Pwide' ? fixtureIds.filter(id=>id.endsWith('right')) : fixtureIds;
      for (const id of ids) {
        const { court } = courtFixture(id);
        await player(page,id,{frameIndex:0});
        measured.push({id,...await stage(page,court,size,false)});
        await presentation(page,size!=='D');
        measured.push({id,...await stage(page,court,size,true)});
        if (id.endsWith('right') && ['D','P','L'].includes(size)) await capture(page,`CB-T03-${size}-${court}.png`);
      }
    } finally {
      await context.close();
    }
  }
  assert.equal(measured.length,32);
  assert.ok(measured.every(({inbound,tokens})=>inbound===1&&tokens===10));
  return { expectation:'32 mode/viewport/court combinations: field ratio, equal-scale marks, full roster and inbound, maximal fit, mobile controls', measured };
}

async function phoneOrientation(browser) {
  const measured = [];
  for (const viewport of [{width:568,height:240},{width:620,height:250},{width:650,height:292},{width:750,height:292}]) {
    const {context,page} = await session(browser,'L');
    try {
      await page.setViewportSize(viewport);
      await saveCourtFixtures(page);
      for (const id of ['court-f1-half-right','court-f1-full-left']) {
        const {court} = courtFixture(id);
        await player(page,id);
        await part(page,'step-select').selectOption('0.1');
        await seek(page,2.4);
        await page.locator('.pl-stage').evaluate(node => node.scrollIntoView({ block:'start' }));
        const ordinary = await stage(page,court,'L',false);
        const visible = await page.evaluate(() => {
          const rect = selector => document.querySelector(selector).getBoundingClientRect();
          const elements = ['[data-ui="board"]','[data-ui="range"]','[data-command="back-step"]','[data-command="play"]','[data-command="next-step"]'];
          return elements.every(selector => {
            const box = rect(selector);
            return box.top >= -1 && box.bottom <= visualViewport.height+1;
          });
        });
        assert.ok(visible, 'one ordinary landscape viewport contains the court and all main controls');
        await command(page,'next-step').tap();
        near(await time(page),2.5,.002,'ordinary landscape touch');
        if (viewport.width === 568) await capture(page,`phone-${court}-landscape-ordinary.png`);
        const controls = page.locator('.pl-controls');
        await command(page,'speed','1.5').tap();
        if (viewport.width === 568) {
          await controls.evaluate(node => { node.scrollTop = node.scrollHeight; });
          assert.ok(await controls.evaluate(node => node.scrollTop > 0), 'advanced settings scrolled the landscape controls');
        }
        await presentation(page,true);
        assert.equal(await controls.evaluate(node => node.scrollTop),0,'presentation reveals the primary controls');
        assert.equal(await command(page,'speed','1.5').getAttribute('aria-pressed'),'true','presentation retains the selected speed');
        const presented = await stage(page,court,'L',true);
        await command(page,'next-step').tap();
        near(await time(page),2.6,.002,'direct landscape presentation touch');
        if (viewport.width === 568) await capture(page,`phone-${court}-landscape-present.png`);
        await page.setViewportSize(viewports.P);
        const upright = await stage(page,court,'P',true);
        near(await time(page),2.6,.002,'same pause position after physical viewport shape changes');
        if (viewport.width === 568) await capture(page,`phone-${court}-portrait-present.png`);
        await presentation(page,true);
        await command(page,'next-step').tap();
        near(await time(page),2.7,.002,'portrait touch works after leaving presentation');
        await page.setViewportSize(viewport);
        measured.push({viewport,id,ordinary,presented,upright,time:await time(page)});
      }
    } finally {
      await context.close();
    }
  }
  const {context,page} = await session(browser,'Pmin');
  try {
    await saveCourtFixtures(page);
    await player(page,'court-f1-half-left');
    await part(page,'step-select').selectOption('0.1');
    await seek(page,2.4);
    await command(page,'next-step').tap();
    near(await time(page),2.5,.002,'portrait-only ordinary touch');
    await presentation(page,true);
    const upright = await stage(page,'half','Pmin',true);
    await command(page,'next-step').tap();
    near(await time(page),2.6,.002,'portrait-only presentation touch');
    await presentation(page,true);
    measured.push({viewport:viewports.Pmin,id:'court-f1-half-left',upright,time:await time(page),portraitOnly:true});
  } finally {
    await context.close();
  }
  return { expectation:'small iPhone landscape cold entry, regular and presentation court beside touch controls, plus portrait without rotation', measured };
}

async function continuity(browser) {
  const results = [];
  for (const id of ['court-f1-half-right','court-f1-full-left']) {
    const {court} = courtFixture(id);
    for (const pathway of ['native','rejected','rotate']) {
      const touch = pathway === 'rotate';
      const size = touch ? 'P' : 'D';
      const {context,page} = await session(browser,size,{fallback:touch});
      try {
        await saveCourtFixtures(page);
        await player(page,id);
        if (pathway === 'rejected') await page.evaluate(() => {
          document.querySelector('.pl-page').requestFullscreen = () => Promise.reject(new DOMException('Rejected', 'NotAllowedError'));
        });
        await command(page,'scenario','alternate').click();
        await command(page,'filter','defense').click();
        await command(page,'mode','frames').click();
        await command(page,'mode','time').click();
        await command(page,'speed','0.5').click();
        await part(page,'step-select').selectOption('0.1');
        await seek(page,4.2);
        const sceneBefore = await board(page).evaluate(svg => [...svg.querySelectorAll('[data-player]')].map(({dataset})=>[dataset.player,dataset.anchor]));
        await presentation(page,touch);
        if (pathway === 'native') await page.waitForFunction(() => document.fullscreenElement?.matches('.pl-present'));
        const paused = [await stage(page,court,size,true)];
        if (touch) {
          await page.setViewportSize(viewports.L);
          paused.push(await stage(page,court,'L',true));
          await page.setViewportSize(viewports.P);
          paused.push(await stage(page,court,'P',true));
        }
        const sceneAfter = await board(page).evaluate(svg => [...svg.querySelectorAll('[data-player]')].map(({dataset})=>[dataset.player,dataset.anchor]));
        assert.deepEqual(sceneAfter,sceneBefore);
        near(await time(page),4.2,.002,'paused playback time across presentation');
        const sample = () => page.evaluate(() => [performance.now(), Number(document.querySelector('[data-ui="range"]').value)]);
        await command(page,'play').click();
        const [milliseconds, initial] = await sample();
        if (touch) await page.setViewportSize(viewports.L);
        await eventually(async () => assert.ok(await time(page) > initial+.18));
        if (touch) await page.setViewportSize(viewports.P);
        if (pathway === 'native') await page.evaluate(() => document.exitFullscreen());
        else if (pathway === 'rejected') await page.keyboard.press('Escape');
        else await presentation(page,true);
        await eventually(async () => assert.equal(await page.locator('.pl-present').count(),0));
        await eventually(async () => assert.equal(await command(page,'present').evaluate(el=>el===document.activeElement),true));
        await eventually(async () => assert.equal(await command(page,'play').innerText(),'暂停'));
        const [endMilliseconds, advancing] = await sample();
        near(advancing-initial, (endMilliseconds-milliseconds)*.0005, .13, 'advance at 0.5× while moving through modes');
        await command(page,'play').click();
        const frozen = await time(page);
        await page.waitForTimeout(100);
        near(await time(page),frozen,.002,'pause freezes the new location');
        if (touch) await command(page,'next-step').tap();
        else await command(page,'next-step').click();
        near(await time(page),frozen+.1,.002,'single-step retained after exit');
        await command(page,'play').click();
        await eventually(async () => assert.ok(await time(page)>frozen+.2));
        await command(page,'play').click();
        await page.reload();
        for (const [control, value] of [['scenario','alternate'],['filter','defense'],['mode','time'],['speed','0.5']]) {
          assert.equal(await command(page,control,value).getAttribute('aria-pressed'),'true');
        }
        assert.equal(await part(page,'step-select').inputValue(),'0.1');
        results.push({id,pathway,paused, selected:['alternate','defense','time','0.5','0.1'],
          secondsAdvanced:round(advancing-initial), elapsedSeconds:round((endMilliseconds-milliseconds)/1000), resumed:true, focus:true});
      } finally {
        await context.close();
      }
    }
  }
  return { expectation:'pause stays fixed, live playback continues at 0.5×, all presentation exits return focus and preserve settings', measured:results };
}

async function copyCase(page,id) {
  await player(page,id);
  const source = await page.evaluate((id)=>PL.getPlay(id),id);
  await command(page,'copy').click();
  await page.waitForURL('**#editor?*');
  const copyId = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
  return { source, copyId };
}

async function saveCase(page,copyId,title) {
  await editor(page,'save').click();
  await page.locator('input[name="title"]').fill(title);
  await page.getByRole('button',{name:'保存战术',exact:true}).click();
  return eventually(async ()=>{
    const formal=await page.evaluate((id)=>PL.getPlay(id), copyId);
    assert.equal(formal?.title,title);
    return formal;
  });
}

async function basketRoutes(browser) {
  const {context,page} = await session(browser,'D');
  const measured=[];
  try {
    await saveCourtFixtures(page);
    for (const id of fixtureIds) {
      const play = courtFixture(id);
      const {court,direction} = play;
      const opposite = direction === 'right' ? 'left' : 'right';
      const onRim = legacyRim(court,direction);
      const onOther = legacyRim(court,opposite);
      const roundedGenerator = (court === 'full' ? 90.67 : 85.56);
      const rounded = [direction === 'left' ? 100 - roundedGenerator : roundedGenerator,50];
      const variants = [
        ['legacy rim',{end:onRim},rim(court,direction)],
        ['old generated rounded rim',{end:rounded},rim(court,direction)],
        ['default from nonbasket point',{end:[42,45],goal:'default'},rim(court,direction)],
        ['explicit displayed basket',{end:[42,45],goal:direction},rim(court,direction)],
        ['fixed exact legacy rim',{end:onRim,goal:'fixed'},project(onRim,court)],
        ['fixed anchor on legacy rim',{end:onRim,anchors:{end:'fixed'}},project(onRim,court)],
        ['nearby free point',{end:[onRim[0]+.025,50.03]},project([onRim[0]+.025,50.03],court)],
        ['generated canonical point',{end:norm(rim(court,direction),court),goal:'default'},rim(court,direction)],
        ...(court==='full' ? [
          ['legacy opposite rim',{end:onOther},rim(court,opposite)],
          ['old rounded opposite rim',{end:[100-rounded[0],50]},rim(court,opposite)],
          ['explicit opposite basket',{end:[58,51],goal:opposite},rim(court,opposite)],
        ] : []),
      ];
      for (const [name,params,expected] of variants) {
        const test = await page.evaluate(({play,params})=>{
          const action = { kind:'pullup', player:'o1', points:[[40,40],params.end], control:[58,19],
            goal:params.goal, anchors:params.anchors };
          const altered = [{...play.frames[1]}, {...play.frames[2],actions:[action]}];
          const resolved = PL.resolveCourtAction(action,play);
          const timeline = PL.makeTimeline(play,altered);
          return {
            endpoint:resolved.points.at(-1), control:resolved.control,
            source:altered[1].actions[0].points.at(-1),
            release:timeline.at(1.65000001).frame.flying,
            nearEnd:timeline.at(2.999).frame.flying,
            before:timeline.at(1.649).frame.ball,
          };
        },{play,params});
        nearPoint(project(test.endpoint,court),expected,1e-6,`${id} ${name}`);
        assert.deepEqual(test.source,params.end);
        assert.deepEqual(test.control,[58,19]);
        assert.equal(test.before,'o1');
        nearPoint(test.release,[40,40],1e-6,`${id} ${name} release`);
        nearPoint(project(test.nearEnd,court),expected,.05,`${id} ${name} near rim`);
        measured.push({id, name, expected, measured:project(test.endpoint,court), nearEnd:project(test.nearEnd,court)});
      }
      for (const [name,params,expected] of variants) {
        const rebound = await page.evaluate(({play,params})=>{
          const action = {kind:'rebound',player:'d4',points:[params.end,[72,65]],goal:params.goal,
            anchors:params.anchors?{start:params.anchors.end}:undefined};
          const frames=[play.frames[2], {...play.frames[3],actions:[action]}];
          return { flight:PL.makeTimeline(play,frames).at(.360000001).frame.flying,
            segment:PL.resolveCourtAction(action,play).points };
        },{play,params});
        nearPoint(project(rebound.flight,court),expected,1e-6,`${id} rebound release ${name}`);
        nearPoint(project(rebound.segment[0],court),expected,1e-6,`${id} rebound source ${name}`);
        assert.deepEqual(rebound.segment.at(-1),[72,65]);
        measured.push({id,name:`rebound ${name}`,expected,measured:project(rebound.segment[0],court)});
      }
      const automatic = await page.evaluate(play=>{
        const action = {kind:'shot',player:'o1',points:[[40,40],[50,50]],goal:'default'};
        return PL.flightOnCourt(action,.5,play);
      },play);
      // The default quadratic keeps its original old-space lift, then uses the migrated rim.
      const goal = norm(rim(court,direction),court);
      nearPoint(automatic,[(40+goal[0])/2, (40+goal[1])/4+.5*(40-48/5.6)],1e-6,`${id} automatic arc near midpoint`);
      await player(page,id,{frameIndex:2});
      const route=board(page).locator('[data-action-kind="shot"]');
      const end=await route.getAttribute('data-action-end');
      nearPoint(end.split(',').map(Number),rim(court,direction),.05,`${id} rendered shot bound to rim`);
    }

    for (const [lesson,frameId] of [['cba-baseline-lob','cba-baseline-lob-10'],['wnba-inbound-lane-jump','wnba-inbound-lane-jump-11']]) {
      const {source,copyId} = await copyCase(page,lesson);
      const index = source.frames.findIndex(({id})=>id===frameId);
      assert.ok(index>=0);
      await editor(page,`frame:${index}`).click();
      const sourceShot=source.frames[index].actions.find(({kind})=>['shot','pullup'].includes(kind));
      assert.equal(sourceShot.goal,'right');
      await field(page,'direction').selectOption('left');
      const saved = await saveCase(page,copyId,`左攻仍然使用明确右篮 ${lesson}`);
      const savedShot=saved.frames[index].actions.find(({kind})=>['shot','pullup'].includes(kind));
      assert.deepEqual(savedShot,sourceShot);
      await player(page,copyId,{frameIndex:index});
      const route=board(page).locator(`[data-action-kind="${savedShot.kind}"]`);
      const endpoint=(await route.getAttribute('data-action-end')).split(',').map(Number);
      nearPoint(endpoint,rim('full','right'),.05,`${frameId} explicit right rim after switching left`);
      measured.push({id:frameId,name:'editor switch default direction to left',expected:rim('full','right'),measured:endpoint});
    }
  } finally {
    await context.close();
  }
  return { expectation:'known old and current rims migrate, independent controls remain, explicit right survives switching default left', measured };
}

const recorded = [
  {id:'wnba-inbound-lane-jump',frame:'wnba-inbound-lane-jump-07', prior:3.50, end:4.30, release:3.66, contact:4.10, from:'o1', receiver:'d5', start:[46,98], target:[50,77]},
  {id:'cba-full-court-press',frame:'cba-full-court-press-10', prior:5.80, end:6.45, release:5.93, contact:6.32, from:'o1', receiver:'d2', start:[34,12], target:[34,30]},
  {id:'fiba-france-hedge-recover-block',frame:'fiba-france-hedge-recover-block-12', prior:4.80, end:5.25, release:4.89, contact:5.16, from:'o2', receiver:null, start:[78,59], target:[81,56]},
];

async function eventApi(page, play, stamps) {
  return page.evaluate(({play,stamps})=>{
    const timing=PL.makeTimeline(play);
    return { times:timing.times, samples:stamps.map(stamp=>{
      const {frame,index,atNode}=timing.at(stamp);
      return { stamp,index,id:frame.id,atNode,ball:frame.ball??null,flying:frame.flying??null,
        looseBall:frame.looseBall??null,phase:frame.eventPhase??null };
    }) };
  },{play,stamps});
}

async function flightTag(page) {
  const ball=board(page).locator('[data-court-ball]');
  if (!await ball.count()) return null;
  return ball.evaluate(marker=>[Number(marker.getAttribute('cx')),Number(marker.getAttribute('cy'))]);
}

async function contactMarker(svg,expected,court) {
  const marker=svg.locator('[data-event-marker]');
  assert.equal(await marker.count(),1);
  const center=(await marker.getAttribute('data-contact')).split(',').map(Number);
  nearPoint(center,project(expected,court),.05,'event contact rendered onto authored point');
  assert.equal(await svg.locator('[data-action-kind="pass"],[data-action-kind="shot"],[data-action-kind="pullup"]').count(),0);
  return center;
}

async function eventPhases(browser) {
  const {context,page}=await session(browser,'D');
  const measured=[];
  try {
    for (const data of recorded) {
      const {id,frame:frameId,prior,end,release,contact,from,receiver,start,target}=data;
      const {source,copyId}=await copyCase(page,id);
      const play = await saveCase(page,copyId,`事件时序 ${id}`);
      const index=source.frames.findIndex(({id})=>id===frameId);
      assert.deepEqual(play.frames[index].ballEvent,source.frames[index].ballEvent);
      const stamps=[release-.001,release,(release+contact)/2,contact-.001,contact,contact+.001,end];
      const {times,samples}=await eventApi(page,play,stamps);
      near(times[index-1],prior,.001,`${id} prior node`);
      near(times[index],end,.001,`${id} next node`);
      assert.deepEqual(samples.map(({phase})=>phase), ['before','flight','flight','flight','contact','contact','settled']);
      assert.deepEqual(samples.map(({ball})=>ball), [from,null,null,null,receiver,receiver,receiver]);
      nearPoint(samples[1].flying,start,1e-6,`${id} release coordinates`);
      nearPoint(samples[3].flying,target,.4,`${id} immediately before contact`);
      assert.ok(samples[2].flying);
      await player(page,copyId,{frameIndex:index-1});
      await command(page,'filter','defense').click();
      await command(page,'ball').click();
      for (const sample of samples) {
        await seek(page,sample.stamp);
        const text = await part(page,'ball-state').innerText();
        if (sample.flying) {
          assert.equal(text,'球在飞行');
          nearPoint(await flightTag(page),project(sample.flying,play.court),.08,`${id} displayed ball during ${sample.phase}`);
        } else {
          assert.equal(await flightTag(page),null);
          assert.equal(text,sample.ball?`${sample.ball.startsWith('o')?'进攻':'防守'} ${sample.ball[1]} 号持球`:'无持球');
        }
      }
      const marker=await contactMarker(board(page),target,play.court);
      await part(page,'step-select').selectOption('0.1');
      await seek(page,contact-.1);
      await command(page,'next-step').click();
      near(await time(page),contact,.002,`${id} 0.1 second step makes contact`);
      assert.equal(await flightTag(page),null);
      await jump(page,index);
      near(await time(page),end,.002,`${id} keyframe jump`);
      await command(page,'tab','images').click();
      await contactMarker(page.locator('.pl-image-court svg').nth(index),target,play.court);
      await command(page,'edit').click();
      await editor(page,`frame:${index}`).click();
      await editor(page,'preview-current').click();
      await board(page).waitFor();
      await contactMarker(board(page),target,play.court);
      await seek(page,contact-.001);
      nearPoint(await flightTag(page),project(samples[3].flying,play.court),.08,`${id} preview before contact matches replay`);
      await seek(page,contact);
      assert.equal(await flightTag(page),null);
      assert.equal(await part(page,'ball-state').innerText(),receiver?`防守 ${receiver[1]} 号持球`:'无持球');
      measured.push({id:frameId, expected:{from,receiver,start,target,prior,end,release,contact}, measured:{times,samples,marker}});
    }

    const id='fiba-france-hedge-recover-block';
    const {source,copyId}=await copyCase(page,id);
    const block=source.frames.at(-1).ballEvent;
    await editor(page,`frame:${source.frames.length-1}`).click();
    await editor(page,'court:full').click();
    await field(page,'direction').selectOption('left');
    const edited=await saveCase(page,copyId,'全场左攻保持封盖接触点');
    assert.deepEqual(edited.frames.at(-1).ballEvent,block);
    await player(page,copyId,{frameIndex:edited.frames.length-1});
    await contactMarker(board(page),block.points.at(-1),'full');
    const altered={...edited,id:'court-loose-event-end',title:'封盖松脱球静止在偏转终点',frames:[{...edited.frames.at(-2),ball:'o2'}, {
      ...edited.frames.at(-1),duration:2,ball:null,ballEvent:{...block,release:.2,contact:.6,result:'loose',after:[[81,56],[62,61]]},
    }]};
    const loose=await eventApi(page,altered,[1.2,1.6,1.999,2]);
    nearPoint(loose.samples[0].flying,[81,56],1e-6,'loose block contact starts at authored anchor');
    nearPoint(loose.samples[1].flying,[71.5,58.5],1e-6,'loose block deflection midpoint');
    nearPoint(loose.samples[2].flying,[62,61],.05,'loose block approaches authored deflection end');
    assert.deepEqual(loose.samples.map(({ball})=>ball),[null,null,null,null]);
    assert.equal(loose.samples[3].flying,null);
    nearPoint(loose.samples[3].looseBall,[62,61],1e-6,'settled stationary coordinate matches recorded deflection end');
    await page.evaluate((play)=>PL.saveFormal(play),altered);
    await player(page,altered.id,{frameIndex:1});
    await command(page,'ball').click();
    const shown=await board(page).locator('[data-court-loose-ball]').evaluate(marker=>
      [Number(marker.getAttribute('cx')),Number(marker.getAttribute('cy'))]);
    nearPoint(shown,project([62,61],altered.court),.05,'projected settled loose marker');
    assert.equal(await flightTag(page),null);
    assert.equal(await part(page,'ball-state').innerText(),'无持球');
    measured.push({id:'block-loose', expected:'authored deflection; a stationary ball at the end without ownership', measured:loose.samples, shown});
  } finally {
    await context.close();
  }
  return { expectation:'release, contact, ownership, preview and loose deflection match authored phases', measured };
}

async function download(page, button, extension, label) {
  await page.evaluate(()=>{
    if (window.playlinesTestDownloadTypes) return;
    const create=URL.createObjectURL.bind(URL);
    const mimes=new Map();
    window.playlinesTestDownloadTypes=mimes;
    URL.createObjectURL=(blob)=>{
      const href=create(blob);
      mimes.set(href,blob.type);
      return href;
    };
  });
  const pending=page.waitForEvent('download');
  await button.click();
  const file=await pending;
  const name=file.suggestedFilename();
  assert.ok(name.endsWith(extension),name);
  const mime=await page.evaluate((href)=>window.playlinesTestDownloadTypes.get(href),file.url());
  assert.equal(mime,extension==='.png'?'image/png':'application/zip');
  const bytes=await readFile(await file.path());
  if (evidence) await writeFile(join(evidence,`${label}${extension}`),bytes);
  return {name,bytes,mime};
}

async function imageReference(svg) {
  return svg.evaluate(svg=>{
    const meters = (element,x,y) => {
      const local=element.getCTM();
      const root=svg.getCTM();
      const point=new DOMPoint(x,y).matrixTransform(root.inverse().multiply(local));
      return [point.x,point.y];
    };
    const offense=svg.querySelector('[data-player^="o"] circle[fill]:not([fill="none"])');
    const names=[...svg.querySelectorAll('text')].map(node=>node.textContent);
    const turns=[...svg.querySelectorAll('[data-action-kind]')].map(({dataset})=>[dataset.actionKind,dataset.actionTeam]);
    const view=svg.viewBox.baseVal;
    const cx=offense.cx.baseVal.value, cy=offense.cy.baseVal.value;
    const center=meters(offense,cx,cy);
    const token={ center, radius:meters(offense,cx+offense.r.baseVal.value,cy)[0]-center[0] };
    return { xml:new XMLSerializer().serializeToString(svg), view:[view.x,view.y,view.width,view.height], token,names,turns,
      holder:svg.querySelector('[data-court-holder]')?.getAttribute('data-player') || null,
      contacts:svg.querySelectorAll('[data-event-marker]').length,
      inbounds:svg.querySelectorAll('[data-inbound-anchor]').length,
      screens:svg.querySelectorAll('[data-screen-mark]').length,
      notes:svg.querySelectorAll('[data-note-leader]').length };
  });
}

async function verifyPng(page, bytes, ref, length) {
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(bytes.subarray(12,16).toString(),'IHDR');
  assert.deepEqual(ref.names.map(text=>Number(text)).sort(),[1,1,2,2,3,3,4,4,5,5]);
  assert.equal(ref.notes,0);
  const result=await page.evaluate(async ({base64, ref, length})=>{
    const png=new Blob([Uint8Array.from(atob(base64),character=>character.charCodeAt(0))],{type:'image/png'});
    const bitmap=await createImageBitmap(png);
    const {width,height}=bitmap;
    const raster=(source)=>{
      const canvas=document.createElement('canvas');
      canvas.width=width;
      canvas.height=height;
      const context=canvas.getContext('2d');
      context.drawImage(source,0,0,width,height);
      return context.getImageData(0,0,width,height).data;
    };
    const pixels=raster(bitmap);
    const vector=new DOMParser().parseFromString(ref.xml,'image/svg+xml').documentElement;
    vector.setAttribute('width',width);
    vector.setAttribute('height',height);
    const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(vector)],{type:'image/svg+xml'}));
    let mismatch=0;
    let significantMismatch=0;
    try {
      const expected=new Image();
      expected.src=url;
      await expected.decode();
      const reference=raster(expected);
      for (let i=0;i<pixels.length;i+=4) {
        const delta=Math.max(Math.abs(pixels[i]-reference[i]),Math.abs(pixels[i+1]-reference[i+1]),
          Math.abs(pixels[i+2]-reference[i+2]),Math.abs(pixels[i+3]-reference[i+3]));
        if (delta>1) mismatch++;
        if (delta>10) significantMismatch++;
      }
    } finally {
      URL.revokeObjectURL(url);
    }

    const [vx,vy,vw,vh]=ref.view;
    const scale=Math.min(width/vw,height/vh);
    const x=(m)=>(width-vw*scale)/2+(m-vx)*scale;
    const y=(m)=>(height-vh*scale)/2+(m-vy)*scale;
    const pixel=(i,j)=>pixels.slice((j*width+i)*4,(j*width+i)*4+4);
    const edge=(center,low,high,axis,reverse)=>{
      const selected=[];
      const window=Math.max(2,Math.ceil(scale*.13));
      for (let along=Math.floor(center)-window;along<=Math.ceil(center)+window;along++) {
        const count=Array.from({length:31},(_,i)=>Math.round(low+(high-low)*i/30)).filter(across=>{
          const [r,g,b]=axis==='x'?pixel(along,across):pixel(across,along);
          return r>=247&&g>=226&&b>=202;
        }).length;
        if (count>=14) selected.push(along);
      }
      return reverse ? selected[0] ?? null : selected.at(-1) ?? null;
    };
    const lines=[edge(x(0),y(2.4),y(12.6),'x',false),edge(x(length),y(2.4),y(12.6),'x',true),
      edge(y(0),x(length*.22),x(length*.78),'y',false),edge(y(15),x(length*.22),x(length*.78),'y',true)];
    const [tx,ty]=ref.token.center;
    const tr=ref.token.radius;
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for (let j=Math.floor(y(ty-tr));j<=Math.ceil(y(ty+tr));j++) {
      for (let i=Math.floor(x(tx-tr));i<=Math.ceil(x(tx+tr));i++) {
        const [r,g,b]=pixel(i,j);
        if (Math.abs(r-184)>9||Math.abs(g-68)>9||Math.abs(b-39)>9) continue;
        left=Math.min(left,i); right=Math.max(right,i); top=Math.min(top,j); bottom=Math.max(bottom,j);
      }
    }
    return {mime:png.type, width,height, mismatch, significantMismatch, lines, expectedLines:[x(0),x(length),y(0),y(15)],
      circle:[right-left+1,bottom-top+1], ratios:[width/vw,height/vh]};
  },{base64:bytes.toString('base64'),ref,length});
  assert.equal(result.mime,'image/png');
  assert.equal(result.width,bytes.readUInt32BE(16));
  assert.equal(result.height,bytes.readUInt32BE(20));
  near(result.ratios[0]/result.ratios[1],1,.01,'PNG two-axis pixel multiplier');
  assert.ok(result.lines.every(Number.isFinite),`all four field lines detected in PNG ${JSON.stringify(result)}`);
  for (const [i,edge] of result.lines.entries()) near(edge,result.expectedLines[i],2,'raster line inner edge');
  near((result.lines[1]-result.lines[0])/(result.lines[3]-result.lines[2])/(length/15),1,.01,'PNG actual court line ratio');
  assert.ok(result.circle.every(Number.isFinite),'PNG offense marker visible');
  near(result.circle[0],result.circle[1],2,'PNG offense marker circular');
  assert.ok(result.significantMismatch/(result.width*result.height)<.001,`PNG matches equivalent static SVG ${JSON.stringify(result)}`);
  return {...result, pngNameOrder:ref.names, holder:ref.holder, routes:ref.turns, contacts:ref.contacts, inbounds:ref.inbounds,screens:ref.screens};
}

function zipPngs(bytes) {
  const end=bytes.length-22;
  assert.equal(bytes.readUInt32LE(end),0x06054b50,'ZIP end directory');
  const count=bytes.readUInt16LE(end+10);
  const begin=bytes.readUInt32LE(end+16);
  assert.equal(begin+bytes.readUInt32LE(end+12),end);
  const files=[];
  let cursor=begin;
  for(let i=0;i<count;i++) {
    assert.equal(bytes.readUInt32LE(cursor),0x02014b50,'central directory entry');
    assert.equal(bytes.readUInt16LE(cursor+10),0,'stored PNG bytes');
    const length=bytes.readUInt32LE(cursor+24);
    const expectedCrc=bytes.readUInt32LE(cursor+16);
    const nameLength=bytes.readUInt16LE(cursor+28);
    const entry=bytes.readUInt32LE(cursor+42);
    assert.equal(bytes.readUInt32LE(entry),0x04034b50,'local directory entry');
    assert.equal(bytes.readUInt32LE(entry+22),length);
    const name=bytes.toString('utf8',cursor+46,cursor+46+nameLength);
    assert.equal(bytes.toString('utf8',entry+30,entry+30+nameLength),name);
    const start=entry+30+bytes.readUInt16LE(entry+26)+bytes.readUInt16LE(entry+28);
    const png=bytes.subarray(start,start+length);
    assert.equal(crc32(png),expectedCrc,'CRC matches downloaded PNG bytes');
    files.push({name,bytes:png});
    cursor+=46+nameLength+bytes.readUInt16LE(cursor+30)+bytes.readUInt16LE(cursor+32);
  }
  assert.equal(cursor,end);
  return files;
}

async function singlePngs(browser) {
  const measured=[];
  for(const size of ['D','P']) {
    const {context,page}=await session(browser,size);
    try {
      await saveCourtFixtures(page);
      for (const id of fixtureIds) {
        const {court}=courtFixture(id);
        await player(page,id,{frameIndex:0});
        await command(page,'tab','images').click();
        const svg=page.locator('.pl-image-court svg').first();
        const ref=await imageReference(svg);
        assert.equal(ref.inbounds,1);
        if (size==='P') await command(page,'image-open').first().click();
        const button=size==='P'?page.locator('dialog [data-command="export-one"]'):command(page,'export-one').first();
        const file=await download(page,button,'.png',`CB-T14-${size}-${id}`);
        assert.match(file.name,/-01\.png$/);
        const output=await verifyPng(page,file.bytes,ref,court==='full'?28:14);
        measured.push({size,id,entry:size==='P'?'single image modal':'image tab',name:file.name,downloadMime:file.mime,...output});
        if (size==='P') await command(page,'image-close').click();
      }
      for (const [id,court,index] of [['roll','half',2],['wnba-inbound-lane-jump','full',6],
        ['fiba-france-hedge-recover-block','half',11],['cba-baseline-lob','full',0]]) {
        await player(page,id,{frameIndex:index});
        const ref=await imageReference(board(page));
        await command(page,'notes').click();
        const file=await download(page,command(page,'export-current'),'.png',`CB-T14-${size}-${id}`);
        assert.match(file.name,/-\d+\.\d+s\.png$/);
        const output=await verifyPng(page,file.bytes,ref,court==='full'?28:14);
        measured.push({size,id,entry:'teaching current screenshot',name:file.name,downloadMime:file.mime,...output});
      }
      await player(page,'court-f1-half-right',{frameIndex:1});
      await command(page,'filter','defense').click();
      await command(page,'tab','images').click();
      const ref=await imageReference(page.locator('.pl-image-court svg').nth(1));
      assert.equal(ref.screens,1,'wall avoidance tether is visible alongside its authored point');
      assert.deepEqual(ref.turns,[['screen','offense'],['boxout','defense']]);
      const file=await download(page,command(page,'export-one').nth(1),'.png',`CB-T14-${size}-separated-wall`);
      assert.match(file.name,/-02\.png$/);
      measured.push({size,id:'court-f1-half-right',entry:'filtered PNG with displaced wall',name:file.name,
        downloadMime:file.mime,...await verifyPng(page,file.bytes,ref,14)});
    } finally {
      await context.close();
    }
  }
  return { expectation:'mobile and desktop PNG: all four directions, inbounds, event glyphs, optional notes excluded, filtered routes, pixel dimensions', measured };
}

async function bundledPngs(browser) {
  const {context,page}=await session(browser,'D');
  const measured=[];
  try {
    for (const [id,expected] of [['wnba-inbound-lane-jump',11],['fiba-france-hedge-recover-block',12]]) {
      const {source,copyId}=await copyCase(page,id);
      const play=await saveCase(page,copyId,`组图验证 ${id}`);
      assert.equal(play.frames.length,expected);
      assert.deepEqual(play.frames.map(({id})=>id),source.frames.map(({id})=>id));
      await player(page,copyId);
      if (play.court==='full') await command(page,'filter','defense').click();
      await command(page,'tab','images').click();
      const svgs=page.locator('.pl-image-court svg');
      const references=[];
      for (let i=0;i<expected;i++) references.push(await imageReference(svgs.nth(i)));
      if (play.court==='full') assert.ok(references.every(({turns})=>turns.every(([kind,team])=>team==='defense'||kind==='screen')));
      const sample=await download(page,command(page,'export-one').first(),'.png',`CB-T15-${id}-first`);
      const list=await download(page,command(page,'export-all').first(),'.zip',`CB-T15-${id}-images`);
      assert.ok(list.name.endsWith('-关键帧.zip'));
      const files=zipPngs(list.bytes);
      assert.equal(files.length,expected);
      assert.ok(sample.bytes.equals(files[0].bytes),'single download and corresponding ZIP frame are exactly equal');
      await command(page,'image-group').click();
      const grouped=await download(page,page.locator('dialog [data-command="export-all"]'),'.zip',`CB-T15-${id}-group`);
      assert.ok(grouped.bytes.equals(list.bytes),'image tab and group dialog ZIP exactly match');
      await command(page,'image-close').click();
      await command(page,'tab','steps').click();
      const row=[];
      for (const [i,file] of files.entries()) {
        assert.equal(file.name,`frame-${String(i+1).padStart(2,'0')}.png`);
        const output=await verifyPng(page,file.bytes,references[i],play.court==='full'?28:14);
        assert.equal(output.holder,play.frames[i].ball);
        if ([0,Math.floor(expected/2),expected-1].includes(i) || output.contacts) {
          const step=page.locator('.pl-steps-card').nth(i);
          const stepRef=await imageReference(step.locator('svg.pl-court'));
          assert.deepEqual(stepRef.turns,references[i].turns);
          assert.equal(stepRef.holder,output.holder);
          assert.match(await step.innerText(),new RegExp(play.frames[i].title.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
          if (output.contacts) assert.equal(stepRef.contacts,1);
        }
        row.push({frame:play.frames[i].id,file:file.name,...output});
      }
      measured.push({id,expected,CRC:true,imagesEqualGroup:true,frames:row});
    }
  } finally {
    await context.close();
  }
  return { expectation:'both ZIP entry routes, exact frame order, CRC, all PNGs decoded and independently field-measured, diagrams and notes from same frames', measured };
}

const tests = {
  'CB-T03': stageMatrix, 'CB-T04': continuity, 'phone-orientation': phoneOrientation, 'CB-T09': basketRoutes,
  'CB-T10': eventPhases, 'CB-T14': singlePngs, 'CB-T15': bundledPngs,
};

const chosen = process.argv.slice(2);
assert.ok(chosen.every(id => Object.hasOwn(tests,id)), 'unknown court player test ID');
if(evidence) await mkdir(evidence,{recursive:true});
const browser = await launchBrowser();
try {
  for(const [id,test] of Object.entries(tests)) {
    if(chosen.length&&!chosen.includes(id)) continue;
    try {
      const result=await test(browser);
      if(evidence) await writeFile(join(evidence,`${id}.json`),JSON.stringify({id,status:'PASS',...result},null,2));
      console.log(`${id} PASS — ${result.measured.length} cases; ${result.expectation}`);
    } catch(error) {
      process.exitCode=1;
      if(evidence) await writeFile(join(evidence,`${id}.json`),JSON.stringify({id,status:'FAIL',error:error.message},null,2));
      console.error(`${id} FAIL — ${error.stack}`);
    }
  }
} finally {
  await browser.close();
}
