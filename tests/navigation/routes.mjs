import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eventually } from '../playwright.mjs';
import { sampleRecords, seed } from './fixtures.mjs';

const desktop = { viewport:{width:1440,height:900} };
const profiles = {
  D:desktop,
  P:{viewport:{width:390,height:844},isMobile:true,hasTouch:true},
  L:{viewport:{width:844,height:390},isMobile:true,hasTouch:true},
};
const heading = (page, name) => page.getByRole('heading',{name, exact:true}).first();
const field = (page, key) => page.locator(`[data-field="${key}"]`);
const player = (page, id) => page.locator(`.card-open[href="#player?id=${id}"]`);
const editor = (page, id) => page.locator(`.card-open[href="#editor?id=${id}"]`);
const menu = (page, id) => page.locator(`[data-menu="${id}"]`);
const action = (page, name, value) => page.locator(`[data-command="${name}"]${value ? `[data-value="${value}"]` : ''}`);
const edit = (page, name) => page.locator(`[data-ed="${name}"]`);
const title = page => page.locator('main h1').first().innerText();
const go = (page, origin, hash = '') => page.goto(new URL(hash,origin).href);
const waitHash = (page, hash) => eventually(() => assert.equal(new URL(page.url()).hash,hash),3500);
const waitRoute = (page, kind) => page.locator(`main.view-${kind}`).waitFor();
const position = page => page.evaluate(() => {
  const surface = document.querySelector('.page-scroll');
  return surface && getComputedStyle(surface).overflowY === 'auto' ? surface.scrollTop : scrollY;
});
const openDetails = (page, locator) => locator.scrollIntoViewIfNeeded();
const records = page => page.evaluate(() => JSON.parse(localStorage.getItem('playlines-v1')));
const currentVersion = page => page.evaluate(() => history.state?.playlinesNavigation?.key);
const query = async page => ({
  q:await field(page,'q').inputValue(), category:await field(page,'category').inputValue(), tag:await field(page,'tag').inputValue(),
  source:await field(page,'source').count() ? await field(page,'source').inputValue() : null,
  tab:await page.locator('[data-tab][aria-pressed="true"]').getAttribute('data-tab'),
  cards:await page.locator('.card-open').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href'))),
});
const waitQuery = (page, value) => eventually(async()=>assert.deepEqual(await query(page),value),3500);
const focus = page => page.evaluate(() => document.activeElement.getAttribute('href') || document.activeElement.localName);
const clock = page => page.locator('[data-ui="range"]').inputValue().then(Number);
const near = (actual, expected, tolerance = 2) => assert.ok(Math.abs(actual-expected)<=tolerance, `${actual} vs ${expected}`);

function largerLibrary() {
  const base = sampleRecords();
  for (let index = 1; index <= 20; index++) {
    const id = `qa-list-${index}`;
    const formal = {...structuredClone(base[1].formal),id,title:`滚动验收 ${index}`,category:'挡拆',tags:['验收标签']};
    base.push({id,formal,draft:null,date:100-index});
  }
  return base;
}

async function configure(page, press, data) {
  await press(page.locator(`[data-tab="${data.tab}"]`));
  await field(page,'category').selectOption(data.category);
  await field(page,'tag').selectOption(data.tag);
  if (data.source) await field(page,'source').selectOption(data.source);
  await field(page,'q').fill(data.q);
  return query(page);
}

const cases = {};

cases['NAV-T01'] = async ({page, origin, press, back, home, checkpoint}) => {
  await go(page,origin);
  assert.equal(await title(page),'我的战术');
  assert.equal(await page.locator('[href="#generate"],[data-route="generate"]').count(),0);
  assert.equal(await page.getByRole('link',{name:'战术 Agent',exact:true}).count(),1);
  const expected = await configure(page,press,{tab:'saved',category:'挡拆',tag:'验收标签',q:'验收挡拆'});
  const sources = [
    ['教学库','#teaching'],['战术 Agent','#agent'],['旧生成链接','#generate'],['教学回放','#player?id=roll'],
    ...['play','images','steps','text'].map(tab=>[`个人${tab}`,`#player?id=qa-pnr&tab=${tab}`]),
    ['编辑器','#editor?id=qa-pnr'],['草稿预览','#editor?id=qa-pnr'],['图例','#legend'],
    ['练习','#player?id=action-lab'],['异常','#nav-no-page'],
  ];
  const actual = [];
  for (const [label, hash] of sources) {
    await go(page,origin,hash);
    if (hash === '#generate' || hash === '#agent') {
      await waitHash(page,'#agent');
      await heading(page,'教练战术 Agent').waitFor();
      assert.equal(await page.locator('.creator-form').count(),0);
    }
    if (label === '草稿预览') await press(edit(page,'preview'));
    await press(home());
    await heading(page,'我的战术').waitFor();
    const state = {label,hash:new URL(page.url()).hash,scroll:await position(page),filters:await query(page)};
    assert.equal(state.hash,'#personal');
    assert.ok(state.scroll <= 2);
    assert.deepEqual(state.filters,expected);
    actual.push(state);
  }
  await checkpoint(1,actual);
  await go(page,origin,'#personal');
  await waitQuery(page,expected);
  assert.equal(await home().getAttribute('aria-current'),'page');
  await checkpoint(2,{root:'我的战术',filtered:expected,active:await home().getAttribute('aria-current')});
  const length = await page.evaluate(()=>history.length);
  await press(home()); await press(home());
  assert.equal(await page.evaluate(()=>history.length),length);
  await go(page,origin,'#player?id=qa-pnr');
  await press(action(page,'tab','steps'));
  await press(home());
  await page.goBack();
  await waitHash(page,'#player?id=qa-pnr');
  assert.equal(await action(page,'tab','steps').getAttribute('aria-selected'),'true');
  await checkpoint(4,{route:new URL(page.url()).hash,tab:'steps'});
  if (await page.locator('.brand').isVisible()) {
    await press(page.locator('.brand'));
    await heading(page,'我的战术').waitFor();
    assert.equal(await position(page),0);
  } else {
    await press(back());
    await heading(page,'我的战术').waitFor();
  }
  await checkpoint(3,{repeatedHomeHistoryLength:length,landed:await title(page)});
};

cases['NAV-T03'] = async ({page, origin, press, back, checkpoint, env}) => {
  await go(page,origin,'#teaching');
  const halfCourt = await page.evaluate(()=>PL.teachingCatalog?.dataVersion === 'half-court-v1');
  const fixtures = halfCourt ? [
    {tab:'defense',category:'低位夹击',source:'CBA 案例',tag:'协防',q:'低位接球',id:'hc-v1-cba-post-double'},
    {tab:'offense',category:'牛角',source:'NBA 案例',tag:'后门反跑',q:'后门反跑',id:'hc-v1-nba-spurs-horns-backdoor'},
  ] : [
    {tab:'defense',category:'低位夹击',source:'CBA 案例',tag:'内线夹击',q:'低位接球',id:'cba-post-double'},
    {tab:'offense',category:'Horns 双牛角',source:'NBA 案例',tag:'后门空切',q:'后门反跑',id:'nba-spurs-horns-backdoor'},
  ];
  const restored = [];
  for (const setup of fixtures) {
    const initial = await configure(page,press,setup);
    assert.ok(initial.cards.includes(`#player?id=${setup.id}`));
    const visit = await currentVersion(page);
    for (const method of ['app','browser']) {
      await press(player(page,setup.id));
      await waitHash(page,`#player?id=${setup.id}`);
      assert.equal(await back().innerText(),'返回教学库');
      if (method === 'app') await press(back());
      else await page.goBack();
      await waitRoute(page,'teaching');
      await waitQuery(page,initial);
      assert.equal(await currentVersion(page),visit);
      restored.push({id:setup.id,method,visit,...initial});
    }
  }
  await checkpoint(1,restored.map(({id,method,visit})=>({id,method,visit})));
  await checkpoint(2,restored);
  await press(page.locator('[data-clear]'));
  const scrollId = halfCourt ? 'hc-v1-ar-01' : 'nba-spurs-horns-backdoor';
  const card = player(page,scrollId);
  await openDetails(page,card);
  const before = await position(page);
  assert.ok(before > 20);
  await press(card); await press(back()); await waitRoute(page,'teaching');
  const after = await position(page);
  near(after,before);
  if (env === 'D') assert.equal(await focus(page),`#player?id=${scrollId}`);
  await press(card); await waitHash(page,`#player?id=${scrollId}`);
  await checkpoint(3,{before,after,viewport:profiles[env].viewport,reentered:new URL(page.url()).hash});
};

cases['NAV-T04'] = async ({page, origin, press, back, checkpoint, env}) => {
  await go(page,origin,'#personal');
  const filtered = await configure(page,press,{tab:'draft',category:'挡拆',tag:'验收标签',q:'验收'});
  assert.deepEqual(filtered.cards,['#player?id=qa-pnr']);
  for (const method of ['app','browser']) {
    await press(player(page,'qa-pnr'));
    if (method === 'app') await press(back()); else await page.goBack();
    await waitQuery(page,filtered);
  }
  await press(page.locator('[data-clear]')); await press(page.locator('[data-tab=""]'));
  const many = player(page,'qa-list-15');
  await openDetails(page,many);
  const before = await position(page);
  await press(many); await press(back()); await waitRoute(page,'personal');
  const after = await position(page);
  near(after,before);
  await checkpoint(1,{filtered,before,after});
  if (env === 'D') {
    assert.equal(await focus(page),'#player?id=qa-list-15');
    await page.keyboard.press('Tab');
    assert.equal(await menu(page,'qa-list-15').evaluate(node=>node===document.activeElement),true);
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('[role="menu"]').isVisible(),true);
    await page.keyboard.press('Escape');
    await checkpoint(4,{focusedMenu:'qa-list-15',keyboard:'Tab / Enter / Escape'});
  }
  await field(page,'q').fill('验收挡拆');
  const first = await query(page), firstEntry = await currentVersion(page);
  await press(page.locator('nav [href="#teaching"]').first());
  await press(homeFor(page));
  await field(page,'q').fill('验收未完成草稿');
  const second = await query(page), secondEntry = await currentVersion(page);
  assert.notEqual(firstEntry,secondEntry);
  await page.goBack(); await page.goBack(); await waitQuery(page,first);
  await page.goForward(); await page.goForward(); await waitQuery(page,second);
  assert.equal(await currentVersion(page),secondEntry);
  await press(editor(page,'qa-draft')); await waitRoute(page,'editor');
  await press(back()); await waitQuery(page,second);
  await checkpoint(2,{hash:'#personal',first,second,firstEntry,secondEntry,reopened:'qa-draft'});
  await press(page.locator('[data-clear]'));
  const deleted = player(page,'qa-list-20');
  await openDetails(page,deleted);
  const beforeDelete = await position(page);
  await press(deleted);
  await page.evaluate(() => {
    const key = 'playlines-v1';
    localStorage.setItem(key,JSON.stringify(JSON.parse(localStorage.getItem(key)).filter(row=>row.id!=='qa-list-20')));
  });
  await press(back()); await waitRoute(page,'personal');
  assert.equal(await deleted.count(),0);
  assert.equal(await focus(page),'h2');
  const max = await page.evaluate(()=>document.scrollingElement.scrollHeight-innerHeight);
  near(await position(page),Math.min(max,beforeDelete));
  await checkpoint(3,{focus:await focus(page),beforeDelete,afterDelete:await position(page),max});
};

function homeFor(page) { return page.locator('[data-nav-home]:visible'); }

cases['NAV-T06'] = async ({page, origin, press, back, checkpoint}) => {
  const before = await recordsAfterVisit();
  const edited = [];
  for (const method of ['draft','menu','player']) {
    const id = method === 'draft' ? 'qa-draft' : 'qa-pnr';
    if (method === 'draft') await press(editor(page,id));
    if (method === 'menu') { await press(menu(page,id)); await press(page.locator('[data-action="edit"]')); }
    if (method === 'player') { await press(player(page,id)); await press(action(page,'edit')); }
    assert.equal(await back().innerText(),method==='player'?'返回战术回放':'返回我的战术');
    await field(page,'note').fill(`导航保存 ${method}`);
    await press(back());
    const expected = method === 'player' ? '#player?id=qa-pnr' : '#personal';
    await waitHash(page,expected);
    if (method === 'player') await press(back());
    await waitRoute(page,'personal');
    edited.push({id,method,expected});
  }
  await go(page,origin,'#teaching?side=defense');
  const halfCourt = await page.evaluate(()=>PL.teachingCatalog?.dataVersion === 'half-court-v1');
  const branchLessonId = halfCourt ? 'hc-v1-wnba-hedge-low-help' : 'defense';
  const postLessonId = halfCourt ? 'hc-v1-cba-post-double' : 'cba-post-double';
  const branchControl = halfCourt ? action(page,'compare-phase') : page.getByRole('button',{name:'绕后',exact:true});
  const copied = [];
  for (const id of [branchLessonId,postLessonId]) {
    await press(player(page,id));
    if (id===branchLessonId) await press(branchControl);
    const momentToSeek = id===branchLessonId && halfCourt ? '2.1' : '1.3';
    await page.locator('[data-ui="range"]').fill(momentToSeek);
    const moment = await clock(page);
    const source = await page.evaluate(id=>PL.getPlay(id),id);
    await press(action(page,'copy'));
    await waitRoute(page,'editor');
    assert.equal(await back().innerText(),'返回教学回放');
    const copyId = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
    assert.notEqual(copyId,id);
    await field(page,'note').fill(`导航副本 ${id}`);
    await press(back()); await waitHash(page,`#player?id=${id}`);
    near(await clock(page),moment,.002);
    if (id===branchLessonId) assert.equal(await branchControl.getAttribute('aria-pressed'),'true');
    assert.deepEqual(await page.evaluate(id=>PL.getPlay(id),id),source);
    const copy = (await records(page)).find(row=>row.id===copyId).draft;
    let original = source.frames;
    if (id===branchLessonId && !halfCourt) original = source.scenarios.find(s=>s.name==='绕后').frames;
    if (id===branchLessonId && halfCourt) {
      const {comparison,phases} = source;
      const replaced = phases[comparison.phase].last;
      original = source.frames.map((frame,index)=>index===replaced ? comparison.frame : frame);
      assert.equal(copy.sourceBranch,comparison.id);
      assert.deepEqual(copy.frames[replaced].actions,original[replaced].actions);
    }
    assert.deepEqual(copy.frames.map(f=>f.id),original.map(f=>f.id));
    if (source.caseRef) assert.equal(copy.caseRef.id,source.caseRef.id);
    copied.push({id,copyId,moment,frames:copy.frames.map(f=>f.id),caseId:copy.caseRef?.id,note:copy.frames[0].note});
    await press(back()); await waitRoute(page,'teaching');
  }
  await checkpoint(1,{edited,copied:copied.map(({id,copyId})=>({id,copyId,returned:'返回教学回放'}))});
  await checkpoint(2,copied);
  await press(homeFor(page)); await waitRoute(page,'personal');
  await press(editor(page,copied[0].copyId));
  assert.equal(await field(page,'note').inputValue(),`导航副本 ${branchLessonId}`);
  for (const {id,formal} of before) assert.deepEqual((await records(page)).find(r=>r.id===id).formal,formal);
  await checkpoint(3,{restoredNote:await field(page,'note').inputValue(),formalIds:before.filter(r=>r.formal).map(r=>r.id)});

  async function recordsAfterVisit() { await go(page,origin,'#personal'); return records(page); }
};

cases['NAV-T09'] = async ({page, origin, press, back, checkpoint}) => {
  await go(page,origin,'#teaching');
  await press(page.getByRole('link',{name:'动作图例'}));
  await heading(page,'场上标识').waitFor();
  assert.equal(await back().innerText(),'返回教学库');
  assert.equal(await page.getByText('评审目录',{exact:true}).count(),0);
  await checkpoint(1,{url:new URL(page.url()).hash,back:await back().innerText()});
  const defense = page.getByRole('button',{name:'防守动作',exact:true});
  await press(defense);
  const launch = page.locator('.court-legend-lab');
  await openDetails(page,launch);
  const before = await position(page);
  await press(launch);
  assert.equal(await back().innerText(),'返回场上标识');
  await press(back()); await heading(page,'场上标识').waitFor();
  assert.equal(await defense.getAttribute('aria-pressed'),'true');
  near(await position(page),before);
  assert.match(await focus(page),/action-lab/);
  await checkpoint(2,{before,after:await position(page),category:await defense.innerText(),focus:await focus(page)});
  await press(back()); await waitRoute(page,'teaching');
  await press(page.getByRole('link',{name:'动作图形练习'}));
  assert.equal(await back().innerText(),'返回教学库');
  await press(action(page,'play'));
  await eventually(async()=>assert.ok(await clock(page)>0));
  await press(back()); await waitRoute(page,'teaching');
  for (const hash of ['#legend','#player?id=action-lab']) {
    const fresh = await page.context().newPage();
    await go(fresh,origin,hash);
    assert.equal(await fresh.locator('[data-nav-back]').innerText(),'返回教学库');
    await fresh.locator('[data-nav-back]').click();
    await waitRoute(fresh,'teaching');
    await fresh.close();
  }
  await checkpoint(3,{direct:['#legend','#player?id=action-lab'],destination:await title(page),play:'进度已前进'});
};

cases['NAV-T10'] = async ({page, origin, back, press, checkpoint}) => {
  const seen = [];
  for (const [id, view, side] of [['roll','player','offense'],['defense','player','defense'],['qa-pnr','player',null],['qa-pnr','editor',null]]) {
    const other = await page.context().newPage();
    await go(other,origin,`#${view}?id=${id}`);
    const button = other.locator('[data-nav-back]');
    const label = await button.innerText();
    assert.equal(label,side?'返回教学库':'返回我的战术');
    await button.click();
    await waitRoute(other,side?'teaching':'personal');
    if (side) assert.equal((await query(other)).tab,side);
    seen.push({id,view,label,hash:new URL(other.url()).hash,side});
    await other.close();
  }
  await checkpoint(1,seen.slice(0,2));
  await checkpoint(2,seen.slice(2));
  const external = new URL(origin);
  external.hostname = 'localhost';
  await page.route(external.href,request=>request.fulfill({contentType:'text/html; charset=utf-8',body:`<a href="${new URL('#player?id=defense',origin)}">测试站外前序</a>`}));
  await page.goto(external.href);
  await press(page.getByRole('link',{name:'测试站外前序'}));
  await press(back());
  await waitRoute(page,'teaching');
  assert.equal((await query(page)).tab,'defense');
  await page.goBack();
  assert.equal(new URL(page.url()).origin,external.origin);
  await checkpoint(3,{prior:page.url(),replacement:'#teaching?side=defense'});
};

cases['NAV-T11'] = async ({page, origin, press, back, home, checkpoint}) => {
  const misses = [];
  for (const [hash,message] of [['#no-page','找不到页面'],['#player?id=nav-missing','找不到这套战术'],['#editor?id=nav-missing','找不到这套战术'],['#editor?id=','找不到这套战术']]) {
    await go(page,origin,hash);
    await heading(page,message).waitFor();
    assert.equal(await page.getByRole('dialog').count(),0);
    assert.equal((await records(page)).length,3);
    misses.push({hash,message:await title(page),home:await home().innerText()});
    await press(home()); await waitRoute(page,'personal');
  }
  await checkpoint(1,misses);
  await go(page,origin,'#player?id=nav-missing&preview=1');
  await heading(page,'草稿预览已结束').waitFor();
  assert.equal(await back().count(),0);
  await go(page,origin,'#player?id=qa-pnr&preview=1');
  await heading(page,'草稿预览已结束').waitFor();
  assert.equal(await back().innerText(),'返回画板');
  await press(back()); await waitHash(page,'#editor?id=qa-pnr');
  await press(edit(page,'preview')); await waitRoute(page,'player');
  assert.equal(await page.locator('[data-ui="board"]').count(),1);
  await page.reload(); await heading(page,'草稿预览已结束').waitFor();
  assert.equal(await page.locator('[data-ui="board"]').count(),0);
  await press(back()); await waitHash(page,'#editor?id=qa-pnr');
  await checkpoint(2,{invalidId:'无返回画板',validId:'返回画板',reload:'草稿预览已结束',returned:new URL(page.url()).hash});
  await go(page,origin,'#personal');
  await press(player(page,'qa-second'));
  await page.evaluate(()=>{
    const key='playlines-v1';
    localStorage.setItem(key,JSON.stringify(JSON.parse(localStorage.getItem(key)).filter(row=>row.id!=='qa-second')));
  });
  await page.reload(); await heading(page,'找不到这套战术').waitFor();
  assert.equal(await back().innerText(),'返回我的战术');
  await press(back()); await waitRoute(page,'personal');
  assert.equal(await player(page,'qa-second').count(),0);
  await checkpoint(3,{stale:'#player?id=qa-second',validReturn:new URL(page.url()).hash,active:await title(page)});
};

cases['NAV-T12'] = async ({page, origin, press, back, checkpoint}) => {
  await go(page,origin,'#personal');
  await press(player(page,'qa-pnr'));
  await press(action(page,'edit'));
  await press(edit(page,'preview'));
  const original = ['personal','player','editor','player'];
  const chain = [{dir:'open',hash:new URL(page.url()).hash,title:await title(page)}];
  for (const direction of ['back','forward']) {
    const sequence = direction==='back' ? original.slice(0,3).reverse() : original.slice(1);
    for (const expected of sequence) {
      await page[direction==='back'?'goBack':'goForward']();
      await waitRoute(page,expected);
      chain.push({dir:direction,hash:new URL(page.url()).hash,title:await title(page)});
    }
  }
  await checkpoint(1,chain);
  await page.goBack(); await page.goBack();
  const range = page.locator('[data-ui="range"]');
  await range.fill('1.3');
  const first = await currentVersion(page);
  await press(homeFor(page));
  await press(player(page,'qa-pnr'));
  await range.fill('2.1');
  const second = await currentVersion(page);
  assert.notEqual(first,second);
  await page.goBack(); await page.goBack();
  await eventually(async()=>near(await clock(page),1.3,.002));
  await page.goForward(); await page.goForward();
  await eventually(async()=>near(await clock(page),2.1,.002));
  await checkpoint(2,{hash:'#player?id=qa-pnr',first,firstTime:1.3,second,secondTime:2.1});
  await page.reload();
  await eventually(async()=>near(await clock(page),2.1,.002));
  assert.equal(await back().innerText(),'返回我的战术');
  const restoredPlayback = {sameVisit:await currentVersion(page),time:await clock(page),back:await back().innerText(),formal:'qa-pnr'};
  await press(action(page,'edit'));
  await waitRoute(page,'editor');
  const separate = await records(page);
  await page.evaluate(() => {
    const play = PL.getPlay('qa-pnr');
    play.scenarios[0].frames[0].note = '在当前访问以外正式保存的讲解';
    PL.saveFormal(play);
  });
  await page.reload();
  assert.equal(await field(page,'note').inputValue(),'在当前访问以外正式保存的讲解');
  await field(page,'note').fill('本次访问另存的新草稿');
  await page.reload();
  assert.equal(await field(page,'note').inputValue(),'本次访问另存的新草稿');
  const row = (await records(page)).find(value=>value.id==='qa-pnr');
  assert.equal(row.formal.scenarios[0].frames[0].note,'在当前访问以外正式保存的讲解');
  assert.equal(row.draft.scenarios[0].frames[0].note,'本次访问另存的新草稿');
  await checkpoint(4,{restoredPlayback,storedSeparately:!!separate[0].draft,formal:row.formal.scenarios[0].frames[0].note,draft:row.draft.scenarios[0].frames[0].note});
  await back().evaluate(node=>{node.click();node.click();});
  await waitHash(page,'#player?id=qa-pnr');
  await eventually(async()=>assert.equal(await currentVersion(page),second));
  await checkpoint(3,{twoClicks:2,actualTarget:new URL(page.url()).hash,sameVisit:await currentVersion(page)});
};

export async function runRoutes({ browser, origin, output, selection = [] }) {
  const rows = [];
  await mkdir(join(output,'routes'),{recursive:true});
  const jobs = Object.entries(cases).filter(([id])=>!selection.length||selection.includes(id)).flatMap(([id,run])=>(id==='NAV-T04'?['D','P']:Object.keys(profiles)).map(env=>({id,run,env})));
  for (const {id,run,env} of jobs) {
    const context = await browser.newContext(profiles[env]);
    try {
      await seed(context,['NAV-T01','NAV-T04'].includes(id)?largerLibrary():sampleRecords());
      const page = await context.newPage();
      page.setDefaultTimeout(4500);
      const press = locator => locator[env==='D'?'click':'tap']();
      const back = () => page.locator('[data-nav-back]');
      const home = () => homeFor(page);
      const checkpoint = async (point, actual) => {
        const path = `routes/${id}.${point}-${env}.png`;
        await page.screenshot({path:join(output,path)});
        rows.push({caseId:id,checkpointId:`${id}.${point}`,environmentId:env,status:'PASS',actual,route:page.url(),evidence:[path]});
      };
      try { await run({page,origin,env,press,back,home,checkpoint}); }
      catch (error) {
        const path = `routes/${id}-${env}-failure.png`;
        await page.screenshot({path:join(output,path)}).catch(()=>{});
        rows.push({caseId:id,environmentId:env,status:'FAIL',route:page.url(),actual:error.message,evidence:[path]});
        console.error(`${id} ${env} ${error.stack}`);
      }
    } finally { await context.close(); }
  }
  await writeFile(join(output,'routes-results.json'),JSON.stringify(rows,null,2)+'\n');
  return rows;
}
