import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {checksFor} from './new-checks.mjs';
import {eventually,launchBrowser} from '../playwright.mjs';
import {courtMeasure,measurePng,meters} from '../court-checks.mjs';

const input = new URL('../../docs/Playlines 新建个人战术测试用例 v1.0.json', import.meta.url);
const bytes = fs.readFileSync(input);
const inputHash = createHash('sha256').update(bytes).digest('hex');
assert.equal(inputHash,'3a39ca70c7f04731f93aabcaca08bb8cc76b8f95b2101f3538df2c19d2526507');
const suite=JSON.parse(bytes);
const selected=process.argv[2];
const cases=suite.cases.filter(test=>!selected || test.id===selected);
assert.ok(cases.length, `Unknown NEW case: ${selected}`);
const origins=new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4317/').href;
const output=process.env.PLAYLINES_QA_OUT || join('test-results/tactics-qa',`new-${Date.now()}`);
const worker=await fetch(new URL('sw.js',origins));
assert.ok(worker.ok,`Unable to identify the candidate build at ${origins}`);
const build=(await worker.text()).match(/cacheName\s*=\s*cachePrefix\s*\+\s*'([a-f\d]+)'/)?.[1];
assert.ok(build,'Expected a build hash in the candidate service worker');
const browser=await launchBrowser();
const VERSION=browser.version();
fs.mkdirSync(join(output,'new'),{recursive:true});
const results=await Promise.all(cases.map(async test=>{
  const fixture=test.id.replace('NEW-','N');
  const out=(name)=>join(output,'new',fixture+'-'+name);
  const rel=(name)=>'new/'+fixture+'-'+name;
  const recorded={ evidence:{}, operation:[] };
  const stepsSeen=new Set();
  let id=null;
  let lastStep='S01';
  let formal=null;
  const data=test.testData;
  const touch=data.touch===true;
  const context=await browser.newContext({viewport:{width:data.viewportCssPx[0],height:data.viewportCssPx[1]},isMobile:touch,hasTouch:touch});
  let page=await context.newPage();
  page.setDefaultTimeout(6200);
  const cdp=touch ? await context.newCDPSession(page) : null;
  const ed=(key)=>page.locator(`[data-ed="${key}"]`).first();
  const field=(key)=>page.locator(`[data-field="${key}"]`);
  let board=page.locator('.ed-court svg');
  const point=async ([x,y])=>board.evaluate((svg,[x,y])=>{
    const p=new DOMPoint(x,y).matrixTransform(svg.getScreenCTM()); return [p.x,p.y];
  },meters([x,y],data.court));
  const shot=async (label, target=page)=>{
    const name=label+'.png';
    await target.screenshot({path:out(name),timeout:5500,animations:'disabled'});
    recorded.evidence[label]=rel(name);
  };
  const record=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('playlines-v1')||'[]').at(-1));
  const formalClock=async()=> {
    const saved=(await record()).formal;
    return { timeMode:saved.timeMode, frames:saved.frames.map(({id,t,clock})=>({id,t,clock})) };
  };
  const list=(play)=>play.scenarios?.find(b=>b.id===play.editorScenario)?.frames??play.frames;
  const active=async ()=>{
    const row=await record();
    const draft=row.draft??row.formal;
    const numbered=await page.locator('.ed-frame-select[aria-current="step"]').getAttribute('data-ed');
    const i=Number(numbered.split(':')[1]);
    return list(draft)[i];
  };
  let actionBoard=page.locator('[data-ui="board"] svg');
  const command=(n,v)=>page.locator(`[data-command="${n}"]${v===undefined?'':`[data-value="${v}"]`}`).first();
  const ui=(key)=>page.locator(`[data-ui="${key}"]`);
  const svgData=(svg)=>svg.evaluate(svg=>{
    const elem=(s)=>[...svg.querySelectorAll(s)];
    const actions=elem('[data-action-kind]').map(g=>({kind:g.dataset.actionKind,
      team:g.dataset.actionTeam, player:g.dataset.actionPlayer,
      start:g.dataset.actionStart,end:g.dataset.actionEnd,control:g.dataset.actionControl}));
    return { players:elem('[data-player]').map(g=>({id:g.dataset.player,anchor:g.dataset.anchor,num:g.textContent.trim()})),
      holder:svg.querySelector('[data-court-holder]')?.dataset.player??null,
      flying:!!svg.querySelector('[data-court-ball]'),
      phase:svg.dataset.eventPhase, actions,
      walls:elem('[data-screen-mark], [data-action-kind="screen"]:not([visibility="hidden"])').map(g=>({anchor:g.dataset.anchor,bbox:[g.getBBox().x,g.getBBox().y,g.getBBox().width,g.getBBox().height],visibility:getComputedStyle(g).visibility})),

      contacts:elem('[data-event-marker]').map(g=>({kind:g.dataset.eventMarker,point:g.dataset.contact})),
      rims:elem('[data-court-line="rim"]').length,
      inbounds:elem('[data-inbound-anchor]').map(g=>({id:g.dataset.inboundAnchor,anchor:g.dataset.anchor})),
    };
  });
  const takeEditor=async (label,{pic=true}={})=>{
    const f=await active(); const svg=await svgData(board);
    recorded[label]={f,svg};
    if(pic) { await board.scrollIntoViewIfNeeded(); await shot(label); }
    return recorded[label];
  };
  const tap=async (p)=>{
    await board.scrollIntoViewIfNeeded();
    const xy=await point(p);
    if(touch) await page.touchscreen.tap(...xy);
    else await page.mouse.click(...xy);
  };
  const drag=async (player,dest)=>{
    await ed('tool:move').click();
    const token=board.locator(`[data-player="${player}"]`);
    await token.scrollIntoViewIfNeeded();
    const src=await token.evaluate(node=>{
      const p=new DOMPoint(0,0).matrixTransform(node.getScreenCTM());return [p.x,p.y];
    });
    const stored=await page.evaluate(player=>{
      const row=JSON.parse(localStorage.getItem('playlines-v1')).at(-1);
      const frames=row.draft.scenarios?.find(b=>b.id===row.draft.editorScenario)?.frames??row.draft.frames;
      const p=frames[row.draft.editorFrame].players.find(e=>e.id===player);
      return [p.x,p.y];
    },player);
    const logicalOld=await point(stored);
    const logicalNew=await point(dest);
    const dst=src.map((v,i)=>v+logicalNew[i]-logicalOld[i]);
    recorded.operation.push({type:touch?'CDP touch drag':'mouse drag',player,dest,src,dst,stored});
    if(!touch) {
      await page.mouse.move(...src);
      await page.mouse.down();
      await page.mouse.move(...dst,{steps:5});
      await page.mouse.up();
    } else {
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:src[0],y:src[1]}]});
      for(const phase of [.2,.4,.6,.8,1]) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:src[0]+(dst[0]-src[0])*phase,y:src[1]+(dst[1]-src[1])*phase}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
  };
  const addAction=async (a)=>{
    if(a.kind==='screen'){
      await ed(test.id==='NEW-01'?'tool:screen':'tool:off-ball-screen').click();
      if(test.id==='NEW-01') recorded.screenRecognition={candidatePanel:await ed('confirm-screen').count(),confirmedWall:await board.locator('[data-action-kind=screen]').count()};
      if(await ed('confirm-screen').count()) {
        await ed('candidate:'+a.player).click();
        await field('screen-handler').selectOption(a.target);
        await field('screen-defender').selectOption(a.defender);
        await ed('confirm-screen').click();
      }
      return;
    }
    await ed('tool:'+(['pass','shot','pullup'].includes(a.kind)?'pass':'route')).click();
    await field('action-kind').selectOption(a.kind);
    await field('action-player').selectOption(a.player);
    if(a.target && a.kind==='pass') await field('action-target').selectOption(a.target);
    if(a.goal && data.court==='full') await field('action-goal').selectOption(a.goal);
    if(a.landing) await field('action-landing').selectOption(a.landing);
    if(a.via?.length) {
      await ed('action-draw').click();
      for(const p of a.via) await tap(p);
      await ed('action-draw').click();
    }
    if(a.start) {
      await page.getByText('起点、终点与曲线',{exact:true}).click();
      recorded.passInputs={start:await field('action-fixed-start').inputValue(),end:await field('action-fixed-end').inputValue()};
    }
    await ed('confirm-action').click();
  };
  const addEvent=async (ev)=>{
    await ed('tool:event').click();
    await field('event-kind').selectOption(ev.kind);
    await field('event-from').selectOption(ev.from);
    await field('event-target').selectOption(ev.target);
    if(ev.intendedTarget) await field('event-intendedTarget').selectOption(ev.intendedTarget);
    for(const [fieldName,value] of Object.entries({origin:ev.origin.join(','),impact:ev.impact.join(','),release:ev.releasePercent,contact:ev.contactPercent}))
      await field('event-'+fieldName).fill(String(value));
    await field('event-result').selectOption(ev.result);
    if(ev.control) {
      await page.locator('summary').filter({hasText:'球路经过点与偏转'}).click();
      await field('event-control').fill(ev.control.join(','));
    }
    const stages=['release','flight','contact','end'];
    if(data.invalidEventInput) {
      lastStep='S02';
      for(const [k,v] of Object.entries({release:data.invalidEventInput.releasePercent,contact:data.invalidEventInput.contactPercent}))
        await field('event-'+k).fill(String(v));
      recorded.invalidEvent={release:await field('event-release').inputValue(),contact:await field('event-contact').inputValue(),
        message:await ui('event-guidance').innerText(), previews:await Promise.all(stages.map(k=>ed('event-preview:'+k).isDisabled())),
        disabled:await ed('confirm-event').isDisabled(), before:await active()};
      await ed('confirm-event').scrollIntoViewIfNeeded();await shot('invalidEvent');
      stepsSeen.add('S02');
      lastStep='S03';
      await field('event-release').fill(String(ev.releasePercent));
      await field('event-contact').fill(String(ev.contactPercent));
    }
    recorded.eventPreview={};
    for(const stage of stages) {
      await ed('event-preview:'+stage).click();
      recorded.eventPreview[stage]=await svgData(board);
      await shot('event-'+stage);
    }
    await ed('confirm-event').click();
  };

  const showBall=async ()=>{
    if(await command('ball').getAttribute('aria-pressed')!=='true') await command('ball').click();
  };
  const onBoard=async ()=>{
    await actionBoard.waitFor();
    return {t:Number(await ui('range').inputValue()),title:await ui('frame-title').textContent(),ballText:await ui('ball-state').textContent(),
      actionText:await ui('comment-action').textContent(),note:await ui('comment-note').textContent(),
      clock:await ui('clock').textContent(),svg:await svgData(actionBoard)};
  };
  const seek=async (t)=>{
    await ui('range').fill(String(t));return onBoard();
  };
  const timeline=async (play, times, selected)=>
    page.evaluate(({play,times,selected})=>{
      const timeline=PL.makeTimeline(play,play.scenarios?.find(x=>x.id===selected)?.frames||play.frames);
      return {nodes:timeline.times, samples:times.map(t=>{
        const f=timeline.at(t).frame;
        return {t,holder:f.ball,flying:!!f.flying,ballPoint:f.flying,eventPhase:f.eventPhase??null,
          clock:timeline.clockAt(t),players:f.players.map(({id,x,y})=>({id,x,y})), actions:f.actions};
      })};
    },{play,times,selected});
  const samples=async (list)=>{
    const output=[];
    for(const t of list) {
      output.push(await seek(t));
      if([.699,.7,.799,.8,1.5,2].includes(t)) {await actionBoard.scrollIntoViewIfNeeded();await shot('sample-'+t);}
    }
    return output;
  };
  const stepAround=async (before)=>{
    await command('mode','time').click();
    await ui('step-select').selectOption('0.1');
    const values=[await seek(before)];
    await command('next-step').click(); values.push(await onBoard());
    await actionBoard.scrollIntoViewIfNeeded();
    await shot('step-at-'+before+'-'+(await command('scenario','main').count()?await command('scenario','main').getAttribute('aria-pressed'):'single'));

    await command('back-step').click(); values.push(await onBoard());
    return values;
  };
  const tab=async (name)=>command('tab',name).click();
  const captureVersions=async label=>{
    const versions={};
    for(const name of ['images','steps','text']){
      await tab(name);
      const target=ui('view');
      const summaries=await target.locator(name==='images'?'.pl-preview-card':name==='steps'?'.pl-steps-card':'.pl-textboard li').all();
      versions[name]={text:await target.innerText(),frames:[]};
      for(const item of summaries){
        const svg=item.locator('svg.pl-court');
        versions[name].frames.push({text:await item.innerText(),svg:await svg.count()?await svgData(svg):null});
      }
      await shot(label+'-'+name,target);
    }
    await tab('play');
    return versions;
  };
  const saveImage=async (idx)=>{
    await tab('images');
    const card=page.locator('.pl-preview-card').nth(idx);
    const svg=card.locator('.pl-image-court svg');
    const measured=await courtMeasure(svg);
    const promised=page.waitForEvent('download',{timeout:9000});
    await card.locator('[data-command="export-one"]').click();
    const download=await promised;
    const name='F0'+(idx+1)+'-download.png';
    await download.saveAs(out(name));
    recorded.evidence['download-'+idx]=rel(name);
    return {name:download.suggestedFilename(),court:await measurePng(page,fs.readFileSync(out(name)),measured,data.court,data.direction),
      text:await card.innerText(),image:await svgData(svg)};
  };
  const search=async (value)=>{
    await page.locator('input[data-field=q]').fill(value);
    const target=page.getByRole('link',{name:data.archive.name+'，打开回放',exact:true});
    await target.waitFor();
    return await target.innerText();
  };
  const reopen=async ({query=false,close=false}={})=>{
    if(close) {
      await page.close();
      page=await context.newPage();
      page.setDefaultTimeout(6200);
      board=page.locator('.ed-court svg');
      actionBoard=page.locator('[data-ui="board"] svg');
      await page.goto(origins+'#personal');
    }
    else if(!page.url().includes('#personal')) await page.goto(origins+'#personal');
    if(query) {
      if(fixture==='N03') await page.reload();
      recorded.searchTitle=await search(data.archive.name);
      if(fixture==='N03') recorded.searchTag=await search(data.archive.tags.at(-1));
      await shot('personal-search');
    }
    await page.getByRole('link',{name:data.archive.name+'，打开回放',exact:true}).click();
    await actionBoard.waitFor();
  };
  const endPreview=async ()=>{await command('back').click();await board.waitFor();};
  const publishFixture=(row)=>{
    fs.writeFileSync(out('formal.pending'),JSON.stringify(row,null,2)+'\n');
    fs.renameSync(out('formal.pending'),out('formal.json'));
  };
  let failure;
  try {
    await page.goto(origins+'#personal');
    recorded.environment=await page.evaluate(()=>({viewport:[innerWidth,innerHeight],visualViewport:[visualViewport.width,visualViewport.height],
      userAgent:navigator.userAgent,deviceScale:devicePixelRatio,maxTouchPoints:navigator.maxTouchPoints,
    }));
    recorded.build=build;
    recorded.formalCountBefore=await page.evaluate(()=>JSON.parse(localStorage.getItem('playlines-v1')||'[]').filter(r=>r.formal).length);
    await page.getByRole('link',{name:'开始画战术'}).last().click();
    await ed('setup-court:'+data.court).click();
    if(data.court==='full') await field('setup-direction').selectOption(data.direction);
    await ed('begin').click();
    if(test.id==='NEW-01') await ed('fill').click();
    else for(const [id,p] of Object.entries(data.openingPositions)) {
      await ed('tool:move').click();
      if(touch) await ed('select:'+id).tap(); else await ed('select:'+id).click();
      await tap(p);
      recorded.operation.push({type:touch?'Chromium touchscreen tap':'mouse placement',player:id,point:p});
    }
    if(data.frames[0].holder){
      await ed('tool:ball').click();
      await field('set-ball').selectOption(data.frames[0].holder);
    }
    await field('title').fill(data.frames[0].title);
    const row=await record();
    id=row.id;
    recorded.initial={court:row.draft.court,direction:row.draft.direction};
    await takeEditor('F01');
    recorded.initial.measure=await courtMeasure(board);
    stepsSeen.add('S01');
    const buildFrame=async(f)=>{
      recorded.operation.push({step:lastStep,add:f.id});
      await ed('add').click();
      if(f.id==='F02'||(f.id==='F03'&&fixture==='N06')) await takeEditor(f.id+'-inherited');
      if(f.id==='F02'&&fixture==='N05') {
        await ed('tool:pass').click();
        await field('action-kind').selectOption('pass');
        await field('action-player').selectOption('o1');
        recorded.receiverOptions=await field('action-target').locator('option').evaluateAll(x=>x.map(o=>o.value).filter(Boolean));
        await ed('cancel-action').scrollIntoViewIfNeeded();await shot('normal-pass-options');
        await ed('cancel-action').click();
      }
      for(const [id,p] of Object.entries(f.moves)) await drag(id,p);
      if(f.id==='F02'&&fixture==='N06') await takeEditor('F02-moved');
      for(const a of f.actions) await addAction(a);
      if(f.ballEvent) await addEvent(f.ballEvent);
      await field('title').fill(f.title);
      if(f.note) await field('note').fill(f.note);
      await takeEditor(f.id);
    };
    const stepOf={
      N01:['S02','S03','S03','S04','S04'],
      N02:['S02','S03','S03','S04'],
      N03:['S02','S02','S03'],
      N04:['S01','S02','S02'],
      N05:['S02','S03','S03','S03'],
      N06:['S01','S03'],
    }[fixture];
    const buildIndexed=async (f,i)=>{lastStep=stepOf[i];await buildFrame(f);stepsSeen.add(lastStep);};
    if(data.branches) {
      for(const [i,f] of data.frames.slice(1,4).entries()) await buildIndexed(f,i);
      lastStep='S04';
      await ed('frame:1').click();
      await ed('branch').click();
      await page.locator('input[name=branchName]').fill(data.branches[1].name);
      await page.getByRole('button',{name:'创建情景'}).click();
      const copied=(await record()).draft.scenarios;
      await shot('F02-branch-copy');
      await field('scenario').selectOption('main');
      recorded.branchBack={selected:await field('scenario').inputValue(),timeline:await page.locator('.ed-strip').innerText()};
      await shot('main-after-branch-copy');
      await field('scenario').selectOption(copied[1].id);
      await ed('frame:1').click();
      recorded.branchCreated=copied;
      for(const [i,f] of data.frames.slice(4).entries()) await buildIndexed(f,i+3);
    } else for(const [i,f] of data.frames.slice(1).entries()) await buildIndexed(f,i);
    if(data.timeMode!=='auto'){
      lastStep='S03';
      await ed('time-toggle').click();
      await ed('time-mode:'+data.timeMode).click();
      const values=data.clockInputsSeconds??data.durationInputsSeconds;
      for(const [i,value] of values.entries()) if(value!==null) await field('time:'+i).fill(String(fixture==='N04'&&i===1?24:value));
      if(fixture==='N04'){
        await ed('preview').click();
        recorded.invalidClock={route:page.url(),values:await Promise.all(values.map((_,i)=>field('time:'+i).inputValue())),
          error:await field('time:1').getAttribute('aria-invalid'),messages:await page.locator('.ed-field-error,.ed-notice').allTextContents()};
        await shot('invalidClock');
        await field('time:1').fill('23');
        recorded.correctedClock={error:await field('time:1').getAttribute('aria-invalid'),values:await Promise.all(values.map((_,i)=>field('time:'+i).inputValue()))};
        await shot('correctedClock');
      }
    }
    if(fixture!=='N01'){
      lastStep=fixture==='N03'||fixture==='N04'?'S03':'S04';
      await ed('preview').click();
      await showBall();
      const play=await page.evaluate(()=>PL.getPreview());
      const timeByFixture={
        N02:[1.1,1.5,2,4],
        N03:[0,1.5,1.6,2,2.5,3.2],
        N04:[0,1,3,3.1,5],
        N05:[...(data.eventSamples??[]).map(x=>x.t),1.5,2,2.5,3,4],
        N06:data.eventSamples?.map(x=>x.t),
      };
      const points=timeByFixture[fixture];
      recorded.preview={timeline:await timeline(play,points),ui:await samples(points)};
      if(fixture==='N04'||fixture==='N05'||fixture==='N06'){
        const before={N04:3,N05:.6,N06:.7}[fixture];
        recorded.preview.steps=await stepAround(before);
        const direct=await seek(recorded.preview.steps[1].t);
        recorded.preview.direct=direct;
        await shot('step-preview');
      }
      await endPreview();
      stepsSeen.add(lastStep);
    }
    lastStep=fixture==='N03'||fixture==='N04'?'S04':'S05';
    await ed('save').click();
    await page.locator('select[name=category]').selectOption(data.archive.category);
    if(fixture==='N03') {
      await page.getByRole('button',{name:'保存战术',exact:true}).click();
      const before=await record();
      recorded.blankName={formalCount:Number(Boolean(before.formal)),draftFrames:before.draft.frames.length,
        error:await page.locator('input[name=title]').getAttribute('aria-invalid'),message:await page.getByRole('dialog').innerText()};
      await shot('blankName',page.getByRole('dialog'));
    }
    await page.locator('input[name=title]').fill(data.archive.name);
    await page.locator('input[name=tags]').fill(data.archive.tags.join('、'));
    await page.getByRole('button',{name:'保存战术',exact:true}).click();
    const savedRow=await record();
    if(!savedRow?.formal) throw new Error('UI formal save did not produce a record. '+await page.getByRole('dialog').innerText());
    formal=savedRow.formal;
    recorded.formal={id:formal.id,title:formal.title,court:formal.court,direction:formal.direction,
      count:await page.evaluate(()=>JSON.parse(localStorage.getItem('playlines-v1')||'[]').filter(r=>r.formal).length),
      frames:formal.frames.map(({id,t,title,ball,actions,ballEvent,note})=>({id,t,title,ball,actions,ballEvent,note})),
      scenarios:formal.scenarios?.map(b=>({id:b.id,name:b.name,frames:b.frames.map(({id,t,title,ball,actions,ballEvent,note})=>({id,t,title,ball,actions,ballEvent,note}))})),
      category:formal.category,tags:formal.tags,
    };
    publishFixture(savedRow);
    if(fixture==='N04') recorded.rawClock={saved:await formalClock()};
    console.log('Formal saved',fixture,formal.id);
    await reopen({query:fixture==='N03'||fixture==='N05',close:fixture==='N02'});
    if(fixture!=='N02') {await page.reload();await actionBoard.waitFor();}
    recorded.reopened={equal:JSON.stringify((await record()).formal)===JSON.stringify(formal),url:page.url()};
    await shot('reopened');
    if(fixture==='N01'){
      recorded.branchReplay={};
      for(const b of formal.scenarios){
        await command('scenario',b.id).click();
        recorded.branchReplay[b.name]={id:b.id,nodes:(await timeline(formal,[],b.id)).nodes,steps:await stepAround(.9)};
        await actionBoard.scrollIntoViewIfNeeded();
        await shot('branch-replay-'+(b.id==='main'?'main':'alternate'));
        recorded.branchReplay[b.name].versions=await captureVersions('branch-'+(b.id==='main'?'main':'alternate'));
      }
      await page.reload();
      recorded.reloadBranches=await page.locator('[data-command=scenario]').allTextContents();
      await command('edit').click();await board.waitFor();
      recorded.reloadBranchesEditor=await field('scenario').locator('option').allTextContents();
      await shot('restored-editor');
    }
    if(fixture==='N02'){
      recorded.files=[await saveImage(1),await saveImage(2)];
    }
    if(fixture==='N03') {
      recorded.versions=await captureVersions('full-left');
      await command('edit').click();await board.waitFor();
      if(await ed('time-toggle').getAttribute('aria-expanded')!=='true') await ed('time-toggle').click();
      recorded.restoredDuration=[null,...await Promise.all([1,2,3].map(i=>field('time:'+i).inputValue()))];
      await shot('restoredDuration');
    }
    if(fixture==='N04') {
      await showBall();
      recorded.beforeFilter=await samples([1,3,5]);
      await seek(3);
      await command('filter','defense').click();
      recorded.afterFilter=await onBoard();
      recorded.filtered=await samples([1,3,5]);
      await shot('defenseFilter');
      await tab('steps');
      const step=page.locator('.pl-steps-card').nth(2);
      recorded.stepText=await step.innerText();
      await step.locator('[data-command=jump]').click();
      recorded.stepJump=await onBoard();await shot('stepJump');
      await page.reload();await actionBoard.waitFor();
      recorded.clockReplayAfterRefresh=await onBoard();
      recorded.rawClock.replayRefresh=await formalClock();
      await tab('text');
      const text=ui('view');
      recorded.clockText=await text.innerText();
      recorded.clockTextRows=await text.locator('.pl-textboard ol > li').evaluateAll(items=>items.map(item=>({
        title:item.querySelector('strong').innerText,
        clockLabels:[...item.querySelectorAll('[data-ui="text-clock"]')].map(label=>label.innerText),
        content:item.innerText,
      })));
      await shot('clockText',text);
      await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(origins).origin});
      await command('copy-text').click();
      recorded.clockClipboard=await eventually(async()=>{
        const contents=await page.evaluate(()=>navigator.clipboard.readText());
        assert.ok(contents.includes(data.frames[2].note),'Copy text preserves the new work’s own F03 note');
        return contents;
      });
      await tab('play');
      recorded.clockReplayAfterText=await onBoard();
      await command('edit').click();await board.waitFor();
      if(await ed('time-toggle').getAttribute('aria-expanded')!=='true') await ed('time-toggle').click();
      recorded.restoredClock=await Promise.all([0,1,2,3].map(i=>field('time:'+i).inputValue()));
      await shot('restoredClock');
      recorded.rawClock.openEditor=await formalClock();
      await page.reload();await board.waitFor();
      if(await ed('time-toggle').getAttribute('aria-expanded')!=='true') await ed('time-toggle').click();
      recorded.refreshedEditorClock=await Promise.all([0,1,2,3].map(i=>field('time:'+i).inputValue()));
      recorded.rawClock.editorRefresh=await formalClock();
      await shot('refreshedEditorClock');
    }
    if(fixture==='N05'){
      recorded.files=[await saveImage(1)];
      await tab('steps');
      recorded.eventStep=await page.locator('.pl-steps-card').nth(1).innerText();
      await shot('interception-step',page.locator('.pl-steps-card').nth(1));
      await tab('play');await showBall();
      recorded.dribbleReplay=await seek(1.5);await shot('dribble-transition');
      recorded.ending=await seek(4);
      await shot('right-hoop');
    }
    if(fixture==='N06'){
      await tab('steps');
      const step=page.locator('.pl-steps-card').nth(1);
      recorded.eventStep=await step.innerText();
      recorded.eventStepSvg=await svgData(step.locator('svg.pl-court'));
      await shot('block-step',step);
      await tab('images');
      const image=page.locator('.pl-preview-card').nth(1);
      recorded.eventImage=await svgData(image.locator('svg.pl-court'));
      await shot('block-image',image);
      await tab('play');
      await command('edit').click();
      await ed('frame:1').click();
      const before=(await active()).ballEvent;
      await ed('edit-event').click();
      await ed('confirm-event').click();
      const after=(await active()).ballEvent;
      await shot('block-confirmed');
      await page.reload();
      await ed('frame:1').click();
      const restored=(await active()).ballEvent;
      await shot('block-restored');
      recorded.eventRoundTrip={before,after,restored,formal:(await record()).formal.frames[1].ballEvent};
      await reopen();
      await showBall();
      recorded.ending=await seek(2);
      await shot('block-ending');
    }
    stepsSeen.add(lastStep);
  } catch(e) {
    failure={step:lastStep,message:e.message,stack:e.stack};
    console.log('Execution incident',fixture,lastStep,e.message.slice(0,450));
    try {await shot('execution-incident');} catch {}
  } finally {
    recorded.failure=failure??null;
    recorded.assertionMethod='Real browser input and read-only DOM/timeline inspection';
    recorded.stepsSeen=[...stepsSeen].sort();
    recorded.url=page.url();
    fs.writeFileSync(out('measurements.json'),JSON.stringify(recorded,null,2)+'\n');
    const evaluated=checksFor(test,fixture,recorded,formal,{VERSION,rel,meters});
    fs.writeFileSync(out('results.json'),JSON.stringify(evaluated,null,2)+'\n');
    await context.close();
    return evaluated;
  }
}));
await browser.close();
const aggregated=results.flat();
assert.equal(aggregated.length,cases.reduce((total,test)=>total+test.expectedResults.length,0));
assert.equal(new Set(aggregated.map(row=>row.checkpointId)).size,aggregated.length);
const counts={ PASS:0, FAIL:0, BLOCKED:0 };
for(const row of aggregated) counts[row.status]++;
if(!selected) fs.writeFileSync(join(output,'new-results.json'),JSON.stringify(aggregated,null,2)+'\n');
const summary={ origin:origins, build, browser:VERSION, inputVersion:suite.schemaVersion, inputHash, cases:cases.map(test=>test.id), counts };
fs.writeFileSync(join(output,selected?`new-${selected}-summary.json`:'new-summary.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary));
console.log(aggregated.map(r=>[r.checkpointId,r.status]));
if(counts.FAIL || counts.BLOCKED) process.exitCode=1;
