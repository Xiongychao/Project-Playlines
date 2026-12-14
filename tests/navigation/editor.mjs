import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { httpHost } from '../court-host.mjs';
import { meters } from '../court-checks.mjs';
import { eventually, launchBrowser } from '../playwright.mjs';
import { sampleRecords, seed } from './fixtures.mjs';

const sizes={ D:{width:1440,height:900}, P:{width:390,height:844}, L:{width:844,height:390} };
const ed=(page,name)=>page.locator(`[data-ed="${name}"]`).first();
const field=(page,name)=>page.locator(`[data-field="${name}"]`);
const cmd=(page,name)=>page.locator(`[data-command="${name}"]`).first();
const back=page=>page.locator('.page-navigation [data-nav-back]');
const home=page=>page.locator('[data-nav-home]:visible').first();
const dialog=(page,name)=>page.getByRole('dialog',{name,exact:true});
const stage=page=>page.locator('.ed-court svg');
const view=(page)=>new URL(page.url()).hash.slice(1).split('?')[0]||'personal';
const id=(page)=>new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
const historyLength=page=>page.evaluate(()=>history.length);
const visibleTitle=page=>page.locator('h1').first().innerText();
const noteMarker='具名故障草稿';
const routeURL=(origin,hash)=>new URL('#'+hash,origin).href;
const rows=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('playlines-v1')||'[]'));
const formal=async(page,key='qa-pnr')=>(await rows(page)).find(row=>row.id===key)?.formal;
const notes=async (page,key='qa-pnr')=>(await rows(page)).find(row=>row.id===key)?.draft?.scenarios[0].frames[2].note;

function near(actual,expected,tolerance,label) {
  assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} vs ${expected}`);
}

async function press(locator,mobile) {
  return mobile?locator.tap():locator.click();
}

async function ready(page, expected) {
  await eventually(()=>assert.equal(view(page),expected));
  if(expected==='editor') await stage(page).waitFor();
  if(expected==='player') await page.locator('[data-ui="board"]').waitFor();
}

async function travel(page,direction) {
  await page.evaluate(direction=>history[direction](),direction);
}

async function capture(page,ctx,name) {
  const filename=`editor-${ctx.mode}-${name}.png`;
  await page.screenshot({path:join(ctx.output,filename),animations:'disabled'});
  return filename;
}

async function addFault(context) {
  await context.addInitScript(marker=>{
    const set=Storage.prototype.setItem;
    window.failDraftWrite=false;
    Storage.prototype.setItem=function(key,value) {
      if (window.failDraftWrite && key==='playlines-v1') {
        const record=JSON.parse(value).find(row=>row.id==='qa-pnr');
        if (record?.draft?.scenarios?.[0]?.frames?.[2]?.note.includes(marker)) {
          throw new DOMException('Test draft storage fault','QuotaExceededError');
        }
      }
      return set.call(this,key,value);
    };
  },noteMarker);
}

async function openRecordEditor(page,ctx) {
  if (new URL(page.url()).origin!==new URL(ctx.origin).origin || view(page)!=='personal') {
    await page.goto(routeURL(ctx.origin,'personal'));
  }
  await press(page.getByRole('link',{name:'验收挡拆，打开回放',exact:true}),ctx.mobile);
  await ready(page,'player');
  await press(cmd(page,'edit'),ctx.mobile);
  await ready(page,'editor');
  assert.equal(id(page),'qa-pnr');
}

async function setupCancel(ctx) {
  const destinations={
    personal:['personal','返回我的战术'],
    teaching:['teaching','返回教学库'],
    agent:['agent','返回战术 Agent'],
    'personal-player':['player?id=qa-pnr','返回战术回放'],
    'teaching-player':['player?id=roll','返回教学回放'],
    legend:['legend','返回场上标识'],
  };
  const sources=ctx.mobile?['personal','teaching','agent']:Object.keys(destinations);
  const samples=[];
  for (const source of sources) {
    const [route,label]=destinations[source];
    const {page,context}=await ctx.page();
    try {
      await page.goto(routeURL(ctx.origin,route));
      const state=await captureSourceState(page,source);
      const original=await rows(page);
      for (const method of ['button','Escape']) {
        await press(page.locator('a.top-new:visible, .page-mobile-tools a:visible'),ctx.mobile);
        await dialog(page,'开始画战术').waitFor();
        const before=await historyLength(page);
        if (method==='button') await press(dialog(page,'开始画战术').getByRole('button',{name:'取消新建'}),ctx.mobile);
        else await page.keyboard.press('Escape');
        await ready(page,route.split('?')[0]);
        await eventually(async()=>assert.deepEqual(await readSourceState(page,source),state));
        assert.deepEqual(await rows(page),original);
        assert.equal(await historyLength(page),before);
        const focus=await page.evaluate(()=>document.activeElement.matches('a.top-new'));
        if (!ctx.mobile) assert.equal(focus,true,'Closing setup returns its trigger’s keyboard focus');
        samples.push({source,method,url:page.url(),state,focus});
      }
      await press(page.locator('a.top-new:visible, .page-mobile-tools a:visible'),ctx.mobile);
      await press(ed(page,'begin'),ctx.mobile);
      assert.equal((await back(page).innerText()).trim(),label);
      await press(back(page),ctx.mobile);
      await ready(page,route.split('?')[0]);
      assert.equal((await rows(page)).filter(row=>row.formal).length,original.filter(row=>row.formal).length);
      samples.push({source,method:'confirmed-source-back',label});
    } finally { await context.close(); }
  }

  for (const direct of ['editor?id=new','editor']) {
    const {page,context}=await ctx.page();
    try {
      await page.goto(routeURL(ctx.origin,direct));
      await press(dialog(page,'开始画战术').getByRole('button',{name:'取消新建'}),ctx.mobile);
      await ready(page,'personal');
      assert.deepEqual(await rows(page),JSON.parse(JSON.stringify(sampleRecords())));
      samples.push({direct,outcome:page.url()});
    } finally { await context.close(); }
  }
  return samples;
}

async function captureSourceState(page, source) {
  if (source==='personal' || source==='teaching') {
    await field(page,'q').fill(source==='personal'?'验收挡拆':'挡拆');
  } else if (source==='agent') {
    await page.getByLabel('你的战术指令').fill('保留新建前的输入');
  } else if (source.endsWith('player')) {
    await page.locator('[data-ui="range"]').fill('1.3');
  }
  return readSourceState(page,source);
}

async function readSourceState(page,source) {
  if (source==='personal' || source==='teaching') return field(page,'q').inputValue();
  if (source==='agent') return page.getByLabel('你的战术指令').inputValue();
  if (source.endsWith('player')) return page.locator('[data-ui="range"]').inputValue();
  return visibleTitle(page);
}

async function formalSave(ctx) {
  const {page,context}=await ctx.page();
  try {
    await page.goto(routeURL(ctx.origin,'personal'));
    await field(page,'q').fill('验收空切');
    const start=ctx.mode==='P'?'agent':'teaching';
    await press(page.locator(start==='agent'?'a.agent-entry-button':'nav a[href="#teaching"]').first(),ctx.mobile);
    await ready(page,start);
    await press(page.locator('a.top-new:visible, .page-mobile-tools a:visible'),ctx.mobile);
    await press(ed(page,'begin'),ctx.mobile);
    const created=id(page);
    await press(ed(page,'fill'),ctx.mobile);
    await press(ed(page,'tool:ball'),ctx.mobile);
    await field(page,'set-ball').selectOption('o1');
    await press(ed(page,'add'),ctx.mobile);
    await field(page,'set-ball').selectOption('o4');
    const versioned = await page.evaluate(id=>Boolean(PL.getDraft(id)?.animationVersion),created);
    if (versioned) {
      await press(ed(page,'tool:pass'),ctx.mobile);
      await field(page,'action-player').selectOption('o1');
      await field(page,'action-target').selectOption('o4');
      await press(ed(page,'confirm-action'),ctx.mobile);
      await press(ed(page,'select:o4'),ctx.mobile);
    }
    const active=()=>page.locator('.ed-frame-select[aria-current="step"]').getAttribute('data-ed');
    assert.equal(await active(),'frame:1');
    const count=await historyLength(page);
    for (const close of ['button','Escape']) {
      await press(ed(page,'branch'),ctx.mobile);
      const layer=dialog(page,'新增防守情景');
      if (close==='button') await press(layer.getByRole('button',{name:'取消',exact:true}),ctx.mobile);
      else await page.keyboard.press('Escape');
      await layer.waitFor({state:'hidden'});
      assert.equal(await active(),'frame:1');
      assert.equal(await ed(page,'branch').evaluate(node=>node===document.activeElement),true);
      assert.equal(await historyLength(page),count);
    }
    await press(ed(page,'save'),ctx.mobile);
    await page.keyboard.press('Escape');
    await dialog(page,'保存战术').waitFor({state:'hidden'});
    assert.equal(await historyLength(page),count);
    assert.equal(await active(),'frame:1');
    assert.match(await ed(page,'select:o4').getAttribute('class'),/\bactive\b/);
    assert.equal(await ed(page,'save').evaluate(node=>node===document.activeElement),true);
    assert.equal(await formal(page,created),null);
    await press(ed(page,'save'),ctx.mobile);
    await page.locator('select[name="category"]').selectOption('挡拆');
    await press(page.getByRole('button',{name:'保存战术',exact:true}),ctx.mobile);
    assert.equal(await page.locator('input[name="title"]').getAttribute('aria-invalid'),'true');
    assert.equal(await formal(page,created),null);
    const title=`导航验收新作 ${ctx.mode}`;
    await page.locator('input[name="title"]').fill(title);
    await press(page.getByRole('button',{name:'保存战术',exact:true}),ctx.mobile);
    await ready(page,'personal');
    const card=page.getByRole('link',{name:`${title}，打开回放`,exact:true});
    await card.waitFor();
    const savedFilter=await field(page,'q').inputValue();
    const evidence=await capture(page,ctx,'formal-save');
    await press(card,ctx.mobile);
    await ready(page,'player');
    assert.equal(id(page),created);
    assert.equal((await formal(page,created)).title,title);
    return {created,title,savedFilter,source:start,historyBeforeCancel:count,branchDialogFocus:true,invalidTitle:true,evidence};
  } finally { await context.close(); }
}

async function dragPlayer(page,player,destination,mobile) {
  const svg=stage(page);
  await svg.scrollIntoViewIfNeeded();
  const point=await svg.evaluate((svg,{player,destination})=>{
    const marker=svg.querySelector(`[data-player="${player}"]`);
    const [oldX,oldY]=marker.dataset.anchor.split(',').map(Number);
    const inverse=svg.getScreenCTM().inverse();
    const pickup=new DOMPoint().matrixTransform(inverse.multiply(marker.getScreenCTM()));
    const project=(x,y)=>{
      const point=new DOMPoint(x,y).matrixTransform(svg.getScreenCTM());
      return [point.x,point.y];
    };
    return { start:project(pickup.x,pickup.y),end:project(pickup.x+destination[0]-oldX,pickup.y+destination[1]-oldY) };
  },{player,destination:meters(destination,'half')});
  if (!mobile) {
    await page.mouse.move(...point.start);
    await page.mouse.down();
    await page.mouse.move(...point.end,{steps:5});
    await page.mouse.up();
    return;
  }
  const cdp=await page.context().newCDPSession(page);
  const touch=(t)=>[{x:point.start[0]+(point.end[0]-point.start[0])*t,y:point.start[1]+(point.end[1]-point.start[1])*t,id:1}];
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:touch(0)});
  for (const t of [.2,.4,.6,.8,1]) {
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:touch(t)});
    await page.waitForTimeout(20);
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await cdp.detach();
}

async function snapshotEditor(page) {
  const record=(await rows(page)).find(row=>row.id==='qa-pnr');
  const active=page.locator('.ed-frame-select[aria-current="step"]');
  return {
    frame:await active.getAttribute('data-ed'),
    scenario:await field(page,'scenario').inputValue(),
    selected:await page.locator('[data-roster].active').getAttribute('data-roster'),
    tool:await page.locator('.ed-tool[aria-pressed="true"]').getAttribute('data-ed'),
    composer:await field(page,'action-player').inputValue(),
    hasWaypoint:await ed(page,'action-clear').count(),
    values:record.draft.scenarios.map(item=>item.frames.map(frame=>frame.t??null)),
    record:record.id,
  };
}

async function previewResume(ctx) {
  const {page,context}=await ctx.page();
  try {
    await openRecordEditor(page,ctx);
    await field(page,'scenario').selectOption('qa-under');
    await press(ed(page,'frame:2'),ctx.mobile);
    await press(ed(page,'select:d5'),ctx.mobile);
    await dragPlayer(page,'d5',[66,36],ctx.mobile);
    const storedPosition=async()=>{
      const record=(await rows(page)).find(row=>row.id==='qa-pnr');
      const ball=record.draft.scenarios[1].frames[2].players.find(player=>player.id==='d5');
      return [ball.x,ball.y];
    };
    const moved=await storedPosition();
    moved.forEach((value,i)=>near(value,[66,36][i],.3,'Actual board move in third frame'));
    await press(ed(page,'tool:route'),ctx.mobile);
    await field(page,'action-player').selectOption('d5');
    await press(ed(page,'action-draw'),ctx.mobile);
    const svg=stage(page);
    await svg.scrollIntoViewIfNeeded();
    const coordinates=await svg.evaluate((svg,metric)=>{
      const point=new DOMPoint(...metric).matrixTransform(svg.getScreenCTM());
      return [point.x,point.y];
    },meters([57,72],'half'));
    if (ctx.mobile) await page.touchscreen.tap(...coordinates); else await page.mouse.click(...coordinates);
    await press(ed(page,'action-draw'),ctx.mobile);
    const expected=await snapshotEditor(page);
    assert.deepEqual([expected.frame,expected.scenario,expected.selected,expected.tool,expected.composer,expected.hasWaypoint],
      ['frame:2','qa-under','d5','tool:route','d5',1]);
    const openings=[];
    let evidence;
    for (const [entry,time,method] of [['preview-current',2,'button'],['preview',0,'back']]) {
      await press(ed(page,entry),ctx.mobile);
      await ready(page,'player');
      assert.equal(await back(page).count(),1);
      assert.equal((await back(page).innerText()).trim(),'返回画板');
      const range=page.locator('[data-ui="range"]');
      near(Number(await range.inputValue()),time,.002,'Preview starting position');
      openings.push({entry,time:Number(await range.inputValue()),label:(await back(page).innerText()).trim()});
      await range.fill('3.7');
      if (method==='button') await press(back(page),ctx.mobile); else await travel(page,'back');
      await ready(page,'editor');
      assert.deepEqual(await snapshotEditor(page),expected);
      if (method==='back') evidence=await capture(page,ctx,'preview-return');
    }
    await press(ed(page,'undo'),ctx.mobile);
    assert.deepEqual(await storedPosition(),[76,32]);
    await press(ed(page,'redo'),ctx.mobile);
    assert.deepEqual(await storedPosition(),moved);
    return {openings,expected,moved,evidence};
  } finally { await context.close(); }
}

async function previewHistory(ctx) {
  const {page,context}=await ctx.page();
  try {
    const openEditor=async (frame,note)=>{
      await openRecordEditor(page,ctx);
      await press(ed(page,`frame:${frame}`),ctx.mobile);
      await field(page,'note').fill(note);
      await press(ed(page,'preview-current'),ctx.mobile);
      await ready(page,'player');
      assert.equal(await page.locator('[data-ui="comment-note"]').innerText(),note);
      return page.url();
    };
    const first=await openEditor(2,'历史预览甲');
    await press(home(page),ctx.mobile);
    const second=await openEditor(2,'历史预览乙');
    assert.equal(second,first,'Different preview records use the same visible URL in this sample');
    for (const expected of ['editor','player','personal','player']) {
      await travel(page,'back');
      await ready(page,expected);
    }
    assert.equal(page.url(),first);
    assert.equal(await page.locator('[data-ui="comment-note"]').innerText(),'历史预览甲');
    await travel(page,'back');
    await ready(page,'editor');
    assert.equal(await field(page,'note').inputValue(),'历史预览甲');
    await travel(page,'forward');
    await ready(page,'player');
    for (const expected of ['personal','player','editor','player']) {
      await travel(page,'forward');
      await ready(page,expected);
    }
    assert.equal(page.url(),second);
    assert.equal(await page.locator('[data-ui="comment-note"]').innerText(),'历史预览乙');
    await page.reload();
    await page.getByRole('heading',{name:'草稿预览已结束'}).waitFor();
    assert.equal((await back(page).innerText()).trim(),'返回画板');
    await press(back(page),ctx.mobile);
    await ready(page,'editor');
    assert.equal(id(page),'qa-pnr');
    return {first,second,sameURL:true,distinctNotes:true,expired:true};
  } finally { await context.close(); }
}

async function blocked(ctx,page,action,editorURL) {
  await action();
  await dialog(page,'草稿未保存').waitFor();
  await eventually(()=>assert.equal(page.url(),editorURL));
}

async function failedDraftNavigation(ctx) {
  const definitions={
    back:{action:page=>press(back(page),ctx.mobile),to:'player'},
    home:{action:page=>press(home(page),ctx.mobile),to:'personal'},
    brand:{action:page=>press(page.locator('a.brand'),ctx.mobile),to:'personal'},
    teaching:{action:page=>press(page.locator('nav a[href="#teaching"]').first(),ctx.mobile),to:'teaching'},
    historyBack:{action:page=>travel(page,'back'),to:'player',native:true},
    historyForward:{action:page=>travel(page,'forward'),to:'personal',native:true},
  };
  const methods=ctx.mobile?['back','home']:Object.keys(definitions);
  const observed=[];
  for (const method of methods) {
    const {page,context}=await ctx.page({fault:true});
    try {
      const {action,to,native}=definitions[method];
      await openRecordEditor(page,ctx);
      if (method==='historyForward') {
        await press(home(page),ctx.mobile);
        await ready(page,'personal');
        await travel(page,'back');
        await ready(page,'editor');
      }
      const url=page.url();
      const original=await formal(page);
      await press(ed(page,'frame:2'),ctx.mobile);
      const before=await historyLength(page);
      await page.evaluate(()=>{window.failDraftWrite=true;});
      await field(page,'note').fill(`${noteMarker} ${ctx.mode} ${method} 初次`);
      await blocked(ctx,page,()=>action(page),url);
      assert.match(await field(page,'note').inputValue(),/初次$/);
      assert.deepEqual(await formal(page),original);
      assert.equal(await historyLength(page),before);
      const evidence=await capture(page,ctx,`draft-${method}`);
      await press(ed(page,'continue-editing'),ctx.mobile);
      await dialog(page,'草稿未保存').waitFor({state:'hidden'});
      await field(page,'note').fill(`${noteMarker} ${ctx.mode} ${method} 最终`);
      const next=method==='home'?definitions.back:definitions.home;
      await blocked(ctx,page,()=>next.action(page),url);
      await press(ed(page,'continue-editing'),ctx.mobile);
      await dialog(page,'草稿未保存').waitFor({state:'hidden'});
      await blocked(ctx,page,()=>action(page),url);
      await press(ed(page,'retry-leave'),ctx.mobile);
      await dialog(page,'草稿未保存').waitFor();
      assert.equal(page.url(),url);
      assert.match(await field(page,'note').inputValue(),/最终$/);
      await page.evaluate(()=>{window.failDraftWrite=false;});
      await press(ed(page,'retry-leave'),ctx.mobile);
      await ready(page,to);
      assert.deepEqual(await formal(page),original);
      assert.match(await notes(page),/最终$/);
      const after=await historyLength(page);
      assert.equal(after,before+(method==='back'||native?0:1));
      // A successful retry uses the original history destination once.
      if (method==='back'||method==='historyBack') await travel(page,'forward');
      else await travel(page,'back');
      await ready(page,'editor');
      assert.equal(id(page),'qa-pnr');
      await page.reload();
      await ready(page,'editor');
      await press(ed(page,'frame:2'),ctx.mobile);
      assert.match(await field(page,'note').inputValue(),/最终$/);
      assert.deepEqual(await formal(page),original);
      await press(back(page),ctx.mobile);
      await ready(page,'player');
      assert.equal(await dialog(page,'草稿未保存').count(),0);
      observed.push({method,target:to,recovered:true,historyBefore:before,historyAfter:after,evidence});
    } finally { await context.close(); }
  }
  return observed;
}

async function beforeUnload(ctx) {
  const outside=await httpHost((request,response)=>response.writeHead(200,{'content-type':'text/html'}).end('<h1>本地跨文档对照</h1>'));
  const {page,context}=await ctx.page({fault:true});
  const observations=[];
  try {
    await openRecordEditor(page,ctx);
    await ed(page,'frame:2').click();
    await page.evaluate(()=>{window.failDraftWrite=true;});
    await field(page,'note').click();
    await field(page,'note').fill(`${noteMarker} 跨文档离开`);
    const from=page.url();
    for (const event of ['reload','other document']) {
      const confirmation=page.waitForEvent('dialog',{timeout:5000});
      const navigating=(event==='reload'?page.reload({timeout:8000}):page.goto(outside.url,{timeout:8000})).catch(()=>null);
      const prompt=await confirmation;
      assert.equal(prompt.type(),'beforeunload');
      await prompt.dismiss();
      await navigating;
      assert.equal(page.url(),from);
      assert.equal(await field(page,'note').inputValue(),`${noteMarker} 跨文档离开`);
      observations.push({event,type:prompt.type(),cancelled:true,markerRetained:true});
    }
    await page.evaluate(()=>{window.failDraftWrite=false;});
    await ed(page,'retry-draft').click();
    const unexpected=[];
    page.on('dialog',prompt=>{unexpected.push(prompt.type());void prompt.accept();});
    await page.reload();
    assert.match(await notes(page),/跨文档离开/);
    await page.goto(outside.url);
    // Reopen explicitly to verify that the persisted draft survives the clean departure.
    await page.goto(routeURL(ctx.origin,'editor?id=qa-pnr'));
    await ready(page,'editor');
    assert.match(await field(page,'note').inputValue(),/跨文档离开/);
    await page.goto(routeURL(ctx.origin,'editor?id=new'));
    await dialog(page,'开始画战术').waitFor();
    await page.goto(outside.url);
    assert.deepEqual(unexpected,[]);
    return {browser:ctx.version,observations,cleanReload:true,persistedDraftDeparture:true,untouchedSetupDeparture:true};
  } finally { await Promise.all([context.close(),outside.close()]); }
}

const names={
  'NAV-T07.1':'两种取消方式恢复来源且无空草稿',
  'NAV-T07.2':'确认场型仍保留返回去向，取消保存保留操作状态',
  'NAV-T07.3':'正式保存回个人库且新卡可见可开',
  'NAV-T07.4':'普通返回只保留草稿，正式保存遵守校验',
  'NAV-T08.1':'两种预览起点正确且只有一处页级返回',
  'NAV-T08.2':'预览返回恢复第三帧、情景、球员、工具和未确认路线',
  'NAV-T08.3':'播放选帧不改变编辑帧，撤销与重做恢复坐标',
  'NAV-T08.4':'同标签的两份预览各用独立状态，刷新显示过期页',
  'NAV-T13.1':'故障拦住各导航，保留未写入草稿及正式版',
  'NAV-T13.2':'继续编辑清除原目标，重新检查新的目标',
  'NAV-T13.3':'重复保存失败可重试，成功后只消费原导航一次',
  'NAV-T13.4':'重开和刷新恢复成功保存的草稿，正式版不变',
  'NAV-T14.1':'有待写入草稿的实际刷新和跨文档请求发出原生确认',
  'NAV-T14.2':'清洁编辑状态及已保存草稿可正常离开',
  'NAV-T14.3':'分别记录 Chromium 的刷新和跨文档样本',
};

export async function runEditorNavigation({origin=process.env.PLAYLINES_URL || 'http://127.0.0.1:4392/',output=process.env.PLAYLINES_QA_OUT || 'test-results/navigation',browser:shared}={}) {
  await mkdir(output,{recursive:true});
  const browser=shared||await launchBrowser();
  const result=[];
  const groups=[
    { points:['NAV-T07.1','NAV-T07.2','NAV-T07.3','NAV-T07.4'], run:async ctx=>{
      const cancelled=await setupCancel(ctx);
      const saved=await formalSave(ctx);
      return {cancelled,saved,evidence:[saved.evidence]};
    }},
    { points:['NAV-T08.1','NAV-T08.2','NAV-T08.3'], run:async ctx=>{
      const value=await previewResume(ctx);
      return {...value,evidence:[value.evidence]};
    }},
    { points:['NAV-T08.4'],run:previewHistory },
    { points:['NAV-T13.1','NAV-T13.2','NAV-T13.3','NAV-T13.4'], run:async ctx=>{
      const value=await failedDraftNavigation(ctx);
      return {destinations:value,evidence:value.map(record=>record.evidence)};
    }},
    { points:['NAV-T14.1','NAV-T14.2','NAV-T14.3'],run:beforeUnload },
  ];
  const execution=Object.entries(sizes).map(async ([mode,viewport])=>{
    const mobile=mode!=='D';
    const ctx={origin,output,mode,mobile,version:browser.version(),async page({fault=false}={}){
      const context=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1});
      await seed(context);
      if(fault) await addFault(context);
      const page=await context.newPage();
      page.setDefaultTimeout(6500);
      return {context,page};
    }};
    for(const group of groups){
      const caseId=group.points[0].split('.')[0];
      if (caseId==='NAV-T14' && mobile) continue;
      if (process.env.PLAYLINES_NAV_CASE && process.env.PLAYLINES_NAV_CASE!==caseId) continue;
      let actual,error;
      try { actual=await group.run(ctx); }
      catch (exception) { error=exception;console.error(mode,caseId,exception.stack); }
      const filename=`editor-${mode}-${group.points[0]}-observations.json`;
      await writeFile(join(output,filename),JSON.stringify({mode,viewport,browser:ctx.version,actual,error:error?.stack},null,2)+'\n');
      for(const checkpointId of group.points) result.push({
        caseId,checkpointId,environmentId:mode,expected:names[checkpointId],actual:actual||{error:error.message},
        status:error?'FAIL':'PASS',evidence:[filename,...(actual?.evidence||[])],
      });
    }
  });
  try {
    await Promise.all(execution);
    result.sort((a,b)=>a.checkpointId.localeCompare(b.checkpointId)||a.environmentId.localeCompare(b.environmentId));
    await writeFile(join(output,'editor-results.json'),JSON.stringify(result,null,2)+'\n');
    return result;
  } finally {
    if(!shared) await browser.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const result=await runEditorNavigation();
  const pass=result.filter(row=>row.status==='PASS').length;
  console.log(`Editor navigation ${pass}/${result.length} PASS`);
  if(pass!==result.length) process.exitCode=1;
}
