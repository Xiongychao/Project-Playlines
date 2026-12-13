import { tacticAttackPositions, tacticCourtLength } from './tactic-agent-rules.mjs';
import { isOpeningZone } from './agent-opening.mjs';
import { createTimeline } from './timeline-core.mjs';

// Locations throughout this file use attack-relative metres, including on a left basket.
// The draft compiler performs the one and only rotation into board coordinates.
const offense = Array.from({length:5}, (_,i)=>'o'+(i+1));
const defense = offense.map(id=>'d'+id[1]);
const roster = [...offense,...defense];
const names = {
  hold:'持球', space:'拉开空间', cross_between:'从两人之间穿出', screen:'掩护', pass:'传球', shot:'出手',
  move:'移动', dribble:'运球推进', chase:'追防', switch:'换防', trap:'夹击', roll:'顺下', pop:'外弹',
  guard:'盯防', hedge:'上提延误', drop:'沉退', over:'挤过', under:'绕后', help:'协防', recover:'回收',
  clear:'拉开', cut:'切入', receive:'接球', stop:'站定'
};
const finishes = {three:'三分', midrange:'中投', layup:'上篮', dunk:'扣篮'};
const ballEvents = ['pass','shot'];
const point = (x,y)=>({x,y});
const distance = (a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const plus = (a,b,k=1)=>point(a.x+k*b.x,a.y+k*b.y);
const sub = (a,b)=>plus(a,b,-1);
const mix = (a,b,k)=>plus(a,sub(b,a),k);
const normal = a=>point(-a.y,a.x);
const dot = (a,b)=>a.x*b.x+a.y*b.y;
const unit = a=>{const d=Math.hypot(a.x,a.y)||1;return point(a.x/d,a.y/d)};
const clamp = (v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const pairEqual = (a,b)=>a.length===b.length && a.every(id=>b.includes(id));
const region = (...events)=>events.find(e=>e?.zone && e.zone!=='auto')?.zone;
const driveSide=(requirements,player)=>requirements.geometry?.includes(player+'往左突破')?-1:
  requirements.geometry?.includes(player+'往右突破')?1:0;
const number = id=>(id[0]==='o'?'红':'蓝')+id.slice(1)+' 号';
function explain({kind,actors:a,finish}) {
  if (kind==='pass') return number(a.from)+'传给'+number(a.to);
  if (kind==='screen') return a.by.map(number).join('、')+'为'+number(a.for)+'做掩护，挡住'+number(a.against);
  return (a.defenders??(a.player?[a.player]:a.by)).map(number).join('、')+(finishes[finish]??names[kind])
    +(a.against?number(a.against):'');
}
class Conflict extends Error {
  constructor(rule,event,expected,actual) {
    super(rule);
    this.issue={rule,frameId:null,expected,actual:actual??event?.actors??null,eventIds:event?[event.id]:[]};
  }
}
function requirePlan(ok,rule,event,expected,actual) {
  if (!ok) throw new Conflict(rule,event,expected,actual);
}
function participants({kind,actors:a}) {
  return a.by && kind!=='cross_between' ? a.by : a.defenders ?? (a.player?[a.player]:[]);
}

// Collapse positive-overlap requirements into spans, then topologically order the spans.
// A pass and catch share a contact point. A later pass and a shot each need their own span.
function schedule(events) {
  const groups=new Map();
  for (const e of events) {
    requirePlan(/^[A-Za-z0-9_-]{1,96}$/.test(e?.id??'') && !groups.has(e.id),'schedule.id',e,'事件编号唯一',e.id);
    requirePlan(Object.hasOwn(names,e.kind) && e.actors && Object.values(e.actors).flat().every(p=>roster.includes(p)),
      'schedule.roles',e,'使用有效的球员和动作');
    groups.set(e.id,[e]);
  }
  for (const e of events) {
    for (const key of [...(e.after??[]),...(e.with??[])]) {
      requirePlan(groups.has(key) && e.id!==key,'schedule.reference',e,'引用其他已存在的事件',key);
    }
    for (const key of e.with??[]) {
      const a=groups.get(key),b=groups.get(e.id);
      if (a===b) continue;
      const merged=[...new Set([...a,...b])];
      for (const item of merged) groups.set(item.id,merged);
    }
  }
  const pending=new Set(groups.values()), at=new Map(), spans=[[]];
  while (pending.size) {
    const group=[...pending].find(g=>g.every(e=>(e.after??[]).every(k=>at.has(k))));
    requirePlan(group,'schedule.cycle',[...pending][0][0],'先后关系无循环，并行动作不可互为先后关系');
    pending.delete(group);
    const earliest=Math.max(0,...group.flatMap(e=>(e.after??[]).map(k=>at.get(k)+1)));
    const state=group.every(e=>['hold','space'].includes(e.kind));
    const concurrent=group.every(e=>['chase','guard','receive','help','recover','clear','switch','trap','hedge','under','over','drop'].includes(e.kind));
    let index=spans.length;
    const last=spans.at(-1);
    if (state && !earliest && group.length===1) index=0;
    else if (concurrent && spans.length>1 && earliest<spans.length &&
      !last.some(e=>['screen','shot'].includes(e.kind)) &&
      !group.some(e=>e.kind==='trap' && last.some(p=>p.kind==='pass')) &&
      !group.flatMap(participants).some(p=>last.flatMap(participants).includes(p))) index--;
    const span=spans[index]??=[];
    span.push(...group);
    for (const e of group) at.set(e.id,index);
    const movers=span.filter(e=>!['receive','hold'].includes(e.kind)).flatMap(participants);
    requirePlan(new Set(movers).size===movers.length,'schedule.incompatible',group[0],'同一球员每段只有一条身体路线',movers);
    requirePlan(span.filter(e=>ballEvents.includes(e.kind)).length<=1,'schedule.transfer',group[0],'每段只能有一次出球',span.map(e=>e.id));
    requirePlan(!span.some(e=>e.kind==='cross_between' && e.actors.by.some(id=>movers.includes(id))),
      'schedule.corridor',group[0],'穿越期间两侧球员先站定，穿出后才合拢');
  }
  // A receiver can catch on the wing and finish at the rim, but not at the
  // same instant. Preserve the requested catch and insert the carry between
  // the two spots. The allocator still charges this against the frame budget.
  for (let i=2;i<spans.length;i++) {
    const shot=spans[i].find(e=>e.kind==='shot');
    if (!shot) continue;
    const receive=spans[i-1].find(e=>e.kind==='pass' && e.actors.to===shot.actors.player);
    if (!receive) continue;
    const zone=region(receive,spans[i-1].find(e=>e.kind==='receive'));
    const outside=['perimeter','top','left_wing','right_wing','left_corner','right_corner','sideline','backcourt'];
    const inside=['paint','rim','left_elbow','right_elbow'];
    if ((['layup','dunk'].includes(shot.finish) && outside.includes(zone)) ||
      (shot.finish==='three' && inside.includes(zone))) spans.splice(i++,0,[]);
  }
  return spans;
}

// Relative linear motion gives the exact closest distance between two straight portions.
// A delayed start and each waypoint split a route into constant-speed portions.
function trajectory(p,q,via=[],delay=0) {
  const nodes=[p,...via,q];
  const lengths=nodes.slice(1).map((v,i)=>distance(v,nodes[i]));
  const total=lengths.reduce((a,b)=>a+b,0);
  if (!total) return [{p,t:0},{p,t:1}];
  const knots=[{p,t:0}];
  if (delay) knots.push({p,t:delay});
  let d=0;
  lengths.forEach((s,i)=>{
    d+=s;
    if (s>0) knots.push({p:nodes[i+1],t:delay+(1-delay)*d/total});
  });
  return knots;
}
function separation(a,b) {
  let i=1,j=1,min=Infinity,r=sub(a[0].p,b[0].p);
  const at=(curve,k,t)=>mix(curve[k-1].p,curve[k].p,(t-curve[k-1].t)/(curve[k].t-curve[k-1].t));
  while (i<a.length && j<b.length) {
    const end=Math.min(a[i].t,b[j].t);
    const next=sub(at(a,i,end),at(b,j,end)),v=sub(next,r);
    const d=plus(r,v,clamp(-dot(r,v)/(dot(v,v)||1),0,1));
    min=Math.min(min,dot(d,d));
    if (a[i].t===end) i++;
    if (b[j].t===end) j++;
    r=next;
  }
  return Math.sqrt(min);
}
function avoidPaths(prior,current,delays,moves,locked,inside,active) {
  const track=(id,via=moves.get(id)?.via)=>trajectory(prior[id],current[id],via,delays.get(id));
  const paths=new Map(roster.map(id=>[id,track(id)]));
  for (let lap=0;lap<8;lap++) {
    active();
    let collision=null,d=.57;
    roster.forEach((a,i)=>{
      for (const b of roster.slice(i+1)) {
        const gap=separation(paths.get(a),paths.get(b));
        if (gap<d) { collision=[a,b]; d=gap; }
      }
    });
    if (!collision) break;
    let best=null;
    for (const id of collision) {
      if (locked.has(id) || distance(prior[id],current[id])<.32) continue;
      const offset=normal(unit(sub(current[id],prior[id])));
      for (const fraction of [.5,.25,.75]) for (const shift of [.7,-.7,1.2,-1.2,2,-2,3,-3]) {
        const via=[plus(mix(prior[id],current[id],fraction),offset,shift)];
        if (!inside(via[0])) continue;
        const path=track(id,via);
        const gap=Math.min(...roster.filter(p=>p!==id).map(p=>separation(paths.get(p),path)));
        const score=Math.min(gap,.72)-.04*Math.abs(shift);
        if (gap>d+.01 && (!best || best.score<score)) best={id,via,path,score};
      }
    }
    if (!best) {
      requirePlan(d>=.22,'solver.route',null,'路线分离，请调整冲突球员的区域或动作先后',
        {players:collision,minimumMetres:d,offsetRange:[-3,3]});
      break;
    }
    const {id,via,path}=best;
    moves.set(id,{...(moves.get(id)??{kind:id[0]==='o'?'run':'defend',player:id,label:number(id)+'绕开队友'}),via});
    paths.set(id,path);
  }
}

function initialAssignments(events,source,anchor) {
  const map=new Map();
  function assign(d,o) {
    if (d && o && !map.has(d) && ![...map.values()].includes(o)) map.set(d,o);
  }
  if (source) {
    const last=source.frames.findIndex(f=>f.id===anchor.id);
    for (const task of [...source.responsibilities??[]].reverse()) {
      if (!source.frames.slice(0,last+1).some(f=>f.id===task.frameId)) continue;
      if (task.kind==='switch') {
        assign(task.defender,task.attacker);
        assign(task.partner,task.fromAttacker);
      } else if (task.kind==='normal') assign(task.defender,task.attacker);
    }
  }
  for (const {kind,actors:a} of events) {
    if (kind==='switch') {
      assign(a.defenders[0],a.attackers[1]);
      assign(a.defenders[1],a.attackers[0]);
    }
    if (kind==='screen') assign(a.against,a.for);
    if (['chase','guard'].includes(kind)) assign(a.player,a.against);
  }
  for (const d of defense) assign(d,'o'+d[1]);
  for (const d of defense) assign(d,offense.find(o=>![...map.values()].includes(o)));
  return map;
}

function courtLayout(plan,spans,options,side) {
  const {anchor,opening,source,animationIntent,requirements}=options;
  const {court,direction}=plan;
  const length=tacticCourtLength(court), rim=point(length-1.575,7.5);
  const events=spans.flat(), assignment=initialAssignments(events,source,anchor);
  const hold=events.find(e=>e.kind==='hold'), ballAction=events.find(e=>['dribble','pass','shot'].includes(e.kind));
  const holder=anchor?anchor.ball:hold?.actors.player??requirements.openingBall??animationIntent.openingBall??
    ballAction?.actors.from??ballAction?.actors.player??opening?.ball??events.find(e=>e.kind==='screen')?.actors.for;
  requirePlan(offense.includes(holder),'solver.holder',hold,'指定持球的进攻球员',holder);
  const shot=events.find(e=>e.kind==='shot');
  const zoneSide=z=>z?.startsWith('left')?-1:z?.startsWith('right')?1:side;
  const inside=p=>p.x>=.2 && p.x<=length-.2 && p.y>=.2 && p.y<=14.8;
  const bound=p=>point(clamp(p.x,.55,length-.55),clamp(p.y,.55,14.45));
  const at=(zone,sign=zoneSide(zone))=>{
    switch(zone) {
      case 'left_corner': case 'right_corner': return point(length-2.3,7.5+6.86*sign);
      case 'left_wing': case 'right_wing': return point(length-6.75,7.5+5.25*sign);
      case 'left_elbow': case 'right_elbow': return point(length-5.78,7.5+2.28*sign);
      case 'top': case 'perimeter': return point(length-8.95,7.5);
      case 'paint': return point(length-4,7.5+sign);
      case 'rim': return point(rim.x-1.22,7.5+.93*sign);
      case 'backcourt': return point(length*.23,7.5-1.6*sign);
      case 'sideline': return point(length-6.2,7.5+6.37*sign);
      default:return point(length-8.5,7.5);
    }
  };
  const release=(e,zone,sign=zoneSide(zone))=>{
    if (e.finish==='layup' || e.finish==='dunk') return at('rim',sign);
    if (e.finish==='midrange') return at(zone?.includes('elbow')?zone:'paint',sign);
    if (e.finish==='three' && !zone && requirements.geometry?.some(s=>s.includes('底角'))) return at('right_corner',sign);
    return at(zone??(e.finish==='three'?'perimeter':'rim'),sign);
  };
  const screen=events.find(e=>e.kind==='screen');
  const approach=events.find(e=>['dribble','cut','move'].includes(e.kind) && e.actors.player===screen?.actors.for);
  const hand=driveSide(requirements,approach?.actors.player) || zoneSide(region(approach,screen));
  const seed=opening?tacticAttackPositions(opening,court,direction):null;
  const positions=anchor?tacticAttackPositions(anchor,court,direction):{};
  const fixed=new Set();
  const pairs=[];
  const crossPlan=new Map();
  const guardFor=o=>defense.find(d=>assignment.get(d)===o);
  const guard=(p,amount=.97)=>plus(p,unit(sub(rim,p)),Math.min(amount,.7*distance(p,rim)));
  const basketSide=(p,d)=>{
    const axis=unit(sub(rim,p)),v=sub(d,p),along=dot(axis,v);
    return inside(d) && (length!==14 || d.x>2.05) && along>0 && along<distance(p,rim) &&
      Math.abs(dot(normal(axis),v))<=.73 && distance(d,p)>=.58 && distance(d,p)<=1.48;
  };
  const center=region(screen)?at(screen.zone):point(length-7.9,7.5);
  const fast=court==='full' && !screen && (!region(hold)||hold.zone==='backcourt');
  for (const e of events.filter(e=>e.kind==='cross_between')) {
    const {player,by}=e.actors;
    requirePlan(!by.includes(player) && by.length===2 && by[0]!==by[1],'solver.corridor',e,'两名不同的队友构成通道');
    const closing=events.find(p=>p.kind==='screen' && p.actors.for===player && pairEqual(by,p.actors.by));
    const marker=closing?.actors.against??events.find(p=>p.kind==='chase' && p.actors.against===player)?.actors.player??guardFor(player);
    const goal=shot?.actors.player===player?shot:null;
    const zone=region(goal,e,events.find(p=>p.kind==='pass' && p.actors.to===player));
    const exit=goal?release(goal,zone):at(zone??'perimeter');
    const axis=Math.abs(exit.y-7.5)>5.8?point(0,Math.sign(exit.y-7.5)):point(exit.x>length-5?1:-1,0);
    const origin=plus(exit,axis,-2.22);
    const wall=normal(axis);
    const gap=2.68;
    const entry=plus(origin,axis,-1.52);
    const state={
      [by[0]]:plus(origin,wall,-gap/2),[by[1]]:plus(origin,wall,gap/2),
      [player]:entry, [marker]:axis.x>0?plus(guard(entry,.48),wall,-.65*(entry.y>=7.5?1:-1)):plus(origin,axis,-2.55)
    };
    const relation={by,player,marker,state,exit,axis,origin,wall};
    pairs.push(relation);
    crossPlan.set(e.id,relation);
    if (closing) crossPlan.set(closing.id,relation);
  }
  // Pick the nearest free lattice point, refining around the desired spot at 10 cm.
  function free(p,others,min=.82,allow=inside) {
    const feasible=q=>allow(q) && others.every(r=>distance(q,r)>=min);
    if (feasible(p)) return p;
    for (const radius of [.1,.2,.35,.5,.7,.9,1.2,1.7,2.2,2.7,3.2,4.2]) {
      for (let i=0;i<16;i++) {
        const q=plus(p,point(Math.cos(i*Math.PI/8),Math.sin(i*Math.PI/8)),radius);
        if (feasible(q)) return q;
      }
    }
    throw new Conflict('solver.spacing',null,'为球员留出空间，或更改目标区域',{point:p,radius:4.2});
  }
  if (!anchor) {
    for (const rel of pairs) {
      const spacing=events.find(e=>e.kind==='space' && pairEqual(e.actors.by,rel.by));
      const preparation=spacing && spans[1]?.includes(spacing);
      if (spacing && !preparation && !spans[0].includes(spacing)) continue;
      for (const [player,p] of Object.entries(rel.state)) {
        // A requested preparatory span starts near its own targets. Move
        // only the two spacers by one short step, keeping the runner and
        // marker on the correct side throughout the preparation.
        const n=rel.by.indexOf(player);
        if (!fixed.has(player)) positions[player]=preparation && n>=0?bound(plus(p,rel.wall,n?.36:-.36)):p;
        fixed.add(player);
      }
    }
    for (const space of spans[1]?.filter(e=>e.kind==='space')??[]) {
      space.actors.by.forEach((o,n)=>{
        if (!fixed.has(o) && o!==holder) positions[o]=bound(plus(at(region(space)),point(0,n?1.7:-1.7)));
      });
    }
    if (screen && !crossPlan.has(screen.id)) {
      const a=screen.actors;
      const desired=point(center.x-1.28,center.y-1.03*hand);
      const arc=plus(rim,unit(sub(desired,rim)),7.65);
      positions[a.for]=a.for===holder?region(hold)?at(hold.zone):arc:desired;
      positions[a.against]=guard(positions[a.for],1.12);
      a.by.forEach((o,i)=>positions[o]=bound(point(center.x+1.65+i*.65,center.y+hand*(1.05+i*1.55))));
    }
    for(const claim of (requirements.claims??[]).filter(isOpeningZone)){
      const {player,zone}=claim.value;
      if(offense.includes(player) && !fixed.has(player))positions[player]=at(zone);
    }
    const large=fast?length*.27:0;
    const weak=o=>animationIntent.strongSide && !animationIntent.strongSide.includes(o);
    const legal=o=>p=>inside(p) && (length!==14 || (p.x>2.1 && (!weak(o)||p.y<7.22)));
    const place=(o,p)=>{positions[o]=free(p,Object.values(positions),1.3,legal(o))};
    if (!positions[holder]) {
      const start=region(hold)?at(hold.zone):fast?at('backcourt'):screen||pairs.length?at('left_wing',-side):at('top');
      const seedBall=seed?.[holder];
      place(holder,!region(hold) && seedBall && distance(seedBall,rim)>=7.1 && distance(seedBall,rim)<=8.5?seedBall:start);
    }
    // Spacing is a neighbourhood constraint. Farthest-point selection tends to strand
    // the fifth player behind an otherwise unoccupied corner.
    const arc=[.8,-.8,1.12,-1.12,.56,-.56,0,.35,-.35,.94,-.94,1.23,-1.23].flatMap(theta=>[7.35,7.85].map(r=>
      plus(rim,point(-Math.cos(theta),Math.sin(theta)),r)));
    for (const o of offense.filter(id=>!positions[id])) {
      const entry=events.find(e=>e.kind==='pass' && e.actors.to===o);
      const lastShot=shot?.actors.player===o && shot.finish==='three'?shot:null;
      const catchZone=region(lastShot,entry);
      const corner=catchZone?.endsWith('corner')?at(catchZone):null;
      const spot=fast?point(large+2.7+offense.indexOf(o)*1.18,7.5+hand*(entry?5.55:-5.2+offense.indexOf(o)*2.25)):
        corner && offense.some(id=>positions[id] && distance(positions[id],corner)<5.4)?corner:null;
      if (spot) place(o,spot);
      else {
        const candidates=arc.filter(legal(o));
        const cost=p=>{
          const gap=Math.min(...offense.filter(player=>positions[player]).map(player=>distance(positions[player],p)));
          const crowd=Math.min(...Object.values(positions).map(q=>distance(q,p)));
          return Math.abs(gap-4.1)+5*Math.max(0,3-gap, gap-5,1.6-crowd)+(seed?.[o]?distance(p,seed[o])*.04:0)
            +(corner?distance(corner,p)*.45:0);
        };
        candidates.sort((a,b)=>cost(a)-cost(b));
        place(o,candidates[0]);
      }
    }
    for (const [d,o] of assignment) {
      const target=positions[d] && basketSide(positions[o],positions[d])?positions[d]:guard(positions[o]);
      delete positions[d];
      positions[d]=free(target,Object.values(positions),.72,p=>basketSide(positions[o],p));
    }
    for (const p of roster) requirePlan(inside(positions[p]),'solver.opening',null,'开场位置须在场内',{player:p,point:positions[p]});
  }
  return {positions,holder,assignment,guardFor,guard,crossPlan,pairs,hand,length,rim,inside,bound,at,free,release,shot,center,fast};
}

function render(plan,spans,options,side,active) {
  const {source,anchor,requirements}=options;
  const ctx=courtLayout(plan,spans,options,side);
  const {positions,holder,assignment,guard,crossPlan,pairs,hand,length,rim,inside,bound,at,free,release,shot,fast}=ctx;
  const frames=[], coverage=[], eventFrames=Object.create(null);
  const assignments=Object.fromEntries(assignment);
  const prefix=anchor?source.frames.slice(0,source.frames.findIndex(f=>f.id===anchor.id)+1):[];
  const ids=new Set(prefix.map(f=>f.id));
  const startTime=anchor?.decisionT??anchor?.t??0;
  const idFor=i=>{
    let id='f'+(prefix.length+i+(anchor?0:1));
    while (ids.has(id)) id+='n';
    ids.add(id);
    return id;
  };
  let previous={id:anchor?.id??idFor(0),t:startTime,title:'开场站位',note:number(holder)+'持球，队友拉开空间。',positions,ball:holder,actions:[]};
  if (!anchor) frames.push(previous);
  for (const e of spans[0]) {
    if (e.kind==='hold') requirePlan(holder===e.actors.player,'solver.hold',e,'开场持球人与锚点球权一致',holder);
    eventFrames[e.id]=[previous.id];
  }
  // A screen may still be visible after the selected instant. Its expiry is an
  // absolute time in the source, not the same fraction of a newly sized span.
  const timeline=source?createTimeline(source):null;
  const elapsed=timeline?.times[prefix.length-1]??0;
  const segment=timeline?(timeline.duration-elapsed)/(spans.length-1):0;
  if (timeline) requirePlan(segment>0 && Number.isFinite(segment),'solver.remaining',null,'请选择仍有时间续编的锚点',anchor.id);
  const retained=(source?.screens??[]).filter(s=>s.from<=elapsed && s.to>elapsed && !s.annotationOnly && !s.visualOnly);
  const live=retained.at(-1);
  let screen=live?{by:retained.filter(s=>s.beneficiary===live.beneficiary).map(s=>s.by),for:live.beneficiary,
    against:live.against,index:prefix.length-1,origin:positions[live.by],gate:false}:null;
  let pressure=null;
  for (let i=1;i<spans.length;i++) {
    active();
    const span=spans[i],index=prefix.length+frames.length;
    const id=idFor(i), old=previous.positions, pos={...old};
    const before=previous.ball;
    let ball=before;
    const transfer=span.find(e=>ballEvents.includes(e.kind));
    const nextShot=spans[i+1]?.find(e=>e.kind==='shot');
    const actions=[], moves=new Map(), delays=new Map(), locked=new Set(), changed=new Set();
    const set=(who,p)=>{pos[who]=bound(p);changed.add(who)};
    const delay=(who,fraction)=>delays.set(who,Math.max(fraction,delays.get(who)??0));
    const move=(who,kind,label,via)=>{
      moves.set(who,{kind,player:who,label,...(via?{via}:{})});
    };
    const coverageOf=(kind,defender,attacker,extra={})=>coverage.push({index,kind,defender,attacker,...extra});
    const defending=span.filter(e=>['chase','guard','switch','trap','hedge','drop','help','recover','over','under'].includes(e.kind));
    const settled=!span.length && spans[i-1].find(e=>e.kind==='trap');
    if (settled) eventFrames[settled.id].push(id);
    for (const e of span) {
      const {actors:a,kind}=e, p=a.player;
      eventFrames[e.id]=[id];
      if (defending.includes(e)) continue;
      if (kind==='hold') requirePlan(before===p,'solver.hold',e,'持球人应已接稳上一球',before);
      if (kind==='pass') {
        requirePlan(before===a.from && a.to!==a.from,'solver.pass-owner',e,'原持球人传给另一位队友',{before,...a});
        ball=a.to;
        actions.push({kind,player:a.from,target:a.to,label:explain(e)});
        const openOnArc=e.zone==='perimeter' && distance(pos[a.to],rim)>6.9;
        if (region(e) && !openOnArc && !span.some(other=>other.actors.player===a.to && !['receive','hold'].includes(other.kind))) {
          set(a.to,at(e.zone));
        }
      }
      if (kind==='shot') {
        requirePlan(before===p,'solver.shot-owner',e,'出手前先取得球权',before);
        ball=null;
        const finish=finishes[e.finish]?e.finish:distance(old[p],rim)>6.75?'three':distance(old[p],rim)<=2.5?'layup':'midrange';
        actions.push({kind,player:p,label:explain({...e,finish}),finish});
        locked.add(p);
      }
      if (kind==='space') {
        const match=pairs.find(r=>pairEqual(r.by,a.by));
        if (match && i>1) for (const [actor,q] of Object.entries(match.state)) set(actor,q);
        a.by.forEach((actor,n)=>{
          set(actor,match?.state[actor]??plus(at(region(e)),point(0,n?1.34:-1.34)));
          if (distance(old[actor],pos[actor])>.05) move(actor,actor===before?'dribble':'run',number(actor)+'调整间距');
        });
      }
      if (kind==='cross_between') {
        const rel=crossPlan.get(e.id);
        requirePlan(before!==p,'solver.off-ball',e,'无球时从队友之间穿过',before);
        const [a,b]=rel.by.map(o=>old[o]);
        const gap=distance(a,b),mid=mix(a,b,.5),wall=unit(sub(b,a));
        requirePlan(gap>=1.2 && gap<=4.2,'solver.corridor',e,'先用 space 留出 1.2 到 4.2 米通道，越过后再执行 screen。',{gap});
        const axis=normal(wall);
        if (dot(axis,sub(mid,old[p]))<0) {axis.x*=-1;axis.y*=-1}
        Object.assign(rel,{axis,wall,origin:mid,exit:plus(mid,axis,2.22)});
        set(p,plus(mid,axis,1.28));
        move(p,'run',explain(e),[mid]);
        const offset=dot(sub(old[rel.marker],mid),wall);
        rel.pursuit=axis.x>0?plus(plus(mid,axis,-.73),wall,offset<0?-.67:.67):plus(mid,axis,-1.28);
        const deferred=spans.slice(i+1).flat().some(f=>f.kind==='chase' &&
          f.actors.player===rel.marker && f.actors.against===p);
        // If pursuit starts in a later span, leave the defender on the entry
        // side until that trigger. A late chase cannot run through the cutter.
        set(rel.marker,deferred?old[rel.marker]:rel.pursuit);
        if (!deferred) {
          delay(rel.marker,.11);
          move(rel.marker,'defend',number(rel.marker)+'追防'+number(p));
        }
        for (const player of [p,...rel.by,rel.marker]) locked.add(player);
      }
      if (kind==='screen') {
        requirePlan(a.by.every(person=>person!==a.for),'solver.screen',e,'由其他队友提供掩护');
        const rel=crossPlan.get(e.id);
        if (rel) {
          const {origin,by,exit,player,marker,wall,axis}=rel;
          by.forEach((o,n)=>set(o,plus(origin,wall,n?.55:-.55)));
          set(player,exit);
          set(marker,plus(origin,axis,-.86));
          for (const actor of [player,marker,...by]) locked.add(actor);
        } else {
          const marker=old[a.against];
          const target=region(e)?at(e.zone):plus(marker,point(.14,hand*1.03));
          a.by.forEach((o,n)=>set(o,plus(target,point(n*.93,0))));
        }
        for (const o of a.by) actions.push({kind,player:o,target:a.for,defender:a.against,label:explain(e)});
        screen={...a,index,origin:pos[a.by[0]],gate:!!rel};
      }
      if (['move','dribble','cut','clear','roll','pop'].includes(kind)) {
        if (kind==='dribble') requirePlan(before===p,'solver.dribble-owner',e,'只能由持球人运球',before);
        const viaScreen=screen && !screen.gate && screen.for===p && index>screen.index;
        const turn=kind==='dribble'?driveSide(requirements,p):0;
        const z=region(e);
        let dest,via;
        if (kind==='roll') {
          dest=z?at(z):at('rim',-hand);
          // A parallel cut may already have reached the nominal target at the
          // anchor. Advance from the actual player, without crossing the basket.
          const radius=distance(old[p],rim);
          if ((!z || z==='rim' || z==='paint') && distance(dest,rim)>=radius-.1) {
            requirePlan(radius>1,'solver.roll-space',e,'顺下已到篮下，请选择更早的锚点或改为停留接应',{player:p,radius});
            dest=plus(rim,unit(sub(old[p],rim)),Math.max(.88,radius-.42));
          }
        }
        else if (kind==='pop') {
          dest=at(z??'left_wing',z?undefined:-hand);
          const radius=distance(old[p],rim);
          if (distance(dest,rim)<=radius+.15) dest=plus(rim,unit(sub(dest,rim)),radius+.47);
        }
        else if (kind==='clear') dest=at(z??'left_corner',z?undefined:-hand);
        else if (viaScreen && ['top','perimeter'].includes(z)) dest=point(length-7.65,7.5+2.18*hand);
        else if (viaScreen && z?.endsWith('wing')) dest=point(length-5.66,7.5+3.42*hand);
        else if (z) dest=at(z,turn && !z.includes('_')?turn:undefined);
        else if (viaScreen) dest=plus(screen.origin,point(1.73,2.04*hand));
        else if (fast) dest=point(Math.min(length-3,old[p].x+9),old[p].y);
        else if (kind==='cut') dest=at('paint');
        else dest=plus(old[p],point(1.8,1.3*(turn || hand)));
        if (viaScreen) {
          via=[plus(screen.origin,point(-1.18,.25*hand)),plus(screen.origin,point(-.57,1.42*hand))].map(bound);
          locked.add(p);
        }
        set(p,dest);
        move(p,['dribble','roll','pop'].includes(kind)?kind:p[0]==='d'?'defend':before===p?'dribble':'run',explain(e),via);
      }
    }
    for (const e of span.filter(e=>e.kind==='receive')) {
      requirePlan(e.actors.player===ball,'solver.receive',e,'接球人应与传球目标一致',ball);
      if (region(e)) set(ball,at(e.zone));
    }
    if (transfer?.kind==='pass' && distance(old[before],pos[ball])<1.35) {
      const shift=pos[ball].y<7.5?1:-1;
      set(ball,plus(pos[ball],point(0,shift*1.94)));
    }
    // Pick a valid release point in the preceding span. Never move the shot endpoint
    // to claim a three while the shooter actually releases from inside the arc.
    if (nextShot) {
      const p=nextShot.actors.player;
      const zone=region(nextShot,span.find(e=>e.actors.to===p || e.actors.player===p));
      const preferred=release(nextShot,zone,zone?undefined:(pos[p].y<7.5?-1:1));
      const forceCorner=nextShot.finish==='three' && requirements.geometry?.some(s=>s.includes('底角'));
      const validThree=distance(pos[p],rim)>6.91 || Math.abs(pos[p].y-7.5)>6.64;
      const validFinish=!finishes[nextShot.finish] || (nextShot.finish==='three'?validThree:nextShot.finish==='midrange'?
        distance(pos[p],rim)>2.5 && distance(pos[p],rim)<6.6:distance(pos[p],rim)<=2.25);
      if (!validFinish || forceCorner || region(nextShot) && !['perimeter','rim','top'].includes(zone)) {
        set(p,preferred);
        if (!moves.has(p) && distance(old[p],pos[p])>.3) move(p,before===p?'dribble':'run',number(p)+'到达出手点');
      }
    }
    for (const event of defending) {
      const {actors:a,kind}=event;
      const d=a.player,o=a.against;
      if (kind==='switch') {
        const [first,second]=a.defenders,[to,from]=a.attackers;
        requirePlan(assignment.get(first)===from && assignment.get(second)===to,'solver.switch',event,
          '换防后按序给出两人的新对位',Object.fromEntries(assignment));
        assignment.set(first,to);assignment.set(second,from);
        for (const player of a.defenders) {
          const target=assignment.get(player);
          set(player,guard(pos[target],.86));
          move(player,'defend',number(player)+'换防'+number(target));
          delay(player,.17);
        }
        coverageOf(kind,first,to,{previousAttacker:from,partner:second,established:index});
      } else if (kind==='trap') {
        requirePlan(before===o && !transfer,'solver.trap-owner',event,'两人夹击同一持球人，接稳后再夹击',before);
        pressure={...a};
        coverageOf(kind,a.defenders[0],o,{partner:a.defenders[1]});
        for (const defender of a.defenders) {
          delay(defender,.08);
          move(defender,'defend',number(defender)+'合围'+number(o));
        }
      } else {
        if (!changed.has(d)) {
          let target=guard(pos[o]);
          if (kind==='drop') target=plus(pos[o],unit(sub(rim,pos[o])),Math.min(3.1,distance(rim,pos[o])*.72));
          if (kind==='help') target=mix(pos[o],rim,.4);
          if (kind==='hedge') target=plus(pos[o],point(.3,.95*hand));
          if (kind==='chase') {
            const entry=pairs.find(r=>r.marker===d && r.player===o && r.pursuit);
            target=entry?.pursuit??plus(pos[o],unit(sub(old[o],pos[o])),1.02);
          }
          if (['over','under'].includes(kind) && screen) {
            const sign=kind==='under'?1:-1;
            const via=[plus(screen.origin,point(sign*1.08+Math.max(0,screen.by.length-1)*.93,0))];
            target=plus(pos[o],point(.94,-.35*hand));
            move(d,kind,explain(event),via.map(bound));
            locked.add(d);
          }
          delay(d,.12);
          set(d,target);
          if (!moves.has(d)) move(d,'defend',explain(event));
        }
        if (['drop','hedge','over','under','guard'].includes(kind)) coverageOf(kind==='guard'?'normal':kind,d,o);
      }
    }
    if (pressure) {
      const target=pos[pressure.against];
      const front=unit(sub(rim,target)), across=normal(front);
      // Match the two approach lanes to the current markers, so a late trap can
      // close without sending the two defenders through one another.
      const [a,b]=pressure.defenders;
      const exits=[-1,1].map(sign=>plus(plus(target,front,.48),across,sign*.78*hand));
      const reverse=distance(target,old[pressure.against])<.05 && distance(old[a],exits[1])+distance(old[b],exits[0]) <
        distance(old[a],exits[0])+distance(old[b],exits[1]);
      set(a,exits[+reverse]);
      set(b,exits[+!reverse]);
      if (transfer) pressure=null;
    }
    const lastScreens=previous.actions.filter(a=>a.kind==='screen').map(a=>a.player);
    for (const player of lastScreens) delay(player,.32);
    for (const wall of retained) {
      const remaining=(wall.to-elapsed)/segment-(i-1);
      if (remaining<=0) continue;
      lastScreens.push(wall.by);
      if (remaining>=1) {
        requirePlan(distance(old[wall.by],pos[wall.by])<.01,'solver.active-screen',span[0],
          '等待已锁定的实心屏结束后再移动该球员',{by:wall.by,until:wall.to});
        locked.add(wall.by);
      } else delay(wall.by,remaining);
    }
    // Clear space around newly occupied targets, moving only free support players.
    for (const player of offense) {
      if (changed.has(player)||player===before||locked.has(player)||lastScreens.includes(player)) continue;
      const others=offense.filter(o=>o!==player).map(o=>pos[o]);
      pos[player]=free(pos[player],others,1.14);
    }
    const occupied=[...offense,...defense.filter(d=>changed.has(d))].map(o=>pos[o]);
    for (const [d,o] of assignment) {
      if (changed.has(d)) continue;
      const follows=distance(old[o],pos[o])>.03;
      const screened=screen && screen.against===d && (screen.index===index || screen.gate && screen.index===index-1);
      const sag=screen?.by.includes(o) && (span.some(e=>e.kind==='under') ||
        screen.index===index && spans[i+1]?.some(e=>e.kind==='under'));
      const target=sag?guard(pos[o],2.75):follows && !screened?guard(pos[o]):old[d];
      pos[d]=free(target,occupied,.76);
      occupied.push(pos[d]);
      if (follows && !screened) delay(d,Math.max(.12,delays.get(o)??0));
    }
    avoidPaths(old,pos,delays,moves,locked,inside,active);
    for (const m of moves.values()) actions.push(m);
    requirePlan(actions.length<=8,'schedule.actions',span[0],'每段至多八项动作',actions.length);
    const carry=!span.length && moves.get(before)?.kind==='dribble';
    const note=span.map(explain).join('；')||(settled?'两人维持夹击，持球人观察传球路线':
      carry?number(before)+'接稳后运球到出手点':'保持队形，观察防守，准备下一步动作');
    const frame={id,t:startTime+i,title:span.map(e=>finishes[e.finish]??names[e.kind]).join('与')||(settled?'保持夹击':carry?'接球后运球':'调整站位'),
      note:note+'。',ball,positions:pos,actions,starts:[...delays].map(([player,after])=>({player,after}))};
    frames.push(frame);
    previous=frame;
  }
  const tags=[...new Set(spans.flat().map(e=>finishes[e.finish]??names[e.kind]))];
  const terminal=shot?number(shot.actors.player)+(finishes[shot.finish]??'终结'):tags.at(-1);
  const title=number(holder)+'持球 · '+tags.filter(n=>!['持球','拉开空间'].includes(n)).slice(0,-1).slice(0,2).concat(terminal).join(' → ');
  const draft={coordinateSpace:'attack-meters',frames,coverage,...(anchor?{mode:'replace_suffix'}:{
    mode:'create',title,description:frames.map(f=>f.note).join('').slice(0,240),tags:tags.slice(0,6),
    category:plan.court==='half'?'半场进攻':'其他',court:plan.court,direction:plan.direction
  })};
  return {ok:true,draft,eventFrames,assignments};
}

export function solveEvents(plan, {requirements={},source,anchor,signal,deadline=Infinity,opening,animationIntent={}}={}) {
  const active=()=>{
    requirePlan(!signal?.aborted,'solver.cancelled',null,'请求已取消');
    requirePlan(performance.now()<deadline,'solver.timeout',null,'本轮剩余时间不足');
  };
  try {
    active();
    requirePlan(['half','full'].includes(plan?.court) && ['left','right'].includes(plan.direction) &&
      Array.isArray(plan.events) && plan.events.length>0 && plan.events.length<=24,
      'solver.plan',null,'指定场型、方向及 1 到 24 个动作');
    const spans=schedule(plan.events);
    const anchorIndex=anchor && source?.frames?.findIndex(f=>f.id===anchor.id);
    requirePlan(!anchor && !source || source && anchorIndex>=0 && source.court===plan.court && source.direction===plan.direction &&
      JSON.stringify(source.frames[anchorIndex])===JSON.stringify(anchor),'solver.anchor',null,'使用所选版本的原锚点、场型和方向',anchor?.id);
    const locked=source?(source.decisionFrameIds?source.decisionFrameIds.indexOf(anchor.id)+1:anchorIndex+1):1;
    requirePlan(locked>0,'solver.anchor',null,'请选择原版本的决策帧',anchor?.id);
    if (spans.at(-1).some(e=>e.kind==='screen')) spans.push([]);
    // Give an arriving double team a measurable interval before an immediate
    // release. Do not borrow pressure from the next possession.
    for (let i=1;i<spans.length-1 && locked+spans.length-1<7;i++) {
      if (spans[i].some(e=>e.kind==='trap') && spans[i+1].some(e=>ballEvents.includes(e.kind))) {
        spans.splice(++i,0,[]);
      }
    }
    if (spans.length===2 && locked===1 && spans[1].some(e=>e.kind==='shot')) spans.splice(1,0,[]);
    while (locked+spans.length-1<3) spans.push([]);
    requirePlan(locked+spans.length-1<=7,'schedule.budget',null,'保持全部动作，压缩到七个决策帧内或选择更早的锚点',
      {locked,extra:spans.length-1,events:plan.events.map(e=>e.id)});
    let failure;
    for (const side of [1,-1]) {
      try {
        const result=render(plan,spans,{requirements,source,anchor,opening,animationIntent},side,active);
        active();
        return result;
      } catch (error) {
        if (!(error instanceof Conflict) || !['solver.route','solver.spacing','solver.opening'].includes(error.issue.rule)) throw error;
        failure=error;
      }
    }
    throw failure;
  } catch (error) {
    if (!(error instanceof Conflict)) throw error;
    return {ok:false,issues:[error.issue]};
  }
}
