// Real UI, isolated browser storage and unmodified network. No fixture or solver imports.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchBrowser } from '../playwright.mjs';

const origin=new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4469/');
const out=resolve(process.env.PLAYLINES_QA_OUT || 'test-results/tactic-agent/five-live');
const views={desktop:[1440,900],portrait:[390,844],landscape:[844,390]};
const scenarios=[
  {id:'01',view:'desktop',input:'画一个电梯门战术，4号位持球，3、5号位给1号位挡拆掩护，1号位接球三分',
    possession:['o4','o1',null],finish:'three',support:['o2'],by:['o3','o5'],beneficiary:'o1'},
  {id:'02',view:'portrait',input:'半场高位挡拆，1号持球，5号给1号掩护，1号借掩护突破后传给顺下的5号上篮。',
    possession:['o1','o5',null],finish:'layup',support:['o2','o3','o4'],by:['o5'],beneficiary:'o1'},
  {id:'03',view:'landscape',input:'攻左篮，2号持球，4号给2号掩护，2号运球借过，4号外弹，2号传给4号投三分。',
    possession:['o2','o4',null],finish:'three',support:['o1','o3','o5'],by:['o4'],beneficiary:'o2',direction:'left'},
  {id:'04',view:'portrait',input:'画一个传切配合，1号持球传给3号，1号空切篮下，3号回传给1号上篮。',
    possession:['o1','o3','o1',null],finish:'layup',support:['o2','o4','o5']},
  {id:'05',view:'desktop',input:'3号持球突破到禁区，分给外线的2号接球投三分。',
    possession:['o3','o2',null],finish:'three',support:['o1','o4','o5']}
];
const selected=(process.env.PLAYLINES_TA_CASES || '').split(',').filter(Boolean);
const matrix=scenarios.flatMap(s=>(process.env.PLAYLINES_QA_VIEWS || s.view).split(',').map(view=>({...s,view,name:s.id+'-'+view})))
  .filter(s=>!selected.length || selected.includes(s.id) || selected.includes(s.name));
assert.ok(matrix.length && matrix.every(s=>views[s.view]),'请指定有效的用例、视口');
const clean=(key,value)=>/token|authorization|secret|api[_-]?key/i.test(key)?undefined:value;
const save=(file,data)=>writeFile(join(out,file),JSON.stringify(data,clean,2)+'\n');
const distance=([x,y],[u,v])=>Math.hypot(x-u,y-v);
const rim=[12.425,7.5];
const outside=([x,y])=>14-x<=1.575+Math.sqrt(6.725**2-6.575**2)?
  Math.min(y,15-y)<.9:distance([x,y],rim)>6.75;
const offense=['o1','o2','o3','o4','o5'];

// Read the rendered centres with the actual court's inverse transform. The data
// attributes locate the actors, but the measurements use the SVG transforms.
async function board(page) {
  return page.locator('[data-agent="board"] svg').evaluate(svg=>{
    const field=svg.querySelector('[data-court-field]');
    const inverse=field.getScreenCTM().inverse();
    const left=!!svg.querySelector('[data-court-end="left"]');
    const actors={};
    for (const element of svg.querySelectorAll('[data-player]')) {
      const {x,y}=new DOMPoint(0,0).matrixTransform(element.getScreenCTM()).matrixTransform(inverse);
      actors[element.dataset.player]=left?[14-x,15-y]:[x,y];
    }
    return {t:+document.querySelector('[data-agent="range"]').value,actors,
      size:[+field.getAttribute('width'),+field.getAttribute('height')],
      direction:left?'left':'right',holder:svg.querySelector('[data-court-holder]')?.dataset.player??null,
      flight:!!svg.querySelector('[data-court-ball]'),
      screens:[...svg.querySelectorAll('[data-review-screen]')].map(e=>({
        by:e.dataset.screenBy,for:e.dataset.screenBeneficiary,against:e.dataset.screenAgainst})),
      paths:[...svg.querySelectorAll('[data-action-kind]')].map(e=>[e.dataset.actionKind,e.dataset.actionPlayer])};
  });
}
async function seek(page,t) {
  await page.locator('[data-agent="range"]').evaluate((element,time)=>{
    element.value=String(time);
    element.dispatchEvent(new Event('input',{bubbles:true}));
  },t);
  return board(page);
}

async function run(browser,s) {
  const [width,height]=views[s.view];
  const context=await browser.newContext({viewport:{width,height},isMobile:s.view!=='desktop',hasTouch:s.view!=='desktop'});
  const page=await context.newPage();
  const ev={...s,build:null,startedAt:new Date().toISOString(),viewport:{width,height},checks:[],screenshots:[],nodes:[],transfers:[],passed:false};
  const check=(what,expected,actual,ok)=>{
    ev.checks.push({what,expected,actual,passed:!!ok});
  };
  async function capture(label) {
    const path=s.name+'-'+label+'.png';
    await page.screenshot({path:join(out,path),fullPage:true,timeout:10000});
    ev.screenshots.push(path);
  }
  try {
    await page.goto(new URL('#agent',origin).href,{waitUntil:'domcontentloaded',timeout:60000});
    ev.build=await page.locator('meta[name="playlines-build"]').getAttribute('content');
    const input=page.locator('[data-agent="input"]');
    await input.fill(s.input);
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname.endsWith('/api/tactic-agent'),{timeout:120000}),
      page.locator('[data-agent="send"]').click()
    ]);
    ev.http=response.status();
    const data=await response.json();
    ev.response=data;
    assert.equal(ev.http,200);
    assert.equal(data.status,'ready',data.error || data.question?.text || '未生成可播放版本');
    const {play}=data.version;
    const frames=play.frames;
    const trace=data.trace ?? data.version.trace;
    check('模型请求与正式检查','模型完成且 check_tactic 已执行',trace?.tools?.map(t=>[t.name,t.status]),
      trace?.modelCalls>0 && trace.modelRequests?.some(r=>r.status==='completed') && trace.tools?.some(t=>t.name==='check_tactic'));
    await page.locator('[data-agent="board"] svg').waitFor();
    const opening=await board(page);
    ev.opening=opening;
    await capture('opening');
    check('场线与人数','14 × 15 米，十人',opening.size,opening.size[0]===14 && opening.size[1]===15 && Object.keys(opening.actors).length===10);
    check('攻向',s.direction || play.direction,opening.direction,opening.direction===(s.direction || play.direction));
    const first=opening.actors, handler=s.possession[0];
    const d=distance(first[handler],rim);
    check('开场持球位置',handler+' 在三分线外，距筐不超过 9.8 米',{holder:opening.holder,distance:d},
      opening.holder===handler && outside(first[handler]) && d<=9.8);
    for (const actor of s.support) {
      const nearest=Math.min(...offense.filter(o=>o!==actor).map(o=>distance(first[actor],first[o])));
      const toRim=distance(first[actor],rim);
      check(actor+' 接应','外线、距筐 ≤ 8.5 米、距队友 ≤ 5.5 米',{nearest,toRim},
        outside(first[actor]) && nearest<=5.5 && toRim<=8.5);
    }
    const reported=trace?.checks?.find(c=>c.rule==='opening.shape')?.actual?.duels ?? [];
    const marked=new Set();
    for (const id of offense) {
      const defender='d'+id[1];
      const attacker=reported.find(d=>d.defender===defender)?.attacker ?? id;
      const [x,y]=first[attacker], [u,v]=first[defender], dx=rim[0]-x,dy=rim[1]-y;
      const gap=distance([x,y],[u,v]), along=((u-x)*dx+(v-y)*dy)/(dx**2+dy**2);
      const lateral=Math.abs((u-x)*dy-(v-y)*dx)/Math.hypot(dx,dy);
      check(defender+' → '+attacker,'篮侧、间距 0.55–1.50 米、偏移 ≤ 0.75 米',{gap,along,lateral},
        !marked.has(attacker) && along>0 && along<1 && gap>=.5499 && gap<=1.5001 && lateral<=.7501);
      marked.add(attacker);
    }
    await page.locator('[data-agent-action="step-forward"]').click();
    ev.step=await board(page);
    check('前进一步',.1,ev.step.t,ev.step.t===.1);
    await page.reload({waitUntil:'domcontentloaded',timeout:60000});
    await page.locator('[data-agent="board"] svg').waitFor();
    ev.restored=await board(page);
    const resumed=await page.locator('[data-version-id]').first().getAttribute('data-version-id');
    check('刷新恢复','相同版本、时刻与十人位置',{version:resumed,t:ev.restored.t},resumed===data.version.id &&
      ev.restored.t===.1 && Object.keys(first).every(id=>distance(ev.restored.actors[id],ev.step.actors[id])<.001));
    await capture('refresh');
    const buttons=page.locator('[data-agent-action="frame"]');
    assert.equal(await buttons.count(),frames.length);
    for (let i=0;i<frames.length;i++) {
      await buttons.nth(i).click();
      const node=await board(page);
      ev.nodes.push(node);
      check('第 '+(i+1)+' 帧球权',frames[i].ball,node.holder,node.holder===frames[i].ball);
      await capture('f'+(i+1));
    }
    const nodes=ev.nodes;
    const possession=nodes.map(f=>f.holder).filter((v,i,list)=>!i || v!==list[i-1]);
    check('球权顺序',s.possession,possession,JSON.stringify(possession)===JSON.stringify(s.possession));
    const actions=frames.flatMap((f,i)=>f.actions.map(a=>({...a,index:i})));
    const passes=actions.filter(a=>a.kind==='pass');
    const shot=actions.findLast(a=>['shot','pullup'].includes(a.kind));
    check('传球链',s.possession.length-2,passes.length,passes.length===s.possession.length-2 &&
      passes.every((a,i)=>a.player===s.possession[i] && a.target===s.possession[i+1]));
    assert.ok(shot && passes.length,'传球或投篮缺失');
    for (const a of [...passes,shot]) {
      const i=a.index, start=nodes[i-1].t, dt=nodes[i].t-start, ball=frames[i].ballEvent;
      const release=start+dt*(ball?.release ?? (a===shot?.55:.2));
      const contact=start+dt*(ball?.contact ?? 1);
      const before=await seek(page,release-.002);
      const flight=await seek(page,(release+contact)/2);
      ev.transfers.push({frameId:frames[i].id,kind:a.kind,release,contact,before,flight});
      check(a.kind+' 第 '+(i+1)+' 帧离手','原人持球→飞行→到位',[before.holder,flight.flight,nodes[i].holder],
        before.holder===a.player && !flight.holder && flight.flight && nodes[i].holder===(a.target??null));
      if (a===shot) {
        const location=before.actors[a.player],range=distance(location,rim);
        check('终结球员和出手位置',[s.possession.at(-2),s.finish],{actor:a.player,finish:a.finish,location,range},
          a.player===s.possession.at(-2) && a.finish===s.finish && (a.finish==='three'?outside(location):range<=2.5));
        await capture('shot-flight');
      }
    }
    const passIndex=passes.at(-1).index;
    if (s.by) {
      const screenIndex=nodes.findIndex(node=>s.by.every(actor=>node.screens.some(w=>w.by===actor && w.for===s.beneficiary)));
      check('掩护实心屏',s.by,{screenIndex,screens:nodes[screenIndex]?.screens},screenIndex>0 && screenIndex<passIndex);
      if (screenIndex>0 && s.id==='01') {
        const a=first.o3,b=first.o5,gap=distance(a,b);
        const side=([x,y])=>((b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]))/gap;
        const at=nodes[screenIndex].actors,closed=distance(at.o3,at.o5);
        const before=nodes[screenIndex-1].actors;
        const sign=Math.sign(side(first.o1));
        check('先穿过再合拢，追防留入口侧','开门、异侧、收口、同一追防人',
          {gap,closed,entry:side(first.o1),exit:side(before.o1),defender:side(at.d1)},
          gap>=1.2 && gap<=4.2 && closed>=.45 && closed<=1.65 && gap-closed>=.35 &&
          sign*side(before.o1)<-.2 && side(at.d1)*sign>0);
      } else if (screenIndex>0) {
        const id=s.by[0], action=s.id==='02'?'roll':'pop';
        const start=nodes[screenIndex].actors;
        const change=distance(nodes[passIndex].actors[id],rim)-distance(start[id],rim);
        const dribble=actions.find(a=>a.kind==='dribble' && a.player===handler && a.index>screenIndex && a.index<passIndex);
        check('借掩护持球突破','屏后运球，传球前完成',dribble?.index,!!dribble &&
          distance(nodes[dribble.index].actors[handler],start[handler])>.2);
        check(id+' 掩护后跑位',action,{change},(action==='roll'?change<0:change>0) &&
          actions.some(a=>a.kind===action && a.player===id && a.index>screenIndex && a.index<=passIndex));
      }
    }
    if (s.id==='04') {
      const start=passes[0].index,delta=distance(nodes[start].actors.o1,rim)-distance(nodes[passIndex].actors.o1,rim);
      check('传切后回传','1 号无球切向篮下再接回传',{start,passIndex,delta},start<passIndex && delta>1 &&
        actions.some(a=>a.kind==='run' && a.player==='o1' && a.index>start && a.index<=passIndex));
    }
    if (s.id==='05') {
      const drive=nodes.slice(1,passIndex).find(f=>f.holder==='o3' && f.actors.o3[0]>=8.2 && Math.abs(f.actors.o3[1]-7.5)<=2.45);
      check('突破分球','3 号持球进入禁区，2 号在线外接稳',{drive:drive?.actors.o3,catch:nodes[passIndex].actors.o2},
        !!drive && outside(nodes[passIndex].actors.o2) &&
        actions.some(a=>a.kind==='dribble' && a.player==='o3' && a.index<passIndex));
    }
    ev.passed=ev.checks.every(c=>c.passed);
    if (!ev.passed) ev.error=ev.checks.filter(c=>!c.passed).map(c=>c.what).join('、');
  } catch (error) {
    ev.error=error.message;
    await capture('failure').catch(()=>{});
  } finally {
    ev.finishedAt=new Date().toISOString();
    await save(s.name+'.json',ev);
    await context.close();
  }
  const summary={name:s.name,passed:ev.passed,error:ev.error,build:ev.build,checks:ev.checks.length};
  console.log(JSON.stringify(summary));
  return summary;
}

await mkdir(out,{recursive:true});
const browser=await launchBrowser();
const queue=[...matrix],results=[];
async function worker() {
  while (queue.length) results.push(await run(browser,queue.shift()));
}
try {
  await Promise.all([worker(),worker()]);
  await save('summary.json',results);
  assert.equal(new Set(results.map(r=>r.build)).size,1,'构建不一致');
  assert.ok(results.every(r=>r.passed && r.build),'有失败或构建证据缺失，见 summary.json');
} finally {await browser.close()}
