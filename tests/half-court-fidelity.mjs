import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchBrowser } from './playwright.mjs';

const root = new URL('../', import.meta.url);
const baseline = new URL('docs/Playlines 进攻与防守战术复核.html',root);
const fixture = new URL('docs/fixtures/half-court-v1.json',root);
const digest = bytes=>createHash('sha256').update(bytes).digest('hex');
const frozenHtml = await readFile(baseline);
const frozenPayload = await readFile(fixture);
assert.equal(digest(frozenHtml),'542fc4b1f9da1e3ad7310ec90f812550f1fa26cce69853a18d0b9a83162d99ef');
assert.equal(digest(frozenPayload),'8f2003f72f7d2e7e079779cdd1ce0d90c4cd7928257893b995ef844852f60483');
assert.equal(frozenHtml.toString().match(/id="payload" type="application\/json">([\s\S]*?)<\/script>/)[1],frozenPayload.toString());
const baselinePlays = JSON.parse(frozenPayload);
const url = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4461/');
const views = { desktop:{width:1440,height:900},portrait:{width:390,height:844},landscape:{width:844,height:390} };
const view = process.env.PLAYLINES_HC_VIEW || 'desktop';
const selected = (process.env.PLAYLINES_HC_CASES || '').split(',').filter(Boolean);
const output = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/half-court/current');
await mkdir(output,{recursive:true});

function commonSamples({ play, phases }) {
  const samples = new Set(Array.from({length:801},(_,index)=>index/100));
  const cue = value=>[value-.001,value,value+.001].forEach(time=>samples.add(Math.max(0,Math.min(8,time))));
  for (const [index,frame] of play.frames.entries()) {
    cue(frame.t);
    if (!index) continue;
    const previous=play.frames[index-1].t;
    const phase=value=>previous+(frame.t-previous)*value;
    for (const value of Object.values(frame.reviewStarts || {})) cue(phase(value));
    const flight=frame.actions.find(action=>['pass','shot','pullup','rebound'].includes(action.kind));
    if (flight) cue(phase(frame.ballEvent?.release ?? (flight.kind==='pass'?.2:flight.kind==='rebound'?.12:.55)));
    if (frame.ballEvent?.contact!=null) cue(phase(frame.ballEvent.contact));
  }
  for (const screen of play.screens || []) {cue(screen.from);cue(screen.to);}
  for (const {first,last} of phases) {
    cue(play.frames[first].t);
    cue(play.frames[last].t);
    samples.add((play.frames[first].t+play.frames[last].t)/2);
  }
  return [...samples].sort((a,b)=>a-b);
}

function inspectDiagram({ id, times, points, reference, compare, artwork = [] }) {
  const source = reference
    ? JSON.parse(document.querySelector('#payload').textContent).find(item=>item.id===id)
    : PL.teaching.find(item=>item.displayNumber===id);
  if (!source) throw Error('课程缺失 '+id);
  const play = reference ? source.play : source;
  const timeline = PL.makeTimeline(play);
  const frames = compare ? play.frames.map((frame,index)=>index===source.phases[source.comparison.phase].last
    ? source.comparison.frame : frame) : play.frames;
  const active = compare ? PL.makeTimeline(play,frames) : timeline;
  const toMetric = value=>PL.projectCourtPoint(value,play.court);
  const values = times.map(time=>{
    const {frame} = active.at(time);
    return {
      positions:Object.fromEntries(frame.players.map(p=>[p.id,toMetric([p.x,p.y])])),
      holder:frame.ball, flying:frame.flying ? toMetric(frame.flying) : null,
      routes:(frame.actions||[]).filter(action=>action.kind!=='screen').map(action=>[action.kind,action.player,action.target??null,action.points?.map(toMetric)]),
    };
  });
  const host = document.createElement('section');
  const drawings=artwork.map(time=>{
    const {frame}=active.at(time);
    return reference ? PL.reviewCourt(frame,play,time) : PL.court(frame,{...play,showBall:true,diagramTime:time});
  });
  const svg = points.map(time=>{
    const {frame} = active.at(time);
    host.innerHTML = reference ? PL.reviewCourt(frame,play,time) : PL.court(frame,{...play,showBall:true,diagramTime:time});
    const circles = [...host.querySelectorAll('[data-player]')].map(node=>{
      const match = node.getAttribute('transform')?.match(/translate\(\s*([\d.-]+)[\s,]+([\d.-]+)/);
      return [node.dataset.player,match?.slice(1).map(Number)];
    });
    return { tokens:Object.fromEntries(circles), ball:[...host.querySelectorAll('[data-court-ball]')].map(node=>['cx','cy'].map(name=>Number(node.getAttribute(name)))),
      holder:[...host.querySelectorAll('[data-court-holder]')].map(node=>node.dataset.player),
      screens:[...host.querySelectorAll('rect[data-screen-by]')].map(node=>({
        by:node.dataset.screenBy,against:node.dataset.screenAgainst,transform:node.getAttribute('transform'),
        width:Number(node.getAttribute('width')),height:Number(node.getAttribute('height')), dash:node.getAttribute('stroke-dasharray')
      })) };
  });
  return { id:play.id,times:active.times, duration:active.duration, title:source.title, phases:source.phases, values, svg,drawings };
}

const distance = (a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const screenGeometry = ({transform,width,height})=>{
  const number = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/ig;
  const [x,y,angle] = transform.match(number).map(Number);
  const radians = angle*Math.PI/180;
  return { center:[x,y], end:[x+Math.cos(radians)*width/2,y+Math.sin(radians)*width/2],width,height };
};

function compareSamples(expected,actual,samples,svgTimes,phases) {
  assert.equal(actual.times.length,expected.times.length);
  actual.times.forEach((value,index)=>assert.ok(Math.abs(value-expected.times[index]) <= .001));
  const readings = samples.map((time,index)=>{
    const a=actual.values[index], b=expected.values[index];
    assert.deepEqual(Object.keys(a.positions).sort(),Object.keys(b.positions).sort());
    const errors=Object.keys(a.positions).map(id=>distance(a.positions[id],b.positions[id]));
    const maxCenter=Math.max(...errors);
    const maxBall=a.flying&&b.flying?distance(a.flying,b.flying):null;
    const gaps=Object.entries(a.positions).flatMap(([id,point],i)=>Object.entries(a.positions).slice(i+1).map(([,other])=>distance(point,other)));
    const flightGap=a.flying?Math.min(...Object.entries(a.positions).filter(([id])=>id.startsWith('d')).map(([,point])=>distance(point,a.flying))):null;
    const atNode=expected.times.some(node=>Math.abs(time-node)<1e-8);
    const sameBall=a.holder===b.holder && Boolean(a.flying)===Boolean(b.flying);
    const sameRoutes=a.routes.length===b.routes.length && a.routes.every((route,routeIndex)=>{
      const wanted=b.routes[routeIndex];
      return route[0]===wanted[0] && route[1]===wanted[1] && route[2]===wanted[2] &&
        route[3]?.length===wanted[3]?.length && (!route[3] || route[3].every((point,i)=>distance(point,wanted[3][i])<=.02));
    });
    const status=maxCenter<=(atNode?.02:.05) && (maxBall===null || maxBall<=.05) &&
      sameBall && sameRoutes && Math.min(...gaps)>=.75 && (flightGap===null||flightGap>=.55) ? 'PASS':'FAIL';
    return { timeMs:time*1000,status,maxCenter,maxBall,minCenterGap:Math.min(...gaps),minFlightGap:flightGap,
      expectedBall:b.holder,actualBall:a.holder,sameBall,sameRoutes };
  });
  const svg = svgTimes.map((time,index)=>{
    const a=actual.svg[index], b=expected.svg[index];
    const sameIds=JSON.stringify(Object.keys(a.tokens).sort())===JSON.stringify(Object.keys(b.tokens).sort());
    const maxCenter=sameIds?Math.max(...Object.keys(a.tokens).map(id=>a.tokens[id]&&b.tokens[id]?distance(a.tokens[id],b.tokens[id]):Infinity)):Infinity;
    const sameRing=JSON.stringify(a.holder)===JSON.stringify(b.holder);
    const screenMatch=a.screens.length===b.screens.length && a.screens.every((screen,i)=>{
      const required=b.screens[i], actualScreen=screenGeometry(screen), expectedScreen=screenGeometry(required);
      return screen.by===required.by && screen.against===required.against && !screen.dash &&
        distance(actualScreen.center,expectedScreen.center)<=.02 && distance(actualScreen.end,expectedScreen.end)<=.02 &&
        Math.abs(screen.width-required.width)<=.02 && Math.abs(screen.height-required.height)<=.02;
    });
    const ballMatch=a.ball.length===b.ball.length && (!a.ball.length || distance(a.ball[0],b.ball[0])<=.05);
    return { timeMs:time*1000,status: maxCenter<=.02 && sameRing && screenMatch && ballMatch?'PASS':'FAIL',
      maxCenter,sameRing,screenMatch,ballMatch,expectedScreens:b.screens,actualScreens:a.screens };
  });
  const between = (a,b,row)=>row.timeMs >= a*1000-1e-6 && row.timeMs <= b*1000+1e-6;
  const segments = phases.map(({first,last,roles,title,test},index)=>{
    const from=expected.times[first], to=expected.times[last];
    const observations=readings.filter(row=>between(from,to,row));
    const drawing=svg.filter(row=>between(from,to,row));
    const metadata=actual.phases[index];
    const validPhase = metadata?.first===first && metadata?.last===last && metadata?.title===title &&
      metadata?.test===test && JSON.stringify(metadata?.roles)===JSON.stringify(roles);
    return { segment:index+1,frames:[first,last],fromMs:from*1000,toMs:to*1000,actors:roles,
      expected:test,title,actual:{validPhase,measured:observations.length,drawing:drawing.length},
      status:validPhase && observations.every(x=>x.status==='PASS') && drawing.every(x=>x.status==='PASS')?'PASS':'FAIL' };
  });
  return { readings,svg,segments };
}

const browser = await launchBrowser();
const records = [];
const artwork = [];
const toHtml = value=>String(value??'').replace(/[<>&"]/g,char=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'})[char]);
let build;
try {
  const referenceContext=await browser.newContext({ viewport:views[view], offline:true });
  const referencePage=await referenceContext.newPage();
  const referenceUrl = process.env.PLAYLINES_HC_REFERENCE ? pathToFileURL(resolve(process.env.PLAYLINES_HC_REFERENCE)) : baseline;
  await referencePage.goto(referenceUrl.href);
  const context=await browser.newContext({ viewport:views[view],hasTouch:view!=='desktop',isMobile:view!=='desktop' });
  const page=await context.newPage();
  await page.goto(url.href,{ waitUntil:'domcontentloaded' });
  await page.waitForFunction(()=>window.PL?.makeTimeline && PL.teaching?.some(item=>item.displayNumber));
  build=await page.locator('meta[name="playlines-build"]').getAttribute('content');
  for (const source of baselinePlays.filter(play=>!selected.length || selected.includes(play.id))) {
    const times=commonSamples(source);
    const drawing=new Set([0,8]);
    for (const phase of source.phases) {
      const a=source.play.frames[phase.first].t, b=source.play.frames[phase.last].t;
      [a,(a+b)/2,b].forEach(time=>drawing.add(time));
    }
    for (const screen of source.play.screens || []) {
      [screen.from-.001,screen.from,screen.to,screen.to+.001].forEach(time=>drawing.add(time));
    }
    const points=[...drawing].sort((a,b)=>a-b);
    const illustrations=source.phases.map(({first,last})=>(source.play.frames[first].t + source.play.frames[last].t)/2);
    const request={ id:source.id,times,points,...(view==='desktop'?{artwork:illustrations}:{}) };
    const expected=await referencePage.evaluate(inspectDiagram,{ ...request,reference:true });
    const actual=await page.evaluate(inspectDiagram,request);
    const result=compareSamples(expected,actual,times,points,source.phases);
    records.push({ build,view,viewport:views[view],entry:url.href,caseId:'HC-02',play:source.id,branch:'main', ...result });
    if (view==='desktop') {
      artwork.push({ id:source.id,title:source.title,playId:actual.id,illustrations,
        expected:expected.drawings,candidate:actual.drawings,phases:result.segments });
    }
    if (source.comparison) {
      const phase = source.phases[source.comparison.phase];
      const start=source.play.frames[phase.first].t, end=source.play.frames[phase.last].t;
      const branchTimes=times.filter(time=>time>=start && time<=end);
      const branchPoints=points.filter(time=>time>=start && time<=end);
      const branch={id:source.id,times:branchTimes,points:branchPoints,compare:true};
      const a=await referencePage.evaluate(inspectDiagram,{...branch,reference:true});
      const b=await page.evaluate(inspectDiagram,branch);
      records.push({build,view,viewport:views[view],entry:url.href,caseId:'HC-06',play:source.id,branch:'under',
        ...compareSamples(a,{...b,phases:[b.phases[source.comparison.phase]]},branchTimes,branchPoints,[phase])});
    }
  }
} finally {
  await browser.close();
  await writeFile(join(output,`fidelity-${view}.json`),JSON.stringify({ build,records },null,2)+'\n');
  if (artwork.length) {
    const evidence=artwork.map(course=>`<section id="${toHtml(course.id)}"><h2>${toHtml(course.id)} · ${toHtml(course.title)}</h2>
      ${course.phases.map((phase,index)=>`<details><summary>${phase.segment} · ${toHtml(phase.title)} · ${course.illustrations[index].toFixed(3)} 秒 · ${phase.status}</summary>
        <p>${toHtml(phase.expected)}</p><a href="${toHtml(new URL('#player?id='+course.playId,url).href)}">打开候选回放</a>
        <div class="pair"><figure><figcaption>冻结原件</figcaption>${course.expected[index]}</figure>
        <figure><figcaption>产品候选</figcaption>${course.candidate[index]}</figure></div></details>`).join('')}</section>`).join('');
    const page=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Playlines 半场逐段画面对照</title><style>body{font:16px/1.55 system-ui,sans-serif;margin:2rem;color:#211c18;background:#fffaf4}
      main{max-width:1024px;margin:auto}details{margin:.5rem 0;border-top:1px solid #cbbbaa;padding:.6rem 0}summary{cursor:pointer}
      figure{margin:0}figure svg{width:100%;height:auto;max-height:570px;display:block}.pair{display:grid;grid-template-columns:1fr 1fr;gap:.8rem}
      nav a{margin:.25rem .75rem .25rem 0;display:inline-block}@media(max-width:600px){body{margin:.75rem}.pair{gap:.35rem}}</style>
      <main><h1>半场战术逐段画面对照</h1><p>候选构建 ${toHtml(build)}。每段使用独立原件和应用实际绘制的中间画面。自动检测结果另见 JSON。</p>
      <nav>${artwork.map(course=>`<a href="#${toHtml(course.id)}">${toHtml(course.id)}</a>`).join('')}</nav>${evidence}</main></html>`;
    await writeFile(join(output,'逐段画面对照.html'),page);
  }
}
const failed = records.flatMap(row=>row.segments.filter(b=>b.status==='FAIL').map(b=>[row.play,row.branch,b.segment]));
console.log(JSON.stringify({ build,view,plays:records.length,samples:records.reduce((count,row)=>count+row.readings.length,0),failed }));
assert.ok(records.length && !failed.length);
