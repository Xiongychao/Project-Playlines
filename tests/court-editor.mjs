import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertCourt, courtMeasure, evidence, measurePng, meters, near, resultFile, screenshot } from './court-checks.mjs';
import { courtFixture, fixtureIds, saveCourtFixtures, viewports } from './court-fixtures.mjs';
import { eventually, launchBrowser } from './playwright.mjs';

const edit = (page, name) => page.locator(`[data-ed="${name}"]`);
const field = (page, name) => page.locator(`[data-field="${name}"]`);
const command = (page, name, value) => page.locator(`[data-command="${name}"]${value ? `[data-value="${value}"]` : ''}`);
const board = (page) => page.locator('.ed-court svg');
const liveBoard = (page) => page.locator('[data-ui="board"] svg');
const player = (svg, id) => svg.locator(`[data-player="${id}"]`);
const readPair = (value) => value.split(/[, ]+/).filter(Boolean).map(Number);
const position = (frame, id) => {
  const { x, y } = frame.players.find(player => player.id === id);
  return [x, y];
};
const frameAt = (play, i) => play.scenarios?.[0]?.frames[i] || play.frames[i];
const route = (frame, kind) => frame.actions.find(({ kind: action }) => action === kind);
const rows = (page, id) => page.evaluate(id => JSON.parse(localStorage.getItem('playlines-v1')).find(row => row.id === id), id);

function nearPair(measured, expected, tolerance, label) {
  assert.equal(measured.length, 2, label);
  measured.forEach((value, axis) => near(value, expected[axis], tolerance, `${label}, axis ${axis}`));
}

async function go(page, base, view, id, params = {}) {
  const url = new URL(base);
  url.hash = `${view}?${new URLSearchParams({ id, ...params })}`;
  if (page.url()===url.href) await page.reload();
  else await page.goto(url.href);
  await (view === 'editor' ? board(page) : liveBoard(page)).waitFor();
}

async function openEditor(page, base, id) {
  await go(page, base, 'editor', id);
}

async function chooseFrame(page, index) {
  await edit(page, `frame:${index}`).click();
  assert.equal(await page.locator('.ed-frame-select[aria-current="step"]').getAttribute('data-ed'), `frame:${index}`);
}

async function measureVisibleCourt(svg) {
  await svg.scrollIntoViewIfNeeded();
  return courtMeasure(svg);
}

async function openPage(browser, base, size) {
  const mobile = size !== 'D';
  const context = await browser.newContext({
    viewport: viewports[size], hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 1, acceptDownloads: true,
  });
  const page = await context.newPage();
  await page.goto(base);
  await page.waitForFunction(() => typeof PL.saveFormal === 'function');
  await saveCourtFixtures(page);
  return { context, page };
}

function onScreen(svg, metric) {
  return svg.evaluate((svg, [x,y]) => {
    const point = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
    return [point.x, point.y];
  }, metric);
}

function drawnPlayer(svg, id) {
  return player(svg, id).evaluate((node) => {
    const root = node.ownerSVGElement;
    const p = new DOMPoint(0, 0).matrixTransform(root.getScreenCTM().inverse().multiply(node.getScreenCTM()));
    return [p.x, p.y];
  });
}

async function clickAt(page, court, position, touch = false) {
  const svg = board(page);
  await svg.scrollIntoViewIfNeeded();
  const [x,y] = await onScreen(svg, meters(position, court));
  await (touch ? page.touchscreen.tap(x,y) : page.mouse.click(x,y));
}

async function dragOnBoard(page, court, id, target, touch, { anchor = false, drawn = true } = {}) {
  const svg = board(page);
  await svg.scrollIntoViewIfNeeded();
  const token = player(svg, id);
  const logical = readPair(await token.getAttribute('data-anchor'));
  const pickup = anchor ? logical : await drawnPlayer(svg, id);
  const delta = pickup.map((value,i) => value - logical[i]);
  const metricTarget = meters(target,court);
  const source = await onScreen(svg,pickup);
  const destination = await onScreen(svg,metricTarget.map((value,i) => value+delta[i]));
  const part = anchor ? svg.locator(`[data-inbound-anchor="${id}"]`) : token;
  await part.waitFor();
  async function preview() {
    const value = readPair(await token.getAttribute('data-anchor'));
    const { axes } = await courtMeasure(svg);
    nearPair(value,metricTarget,Math.max(.05,1/axes[0]),`${id} preview at ${target}`);
    if (drawn) nearPair(await drawnPlayer(svg,id),metricTarget,Math.max(.05,1/axes[0]),'drawn destination');
    return value;
  }
  if (!touch) {
    await page.mouse.move(...source);
    await page.mouse.down();
    await page.mouse.move(...destination,{ steps: 5 });
    const measured = await preview();
    await page.mouse.up();
    return measured;
  }
  const cdp = await page.context().newCDPSession(page);
  const touchPoint = ([x,y]) => ({ x, y, radiusX: 2, radiusY: 2, id: 1 });
  await cdp.send('Input.dispatchTouchEvent',{ type:'touchStart', touchPoints:[touchPoint(source)] });
  for (let step=1;step<=5;step++) {
    const point = source.map((value,i) => value+(destination[i]-value)*step/5);
    await cdp.send('Input.dispatchTouchEvent',{ type:'touchMove', touchPoints:[touchPoint(point)] });
  }
  const measured = await eventually(preview);
  await cdp.send('Input.dispatchTouchEvent',{ type:'touchEnd', touchPoints:[] });
  await cdp.detach();
  return measured;
}

async function boxLayout(page) {
  const measured = await page.evaluate(() => {
    const range = selector => {
      const { top,bottom } = document.querySelector(selector).getBoundingClientRect();
      return [top,bottom];
    };
    return {
      head:range('.ed-stage-head'), board:range('.ed-court'),
      foot:range('.ed-stage-foot'), strip:range('.ed-strip'),
      viewport:[innerWidth,innerHeight],
    };
  });
  assert.ok(measured.head[1] <= measured.board[0]+1, 'editor toolbar above court');
  assert.ok(measured.board[1] <= measured.foot[0]+1, 'court ends before stage controls');
  assert.ok(measured.foot[1] <= measured.strip[0]+1, 'frame strip follows stage controls');
  return measured;
}

async function verifyViews(page, base, size, results) {
  for (const [court,direction] of [['half','right'],['full','left'],['full','right']]) {
    await openEditor(page,base,'new');
    await page.getByRole('dialog').waitFor();
    await edit(page,`setup-court:${court}`).click();
    if (court==='full') await field(page,'setup-direction').selectOption(direction);
    const choices = {};
    for (const type of ['half','full']) {
      const measure = assertCourt(await measureVisibleCourt(edit(page,`setup-court:${type}`).locator('svg')),type);
      assert.equal(measure.hoops,type==='full'?2:1);
      choices[type]=measure.screen;
    }
    await edit(page,'begin').click();
    const created = await page.evaluate(() => JSON.parse(localStorage.getItem('playlines-v1')).at(-1).draft);
    assert.equal(created.court,court);
    assert.equal(created.direction,direction);
    results.push({ test:'CB-T05.1', size, court, direction, choices, courtSize:assertCourt(await measureVisibleCourt(board(page)),court).screen });
  }

  for (const id of fixtureIds) {
    const { court,direction } = courtFixture(id);
    await openEditor(page,base,id);
    const main = assertCourt(await measureVisibleCourt(board(page)),court);
    const strip = [];
    for (const thumb of await page.locator('.ed-frame-court svg').all()) {
      await thumb.scrollIntoViewIfNeeded();
      strip.push(assertCourt(await measureVisibleCourt(thumb),court).screen);
    }
    await chooseFrame(page,2);
    await edit(page,'edit-action:0').click();
    await edit(page,'action-preview').click();
    const action = assertCourt(await measureVisibleCourt(board(page)),court);
    await chooseFrame(page,4);
    await edit(page,'edit-event').click();
    await edit(page,'event-preview:contact').click();
    assert.equal(await board(page).getAttribute('data-event-phase'),'contact');
    const event = assertCourt(await measureVisibleCourt(board(page)),court);
    results.push({ test:'CB-T05.2', size, court, direction, main:main.screen, strip, action:action.screen, event:event.screen });
    if ((size==='D' && court==='half' && direction==='right') || (size!=='D' && court==='full' && direction==='left')) {
      await board(page).scrollIntoViewIfNeeded();
      await screenshot(page,`CB-T05.2-${court}-${direction}-${size}.png`);
    }

    await edit(page,'tool:move').click();
    await field(page,'scenario').selectOption('alternate');
    await chooseFrame(page,1);
    await edit(page,'select:d5').click();
    const next = size==='D'?{ width:1150,height:800 }:viewports[size==='P'?'L':'P'];
    await page.setViewportSize(next);
    assert.equal(await field(page,'scenario').inputValue(),'alternate');
    assert.equal(await edit(page,'frame:1').getAttribute('aria-current'),'step');
    assert.match(await edit(page,'select:d5').getAttribute('class'), /active/);
    const rotated=assertCourt(await measureVisibleCourt(board(page)),court);
    const layout=await boxLayout(page);
    const destination=[25,66];
    await dragOnBoard(page,court,'d5',destination,size!=='D');
    const saved=(await rows(page,id)).draft.scenarios[1].frames[1];
    nearPair(position(saved,'d5'),destination,.3,'drag after rotation');
    results.push({ test:'CB-T05.3', size, court, direction, next, viewport:layout.viewport, screen:rotated.screen, layout });
    await page.setViewportSize(viewports[size]);
  }
}

async function saveAs(page,title) {
  await edit(page,'save').click();
  await page.locator('[name="title"]').fill(title);
  await page.getByRole('button',{name:'保存战术',exact:true}).click();
}

async function savedFormal(page,id,title) {
  return eventually(async () => {
    const response=(await rows(page,id)).formal;
    assert.equal(response?.title,title,await page.getByRole('dialog').count()?await page.getByRole('dialog').innerText():'Formal title');
    return response;
  });
}

async function rosterDrop(page,court,id,point) {
  const roster=page.locator(`[data-roster="${id}"]`);
  await roster.scrollIntoViewIfNeeded();
  await board(page).scrollIntoViewIfNeeded();
  const { x,y,width,height }=await roster.boundingBox();
  const target=await onScreen(board(page),meters(point,court));
  await page.mouse.move(x+width/2,y+height/2);
  await page.mouse.down();
  await page.mouse.move(x+width/2+12,y+height/2,{steps:3});
  await page.mouse.move(...target,{steps:8});
  await page.mouse.move(...target);
  await page.mouse.up();
}

async function placement(page,base,size,results) {
  const touch=size!=='D';
  await openEditor(page,base,'new');
  await edit(page,'begin').click();
  const id=await page.evaluate(() => JSON.parse(localStorage.getItem('playlines-v1')).at(-1).id);
  await edit(page,'select:o1').click();
  await clickAt(page,'half',[20,35],touch);
  const placed=position((await rows(page,id)).draft.frames[0],'o1');
  nearPair(placed,[20,35],.3,'click placement');
  results.push({ test:'CB-T12.1', size, entry:'roster-click-place', target:[20,35], stored:placed });
  if (!touch) {
    await rosterDrop(page,'half','o2',[33,61]);
    const dropped=position((await rows(page,id)).draft.frames[0],'o2');
    nearPair(dropped,[33,61],.3,'native HTML roster drag');
    results.push({ test:'CB-T12.1', size, entry:'native-HTML-roster-drop', target:[33,61], stored:dropped });
  }
}

async function editorDownload(page,base,id,play) {
  await go(page,base,'player',id);
  await command(page,'tab','images').click();
  const svg=page.locator('.pl-image-court svg').nth(1);
  const measured=assertCourt(await measureVisibleCourt(svg),play.court);
  const token=player(svg,'d5');
  const point=readPair(await token.getAttribute('data-anchor'));
  const expected=meters(position(play.frames[1],'d5'),play.court);
  nearPair(point,expected,.01,'reopened image point');
  const promised=page.waitForEvent('download');
  await command(page,'export-one').nth(1).click();
  const download=await promised;
  const path=join(evidence,'CB-T12.2-edited-player.png');
  await download.saveAs(path);
  const bytes=await readFile(path);
  const png=await measurePng(page,bytes,measured,play.court,play.direction);
  const ink=await page.evaluate(async ({encoded,xy,view,color})=>{
    const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(encoded),character=>character.charCodeAt(0))],{type:'image/png'}));
    const canvas=document.createElement('canvas');
    canvas.width=bitmap.width;
    canvas.height=bitmap.height;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(bitmap,0,0);
    bitmap.close();
    const [x,y]=xy.map((value,i)=>Math.round((value-view[i])*[canvas.width,canvas.height][i]/view[i+2]));
    const {data}=ctx.getImageData(x-7,y-7,15,15);
    let matches=0;
    for(let i=0;i<data.length;i+=4) if (color.every((value,channel)=>data[i+channel]===value)) matches++;
    return { pixel:[x,y], matches };
  },{encoded:bytes.toString('base64'), xy:expected, view:measured.view, color:[33,105,99]});
  assert.ok(ink.matches>10,'actual PNG has the moved defense player ink at the expected position');
  return { png, ink, path };
}

async function editPoints(page,base,size,results) {
  const touch=size!=='D';
  await placement(page,base,size,results);
  for (const id of fixtureIds) {
    const original=courtFixture(id);
    const {court,direction}=original;
    await page.evaluate(play => PL.saveFormal(play),original);
    await openEditor(page,base,id);
    await chooseFrame(page,1);
    const destinations=[[20,35],[28,75],[18,68]];
    const recorded=[];
    for (const target of destinations) {
      const preview=await dragOnBoard(page,court,'d5',target,touch,{drawn:false});
      const changed=position(frameAt((await rows(page,id)).draft,1),'d5');
      nearPair(changed,target,.3,'persisted drag after release');
      nearPair(readPair(await player(board(page),'d5').getAttribute('data-anchor')),preview,.01,'same press preview and release');
      recorded.push(changed);
      results.push({ test:'CB-T12.1', size, court, direction, entry:touch?'CDP-touch-drag':'mouse-drag', target, preview, stored:changed });
    }
    const beforeUndo=position(frameAt((await rows(page,id)).draft,1),'d5');
    await edit(page,'undo').click();
    const undone=position(frameAt((await rows(page,id)).draft,1),'d5');
    assert.deepEqual(undone,recorded[1],'undo restores the exact prior stored position');
    await edit(page,'redo').click();
    assert.deepEqual(position(frameAt((await rows(page,id)).draft,1),'d5'),beforeUndo);
    results.push({ test:'CB-T12.3', size,court,direction,entry:'undo-redo', undid:undone, redid:beforeUndo });
    if (!touch) {
      await chooseFrame(page,0);
      const edge=position(original.frames[0],'o2');
      const edgeTarget=[edge[0]===0 || edge[0]===100?edge[0]:edge[0]+4,edge[1]===0 || edge[1]===100?edge[1]:edge[1]+5];
      const preview=await dragOnBoard(page,court,'o2',edgeTarget,false,{anchor:true,drawn:false});
      const after=position(frameAt((await rows(page,id)).draft,0),'o2');
      nearPair(after,edgeTarget,.3,'inbound marker drag');
      nearPair(readPair(await board(page).locator('[data-inbound-anchor="o2"]').getAttribute('data-anchor')),preview,.01,'inbound anchor after release');
      results.push({ test:'CB-T12.1',size,court,direction,entry:'inbound-marker',target:edgeTarget,preview,stored:after});
      await edit(page,'undo').click();
    }
    await chooseFrame(page,1);
    await edit(page,'edit-action:0').click();
    await edit(page,'action-draw').click();
    const knot=[51,29];
    await clickAt(page,court,knot,touch);
    await edit(page,'action-draw').click();
    await edit(page,'confirm-action').click();
    const afterKnot=route(frameAt((await rows(page,id)).draft,1),'dribble').points;
    nearPair(afterKnot.at(-2),knot,.3,'clicked motion knot');
    assert.deepEqual(afterKnot.slice(0,3),original.frames[1].actions[0].points.slice(0,3));

    await chooseFrame(page,2);
    await edit(page,'edit-action:0').click();
    await page.getByText('起点、终点与曲线',{exact:true}).click();
    await edit(page,'pick-point:end').click();
    const ballEnd=[66,27];
    await clickAt(page,court,ballEnd,touch);
    if (court==='full') assert.equal(await field(page,'action-goal').inputValue(),'fixed');
    const displayedEnd=readPair(await board(page).locator('[data-action-kind="shot"]').getAttribute('data-action-end'));
    nearPair(displayedEnd,meters(ballEnd,court),.055,'ball endpoint preview');
    await edit(page,'confirm-action').click();
    await edit(page,'review-done').click();

    await chooseFrame(page,4);
    await edit(page,'edit-event').click();
    await edit(page,'pick-point:impact').click();
    const impact=[46,24];
    await clickAt(page,court,impact,touch);
    const displayedImpact=readPair(await board(page).locator('[data-event-marker]').getAttribute('data-contact'));
    nearPair(displayedImpact,meters(impact,court),.055,'event contact preview');
    await edit(page,'confirm-event').click();
    await edit(page,'review-done').click();
    const raw=(await rows(page,id)).draft;
    const shot=route(frameAt(raw,2),'shot');
    const event=frameAt(raw,4).ballEvent;
    nearPair(shot.points.at(-1),ballEnd,.3,'clicked ball route endpoint');
    assert.equal(shot.goal,'fixed');
    assert.deepEqual(shot.control,route(original.frames[2],'shot').control);
    nearPair(event.points.at(-1),impact,.3,'clicked fixed event contact');
    assert.equal(event.anchors.contact,'fixed');
    assert.deepEqual(event.control,original.frames[4].ballEvent.control);
    assert.deepEqual(event.points[0],original.frames[4].ballEvent.points[0]);
    assert.deepEqual(raw.scenarios[1],original.scenarios[1],'other branch content untouched');
    assert.deepEqual(raw.frames[3],{...original.frames[3],review:true},'following rebound retains geometry with the existing review flag');
    assert.deepEqual(raw.frames[1].actions.slice(1),original.frames[1].actions.slice(1),'unrelated screen and other routes unchanged');

    await edit(page,'preview-current').click();
    assertCourt(await measureVisibleCourt(liveBoard(page)),court);
    const playerImpact=readPair(await liveBoard(page).locator('[data-event-marker]').getAttribute('data-contact'));
    nearPair(playerImpact,displayedImpact,.001,'editor and replay have exact same event render anchor');
    await page.getByRole('button',{name:'返回画板',exact:true}).click();
    await board(page).waitFor();
    const title=`编辑坐标 ${size} ${court} ${direction}`;
    await saveAs(page,title);
    const formal=await savedFormal(page,id,title);
    await page.reload();
    assert.deepEqual((await rows(page,id)).formal,formal,'reload retains exact saved values');
    assert.deepEqual(formal.frames,raw.frames,'only metadata changes from draft at save time');
    await openEditor(page,base,id);
    await chooseFrame(page,4);
    assert.deepEqual((await rows(page,id)).formal.frames[4].ballEvent,event);
    nearPair(readPair(await board(page).locator('[data-event-marker]').getAttribute('data-contact')),displayedImpact,.001,'restored editor event anchor');
    const png=size==='D' && court==='half'&&direction==='right'?await editorDownload(page,base,id,formal):null;
    results.push({ test:'CB-T12.2', size,court,direction, knot:afterKnot.at(-2), ballEnd:shot.points.at(-1), impact:event.points.at(-1), previewEnd:displayedEnd, previewImpact:displayedImpact, png });
  }
}

async function editTimeline(page,base,results) {
  const id='court-f1-full-right';
  const original=courtFixture(id);
  await page.evaluate(play=>PL.saveFormal(play),original);
  await openEditor(page,base,id);
  const menu=async action => {
    await edit(page,'frame-menu').click();
    await edit(page,action).click();
  };
  await chooseFrame(page,4);
  await menu('insert');
  let frames=(await rows(page,id)).draft.frames;
  assert.equal(frames.length,6);
  assert.deepEqual(frames[4].ballEvent,original.frames[4].ballEvent);
  assert.equal(frames[5].ballEvent,undefined,'blank frame inherits no event');
  await menu('duplicate');
  frames=(await rows(page,id)).draft.frames;
  assert.equal(frames.length,7);
  assert.equal(frames[6].ballEvent,undefined,'duplicate blank frame cannot revive prior event');
  await menu('earlier');
  const ordered=(await rows(page,id)).draft.frames;
  assert.deepEqual(ordered.map(({id})=>id),[...frames.slice(0,5).map(({id})=>id),frames[6].id,frames[5].id]);
  assert.equal(ordered.filter(({ballEvent})=>ballEvent?.kind==='interception').length,1);
  assert.deepEqual(ordered[4].ballEvent,frames[4].ballEvent);
  await chooseFrame(page,4);
  await menu('later');
  await saveAs(page,'顺序冲突需阻止保存');
  assert.match(await page.getByRole('dialog').innerText(),/需要核对/);
  assert.deepEqual((await rows(page,id)).formal,original);
  results.push({ test:'CB-T12.3', size:'D', court:'full', direction:'right', entry:'insert-duplicate-reorder', ids:ordered.map(({id})=>id), blocked:'event moved after a frame with incompatible possession' });
}

async function touchBoardScroll(page,base,results) {
  const id='court-f1-half-right';
  const original=courtFixture(id);
  for (const viewport of [viewports.P,{width:568,height:240}]) {
    await page.setViewportSize(viewport);
    await page.evaluate(play=>PL.saveFormal(play),original);
    await openEditor(page,base,id);
    const stage=page.locator('.ed-court');
    await stage.scrollIntoViewIfNeeded();
    const {x,y}=await stage.evaluate(element=>{
      const box=element.getBoundingClientRect();
      return { x:box.left+8, y:Math.min(box.bottom,visualViewport.height)-14 };
    });
    const scroll=()=>page.evaluate(()=>{
      const panel=document.querySelector('.page-scroll');
      return panel && getComputedStyle(panel).overflowY==='auto' ? panel.scrollTop : window.scrollY;
    });
    const before=await scroll();
    const target=offset=>[{x,y:y-offset,id:1}];
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:target(0)});
    for (const offset of [20,40,60,80,100]) {
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:target(offset)});
      await page.waitForTimeout(20);
    }
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await cdp.detach();
    const after=await eventually(async()=>{
      const value=await scroll();
      assert.ok(value>=before+45,'Touch pan beginning on empty court scrolls toward editor tools');
      await page.waitForTimeout(90);
      near(await scroll(),value,1,'Native page pan has settled');
      return value;
    });
    assert.equal((await rows(page,id)).draft,null,'Touch pan does not move or select a player');
    const destination=[25,67];
    await dragOnBoard(page,'half','d5',destination,true);
    const stored=position(frameAt((await rows(page,id)).draft,0),'d5');
    nearPair(stored,destination,.3,'Player keeps native drag while blank court is scrollable');
    results.push({test:'CB-T12.1',entry:'blank-court-pan-then-touch-drag',viewport,before,after,stored});
  }
}

async function copyLesson(page,base,lessonId,params) {
  await go(page,base,'player',lessonId,params);
  const source=await page.evaluate(id=>PL.getPlay(id),lessonId);
  await command(page,'copy').click();
  await page.waitForURL('**#editor?*');
  const id=new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
  return { id,source };
}

function sourceIndex(source,frame,kind) {
  const index=source.frames[frame].actions.findIndex(action=>action.kind===kind);
  assert.ok(index>=0,`Missing ${kind} on ${source.id} frame ${frame+1}`);
  return index;
}

async function sourceFidelity(page,base,results) {
  const cases=[
    { lesson:'fiba-serbia-box-one-reversal', index:7, kind:'pass', witness:'d4' },
    { lesson:'nba-suns-spain-roll', index:5, kind:'screen', witness:'d4' },
    { lesson:'fiba-france-hedge-recover-block', index:11, kind:'block', witness:'o1' },
  ];
  for (const {lesson,index,kind,witness} of cases) {
    const {id,source}=await copyLesson(page,base,lesson);
    const stored=(await rows(page,id)).draft;
    const expected=kind==='block'?stored.frames[index].ballEvent:route(stored.frames[index],kind);
    assert.ok(expected,'source fixture has the named content');
    assert.equal(stored.caseRef.title,source.title);
    assert.deepEqual(stored.caseRef.game,source.game);
    assert.deepEqual(stored.caseRef.source,source.source);
    await chooseFrame(page,index);
    if (kind==='block') {
      await edit(page,'edit-event').click();
      await edit(page,'confirm-event').click();
    } else {
      const actionIndex=sourceIndex(stored,index,kind);
      await edit(page,`edit-action:${actionIndex}`).click();
      if (kind==='screen') await edit(page,'confirm-screen').click();
      else await edit(page,'confirm-action').click();
    }
    const confirmed=(await rows(page,id)).draft.frames[index];
    assert.deepEqual(kind==='block'?confirmed.ballEvent:route(confirmed,kind),expected,'no-op confirm preserves independent geometry');
    const current=position(confirmed,witness);
    const target=[current[0]+(current[0]>75?-8:8),current[1]+(current[1]>70?-8:8)];
    await edit(page,'tool:move').click();
    await dragOnBoard(page,stored.court,witness,target,false,{drawn:false});
    const title=`保真另存 ${kind}`;
    await saveAs(page,title);
    const formal=await savedFormal(page,id,title);
    const revised=formal.frames[index];
    assert.deepEqual(kind==='block'?revised.ballEvent:route(revised,kind),expected,'bystander edit preserves the independent geometry');
    assert.deepEqual(formal.caseRef,stored.caseRef);
    assert.deepEqual(await page.evaluate(id=>PL.getPlay(id),lesson),source,'teaching data stay unchanged');
    results.push({ test:'CB-T13.2', lesson, frame:confirmed.id, kind, witness, fixed:expected.points, control:expected.control, source:formal.caseRef.referenceUrl });
  }

  const branch=await page.evaluate(() => {
    const lesson=PL.teaching.find(({scenarios})=>scenarios?.length>1);
    return lesson && { id:lesson.id,scenario:lesson.scenarios[1] };
  });
  assert.ok(branch,'a teaching fixture is required for the branch-copy path');
  await go(page,base,'player',branch.id);
  await command(page,'scenario',branch.scenario.id).click();
  await command(page,'copy').click();
  await page.waitForURL('**#editor?*');
  const branchCopyId=new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
  const branchCopy=(await rows(page,branchCopyId)).draft;
  assert.deepEqual(branchCopy.frames.map(({id,title})=>[id,title]),branch.scenario.frames.map(({id,title})=>[id,title]));
  results.push({ test:'CB-T13.2', entry:'selected-teaching-scenario-copy', lesson:branch.id, scenario:branch.scenario.id, ids:branchCopy.frames.map(({id})=>id) });
}

async function reviewFidelity(page,base,results) {
  const lesson='fiba-serbia-box-one-reversal';
  const {id,source}=await copyLesson(page,base,lesson);
  await saveAs(page,'原始讲解与出手');
  const original=await savedFormal(page,id,'原始讲解与出手');
  await openEditor(page,base,id);
  await chooseFrame(page,7);
  await edit(page,`edit-action:${sourceIndex(original,7,'pass')}`).click();
  await field(page,'action-target').selectOption('o3');
  await edit(page,'confirm-action').click();
  await saveAs(page,'此处应提示待复核');
  assert.match(await page.getByRole('dialog').innerText(),/第 8 帧需要核对/);
  assert.deepEqual((await rows(page,id)).formal,original);
  const pending=(await rows(page,id)).draft;
  assert.equal(pending.frames[7].ball,'o3');
  await page.reload();
  assert.deepEqual((await rows(page,id)).draft,pending,'reload restores independent pending draft');
  assert.deepEqual((await rows(page,id)).formal,original,'formal remains previous snapshot');

  for (let i=7;i<=10;i++) {
    await chooseFrame(page,i);
    await field(page,'note').fill(i===7?'原点回传，3 号接管球权。':'3 号持球，观察防守阵型。');
    if (await edit(page,'review-done').count()) await edit(page,'review-done').click();
  }
  await chooseFrame(page,11);
  assert.ok(await edit(page,'review-done').isDisabled());
  await edit(page,`edit-action:${sourceIndex(original,11,'shot')}`).click();
  await field(page,'action-player').selectOption('o3');
  await edit(page,'confirm-action').click();
  const note='3 号接续持球并完成出手。';
  await field(page,'note').fill(note);
  await edit(page,'review-done').click();
  await saveAs(page,'已复核回传与出手');
  const saved=await savedFormal(page,id,'已复核回传与出手');
  assert.deepEqual(route(saved.frames[7],'pass').points[0],route(original.frames[7],'pass').points[0]);
  assert.equal(saved.frames[7].ball,'o3');
  assert.equal(saved.frames[11].ball,null);
  assert.equal(saved.frames[11].ballEvent.from,'o3');
  assert.deepEqual(saved.caseRef,original.caseRef);
  assert.deepEqual(await page.evaluate(id=>PL.getPlay(id),lesson),source);
  await go(page,base,'player',id);
  await command(page,'jump').nth(11).click();
  assert.equal(await page.locator('[data-ui="comment-note"]').textContent(),note);
  for (const tab of ['images','steps','text']) {
    await command(page,'tab',tab).click();
    assert.match(await page.locator('[data-ui="view"]').textContent(),/3 号接续持球并完成出手/);
  }
  await command(page,'tab','images').click();
  const png=page.waitForEvent('download');
  await command(page,'export-one').nth(11).click();
  const file=await png;
  const path=join(evidence,'CB-T13.3-repaired.png');
  await file.saveAs(path);
  const svg=page.locator('.pl-image-court svg').nth(11);
  const measure=assertCourt(await measureVisibleCourt(svg),saved.court);
  assert.equal(await svg.locator('[data-action-kind="shot"]').getAttribute('data-action-player'),'o3');
  const raster=await measurePng(page,await readFile(path),measure,saved.court,saved.direction);
  results.push({ test:'CB-T13.3', entry:'possession-conflict-repair', lesson, original:original.frames[11].ballEvent, repaired:saved.frames[11].ballEvent, note, path, raster });
}

export async function exerciseCourtEditor(browser,base=process.env.PLAYLINES_URL || 'http://127.0.0.1:4317/') {
  const results=[];
  try {
    for (const size of ['D','P','L']) {
      const {context,page}=await openPage(browser,base,size);
      try {
        await verifyViews(page,base,size,results);
        await editPoints(page,base,size,results);
        if (size==='D') {
          await editTimeline(page,base,results);
          await sourceFidelity(page,base,results);
          await reviewFidelity(page,base,results);
        }
        if (size==='P') await touchBoardScroll(page,base,results);
      } finally {
        await context.close();
      }
    }
    console.log(`Court editor checks PASS — ${results.length} measured combinations for CB-T05, CB-T12 and CB-T13.2–3`);
    return results;
  } finally {
    await resultFile('court-editor.json',results);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const browser=await launchBrowser();
  try {
    await exerciseCourtEditor(browser);
  } finally {
    await browser.close();
  }
}
