import { ANIMATION_VERSION, rotateAnimationPoint, validateAnimation } from './animation-rules.mjs';
import { unprojectCourtPoint } from './timeline-core.mjs';

const offensiveIds=['o1','o2','o3','o4','o5'];
const defensiveIds=['d1','d2','d3','d4','d5'];
const names={switch:'换防',over:'挤过',under:'绕后',hedge:'大延误',drop:'沉退',trap:'夹击'};
const outcomes={roll:'顺下','short-roll':'短顺下',pop:'外弹','holder-shot':'持球人出手'};
const shotPoints={roll:[11.9,8.05],'short-roll':[8.05,8.85],pop:[5.4,11.8],'holder-shot':[5.4,7.05]};
export const screenDrillSchema={
  type:'object',additionalProperties:false,
  required:['handler','screener','marker','partner','coverage','outcome','direction','title'],
  properties:{
    handler:{type:'string',enum:offensiveIds},screener:{type:'string',enum:offensiveIds},
    marker:{type:'string',enum:defensiveIds},partner:{type:'string',enum:defensiveIds},
    coverage:{type:'string',enum:Object.keys(names)},outcome:{type:'string',enum:Object.keys(outcomes)},
    direction:{type:'string',enum:['left','right']},title:{type:'string'}
  }
};
const phases={
  switch:{ball:[7.1,7.1], trail:[5.95,8.1], partner:[7.25,8.5], via:[[5.1,10.3],[5.0,9.1],[5.4,8.5]]},
  over:{ball:[6.9,7.3],trail:[5.8,7.9],partner:[6.9,9.35],via:[[5.0,10.8],[4.98,9.75],[5.25,8.65]]},
  under:{ball:[6.65,7.1],trail:[6.95,8.05],partner:[7.66,9.38],via:[[6.48,10.6],[6.5,9.35]]},
  hedge:{ball:[5.3,6.75],trail:[5.2,8.2],partner:[6.5,7.5],via:[[5.0,10.8],[4.97,9.7]]},
  drop:{ball:[6.65,7.65],trail:[5.65,8.4],partner:[8.69,8.9],via:[[5.0,10.8],[4.98,9.75]]},
  trap:{ball:[6.15,7.6],trail:[5.6,8.3],partner:[6.92,7.9],via:[[4.98,10.4],[4.94,9.4]]}
};

export function isGuidedScreenRequest(requirements) {
  return requirements?.court!=='full' && Boolean(requirements?.screen && requirements.coverage && requirements.screenOutcome);
}

export function compileScreenDrill(selection,constraints = {}) {
  const { handler,screener,marker,partner,coverage,outcome,direction,title }=selection || {};
  if (!offensiveIds.includes(handler) || !offensiveIds.includes(screener) || handler===screener ||
    !defensiveIds.includes(marker) || !defensiveIds.includes(partner) || marker===partner ||
    !Object.hasOwn(names,coverage) || !Object.hasOwn(outcomes,outcome) || !['left','right'].includes(direction)) {
    return {ok:false,issues:[{rule:'R07',code:'drill.roles',message:'请使用真实、互不冲突的掩护两方和防守两方角色，并选择防守应对与终结。'}]};
  }
  if ((constraints.screen && (screener!==constraints.screen.by || handler!==constraints.screen.beneficiary)) ||
      (constraints.direction && constraints.direction!==direction) ||
      (constraints.coverage && constraints.coverage!==coverage) ||
      (constraints.coverageMarker && constraints.coverageMarker!==marker) ||
      (constraints.coveragePartner && constraints.coveragePartner!==partner) ||
      (constraints.screenOutcome && constraints.screenOutcome!==outcome) ||
      (constraints.switchPlayers && !constraints.switchPlayers.every(id=>[marker,partner].includes(id)))) {
    return {ok:false,issues:[{rule:'R07',code:'drill.intent',message:'球员、攻筐、防守应对和进攻选择必须与教练已确认的要求一致。',expected:constraints,actual:selection}]};
  }
  const free=offensiveIds.filter(id=>![handler,screener].includes(id));
  const third=constraints.strongSide?.find(id=>free.includes(id)) || free[0];
  const weak=free.filter(id=>id!==third);
  const others=defensiveIds.filter(id=>![marker,partner].includes(id));
  const map={o1:handler,o2:screener,o3:third,o4:weak[0],o5:weak[1],d1:marker,d2:partner,
    d3:others[0],d4:others[1],d5:others[2]};
  const point=coords=>{
    const value=unprojectCourtPoint(coords);
    return direction==='left'?rotateAnimationPoint(value):value;
  };
  const start={o1:[4.9,11.3],o2:[7.6,10.2],o3:[12.3,13.6],o4:[7.2,2.8],o5:[12.2,1.2],
    d1:[5.8,10.85],d2:[8.4,9.75],d3:[12.25,12.65],d4:[7.95,3.48],d5:[12.24,2.15]};
  const set={...start,o2:[5.8,9.5],d2:[6.9,9.35],
    o3:[12.45,14.15],d3:[12.15,13.12],o4:[6.8,2.25],d4:[7.55,2.95]};
  const read=phases[coverage];
  const through={...set,o1:read.ball,d1:read.trail,d2:read.partner,o5:[12.1,.7],d5:[12.16,1.66]};
  const target=shotPoints[outcome];
  const catchLocation=outcome==='roll'?[10.85,8.25]:target;
  const receiver=outcome==='holder-shot'?'o1':'o2';
  const reset = {...through};
  if (coverage==='switch') Object.assign(reset,{o1:[8.05,7.0],d2:[8.89,7.2],d1:[8.90,9.95]});
  else if (coverage==='hedge') Object.assign(reset,{o1:[6.0,6.1],d1:[6.84,6.10]});
  else if (coverage==='under') Object.assign(reset,{o1:[7.85,6.65],d1:[8.60,7.0]});
  else if (coverage==='drop') Object.assign(reset,{o1:[7.25,7.4],d1:[7.89,7.28],d2:[9.30,8.6]});
  else if (coverage==='trap') Object.assign(reset,{o1:[6.25,7.35],d1:[5.65,7.9],d2:[6.96,7.63]});
  else Object.assign(reset,{o1:[7.6,7.2],d1:[8.45,7.3]});
  const separated={...reset,[receiver]:catchLocation};
  if (outcome==='holder-shot') separated.o2=[5.5,11.7];
  if (coverage==='switch') separated.d1=outcome==='roll'?[10.0,9.25]:[catchLocation[0]+.85,catchLocation[1]-.42];
  if (coverage==='hedge') separated.d2=[catchLocation[0]+1.05,catchLocation[1]-.65];
  if (coverage==='trap') separated.d4=[9.25,6.70];
  const released={...separated,[receiver]:target};
  if (outcome==='roll') {
    if (coverage==='switch') released.d1=[10.97,9.08];
    else released.d2=[11.11,9.22];
  }
  const secs = [0,1.5,3.0,4.2,5.55,6.45,8].map(t=>t*(constraints.duration ?? 8)/8);
  const ids=secs.map((_,index)=>`drill-${index+1}`);
  const frames=[];
  let previous=start;
  function add(index,positions,ball,currentTitle,note,kinds={},ways={},delays={},ballAction) {
    const id=ids[index];
    const players=Object.entries(positions).map(([key,value])=>{
      const [x,y]=point(value);
      return {id:map[key],x,y};
    });
    const actions=Object.keys(positions).filter(key=>positions[key].some((coordinate,axis)=>coordinate!==previous[key][axis]))
      .map(key=>({kind:kinds[key] || (key.startsWith('d')?'defend':'run'),player:map[key],team:key.startsWith('d')?'defense':'offense',
        id:`${id}-${map[key]}`,fromFrameId:ids[index-1],toFrameId:id,
        points:[previous[key],...(ways[key]||[]),positions[key]].map(point),
        label:`${key.startsWith('d')?'蓝':'红'} ${map[key][1]} 号移动`,pathMode:ways[key]?'explicit':'bound'}));
    if (ballAction) {
      const type=ballAction.kind;
      const actor=ballAction.actor;
      const next=ballAction.target;
      const points=type==='pass'?[previous[actor],positions[next]]:[positions[actor],[12.425,7.5]];
      actions.push({kind:type,id:`${id}-ball-route`,player:map[actor],...(next?{target:map[next]}:{}),team:'offense',
        points:points.map(point),label:type==='pass'?`红 ${map[actor][1]} 号传给红 ${map[next][1]} 号`:`红 ${map[actor][1]} 号出手`,
        ...(type==='shot' && outcome==='roll'?{finish:'layup'}:{})});
    }
    const starts=Object.entries(delays).map(([key,value])=>[map[key],value]);
    const decision=!([2,4].includes(index));
    frames.push({id,t:secs[index],duration:index?secs[index]-secs[index-1]:0,title:currentTitle,note,players,ball:map[ball]??null,
      actions,decision,decisionT:index,...(!decision?{parentFrameId:ids[index+1],substep:1}:{}),
      ...(starts.length?{reviewStarts:Object.fromEntries(starts)}:{}),
      ...(ballAction?{ballEvent:{id:`${id}-ball`,kind:ballAction.kind,from:map[ballAction.actor],
        ...(ballAction.target?{target:map[ballAction.target]}:{}),contact:1,release:ballAction.kind==='pass'?.2:.55,inferred:true}}:{})});
    previous=positions;
  }
  add(0,start,'o1','十人开场','强侧持球发起，弱侧翼位与底角拉开。');
  add(1,set,'o1','掩护到位','掩护者站定，守持球人的防守者还在原位。');
  add(2,through,'o1',`借过掩护与${names[coverage]}`,'持球人先借过，防守处理掩护后再接管或追防。',
    {o1:'dribble',d1:coverage==='under'?'under':'over'},
    {o1:coverage==='hedge'?[[4.8,10.35],[4.9,9.0],[4.9,7.8]]:[[4.75,10.36],[4.85,9.1],[5.13,8.02]],d1:read.via},
    {d1:.20,...(['switch','hedge','trap'].includes(coverage)?{d2:.29}:{})});
  const recoverRoute={
    switch:[[6.9,9.68],[8.2,10.1]],over:[[6.5,8.60],[8.0,8.46]],drop:[[6.3,8.71],[7.58,8.58]],
    hedge:[[5.83,7.88],[6.05,7.04]]
  }[coverage] || [];
  add(3,reset,'o1',coverage==='hedge'?'原守人先追回':coverage==='switch'?'新对位形成':'恢复防守职责',
    `防守进入${names[coverage]}后的职责，球仍在原持球人手上。`,{o1:'dribble'},{d1:recoverRoute});
  add(4,separated,'o1',outcomes[outcome],coverage==='hedge'?'原守人站稳后，上提的守人回掩护者一侧。':'接应者先到落点，空位出现后再处理球。',
    outcome==='holder-shot'?{o1:'dribble',o2:'pop'}:{o2:outcome==='pop'?'pop':'roll'},
    {o2:outcome==='roll'?[[7.15,9.32],[9.2,8.9]]:outcome==='pop'?[[5.28,10.63]]:[]});
  add(5,separated,receiver,receiver==='o1'?'持球创造出手点':'传球与接稳','球飞行期间无人持有，球到人手才切换球权。',{}, {}, {},
    receiver==='o1'?undefined:{kind:'pass',actor:'o1',target:'o2'});
  add(6,released,null,receiver==='o1'?'持球人出手':'接稳后独立出手','单独的终结阶段显示球离手和空中球路。',
    outcome==='roll'?{o2:'dribble'}:{},{},{},{kind:'shot',actor:receiver});
  const center=[5.8,(9.5+10.85)/2];
  const screens=[{id:'drill-screen-1',by:screener,beneficiary:handler,against:marker,center:direction==='left'?[14-center[0],15-center[1]]:center,
    tangent:direction==='left'?[-1,0]:[1,0],length:.86,thickness:.18,from:secs[1],to:secs[1]+.44*(secs[2]-secs[1])}];
  const [x,y]=point(set.o2);
  frames[1].actions.push({id:'drill-screen-action',kind:'screen',player:screener,target:handler,defender:marker,points:[[x,y]],
    label:`红 ${screener[1]} 号站定掩护`,team:'offense',fromFrameId:ids[0],toFrameId:ids[1]});
  const responsibilities=[{kind:coverage,defender:partner,attacker:handler,frameId:ids[2],establishedFrameId:ids[coverage==='switch'?4:3],
    partner:marker,fromAttacker:screener,afterScreen:['switch','hedge'].includes(coverage)}];
  const titleText=typeof title==='string' && title.trim()?title.trim().slice(0,65):`${names[coverage]} · ${outcomes[outcome]}`;
  const play={title:titleText,description:`持球掩护后辨认${names[coverage]}，再执行${outcomes[outcome]}。`,
    category:'挡拆',tags:['持球掩护',names[coverage],outcomes[outcome]],side:'personal',court:'half',direction,timeMode:'duration',
    animationVersion:ANIMATION_VERSION,rulesVersion:ANIMATION_VERSION,rosterMode:'five-on-five',frames,screens,responsibilities,
    constraints,opening:{strongSide:[handler,screener,third],weakSide:weak},decisionFrameIds:frames.filter(f=>f.decision).map(f=>f.id),
    templateVersion:ANIMATION_VERSION,templateRefs:[{id:'screen-drill',version:ANIMATION_VERSION,coverage,outcome,roles:map}]};
  const checked=validateAnimation(play,{stage:'generation'});
  return checked.passed?{ok:true,play:{...play,validation:{fingerprint:checked.fingerprint,rules:checked.rules}},checks:checked.rules}
    :{ok:false,issues:checked.issues};
}
