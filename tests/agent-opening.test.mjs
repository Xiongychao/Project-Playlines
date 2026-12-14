import assert from 'node:assert/strict';
import test from 'node:test';
import { checkOpening } from '../lib/agent-opening.mjs';
import { solveEvents } from '../lib/agent-solver.mjs';
import { checkTactic } from '../lib/tactic-agent-rules.mjs';

const p=(x,y)=>({x,y});
const rim=p(12.425,7.5);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function basketSide(a) {
  const d=dist(a,rim);
  return p(a.x+(rim.x-a.x)/d,a.y+(rim.y-a.y)/d);
}
function place(frame,player,x,y) {
  const at=frame.positions[player]=p(x,y);
  frame.positions['d'+player[1]]=basketSide(at);
}
const event=(id,kind,actors,extra={})=>({id,kind,actors,...extra});
function crossing(direction='right',handler='o4',sub='o2',marker='d1') {
  const by=['o3','o5'];
  const plan={court:'half',direction,events:[
    event('hold','hold',{player:handler}),event('space','space',{by}),
    event('cut','cross_between',{player:'o1',by},{after:['space']}),
    event('chase','chase',{player:marker,against:'o1'},{with:['cut']}),
    event('close','screen',{by,for:'o1',against:marker},{after:['cut']}),
    event('pass','pass',{from:handler,to:'o1'},{after:['close']}),
    event('shot','shot',{player:'o1'},{after:['pass'],zone:'perimeter',finish:'three'})
  ]};
  const result=solveEvents(plan);
  assert.ok(result.ok,JSON.stringify(result.issues));
  const {draft,eventFrames,assignments}=result;
  const checked=checkTactic(draft,{animation:true,eventPlan:plan,eventFrames});
  assert.ok(checked.passed,JSON.stringify(checked.issues));
  return {plan,assignments,sub,first:draft.frames[0],compiled:checked.play.frames[0]};
}
const zone=(player,zone,quote)=>({claims:[{id:'point',force:'must',value:{player,zone},source:{quote}}]});

test('S05 · 旧 P1 的开场分别定位持球点、接应人、错误对位，不改动输入',()=>{
  const {plan}=crossing();
  const old={id:'old-p1',ball:'o4',positions:{
    o2:p(3,11),d2:p(4,3),d3:p(11,3),d4:p(10,11),d5:p(12,7.5),
    o4:p(7.325,4.7),o3:p(6.525,6.15),o5:p(6.525,8.85),o1:p(8.075,7.5),d1:p(8.875,7.5)
  }};
  const original=structuredClone(old);
  const {issues}=checkOpening(old,{plan,metric:true});
  assert.deepEqual(old,original);
  const faults=Object.fromEntries(issues.map(i=>[i.rule,i.actual]));
  assert.equal(faults['opening.handler'].player,'o4');
  assert.equal(faults['opening.support'].player,'o2');
  assert.ok(issues.some(i=>i.rule==='opening.defender' && i.actual.defender==='d2'));
  assert.ok(issues.every(i=>i.frameId===old.id));
});

for (const direction of ['right','left']) for (const [handler,sub] of [['o4','o2'],['o2','o4']]) {
  test('S01–S06 · '+direction+' '+handler+' 发起，求解和实际回放首帧独立复检',()=>{
    const data=crossing(direction,handler,sub);
    const {first,compiled}=data;
    const before=checkOpening(first,{...data,metric:true});
    const after=checkOpening(compiled,data);
    assert.deepEqual(before.issues,[]);
    assert.deepEqual(after,before);
    const {holder,rimDistance,support,duels}=after.checks[0].actual;
    assert.equal(holder,handler);
    assert.ok(rimDistance>6.75);
    assert.deepEqual(support.map(entry=>entry.player),[sub]);
    assert.ok(support[0].nearest<=5.5 && support[0].rimDistance<=8.5);
    assert.equal(duels.length,5);
    assert.ok(duels.every(d=>d.along>0 && d.along<1 && d.lateral<=.75 && d.distance>=.55 && d.distance<=1.5));
  });
}

test('S02–S05 · 仅改变一个站位即可分别重现三类独立故障',()=>{
  const data=crossing();
  for (const [rule,mutation] of [
    ['opening.handler',f=>place(f,'o4',8.3,6.7)],
    ['opening.support',f=>place(f,'o2',2.5,13)],
    ['opening.defender',f=>{f.positions.d2=p(f.positions.o2.x-1,f.positions.o2.y)}],
    ['opening.defender',f=>{f.positions.d2=p(f.positions.o2.x+1.2,f.positions.o2.y+.4)}],
    ['opening.defender',f=>{f.positions.d1=p(f.positions.o1.x+.3,f.positions.o1.y)}]
  ]) {
    const f=structuredClone(data.first);
    mutation(f);
    const {issues}=checkOpening(f,{...data,metric:true});
    assert.deepEqual(issues.map(i=>i.rule),[rule],JSON.stringify(issues));
  }
});

test('S04 · 按实际防守责任检测对位，拒绝错误换人、遗漏和重复',()=>{
  const data=crossing('left','o4','o2','d2');
  assert.equal(data.assignments.d2,'o1');
  assert.deepEqual(checkOpening(data.compiled,data).issues,[]);
  const wrong=checkOpening(data.compiled,{plan:data.plan});
  assert.ok(wrong.issues.some(i=>i.rule==='opening.defender' && i.actual.defender==='d2'));
  const duplicate=checkOpening(data.compiled,{...data,assignments:{...data.assignments,d1:'o1'}});
  assert.ok(duplicate.issues.some(i=>i.rule==='opening.assignment'));
});

test('S01/S06 · 弧线和底角按实际场线量测，保留明确的低位、底角指令',()=>{
  const data=crossing();
  const testStart=(x,y,requirements)=>{
    const first=structuredClone(data.first);
    place(first,'o4',x,y);
    return checkOpening(first,{...data,metric:true,requirements}).issues;
  };
  assert.ok(testStart(12.425-6.75,7.5).some(i=>i.rule==='opening.handler'));
  assert.deepEqual(testStart(12.425-6.751,7.5),[]);
  assert.ok(testStart(12.3,.90).some(i=>i.rule==='opening.handler'));
  assert.deepEqual(testStart(12.3,.89),[]);
  assert.deepEqual(testStart(11.0,7.5,zone('o4','paint','4号开场在低位持球')),[]);
  assert.ok(testStart(4.5,7.5,zone('o4','paint','4号开场在低位持球')).some(i=>i.rule==='opening.specified'));
  assert.ok(testStart(11.0,7.5,zone('o4','paint','4号切入低位')).some(i=>i.rule==='opening.handler'));
  const first=structuredClone(data.first);
  place(first,'o2',13.3,.75);
  assert.ok(checkOpening(first,{...data,metric:true}).issues.some(i=>i.rule==='opening.support'));
  assert.deepEqual(checkOpening(first,{...data,metric:true,requirements:zone('o2','left_corner','2号开场站左底角')}).issues,[]);
});

test('S06 · 旧稿、锁定前缀和全场快攻不套用普通半场开场规则',()=>{
  const {plan}=crossing();
  const first={id:'legacy',ball:'o4',positions:{o4:p(8.7,7.5)}};
  const original=structuredClone(first);
  assert.deepEqual(checkOpening(first,{plan,metric:true,source:{frames:[first]}}),{issues:[],checks:[]});
  assert.deepEqual(checkOpening(first,{plan:{...plan,court:'full'},metric:true}),{issues:[],checks:[]});
  assert.deepEqual(first,original);
});

test('S02 · 持球突破到禁区的目标不能倒灌到首帧，即使模型引用了整句',()=>{
  const data=crossing(), requirements=zone('o4','paint','4号持球突破到禁区，分给外线的2号接球投三分。');
  assert.deepEqual(checkOpening(data.first,{...data,metric:true,requirements}).issues,[]);
  requirements.claims[0].actionKind='dribble';
  assert.deepEqual(checkOpening(data.compiled,{...data,requirements}).issues,[]);
  const deep=structuredClone(data.first);
  place(deep,'o4',11,7.5);
  assert.ok(checkOpening(deep,{...data,metric:true,requirements}).issues.some(i=>i.rule==='opening.handler'));
});
