import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEvents } from '../lib/agent-events.mjs';
import { solveEvents } from '../lib/agent-solver.mjs';
import { checkOpening } from '../lib/agent-opening.mjs';
import { createTimeline } from '../lib/timeline-core.mjs';
import { checkTactic, tacticAttackPositions } from '../lib/tactic-agent-rules.mjs';

const action=(kind,actors,changes={})=>({kind,actors,zone:'auto',requires:[],with:[],...changes});
const graph=(events,opts={})=>({
  court:'half',direction:'right',...opts,
  events:events.map((e,i)=>({id:'e'+i,after:i?['e'+(i-1)]:[],...e}))
});
const hold=player=>action('hold',{player});
const pass=(from,to,zone='auto')=>action('pass',{from,to},{zone});
const shot=(player,finish,zone='auto')=>action('shot',{player},{finish,zone});
const screen=(by,target,against)=>action('screen',{by,for:target,against});
const pick=(type='roll',reaction,opts={})=>graph([
  hold('o1'),screen(['o5'],'o1','d1'),action('dribble',{player:'o1'}),
  ...(reaction?[{...reaction,after:['e1'],with:['e2']}]:[]),
  action(type,{player:'o5'}),pass('o1','o5'),shot('o5',type==='roll'?'layup':'three')
],opts);
function crossing(relay=false) {
  return graph([
    hold('o4'),action('space',{by:['o3','o5']},{after:[]}),
    action('cross_between',{by:['o3','o5'],player:'o1'},{zone:'perimeter'}),
    action('chase',{player:'d1',against:'o1'},{with:['e2'],after:[]}),
    screen(['o3','o5'],'o1','d1'),pass('o4','o1'),
    ...(relay?[pass('o1','o2','left_corner')]:[]),shot(relay?'o2':'o1','three',relay?'left_corner':'perimeter')
  ]);
}
function checked(plan,ctx={}) {
  const original=structuredClone(plan);
  const out=solveEvents(plan,ctx);
  assert.deepEqual(plan,original);
  assert.ok(out.ok,JSON.stringify(out.issues));
  const {draft,eventFrames,assignments}=out;
  const result=checkTactic(draft,{animation:true,eventPlan:plan,eventFrames,...ctx});
  assert.ok(result.passed,JSON.stringify(result.issues));
  const opening=checkOpening(result.play.frames[0],{...ctx,plan,assignments});
  assert.deepEqual(opening.issues,[]);
  for (const {id} of plan.events) assert.ok(eventFrames[id]?.every(frame=>result.play.frames.some(f=>f.id===frame)));
  return {...out,...result};
}
test('五条教练指令的动作图按回放、开场距离、接应与五组盯防联合复查',()=>{
  const examples=[
    [crossing(),['o4','o4','o4','o1',null]],
    [pick(),['o1','o1','o1','o1','o5',null]],
    [graph([hold('o2'),screen(['o4'],'o2','d2'),action('dribble',{player:'o2'}),
      action('pop',{player:'o4'}),pass('o2','o4'),shot('o4','three','perimeter')],{direction:'left'}),
      ['o2','o2','o2','o2','o4',null]],
    [graph([hold('o1'),pass('o1','o3'),action('cut',{player:'o1'},{zone:'rim'}),
      pass('o3','o1'),shot('o1','layup','rim')]),['o1','o3','o3','o1',null]],
    [graph([hold('o3'),action('dribble',{player:'o3'},{zone:'paint'}),
      pass('o3','o2','perimeter'),shot('o2','three','perimeter')]),['o3','o3','o2',null]]
  ];
  for (const [plan,owners] of examples) {
    const {draft,play}=checked(plan);
    verifyOpening(draft.frames[0]);
    assert.deepEqual(play.frames.map(f=>f.ball),owners);
  }
});
test('持球人借过、顺下或外弹时按指定区域求解，包含换防和夹击',()=>{
  for (const zone of ['top','perimeter','paint','left_elbow','right_elbow','left_wing','right_wing']) {
    for (const type of ['pop','roll']) for (const response of [
      undefined,action('trap',{defenders:['d1','d5'],against:'o1'}),
      action('switch',{defenders:['d1','d5'],attackers:['o5','o1']})
    ]) {
      const plan=pick(type,response);
      plan.events[2].zone=zone;
      checked(plan);
    }
  }
});
const metric=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const rim={x:12.425,y:7.5};
function verifyOpening(frame) {
  const p=frame.positions;
  const r=metric(p[frame.ball],rim);
  assert.ok(r>=7.1 && r<=8.5,'handler '+r);
  for (const id of ['o1','o2','o3','o4','o5']) {
    const a=p[id], d=p['d'+id[1]];
    const dist=metric(a,d);
    const x=rim.x-a.x,y=rim.y-a.y;
    const along=((d.x-a.x)*x+(d.y-a.y)*y)/(x*x+y*y);
    const sideways=Math.abs((d.x-a.x)*y-(d.y-a.y)*x)/Math.hypot(x,y);
    assert.ok(dist>=.55 && dist<=1.5 && along>0 && along<1 && sideways<=.75,
      JSON.stringify({id,a,d,dist,along,sideways}));
  }
}
for (const direction of ['right','left']) {
  test('电梯门 · 单独描述的接球与传球落点同帧 · '+direction,()=>{
    const proposal={...crossing(),direction};
    const shot=proposal.events.pop();
    proposal.events.push({id:'e6',kind:'receive',actors:{player:'o1'},after:['e5']},
      {...shot,id:'e7',after:['e6']});
    const {plan}=normalizeEvents(proposal);
    const {draft,checks,eventFrames}=checked(plan);
    assert.deepEqual(eventFrames.e5,eventFrames.e6);
    assert.deepEqual(draft.frames.map(frame=>frame.ball),['o4','o4','o4','o1',null]);
    assert.ok(checks.some(c=>c.rule==='geometry.elevator-gate'));
    assert.ok(checks.some(c=>c.rule==='proof.receive' && c.actual.eventId==='e6'));
    const malformed=solveEvents(proposal);
    const invalid=checkTactic(malformed.draft,{animation:true,eventPlan:proposal,eventFrames:malformed.eventFrames});
    assert.ok(invalid.issues.some(issue=>issue.rule==='proof.receive' && issue.frameId==='f5'));
  });
  for (const relay of [false,true]) test('穿越后合拢再'+(relay?'分到底角':'接投')+' · '+direction,()=>{
    const plan={...crossing(relay),direction};
    const {draft,checks,eventFrames}=checked(plan);
    assert.deepEqual(eventFrames.e2,eventFrames.e3);
    assert.equal(draft.frames.length,relay?6:5);
    const measured=checks.find(c=>c.rule==='geometry.elevator-gate').actual;
    assert.equal(measured.receiver,'o1');
    assert.equal(measured.shooter,relay?'o2':'o1');
    assert.ok(measured.openGapMeters-measured.closedGapMeters>.35);
    assert.equal(measured.defenderStayedOnEntrySide,true);
    verifyOpening(draft.frames[0]);
    assert.deepEqual(draft,solveEvents(plan).draft);
  });
  for (const [name,reaction] of Object.entries({
    switch:action('switch',{defenders:['d1','d5'],attackers:['o5','o1']}),
    trap:action('trap',{defenders:['d1','d5'],against:'o1'}),
    hedge:action('hedge',{player:'d5',against:'o1'}),
    drop:action('drop',{player:'d5',against:'o1'}),
    over:action('over',{player:'d1',against:'o1'}),
    under:action('under',{player:'d1',against:'o1'})
  })) for (const type of ['roll','pop']) test(type+' / '+name+' · '+direction,()=>{
    const {draft,play}=checked(pick(type,reaction,{direction}),{animationIntent:{coverage:name}});
    verifyOpening(draft.frames[0]);
    assert.equal(play.screens[0].by,'o5');
    assert.ok(play.screens[0].to>play.screens[0].from);
    assert.deepEqual(play.frames.map(f=>f.ball),['o1','o1','o1','o1','o5',null]);
    if (name==='trap') {
      for (const {positions:p} of draft.frames.slice(2,4)) for (const d of ['d1','d5']) assert.ok(metric(p[d],p.o1)<1.5);
    }
    if (name==='switch') {
      for (const {positions:p} of draft.frames.slice(2,5)) {
        assert.ok(metric(p.d1,p.o5)<metric(p.d1,p.o1));
        assert.ok(metric(p.d5,p.o1)<metric(p.d5,p.o5));
      }
    }
  });
  test('全场边路长传上篮 · '+direction,()=>{
    const plan=graph([hold('o2'),action('move',{player:'o4'},{zone:'sideline'}),pass('o2','o4'),shot('o4','layup')],{court:'full',direction});
    const {draft,play}=checked(plan);
    assert.ok(draft.frames[0].positions.o2.x<14);
    const p=tacticAttackPositions(play.frames[2],'full',direction);
    assert.ok(metric(p.o4,{x:26.425,y:7.5})<2.5);
    assert.ok(metric(p.o2,p.o4)>14);
  });
}
test('改号后改变真正穿越者、掩护者和追防者，角色不按同号锁死',()=>{
  const plan=crossing();
  const map={o1:'o4',o3:'o1',o4:'o3',d1:'d2'};
  for (const e of plan.events) for (const [key,value] of Object.entries(e.actors)) {
    e.actors[key]=Array.isArray(value)?value.map(p=>map[p]??p):map[value]??value;
  }
  const {draft,checks}=checked(plan);
  assert.equal(draft.frames[0].ball,'o3');
  const {actual}=checks.find(c=>c.rule==='geometry.elevator-gate');
  assert.equal(actual.receiver,'o4');
  assert.equal(actual.defender,'d2');
  assert.deepEqual(actual.screeners,['o1','o5']);
});
test('普通双掩护仅执行双屏，按原球权传给受益人',()=>{
  const plan=graph([hold('o4'),screen(['o2','o3'],'o1','d1'),action('cut',{player:'o1'}),pass('o4','o1'),shot('o1','three')]);
  const {play,checks}=checked(plan);
  assert.equal(play.screens.length,2);
  assert.equal(checks.some(c=>c.rule==='geometry.elevator-gate'),false);
});
test('续编以接球锚点为起点，锁定前缀、旧版屏与原时间',()=>{
  const {play:source}=checked(crossing());
  const anchor=source.frames[3], copy=structuredClone(source);
  const plan=graph([pass('o1','o2','left_corner'),shot('o2','three','left_corner')]);
  const {draft,play}=checked(plan,{source,anchor});
  assert.equal(draft.mode,'replace_suffix');
  assert.equal(draft.frames.length,2);
  assert.deepEqual(source,copy);
  assert.deepEqual(play.frames.slice(0,4),copy.frames.slice(0,4));
  assert.deepEqual(play.screens,source.screens);
  assert.equal(play.frames.at(-1).t,source.frames.at(-1).t);
});
test('续编后的自动节奏与画板正式保存逐帧严格相等，保持原前缀',()=>{
  const {play:source}=checked(pick());
  const anchor=source.frames[2], original=structuredClone(source);
  const plan=graph([action('roll',{player:'o5'}),pass('o1','o3','left_corner'),shot('o3','three','left_corner')]);
  const {play}=checked(plan,{source,anchor});
  assert.deepEqual(source,original);
  assert.deepEqual(play.frames.slice(0,3),original.frames.slice(0,3));
  assert.deepEqual(play.frames.map(f=>f.t),[0,1.6,3.2,4.8,6.4,8]);
  const savedTimes=createTimeline(JSON.parse(JSON.stringify(play))).times;
  assert.deepEqual(play.frames,play.frames.map((frame,i)=>({...frame,t:savedTimes[i]})));
});
test('突破与顺下同步时，从该帧续编继续顺下必须再靠近篮筐，底角接球人独立变化',()=>{
  for(const direction of ['right','left']) {
    const first=pick('roll',undefined,{direction});
    first.events[3].after=['e1'];
    first.events[3].with=['e2'];
    const {play:source}=checked(first);
    const anchor=source.frames[2];
    assert.ok(anchor.actions.some(a=>a.kind==='roll'));
    const radial=f=>{
      const {x,y}=tacticAttackPositions(f,source.court,direction).o5;
      return Math.hypot(12.425-x,7.5-y);
    };
    for (const zone of ['auto','rim','paint']) {
      const plan=graph([action('roll',{player:'o5'},{zone}),pass('o1','o3','left_corner'),shot('o3','three','left_corner')],{direction});
      const {play}=checked(plan,{source,anchor});
      assert.deepEqual(play.frames.slice(0,3),source.frames.slice(0,3));
      assert.ok(radial(anchor)-radial(play.frames[3])>.2);
      assert.deepEqual(play.frames.slice(3).map(f=>f.ball),['o1','o3',null]);
    }
  }
});
test('图冲突和错误球权拒绝，不能删动作或跳过验证',()=>{
  const bad=(plan,rule,opts)=>{
    const out=solveEvents(plan,opts);
    assert.equal(out.ok,false);
    assert.equal(out.issues[0].rule,rule);
  };
  const cycle=crossing();cycle.events[1].after=['e2'];
  bad(cycle,'schedule.cycle');
  const simultaneous=crossing();simultaneous.events[4].with=['e2'];simultaneous.events[4].after=[];
  bad(simultaneous,'schedule.corridor');
  const duplicate=crossing();duplicate.events[3].id='e1';bad(duplicate,'schedule.id');
  bad(graph([hold('o2'),pass('o3','o1'),shot('o1','three')]),'solver.pass-owner');
  bad(graph([hold('o1'),pass('o1','o2'),shot('o1','three')]),'solver.shot-owner');
  bad(graph([hold('o1'),...Array.from({length:7},()=>action('dribble',{player:'o1'}))]),'schedule.budget');
  bad(crossing(),'solver.timeout',{deadline:performance.now()-1});
  bad(crossing(),'solver.cancelled',{signal:AbortSignal.abort()});
});
test('掩护后可先防守、并行借过与顺下、或只做外弹，按依赖生成实际压迫与交接区间',()=>{
  for (const type of ['roll','pop']) for (const zone of ['auto','top','perimeter','left_wing','right_wing']) {
    for (const response of [action('trap',{defenders:['d1','d5'],against:'o1'}),
      action('switch',{defenders:['d1','d5'],attackers:['o5','o1']})]) {
      const plan=pick(type,response);
      plan.events[1].zone=zone;
      const parallel=structuredClone(plan);
      parallel.events[4].after=['e1'];
      parallel.events[4].with=['e2'];
      checked(parallel);
      const noDribble=structuredClone(plan);
      noDribble.events.splice(2,1);
      noDribble.events[2].with=['e4'];
      noDribble.events[3].after=['e1'];
      checked(noDribble);
      const sequential=structuredClone(plan);
      sequential.events[3].after=['e2'];
      sequential.events[3].with=[];
      checked(sequential);
    }
  }
});
test('后场传至边线外线，接稳再运球进禁区，不把外线落点替换成篮下或弧顶',()=>{
  const plan=graph([hold('o1'),action('cut',{player:'o3'},{zone:'sideline'}),
    pass('o1','o3','perimeter'),shot('o3','layup','rim')],{court:'full',direction:'left'});
  const requirements={court:'full',direction:'left',requiredActions:[
    {kind:'run',player:'o3'},{kind:'pass',player:'o1',target:'o3'},{kind:'shot',player:'o3',finish:'layup'}
  ]};
  const {draft,eventFrames}=checked(plan,{requirements});
  const [start,lane,catchFrame,drive,finish]=draft.frames;
  assert.ok(start.positions.o1.x<14);
  assert.ok(lane.positions.o3.x>14 && Math.abs(lane.positions.o3.y-7.5)>5.5);
  assert.deepEqual(lane.positions.o3,catchFrame.positions.o3);
  assert.equal(catchFrame.ball,'o3');
  assert.ok(drive.actions.some(a=>a.kind==='dribble' && a.player==='o3'));
  assert.deepEqual(drive.positions.o3,finish.positions.o3);
  assert.deepEqual(eventFrames.e2,[catchFrame.id]);
  assert.deepEqual(eventFrames.e3,[finish.id]);
});

test('八组关系全部 120 种同构换号均按实际轨迹检查，无固定号码或投手',()=>{
  function permutations(arr) {
    if (arr.length===1) return [arr];
    return arr.flatMap(n=>permutations(arr.filter(v=>v!==n)).map(rest=>[n,...rest]));
  }
  const examples=[
    crossing(),crossing(true),pick(),
    pick('pop',action('trap',{defenders:['d1','d5'],against:'o1'})),
    pick('roll',action('switch',{defenders:['d1','d5'],attackers:['o5','o1']})),
    graph([hold('o2'),action('move',{player:'o4'},{zone:'sideline'}),pass('o2','o4'),shot('o4','layup')],
      {court:'full',direction:'left'}),
    graph([hold('o1'),pass('o1','o3'),action('cut',{player:'o1'},{zone:'rim'}),pass('o3','o1'),shot('o1','layup','rim')]),
    graph([hold('o3'),action('dribble',{player:'o3'},{zone:'paint'}),pass('o3','o2','perimeter'),shot('o2','three','perimeter')])
  ];
  let runs=0;
  for (const order of permutations([1,2,3,4,5])) for (const base of examples) {
    const remap=id=>id[0]+order[Number(id[1])-1];
    const plan=structuredClone(base);
    for (const e of plan.events) for (const [key,value] of Object.entries(e.actors)) {
      e.actors[key]=Array.isArray(value)?value.map(remap):remap(value);
    }
    const {play}=checked(plan);
    assert.equal(play.frames[0].ball,remap(base.events[0].actors.player));
    assert.equal(play.frames.at(-1).ballEvent.from,remap(base.events.at(-1).actors.player));
    runs++;
  }
  assert.equal(runs,960);
});

test('面筐左、右突破独立于进攻篮筐方向，指定禁区和自动落点均按实际回放验证',()=>{
  for (const direction of ['left','right']) for (const side of ['左','右']) for (const zone of ['auto','paint']) {
    const plan=pick('roll',undefined,{direction});
    plan.events[2].zone=zone;
    const {play}=checked(plan,{requirements:{geometry:['o1往'+side+'突破']}});
    const y=i=>tacticAttackPositions(play.frames[i],'half',direction).o1.y;
    assert.ok((y(2)-y(1))*(side==='左'?-1:1)>.05);
  }
});

test('从实心屏刚出现时续编，原屏按绝对时刻结束后掩护人才可离开',()=>{
  const source=checked(pick()).play;
  const anchor=source.frames[1];
  const plan=graph([action('pop',{player:'o5'}),pass('o1','o5'),shot('o5','three')]);
  const {play}=checked(plan,{source,anchor});
  const [wall]=play.screens;
  assert.deepEqual(wall,source.screens[0]);
  const first=play.frames[2];
  const start=anchor.t+(first.t-anchor.t)*first.reviewStarts[wall.by];
  assert.ok(start>=wall.to-1e-7);
});

test('显式先穿越后追防时，守人不提前启动也不从通道中穿人',()=>{
  for (const zone of ['auto','left_wing','right_wing']) {
    const plan=crossing();
    plan.events[2].zone=zone;
    plan.events[3].after=['e2'];
    plan.events[3].with=[];
    plan.events[4].after=['e2'];
    plan.events[6].zone='auto';
    const {draft,eventFrames,checks}=checked(plan);
    const [open,through,follow,close]=draft.frames;
    assert.deepEqual(eventFrames.e3,[follow.id]);
    assert.deepEqual(open.positions.d1,through.positions.d1);
    assert.ok(metric(follow.positions.d1,close.positions.d1)<metric(open.positions.d1,close.positions.d1));
    const gate=checks.find(c=>c.rule==='geometry.elevator-gate').actual;
    assert.equal(gate.defenderStayedOnEntrySide,true);
    assert.notEqual(gate.throughFrameId,follow.id);
  }
});

test('开场持球后单独准备间距，保留准备段且只让两个设屏人迈小步',()=>{
  for (const direction of ['left','right']) {
    const plan=graph([hold('o4'),action('space',{by:['o3','o5']}),
      action('cross_between',{player:'o1',by:['o3','o5']}),screen(['o3','o5'],'o1','d1'),
      pass('o4','o1'),shot('o1','three')],{direction});
    const {draft,eventFrames}=checked(plan);
    const [start,setup,cross,closed]=draft.frames;
    assert.equal(draft.frames.length,6);
    assert.deepEqual(eventFrames.e1,[setup.id]);
    assert.deepEqual(eventFrames.e2,[cross.id]);
    const gap=f=>metric(f.positions.o3,f.positions.o5);
    for (const [f,g] of [[start,3.4],[setup,2.68],[cross,2.68],[closed,1.1]]) assert.ok(Math.abs(gap(f)-g)<.001);
    for (const p of ['o1','o2','o4','d1']) assert.deepEqual(start.positions[p],setup.positions[p]);
    for (const p of ['o3','o5']) assert.ok(Math.abs(metric(start.positions[p],setup.positions[p])-.36)<.001);
    for (const p of Object.keys(start.positions)) assert.ok(metric(start.positions[p],setup.positions[p])<.5);
  }
});
