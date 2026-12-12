import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2]);
const evidence = 'ios/';
const load = name => {
  const path=join(root,evidence,name);
  return existsSync(path) ? readFileSync(path,'utf8') : '';
};
const rows = load('state.jsonl').trim().split('\n').filter(Boolean).map(JSON.parse);
const controls = state => [state.back,state.home].filter(Boolean);
const inside = (box,view) => box && box[0]>=view[0]-1 && box[1]>=view[1]-1
  && box[0]+box[2]<=view[0]+view[2]+1 && box[1]+box[3]<=view[1]+view[3]+1;
const navOkay = state => controls(state).length === 2 && state.back.box[0]<state.home.box[0]
  && state.overflow<=1 && controls(state).every(control => control.hit && inside(control.box,state.viewport)
      && Math.min(control.box[2],control.box[3])>=43.99 && control.textWidth<=control.width+1);
const trustedTouches = trace => trace.filter(state=>state.event?.trusted && state.event.type==='touchend');
const action = value => state => state.event?.action===value;
const screenshotPaths = mode => {
  const manifest = load(`${mode}/manifest.json`);
  return manifest ? [...JSON.parse(manifest).flatMap(result=>result.attachments)]
    .filter(attachment=>attachment.exportedFileName.endsWith('.png'))
    .map(attachment=>`${evidence}${mode}/${attachment.exportedFileName}`) : [];
};
const modes = ['portrait','landscape'].map(mode => {
  const trace = rows.filter(state=>state.session===mode);
  const touches = trustedTouches(trace);
  const screenshot = screenshotPaths(mode);
  const log = load(mode+'.log');
  const destinations = ['返回教学库','返回我的战术','返回战术回放','返回画板'];
  const cold = trace.find(state=>state.title==='我的战术');
  const arrived = trace.find(state=>state.hash.startsWith('#player') && state.back?.name==='返回教学库');
  const rotated = trace.find(state=>state.page===arrived?.page && state.orientation !== mode &&
    state.hash.startsWith('#player') && state.back?.name==='返回教学库' && navOkay(state));
  const short = trace.find(state=>state.orientation==='landscape' && state.next?.hit && state.court && state.controls
    && state.controls[0]>=state.court[0]+state.court[2]-1 && state.field && inside(state.field,state.viewport));
  const navigation = destinations.map(label => trace.find(state=>state.back?.name===label && navOkay(state)));
  const actor = trace.find(state=>state.event?.type==='touchstart' && state.event.trusted && action('o1')(state));
  const blank = trace.find(state=>state.hash.startsWith('#editor') && state.event?.type==='touchstart'
    && state.event.trusted && !state.event.action && state.blank &&
    Math.hypot(state.event.x-state.blank[0],state.event.y-state.blank[1])<=4);
  const final = trace.findLast(state=>state.title==='我的战术');
  const initialDraft = trace.find(state=>state.hash.startsWith('#editor'))?.draft;
  const persistedDrag = initialDraft?.anchor && final?.draft?.anchor &&
    (Math.abs(initialDraft.anchor.x-final.draft.anchor.x)+Math.abs(initialDraft.anchor.y-final.draft.anchor.y))>0.25;
  const passed = log.includes(`NAV-IOS ${mode} PASS`) && log.includes('** TEST SUCCEEDED **');
  const systemBack = [...log.matchAll(/Safari chrome Back (?:toolbar|edge swipe) at ([0-9.]+)/g)].some(match => {
    const after = Number(match[1]);
    const sorted = trace.filter(state=>state.at>=after).sort((a,b)=>a.at-b.at);
    const returned = sorted.findIndex(state=>state.title==='我的战术' && state.event?.type==='popstate');
    return returned>=0 && sorted[returned].scroll<=2 &&
      !sorted.slice(0,returned).some(state=>state.event?.type==='click' && state.event?.action==='back');
  });
  return {
    mode, passed, cold:cold?.orientation ?? null, viewport:[...new Set(trace.map(state=>JSON.stringify(state.viewport)))].map(JSON.parse),
    orientation:[...new Set(trace.map(state=>state.orientation))], didRotate:!!rotated,
    arrived, short, navigation, touches:touches.map(({hash,event})=>({hash,event})), actor, blank, final, persistedDrag,
    exactReplays:[...new Set(trace.map(state=>state.t).filter(value=>value!==null))],
    systemBack,
    editorGestures:log.split('\n').filter(line=>line.includes('NAV-IOS') && /blank scroll|actor drag/.test(line)),
    teachingScroll:log.split('\n').find(line=>line.includes('teaching scroll source')),
    screenshot,
    evidence:[`${evidence}${mode}.log`,...screenshot].filter(path=>existsSync(join(root,path))),
    touchOkay:['back','home','present','next-step'].every(name=>touches.some(action(name)))
  };
});
const common = ['state.jsonl','candidate-sw-sha.txt','device.txt','xcode.txt'].map(path=>evidence+path)
  .filter(path=>existsSync(join(root,path)));
const worker = load('candidate-sw.js');
const candidate = {
  build:/const cacheName = cachePrefix \+ '([a-f0-9]+)'/.exec(worker)?.[1] ?? null,
  sha256:createHash('sha256').update(worker).digest('hex')
};
const metrics = {
  simulator:load('device.txt').trim(), xcode:load('xcode.txt').trim(),
  userAgent:rows.find(state=>state.event?.userAgent)?.event.userAgent ?? null, modes
};
const nav = modes.every(mode=>mode.cold===mode.mode && mode.navigation.every(Boolean) && mode.didRotate && mode.touchOkay && mode.short);
const restore = modes.every(state=>state.passed && state.systemBack && state.actor && state.blank
  && state.persistedDrag && state.editorGestures.length===2 && state.teachingScroll && state.final?.personalFilter==='saved');
const recorded = metrics.xcode.includes('Xcode') && metrics.simulator.includes('iPhone 18 Pro') && !!metrics.userAgent
  && modes.every(mode=>mode.screenshot.length>=7 && mode.orientation.length===2 && mode.viewport.length>=2);
const expected = [
  '原生触控命中，导航在实际可视区内，标签完整，短横屏导航与球场主控可达。',
  '系统后退和页级返回恢复教学筛选、个人筛选、回放时间和编辑草稿，真实触控可独立拖动球衣与滚动画板。',
  '记录 iPhone 设备类型、系统、Safari 版本、方向、截图、触控路径与实际可视区。'
];
const results = [nav,restore,recorded].map((ok,index)=>({
  caseId:'NAV-T17',checkpointId:`NAV-T17.${index+1}`,environmentId:'I',expected:expected[index],
  status:ok?'PASS':'FAIL',candidate,browser:'iPhone 18 Pro iOS 27.2 Safari Simulator',input:'XCTest 原生触控、设备转向及 Safari 浏览器后退',
  actual:metrics,evidence:[...common,...modes.flatMap(mode=>mode.evidence)]
}));
writeFileSync(join(root,'ios-results.json'),JSON.stringify(results,null,2)+'\n');
for (const row of results) console.log(row.checkpointId,row.status);
assert.ok(results.every(row=>row.status==='PASS'),'原生 Safari 导航验收有未通过项');
