import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { launchBrowser } from './playwright.mjs';

const root=new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4477/');
const viewports={desktop:{width:1440,height:900},portrait:{width:390,height:844},landscape:{width:844,height:390}};
const view=process.env.PLAYLINES_HC_VIEW || 'desktop';
const output=process.env.PLAYLINES_QA_OUT || 'test-results/half-court/editor-controls';
const o09='hc-v1-ar-01';
const ed=(p,name)=>p.locator(`[data-ed="${name}"]`);
const field=(p,name)=>p.locator(`[data-field="${name}"]`);
const tap=(node)=>view==='desktop'?node.click():node.tap();
const idOf=p=>new URLSearchParams(new URL(p.url()).hash.split('?')[1]).get('id');
const stored=p=>p.evaluate(id=>PL.getDraft(id),idOf(p));
const hoverCourt=p=>p.locator('.ed-court');
const diagnostics=p=>p.locator('.ed-validation');
const results=[];
await mkdir(output,{recursive:true});
const browser=await launchBrowser();
const targetURL=(hash)=>new URL(hash,root).href;

async function newContext() {
  return browser.newContext({viewport:viewports[view],hasTouch:view!=='desktop',isMobile:view!=='desktop'});
}
async function archive(p,name) {
  const file=`${view}-${name}.png`;
  await p.screenshot({path:join(output,file),fullPage:true});
  return file;
}
async function test(id, task) {
  const context=await newContext();
  const p=await context.newPage();
  const observed={id,viewport:viewports[view],artifacts:[]};
  const shot=async suffix=>observed.artifacts.push(await archive(p,`${id}-${suffix}`));
  try {
    const response=await p.goto(root.href,{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200);
    observed.build=await p.locator('meta[name="playlines-build"]').getAttribute('content');
    Object.assign(observed,{status:'PASS',actual:await task(p,context,shot)});
  } catch (error) {
    Object.assign(observed,{status:'FAIL',error:error.message});
    await shot('FAIL').catch(()=>{});
  } finally {
    results.push(observed);
    console.log(id,view,observed.status);
    await context.close();
  }
}
async function openNew(p) {
  await p.goto(targetURL('#editor?id=new'),{waitUntil:'domcontentloaded'});
  await tap(ed(p,'begin'));
  await p.locator('.ed-stage').waitFor();
}
async function copy(p,id=o09) {
  await p.goto(targetURL(`#player?id=${id}&restart=1`),{waitUntil:'domcontentloaded'});
  await tap(p.locator('[data-command="copy"]'));
  await p.waitForURL('**/#editor?**');
  await p.locator('.ed-stage').waitFor();
}

try {
  await test('HC-07-opening-turn',async(p,_context,shot)=>{
    await openNew(p);
    const initial=await stored(p);
    assert.equal(initial.animationVersion,'half-court-v1');
    for (const count of [3,4]) {
      await tap(ed(p,`suggest-opening:${count}`));
      await p.getByRole('heading',{name:'预览开场站位'}).waitFor();
      await tap(ed(p,'confirm-opening'));
      const saved=await stored(p);
      assert.equal(saved.opening.weakSide.length,5-count);
      assert.equal(saved.responsibilities.length,5);
      assert.equal(saved.frames[0].ball,'o1');
      assert.match(await diagnostics(p).innerText(),/检查通过/);
    }
    const before=await stored(p);
    await field(p,'direction').selectOption('left');
    await p.getByRole('heading',{name:'预览攻筐变更'}).waitFor();
    await tap(ed(p,'close-modal'));
    assert.equal((await stored(p)).direction,'right');
    await field(p,'direction').selectOption('left');
    await tap(ed(p,'confirm-turn'));
    const rotated=await stored(p);
    assert.equal(rotated.direction,'left');
    for (const original of before.frames[0].players) {
      const turned=rotated.frames[0].players.find(({id})=>id===original.id);
      assert.ok(Math.abs(turned.x+original.x-100)<1e-9 && Math.abs(turned.y+original.y-100)<1e-9);
    }
    await shot('left');
    return {versions:[initial.animationVersion],rightOpening:before.opening,leftOpening:rotated.opening,
      actors:rotated.frames[0].players.map(({id})=>id),frame:rotated.frames[0].id};
  });
  await test('HC-09-screen-route',async(p,_context,shot)=>{
    await copy(p);
    const baseline=await stored(p);
    const screen=baseline.screens[0];
    await tap(ed(p,'frame:1'));
    await tap(ed(p,'select:o4'));
    await hoverCourt(p).focus();
    await p.keyboard.press('ArrowRight');
    assert.deepEqual((await stored(p)).screens,baseline.screens);
    await tap(ed(p,'undo'));
    await tap(ed(p,`select-screen:${screen.id}`));
    const settings=p.getByRole('region',{name:'掩护屏'}).locator('[aria-label="掩护屏设置"]');
    await settings.locator('[data-screen-field="rotation"]').fill('24.2');
    await tap(ed(p,'update-screen:apply'));
    const changed=(await stored(p)).screens[0];
    assert.notDeepEqual(changed.tangent,screen.tangent);
    assert.deepEqual(changed.center,screen.center);
    await tap(ed(p,'undo'));
    assert.deepEqual((await stored(p)).screens,baseline.screens);
    await tap(ed(p,'redo'));
    assert.deepEqual((await stored(p)).screens[0],changed);
    await tap(ed(p,`select-screen:${screen.id}`));
    await tap(ed(p,'update-screen:hide'));
    assert.equal((await stored(p)).screens[0].hidden,true);
    assert.equal(await hoverCourt(p).locator('[data-review-screen]').count(),0);
    await tap(ed(p,'frame:3'));
    const lineIndex=baseline.frames[3].actions.findIndex(action=>action.kind==='over');
    await tap(ed(p,`line-style:${lineIndex}`));
    assert.equal((await stored(p)).frames[3].actions[lineIndex].lineStyle,'dashed');
    await tap(ed(p,`line-detach:${lineIndex}`));
    const detached=(await stored(p)).frames[3];
    assert.deepEqual(detached.players,baseline.frames[3].players);
    assert.equal(detached.actions[lineIndex].hidden,true);
    assert.equal(detached.annotations[0].independent,true);
    await tap(ed(p,'remove-action:annotation.0'));
    assert.deepEqual((await stored(p)).frames[3].annotations,[]);
    assert.equal((await stored(p)).frames[3].actions[lineIndex].hidden,true);
    await p.reload({waitUntil:'domcontentloaded'});
    await hoverCourt(p).waitFor();
    const restored=await stored(p);
    assert.equal(restored.screens[0].hidden,true);
    assert.equal(restored.frames[3].actions[lineIndex].lineStyle,'dashed');
    await shot('reopened');
    return {screenBefore:screen,screenAfter:restored.screens[0],runner:restored.frames[3].actions[lineIndex].player};
  });
  await test('HC-08-coverage',async(p,_context,shot)=>{
    const sample=[['switch','roll'],['over','pop'],['under','holder-shot'],
      ['hedge','short-roll'],['drop','roll'],['trap','short-roll']];
    const results=[];
    for (const [coverage,outcome] of sample) {
      await openNew(p);
      await tap(ed(p,'insert-template'));
      await field(p,'template-id').selectOption('screen-drill');
      await field(p,'template-coverage').selectOption(coverage);
      await field(p,'template-outcome').selectOption(outcome);
      await tap(ed(p,'confirm-template'));
      const draft=await stored(p);
      assert.equal(draft.responsibilities[0].kind,coverage);
      assert.equal(draft.frames.at(-1).ball,null);
      assert.equal(draft.frames.find(frame=>frame.ballEvent?.kind==='shot')?.ballEvent.from,outcome==='holder-shot'?'o1':'o2');
      assert.equal(await p.evaluate(id=>PL.validateAnimation(PL.getDraft(id)).passed,idOf(p)),true);
      await tap(ed(p,'frame:2'));
      await shot(coverage);
      results.push({coverage,outcome,opening:draft.frames[0].players,
        defenders:draft.frames.slice(2).map(frame=>frame.players.filter(player=>['d1','d2'].includes(player.id))),
        ball:draft.frames.map(frame=>frame.ball)});
    }
    assert.ok(results.every(item=>JSON.stringify(item.opening)===JSON.stringify(results[0].opening)));
    assert.equal(new Set(results.map(item=>JSON.stringify(item.defenders))).size,6);
    return results;
  });
  await test('HC-09-route-endpoint',async(p,_context,shot)=>{
    await openNew(p);
    await tap(ed(p,'suggest-opening:3'));
    await tap(ed(p,'confirm-opening'));
    await tap(ed(p,'add').first());
    await tap(ed(p,'select:o4'));
    await hoverCourt(p).focus();
    await p.keyboard.press('Shift+ArrowLeft');
    await tap(ed(p,'tool:route'));
    await tap(ed(p,'confirm-action'));
    const first=await stored(p);
    const [a,b]=first.frames[1].actions[0].points;
    await tap(ed(p,'tool:move'));
    await hoverCourt(p).focus();
    await p.keyboard.press('Shift+ArrowDown');
    const moved=await stored(p);
    const [anchor,c]=moved.frames[1].actions[0].points;
    assert.deepEqual(anchor,a);
    assert.notDeepEqual(c,b);
    assert.equal(moved.frames[1].actions[0].points.length,2);
    await tap(ed(p,'edit-action:0'));
    await tap(ed(p,'action-draw'));
    const svg=hoverCourt(p).locator('svg');
    await svg.scrollIntoViewIfNeeded();
    const [x,y]=await svg.evaluate((root,b)=>{
      const [x,y]=PL.projectCourtPoint(b,'half');
      const projected=new DOMPoint(x,y).matrixTransform(root.getScreenCTM());
      return [projected.x,projected.y];
    },b);
    if(view==='desktop') await p.mouse.click(x,y);
    else await p.touchscreen.tap(x,y);
    await tap(ed(p,'confirm-action'));
    const explicit=(await stored(p)).frames[1].actions[0].points;
    assert.equal(explicit.length,3);
    assert.deepEqual(explicit[0],a);
    assert.deepEqual(explicit[2],c);
    assert.ok(Math.hypot(explicit[1][0]-b[0],explicit[1][1]-b[1])<.2);
    await shot('explicit-via');
    return {a,b,c,direct:moved.frames[1].actions[0].points,via:explicit};
  });
  await test('HC-13-hidden-branch',async(p,_context,shot)=>{
    await copy(p);
    await tap(ed(p,'frame:4'));
    await tap(ed(p,'branch'));
    await p.locator('[name="branchName"]').fill('侧翼处理');
    await tap(p.getByRole('button',{name:'创建情景'}));
    const branch=(await stored(p)).scenarios[1];
    await tap(ed(p,'add').first());
    await tap(ed(p,'tool:ball'));
    await field(p,'set-ball').selectOption('o5');
    await field(p,'scenario').selectOption('main');
    const tested=await p.evaluate(id=>PL.validateAnimation(PL.getDraft(id)),idOf(p));
    assert.equal(tested.passed,false);
    assert.ok(tested.issues.some(issue=>issue.branch===branch.id && issue.code==='ball.unexplained_transfer'));
    await tap(ed(p,'save'));
    await tap(p.getByRole('button',{name:'保存战术',exact:true}));
    assert.equal(await p.getByRole('dialog').count(),1);
    assert.match(await p.getByRole('dialog').innerText(),/必须有对应球权事件/);
    await shot('blocked-save');
    return {branch:branch.id,issues:tested.issues.filter(issue=>issue.branch===branch.id)};
  });
  await test('HC-14-template',async(p,_context,shot)=>{
    await openNew(p);
    await tap(ed(p,'insert-template'));
    await field(p,'template-id').selectOption('CT-04');
    await ed(p,'confirm-template').waitFor();
    assert.equal(await field(p,'template-id').locator('option[value^="CT-"]').count(),21);
    await tap(ed(p,'close-modal'));
    assert.equal((await stored(p)).frames.length,1);
    await tap(ed(p,'insert-template'));
    await field(p,'template-id').selectOption('CT-04');
    await field(p,'template-role:o1').selectOption('o4');
    await tap(ed(p,'confirm-template'));
    assert.equal((await stored(p)).frames[0].ball,'o4');
    assert.equal((await stored(p)).screens[0].beneficiary,'o4');
    await tap(ed(p,'frame:2'));
    await tap(ed(p,'save-calibration'));
    await field(p,'calibration-name').fill('个人调整示意');
    await tap(ed(p,'confirm-calibration'));
    await p.reload({waitUntil:'domcontentloaded'});
    await hoverCourt(p).waitFor();
    await tap(ed(p,'insert-template'));
    await field(p,'template-id').getByRole('option',{name:'个人调整示意'}).waitFor({state:'attached'});
    assert.equal(await ed(p,'confirm-template').isDisabled(),true);
    await shot('recovered-personal-template');
    return p.evaluate(()=>JSON.parse(localStorage.getItem('playlines-personal-action-templates-v1'))
      .map(({id,title,templateVersion,play})=>({id,title,templateVersion,frames:play.frames.length})));
  });
  await test('HC-15-revision',async(p,c,shot)=>{
    await copy(p);
    const original=idOf(p);
    const alternate=await c.newPage();
    await alternate.goto(p.url(),{waitUntil:'domcontentloaded'});
    await field(alternate,'note').waitFor();
    await field(p,'note').fill('标签页甲的版本');
    await field(alternate,'note').fill('标签页乙的未保存版本');
    assert.equal((await stored(p)).frames[0].note,'标签页甲的版本');
    assert.equal(await field(alternate,'note').inputValue(),'标签页乙的未保存版本');
    await ed(alternate,'save-conflict-copy').waitFor();
    await tap(ed(alternate,'save-conflict-copy'));
    await alternate.waitForURL(url=> !url.hash.includes(original) && url.hash.startsWith('#editor?'));
    assert.notEqual(idOf(alternate),original);
    assert.equal((await stored(alternate)).frames[0].note,'标签页乙的未保存版本');
    assert.equal((await stored(p)).frames[0].note,'标签页甲的版本');
    await shot('retained-source');
    return {original,copy:idOf(alternate),originalNote:(await stored(p)).frames[0].note,copyNote:(await stored(alternate)).frames[0].note};
  });
  await test('HC-15-quota',async(p,_context,shot)=>{
    await copy(p);
    const original=idOf(p);
    const newNote='存储失败时仍可恢复的改动';
    await p.evaluate(()=>{
      window.originalSetItem=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value) {
        if (key==='playlines-v1') throw new DOMException('QA quota fixture','QuotaExceededError');
        return window.originalSetItem.call(this,key,value);
      };
    });
    await field(p,'note').fill(newNote);
    assert.match(await p.locator('.ed-save-state').innerText(),/草稿保存失败/);
    assert.notEqual((await stored(p)).frames[0].note,newNote);
    assert.equal(await field(p,'note').inputValue(),newNote);
    await shot('draft-write-error');
    await p.evaluate(()=>{Storage.prototype.setItem=window.originalSetItem});
    await tap(ed(p,'retry-draft'));
    assert.equal((await stored(p)).frames[0].note,newNote);
    await p.evaluate(id=>{
      Storage.prototype.setItem=function(key,value) {
        if (key==='playlines-v1' && JSON.parse(value).find(row=>row.id===id)?.formal) {
          throw new DOMException('QA formal quota fixture','QuotaExceededError');
        }
        return window.originalSetItem.call(this,key,value);
      };
    },original);
    await tap(ed(p,'save'));
    await tap(p.getByRole('button',{name:'保存战术',exact:true}));
    assert.match(await p.getByRole('dialog').innerText(),/保存暂未完成/);
    assert.equal((await stored(p)).frames[0].note,newNote);
    assert.equal(await p.evaluate(id=>PL.getPlay(id) ?? null,original),null);
    await shot('formal-write-error');
    await p.evaluate(()=>{Storage.prototype.setItem=window.originalSetItem});
    await tap(p.getByRole('button',{name:'重试保存',exact:true}));
    await p.waitForURL('**/#personal');
    const retained=await p.evaluate(id=>PL.getPlay(id),original);
    assert.equal(retained.frames[0].note,newNote);
    return {draftOverQuota:true,formalOverQuota:true,retainedNote:retained.frames[0].note};
  });
  await test('HC-14-historical-upgrade',async(p,_context,shot)=>{
    const original=await p.evaluate(()=>{
      const source=PL.getPlay('roll');
      const draft={...source,id:'editor-history-source',side:'personal',title:'历史画板副本'};
      PL.saveDraft(draft);
      PL.go('editor',{id:draft.id});
      return draft;
    });
    await hoverCourt(p).waitFor();
    assert.equal((await stored(p)).animationVersion,undefined);
    await tap(ed(p,'upgrade'));
    await tap(ed(p,'close-modal'));
    assert.equal(idOf(p),original.id);
    assert.deepEqual((await stored(p)).frames,original.frames);
    await tap(ed(p,'upgrade'));
    await tap(ed(p,'confirm-upgrade'));
    await p.waitForURL(url=>url.hash.startsWith('#editor?') && !url.hash.includes(original.id));
    const upgraded=await stored(p);
    assert.equal(upgraded.animationVersion,'half-court-v1');
    const old=await p.evaluate(id=>PL.getDraft(id),original.id);
    assert.deepEqual(old.frames,original.frames);
    assert.equal(old.animationVersion,undefined);
    await shot('separate-upgrade');
    return {origin:old.id,fork:upgraded.id,originMode:old.timeMode,forkMode:upgraded.timeMode,
      oldPoints:old.frames.map(frame=>frame.t),newPoints:upgraded.frames.map(frame=>frame.t)};
  });
} finally {
  await writeFile(join(output,`${view}-result.json`),JSON.stringify(results,null,2)+'\n');
  await browser.close();
}
assert.ok(results.every(result=>result.status==='PASS'));
