import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const [file,mode='candidate'] = process.argv.slice(2);
const rows = (await readFile(file,'utf8')).trim().split('\n').map(JSON.parse);
const fixtures=['court-f1-half-right','court-f1-full-left'];
const summary={};
for(const id of fixtures){
 const states=rows.filter(s=>s.case===id && s.loadedInLandscape);
 assert.ok(states.length,id);
 const events=states.filter(s=>s.event?.trusted);
 const first=states.find(s=>s.loadedInLandscape && !s.portrait && !s.presenting);
 assert.ok(first,id+' was loaded natively in landscape');
 assert.equal(first.viewport[0]>first.viewport[1],true);
 const shortened=states.filter(s=>!s.portrait&&!s.presenting&&s.viewport[3]<=320);
 assert.ok(shortened.length,id+' Safari bars present at least once');
 const landscapeNormal=states.filter(s=>!s.portrait&&!s.presenting);
 const normalStep=events.find(s=>s.event.cmd==='next-step'&&!s.portrait&&!s.presenting);
 const presentStep=events.find(s=>s.event.cmd==='next-step'&&!s.portrait&&s.presenting);
 const portraitPresentStep=events.find(s=>s.event.cmd==='next-step'&&s.portrait&&s.presenting);
 assert.ok(normalStep&&presentStep&&portraitPresentStep,id+' native landscape and portrait steps');
 for(const [observed,expected] of [[normalStep,2.4],[presentStep,2.5],[portraitPresentStep,2.6]]) {
   assert.ok(Math.abs(observed.time-expected)<.002);
 }
 assert.ok(states.some(s=>s.portrait&&!s.presenting&&Math.abs(s.time-2.7)<.002));
 assert.ok(events.some(s=>s.event.cmd==='present'&&s.presenting&&!s.portrait));
 assert.ok(events.some(s=>s.event.cmd==='present'&&s.presenting&&s.portrait));
 for(const s of states){
  assert.equal(s.mode,'time');assert.equal(s.step,'0.1');assert.equal(s.branch,'alternate');assert.equal(s.filter,'defense');assert.equal(s.speed,'1.5');
  const [a,b,c,d]=s.matrix;
  const horiz=Math.hypot(a,b), vert=Math.hypot(c,d);
  assert.ok(Math.abs(horiz-vert)/Math.max(horiz,vert)<.011);
  const length=id.includes('half')?14:28;
  const ratio=(s.field[1][0]-s.field[0][0])/(s.field[1][1]-s.field[0][1]);
  assert.ok(Math.abs(ratio/(length/15)-1)<.011);
  assert.ok(s.maxScrollX<=1);
 }
 const contained=(s,rect)=>rect[0]>=-1&&rect[1]>=-1&&rect[0]+rect[2]<=s.viewport[2]+1&&rect[1]+rect[3]<=s.viewport[3]+1;
 const fieldBox=s=>[...s.field[0],s.field[1][0]-s.field[0][0],s.field[1][1]-s.field[0][1]];
 const composed=landscapeNormal.find(s=>contained(s,fieldBox(s))&&['next','previous','play','slider'].every(key=>contained(s,s.bounds[key])));
 if(mode==='candidate'){
   assert.ok(composed,id+' normal-landscape court and primary controls visible together');
   assert.ok(normalStep.bounds.controls[0]>=normalStep.bounds.court[0]+normalStep.bounds.court[2]-.5);
   for(const s of [normalStep,presentStep,portraitPresentStep]){
    assert.ok(s.bounds.next[2]>=43.8&&s.bounds.next[3]>=43.8,'44 CSS px Native tap target');
    assert.ok(contained(s,s.bounds.next),'tapped next visible');
   }
   for(const s of [presentStep,portraitPresentStep]){
    assert.ok(contained(s,fieldBox(s)));
    assert.ok(contained(s,s.bounds.exit));
   }
 }
 const details=s=>({viewport:s.viewport.slice(2),scrollY:s.scrollY,field:fieldBox(s),bounds:s.bounds});
 summary[id]={initial:details(first),compactedNormal:composed&&details(composed),normalTouch:details(normalStep),landscapeTouch:details(presentStep),portraitTouch:details(portraitPresentStep),nativeTaps:events.length};
}
if(mode==='candidate'){
 const portraitOnly=rows.filter(s=>s.case==='court-f1-half-right'&&!s.loadedInLandscape);
 assert.ok(portraitOnly.length,'portrait-only application load');
 assert.ok(portraitOnly.every(s=>s.portrait),'portrait-only flow never rotates');
 assert.ok(portraitOnly.some(s=>s.event?.trusted&&s.event.cmd==='next-step'&&s.presenting&&Math.abs(s.time-2.4)<.002));
 assert.ok(portraitOnly.some(s=>s.event?.trusted&&s.event.cmd==='present'&&s.presenting&&Math.abs(s.time-2.5)<.002));
 assert.ok(portraitOnly.some(s=>!s.presenting&&Math.abs(s.time-2.5)<.002));
 summary.portraitOnly={viewport:portraitOnly[0].viewport.slice(2),from:2.4,to:2.5,nativeExit:true};
}
console.log(JSON.stringify(summary,null,2));
