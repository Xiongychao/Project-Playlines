import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTactic } from '../lib/tactic-agent-rules.mjs';
import { createTimeline, unprojectCourtPoint } from '../lib/timeline-core.mjs';
import { measureTrap, validateAnimation } from '../lib/animation-rules.mjs';
import { loadHalfCourtCatalog } from '../lib/half-court-catalog.mjs';
import { compileScreenDrill } from '../lib/screen-drill.mjs';

// Measured independent controls. These drafts intentionally bypass the solver.
const point=(x,y)=>({x,y});
const screen=player=>({kind:'screen',player,target:'o1',defender:'d1',label:'合拢'});
function crossing({substitute=false,relay=false}={}) {
  const by=substitute?'o2':'o3';
  const remaining=substitute?'o3':'o2';
  const frames=[];
  const push=(title,ball,positions,actions)=>frames.push({
    id:'f'+(frames.length+1), t:frames.length, title,note:title,ball,positions,actions
  });
  push('打开通道','o4',{
    [remaining]:point(3,11),d2:point(4,3),d3:point(11,3),d4:point(10,11),d5:point(12,7.5),
    o4:point(7.325,4.7),[by]:point(6.525,6.15),o5:point(6.525,8.85),o1:point(8.075,7.5),d1:point(8.875,7.5)
  },[]);
  push('无球穿门','o4',{o1:point(5.605,7.5),d1:point(7.885,7.5)},
    [{kind:'run',player:'o1',via:[point(6.525,7.5)],label:'穿出'}]);
  push('先穿后合','o4',{[by]:point(6.525,6.99),o5:point(6.525,8.01),o1:point(5.175,7.5),d1:point(7.605,7.5)},
    [screen(by),screen('o5'),...(substitute?[screen('o3')]:[])]);
  push('切出接稳','o1',{},[{kind:'pass',player:'o4',target:'o1',label:'传球'}]);
  if (relay) push('再分给空位','o2',{},[{kind:'pass',player:'o1',target:'o2',label:'再传'}]);
  push('外线出手',null,{},[{kind:'shot',player:relay?'o2':'o1',finish:'three',label:'三分出手'}]);
  return {mode:'create',court:'half',direction:'right',title:'双人无球配合',description:'两名队友配合，接稳后终结。',
    category:'半场进攻',coordinateSpace:'attack-meters',tags:[],frames};
}
const requireGate=(geometry='电梯门')=>({geometry:[geometry],openingBall:'o4',requiredActions:[screen('o3'),screen('o5')]});

test('M1 N7 · 借用另一组的有效穿门和远处的同名标注不能过检',()=>{
  const result=checkTactic(crossing({substitute:true}),{requirements:requireGate(),animation:true});
  assert.equal(result.passed,false);
  const bad=result.issues.find(c=>c.rule==='geometry.elevator-actors');
  assert.deepEqual(bad.actual.screeners,['o2','o5']);
  assert.deepEqual(bad.actual.requiredScreeners,['o3','o5']);
});

for (const [name,description,relay] of [
  ['P1','电梯门',false],['P2','电梯门',true],['P3','从两人之间穿过、两人再合拢',true]
]) test('M1 '+name+' · 由实测穿越关系确定切入者，独立确认接球人和投手',()=>{
  const requirements=requireGate(description);
  const shooter=relay?'o2':'o1';
  if (relay) requirements.requiredActions.push({kind:'pass',player:'o1',target:'o2'});
  requirements.requiredActions.push({kind:'shot',player:shooter,finish:'three'});
  const result=checkTactic(crossing({relay}),{requirements,animation:true});
  assert.ok(result.passed,JSON.stringify(result.issues));
  const {actual}=result.checks.find(c=>c.rule==='geometry.elevator-gate');
  assert.equal(actual.receiver,'o1');
  assert.equal(actual.shooter,shooter);
  assert.deepEqual(actual.relayFrameIds,relay?['f5']:[]);
  assert.ok(actual.crossingTime>0 && actual.crossingTime<result.play.frames[1].t);
  const release=result.checks.find(c=>c.rule==='geometry.three-point-release').actual;
  assert.equal(release.outside,true);
  assert.ok(release.time>result.play.frames.at(-2).t && release.time<8);
});

const event=(id,kind,actors,extra={})=>({id,kind,actors,...extra});
function graph() {
  const by=['o3','o5'];
  return {
    eventPlan:{court:'half',direction:'right',events:[
      event('a','hold',{player:'o4'}),event('b','space',{by}),
      event('c','cross_between',{player:'o1',by},{after:['b']}),
      event('d','chase',{player:'d1',against:'o1'},{with:['c']}),
      event('e','screen',{by,for:'o1',against:'d1'},{after:['c']}),
      event('f','pass',{from:'o4',to:'o1'},{after:['e']}),
      event('g','shot',{player:'o1'},{after:['f'],finish:'three',zone:'perimeter'})
    ]},eventFrames:{a:['f1'],b:['f1'],c:['f2'],d:['f2'],e:['f3'],f:['f4'],g:['f5']},
    animation:true,requirements:{...requireGate(),claims:[
      {id:'r1',value:{kind:'pass',actors:{from:'o4',to:'o1'}},force:'must'},
      {id:'r2',value:{kind:'shot',actors:{player:'o1'},finish:'three'},force:'must'},
      {id:'r3',value:{before:'r1',then:'r2'},force:'must'},
      {id:'r4',value:{relation:'gap_then_close',participants:['o3','o5','o1']},force:'must'},
      {id:'r5',value:{relation:'catch_and_shoot',participants:['o1']},force:'must'}
    ]}
  };
}
test('V3 · 每个事件和每个原话约束都有同人的实际球权、时段或轨迹证据',()=>{
  const result=checkTactic(crossing(),graph());
  assert.ok(result.passed,JSON.stringify(result.issues));
  assert.equal(result.checks.filter(c=>c.rule.startsWith('proof.')).length,7);
  assert.equal(result.checks.filter(c=>c.rule==='claim.required').length,5);
  const transfer=result.checks.find(c=>c.rule==='proof.pass').actual;
  assert.equal(transfer.from,'o4');
  assert.equal(transfer.to,'o1');
  assert.ok(transfer.contact>transfer.release);
});
test('V3 · 不接受悬空、跨段拼接、伪球权、假追防或错误先后',()=>{
  for (const [rule,change] of [
    ['proof.binding',opts=>{opts.eventFrames.c=['f2','f4']}],
    ['proof.binding',opts=>{delete opts.eventFrames.d}],
    ['proof.order',opts=>{opts.eventFrames.d=['f3']}],
    ['proof.pass',opts=>{opts.eventPlan.events[5].actors.from='o3'}],
    ['proof.chase',opts=>{opts.eventPlan.events[3].actors.player='d5'}],
    ['proof.order',opts=>{opts.eventPlan.events[5].after=['g']}],
    ['claim.required',opts=>{opts.requirements.claims[3].value.participants=['o2','o5','o1']}]
  ]) {
    const opts=graph();
    change(opts);
    const result=checkTactic(crossing(),opts);
    assert.ok(result.issues.some(i=>i.rule===rule),JSON.stringify([rule,result.issues]));
  }
});
test('V3 · 禁止项覆盖完整轨迹，即使删去屏的文字标注也不能掩盖收门',()=>{
  const draft=crossing();
  draft.frames[2].actions=[];
  const result=checkTactic(draft,{requirements:{geometry:['forbid_gap_then_close']}});
  assert.ok(result.issues.some(i=>i.rule==='constraint.forbidden'));
  for (const value of [
    {kind:'move',actors:{player:'o1'}},{kind:'receive',actors:{player:'o1'}},
    {kind:'hold',actors:{player:'o4'}},{kind:'cross_between',actors:{player:'o1',by:['o3','o5']}},
    {kind:'shot',actors:{player:'o1'}},{zone:'perimeter',player:'o1'}
  ]) {
    const opts=graph();
    opts.requirements.claims.push({id:'x',force:'must_not',value});
    const check=checkTactic(crossing(),opts);
    assert.ok(check.issues.some(i=>i.rule==='claim.forbidden'),JSON.stringify(value));
  }
});

const drill=coverage=>compileScreenDrill({
  handler:'o1',screener:'o2',marker:'d1',partner:'d2',direction:'right',coverage,outcome:'pop'
}).play;
test('D1–D3 · 夹击与沉退的标签和实际连续轨迹必须同时成立',()=>{
  const trap=drill('trap'),drop=drill('drop');
  assert.ok(validateAnimation(trap).passed);
  assert.ok(validateAnimation(drop).passed);
  drop.constraints.coverage='trap';
  assert.ok(validateAnimation(drop).issues.some(i=>i.code==='intent.coverage'));
  drop.responsibilities[0].kind='trap';
  assert.ok(validateAnimation(drop).issues.some(i=>i.code==='defense.trap_pressure'));
  trap.responsibilities[0].kind='drop';
  assert.ok(validateAnimation(trap).issues.some(i=>i.code==='defense.drop_depth'));
});
test('D-04 复核正例 · 第二守人距低位持球人 1.57 米，同一时间压迫且发生在接稳后',async()=>{
  const play=(await loadHalfCourtCatalog()).plays.find(p=>p.displayNumber==='D-04');
  const timeline=createTimeline(play);
  const result=measureTrap(play,timeline,play.responsibilities[0],5,9);
  assert.ok(result.passed);
  assert.ok(result.interval.from>timeline.times[3]);
  assert.ok(result.interval.to-result.interval.from>1.5);
});
test('独立夹击反例 · 同侧靠近、短暂协防和错开到位均不构成持续夹击',()=>{
  const play=drill('trap');
  const task=play.responsibilities[0];
  const spot=(i,id,x,y)=>{
    const [u,v]=unprojectCourtPoint([x,y],play.court);
    Object.assign(play.frames[i].players.find(p=>p.id===id),{x:u,y:v});
  };
  const measure=()=>measureTrap(play,createTimeline(play),task,3,3);
  for (const i of [2,3]) {
    spot(i,'o1',7,7.5);
    spot(i,'d1',8,7.5);
    spot(i,'d2',8,8);
    play.frames[i].actions=[];
    play.frames[i].reviewStarts={};
  }
  assert.equal(measure().passed,false,'两名守人同侧');
  spot(2,'d2',4,7.5);
  spot(3,'d2',6,7.5);
  play.frames[3].reviewStarts.d2=.9;
  assert.equal(measure().passed,false,'短暂协防');
  spot(2,'d1',8,7.5);
  spot(3,'d1',10,7.5);
  assert.equal(measure().passed,false,'错开到位');
  spot(3,'d1',8,7.5);
  play.frames[3].reviewStarts.d2=0;
  assert.equal(measure().passed,true,'独立双侧夹击');
});

test('跨连续两段穿门 · 交点恰好位于决策帧，同一间隔核对合门与追防',()=>{
  const draft=crossing(),opts=graph();
  const midway={id:'door',t:.5,title:'门线',note:'处于门线',ball:'o4',positions:{o1:point(6.525,7.5),d1:point(8.4,7.5)},
    actions:[{kind:'run',player:'o1',label:'进入门线'}]};
  draft.frames.splice(1,0,midway);
  delete draft.frames[2].actions[0].via;
  opts.eventFrames.c=['door','f2'];
  opts.eventFrames.d=['door','f2'];
  const result=checkTactic(draft,opts);
  assert.ok(result.passed,JSON.stringify(result.issues));
  assert.ok(Math.abs(result.checks.find(c=>c.rule==='geometry.elevator-gate').actual.crossingTime-result.play.frames[1].t)<1e-6);
  opts.eventFrames.c=['f2'];
  assert.equal(checkTactic(draft,opts).passed,false);
});

test('续编 · 锁定前缀里的穿越仍可服务后缀转传，不能借它证明新的穿门要求',()=>{
  const source=checkTactic(crossing(),graph()).play;
  const original=structuredClone(source);
  const anchor=source.frames[3];
  const draft={mode:'replace_suffix',coordinateSpace:'attack-meters',frames:crossing({relay:true}).frames.slice(4)};
  const requirements=requireGate();
  requirements.requiredActions.push({kind:'shot',player:'o2',finish:'three'});
  const result=checkTactic(draft,{requirements,animation:true,source,anchor});
  assert.ok(result.passed,JSON.stringify(result.issues));
  assert.deepEqual(result.play.frames.slice(0,4),original.frames.slice(0,4));
  assert.deepEqual(source,original);
  requirements.claims=[{id:'new',force:'must',value:{relation:'gap_then_close',participants:['o3','o5','o1']}}];
  assert.equal(checkTactic(draft,{requirements,animation:true,source,anchor}).passed,false);
});
