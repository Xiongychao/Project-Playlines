import { readFile } from 'node:fs/promises';
import { lineup, reference, sources } from '../content/teaching/actions/catalog.mjs';
import { animationVersion, unprojectCourtPoint } from './timeline-core.mjs';

const asPoint = point => unprojectCourtPoint(point, 'half');
const info = {
  'CT-05':'switch','CT-06':'over','CT-07':'under','CT-08':'hedge',
  'CT-09':'roll','CT-10':'short-roll','CT-11':'pop','CT-12':'holder-shot','CT-20':'trap','CT-21':'drop',
};
const beneficiaryOf = id => id==='CT-17' || id==='CT-19'?'o3':'o1';

function screenShapes(record) {
  const active = new Map();
  const entries = [];
  record.beats.forEach((beat,index)=>{
    const now = new Set();
    for (const {by,against,ends:[a,b]} of beat.marks || []) {
      const pair = by+'-'+against;
      now.add(pair);
      const prior = active.get(pair);
      if (prior && prior.index===index-1) {
        prior.screen.to=beat.t;
        prior.index=index;
        continue;
      }
      const [dx,dy]=[b[0]-a[0],b[1]-a[1]];
      const guideLength=Math.hypot(dx,dy);
      // Calibration lines set the pose. Insertable screens use the product's physical dimensions.
      const length=guideLength>=.65 && guideLength<=.90 ? guideLength : .86;
      const center=[(a[0]+b[0])/2,(a[1]+b[1])/2];
      const screen={id:`${record.id}-screen-${entries.length+1}`,by,against,beneficiary:beneficiaryOf(record.id),
        from:beat.t,to:beat.t,center,tangent:[dx/guideLength,dy/guideLength],length,thickness:.18};
      entries.push(screen);
      active.set(pair,{screen,index});
    }
    for (const key of active.keys()) if (!now.has(key)) active.delete(key);
  });
  return entries;
}

function toPlay(record) {
  let previous=lineup;
  let time=0;
  let owner='o1';
  const rim=[12.425,7.5];
  const frames=record.beats.map((beat,index)=>{
    const positions={...previous,...beat.positions};
    const id=`${record.id}-${index+1}`;
    const fromFrameId=index?`${record.id}-${index}`:null;
    const players=Object.entries(positions).map(([id,point])=>{
      const [x,y]=asPoint(point);
      return {id,x,y};
    });
    const actions=(beat.routes || []).map(({kind,player,via=[],target},actionIndex)=>{
      const from=kind==='shot'?positions[player]:previous[player];
      const to=target?positions[target]:kind==='shot'?rim:positions[player];
      return {id:`${id}-action-${actionIndex+1}`,kind,player,target,fromFrameId,toFrameId:id,
        team:player[0]==='o'?'offense':'defense',points:[from,...via,to].map(asPoint),
        ...(kind==='shot'&&{control:asPoint([(from[0]+to[0])/2,Math.min(from[1],to[1])-1.75])})};
    });
    owner=Object.hasOwn(beat,'ball')?beat.ball:owner;
    const frame={id,title:beat.title,note:beat.note,t:beat.t,duration:beat.t-time,players,ball:owner,actions};
    const transfer=actions.find(({kind})=>kind==='pass' || kind==='shot');
    if (transfer) frame.ballEvent={kind:transfer.kind,from:transfer.player,target:transfer.target,
      release:transfer.kind==='shot'?.55:.2,contact:1,inferred:true};
    previous=positions;
    time=beat.t;
    return frame;
  });
  return {id:record.id,title:record.title,description:record.test,court:'half',direction:'right',timeMode:'duration',
    animationVersion,rulesVersion:animationVersion,templateVersion:animationVersion,frames,screens:screenShapes(record)};
}

export function buildActionTemplates() {
  return reference.map(record=>({id:record.id,title:record.title,category:record.category,test:record.test,
    templateVersion:animationVersion,source:record.source.map(key=>sources[key]),focus:record.focus,option:info[record.id] ?? null,
    play:toPlay(record)}));
}

export async function browserActionTemplateSource() {
  const source=await readFile(new URL('./animation-template-compiler.mjs',import.meta.url),'utf8');
  const program=source.replace(/^import .*\n/m,'').replace(/^export /gm,'');
  return `(() => {\nconst { animationVersion, projectCourtPoint, unprojectCourtPoint } = window.PlaylinesTimeline;\n${program}\nwindow.PL.compileActionTemplate = compileActionTemplate;\n})();\n`;
}
