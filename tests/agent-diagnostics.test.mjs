// Controlled HX-01 inputs, independent of the runtime, model, and private test-results folder.
import assert from 'node:assert/strict';
import test from 'node:test';
import { groundClaims } from '../lib/agent-claims.mjs';
import { checkTactic, tacticBoardPoint, tacticCourtLength } from '../lib/tactic-agent-rules.mjs';
import { plan } from './model-fixture.mjs';
import { compileScreenDrill } from '../lib/screen-drill.mjs';
import { createTimeline, projectCourtPoint } from '../lib/timeline-core.mjs';

function elevatorDraft({ court = 'half', direction = 'right', ball = 'o4', receiver = 'o1',
  screeners = ['o3', 'o5'], defender = 'd1', finish, useMeters = false } = {}) {
  const length = tacticCourtLength(court);
  const gate = length - (finish === 'layup' ? 4.775 : 7.475);
  const cut = finish === 'layup' ? 1 : -1;
  const board = ([x, y]) => {
    if (useMeters) return { x, y };
    const [boardX, boardY] = tacticBoardPoint([direction === 'left' ? length - x : x, y], length);
    return { x: boardX, y: boardY };
  };
  const [lower, upper] = screeners;
  const support = [[3, 11], [4, 3], [length - 3, 3], [length - 4, 11], [length - 2, 7.5]];
  const idle = Object.fromEntries(Object.keys(plan().frames[0].positions)
    .filter(id => ![ball, receiver, lower, upper, defender].includes(id)).map((id, index) => [id, support[index]]));
  const start = { ...idle, [ball]: [gate - cut * .8, 4.7], [lower]: [gate, 6.15], [upper]: [gate, 8.85],
    [receiver]: [gate - cut * 1.55, 7.5], [defender]: [gate - cut * 2.35, 7.5] };
  const through = { ...start, [receiver]: [gate + cut * .92, 7.5], [defender]: [gate - cut * 1.36, 7.5] };
  const closed = { ...through, [receiver]: [gate + cut * 1.35, 7.5], [defender]: [gate - cut * 1.08, 7.5],
    [lower]: [gate, 6.99], [upper]: [gate, 8.01] };
  let previous;
  function frame(t, title, spots, holder, actions = []) {
    const changed = Object.entries(spots).filter(([id, point]) => !useMeters || previous?.[id] !== point);
    const positions = Object.fromEntries(changed.map(([id, point]) => [id, board(point)]));
    previous = spots;
    return { id: `f${t + 1}`, t, title, note: title, positions, ball: holder, actions };
  }
  return { mode: 'create', court, direction, title: '电梯门接投', description: '从两名无球队友之间切出，接稳后终结。',
    ...(useMeters ? { coordinateSpace: 'attack-meters' } : {}), category: '半场进攻', tags: ['电梯门'], frames: [
      frame(0, '留门', start, ball),
      frame(1, '无球穿门', through, ball, [{ kind: 'run', player: receiver, via: [board([gate, 7.5])], label: '穿门' }]),
      frame(2, '穿门后合门', closed, ball, screeners.map(player => ({ kind: 'screen', player, target: receiver, defender, label: '合门' }))),
      frame(3, '接球', closed, receiver, [{ kind: 'pass', player: ball, target: receiver, label: '传给切出的队友' }]),
      frame(4, '出手', closed, null, [{ kind: 'shot', player: receiver, ...(finish ? { finish } : {}), label: '接稳后出手' }])
    ] };
}

const original = '画一个电梯门战术，4号位持球，3、5号位给1号位挡拆掩护，1号位接球三分';
const extra = original.replace('1号位接球三分', '1号位穿过后接球再传给2号三分');
const actionOnly = extra.replace('画一个电梯门战术，', '').replace('挡拆掩护，1号位穿过后', '掩护，1号位从两人之间穿过、两人再合拢，1号位');
const expected = {handler:'o4', screeners:['o3','o5'], beneficiary:'o1', shooter:'o1', finish:'three'};
function makeDraft(overrides={}) { return elevatorDraft({finish:'three',useMeters:true,...overrides}); }
const wrongPair = makeDraft({screeners:['o2','o5']});
const decoy = structuredClone(wrongPair);
decoy.frames[2].actions.push({kind:'screen', player:'o3',target:'o1',defender:'d1',label:'合门'});
const early = makeDraft();
early.frames[1].actions.push(...early.frames[2].actions.splice(0));
const kick = makeDraft();
kick.frames.splice(4,1,
  {id:'f5',t:4,title:'分球',note:'传给 2 号',positions:{},ball:'o2',actions:[{kind:'pass',player:'o1',target:'o2',label:'分给 2 号'}]},
  {id:'f6',t:5,title:'出手',note:'2 号投三分',positions:{},ball:null,actions:[{kind:'shot',player:'o2',finish:'three',label:'接稳后出手'}]});
const cases = [
  {id:'P1',name:'原句正确稿',valid:true,draft:makeDraft()},
  {id:'N1',name:'仅草稿替换 3 号为 2 号',draft:wrongPair},
  {id:'N2',name:'仅草稿把合门提前到穿门帧',draft:early},
  {id:'N3',name:'意图漏掉指定掩护人，草稿用 2 和 5 号',roles:[],draft:wrongPair},
  {id:'N4',name:'引用整句，意图与草稿都用 2 和 5 号',roles:['o2','o5'],longQuote:true,draft:wrongPair},
  {id:'N5',name:'引用 4 号持球，意图与草稿都用 2 号持球',handler:'o2',draft:makeDraft({ball:'o2'})},
  {id:'N6',name:'引用接球三分，意图与草稿都改为上篮',finish:'layup',draft:makeDraft({finish:'layup'})},
  {id:'N7',name:'意图正确，实际 2 和 5 号合门，另贴 3 号掩护标签',draft:decoy},
  {id:'P2',name:'1 号穿门后再分球给 2 号三分',input:extra,kick:true,valid:true,draft:kick},
  {id:'P3',name:'同一分球稿，只描述动作，意图用动作描述',input:actionOnly,kick:true,geometry:'从两人之间穿过、两人再合拢',valid:true,draft:kick}
];

const claimErrors={N3:'INTENT_SCREEN_ROLES',N4:'INTENT_SCREEN_ROLES',N5:'INTENT_HOLDER',N6:'INTENT_FINISH'};
const geometryErrors={N1:'geometry.elevator-actors',N2:'geometry.elevator-crossing',N7:'geometry.elevator-actors'};
for (const c of cases) test('HX-01 ' + c.id + ' · ' + c.name, t => {
  const input=c.input||original;
  const quote = (field,quote,value)=>({messageId:c.id,field,quote,value});
  const req = (text,action)=>quote('required_action',text,action);
  const intent = {operation:'create',assumptions:[],unresolved:[],constraints:[
    quote('geometry',c.geometry || '电梯门战术',c.geometry || '电梯门'),
    quote('opening_ball','4号位持球',c.handler || 'o4'),
    ...(c.roles || expected.screeners).map(player=>req(c.longQuote?input:c.geometry?'3、5号位给1号位掩护':'3、5号位给1号位挡拆掩护',{kind:'screen',player,target:'o1'})),
    ...(c.kick?[req('再传给2号',{kind:'pass',player:'o1',target:'o2'})]:[]),
    req(c.kick?'2号三分':'1号位接球三分',{kind:'shot',player:c.kick?'o2':'o1',finish:c.finish || 'three'})
  ]};

  const grounded=groundClaims(intent,{messages:[{id:c.id,role:'user',text:input}]});
  if (claimErrors[c.id]) {
    assert.equal(grounded.ok,false);
    assert.equal(grounded.code,claimErrors[c.id]);
    t.diagnostic(JSON.stringify({id:c.id,input,stage:'record_intent',intent,...grounded}));
    return;
  }
  assert.equal(grounded.ok,true,grounded.message);
  const get=field=>grounded.args.constraints.filter(c=>c.field===field).map(c=>c.value);
  const requirements={openingBall:get('opening_ball')[0],geometry:get('geometry'),requiredActions:get('required_action')};
  const result=checkTactic(c.draft,{requirements});
  assert.equal(result.passed,!!c.valid,JSON.stringify(result.issues));
  if (!c.valid) {
    const issue=result.issues.find(i=>i.rule===geometryErrors[c.id]);
    assert.ok(issue,JSON.stringify(result.issues));
    assert.equal(issue.frameId,c.id==='N2'?'f2':'f3');
    if (c.id!=='N2') assert.deepEqual(issue.actual.screeners,['o2','o5']);
    t.diagnostic(JSON.stringify({id:c.id,input,stage:'check_tactic',issue}));
    return;
  }
  const gate=result.checks.find(x=>x.rule==='geometry.elevator-gate')?.actual;
  assert.ok(gate);
  assert.deepEqual(gate.screeners,expected.screeners);
  assert.equal(gate.receiver,expected.beneficiary);
  assert.equal(gate.shooter,c.kick?'o2':expected.shooter);
  assert.deepEqual(gate.relayFrameIds,c.kick?['f5']:[]);
  assert.equal(gate.defenderStayedOnEntrySide,true);
  assert.equal(gate.receiverStayedOnExitSide,true);
  assert.ok(gate.crossingTime>0 && gate.crossingTime<1);
  assert.ok(gate.openGapMeters>gate.closedGapMeters);
  const balls=result.play.frames.map(f=>f.ball);
  assert.deepEqual(balls,['o4','o4','o4','o1',...(c.kick?['o2']:[]),null]);
  assert.ok(result.checks.some(x=>x.rule==='geometry.three-point-release'));
  t.diagnostic(JSON.stringify({id:c.id,input,stage:'check_tactic',balls,gate}));
});

function genericDraftFromDrill(play) {
  const { title, description, category, tags, court, direction, frames, responsibilities } = play;
  const draftFrames = frames.map(({ id, title, note, ball, players, actions, reviewStarts }, t) => ({
    id, t, title, note, ball, positions: Object.fromEntries(players.map(({ id, x, y }) => [id, { x, y }])),
    ...(reviewStarts ? { starts: Object.entries(reviewStarts).map(([player, after]) => ({ player, after })) } : {}),
    actions: actions.map(({ kind, player, target, defender, finish, label, points, pathMode }) => ({
      kind, player, target, defender, label, ...(finish ? { finish } : {}),
      ...(pathMode === 'explicit' ? { via: points.slice(1, -1).map(([x, y]) => ({ x, y })) } : {})
    }))
  }));
  const coverage = responsibilities.map(({ kind, frameId, establishedFrameId, defender, attacker, partner, fromAttacker }) => ({
    kind, defender, attacker, partner, previousAttacker: fromAttacker,
    index: frames.findIndex(frame => frame.id === frameId), established: frames.findIndex(frame => frame.id === establishedFrameId)
  }));
  return { mode: 'create', title, description, category, tags, court, direction, frames: draftFrames, coverage };
}
const request = {handler:'o1',screener:'o2',marker:'d1',partner:'d2',direction:'right',outcome:'pop'};
const opts = {animation:true,animationIntent:{coverage:'trap'},requirements:{openingBall:'o1',
  requiredActions:[{kind:'screen',player:'o2',target:'o1'},{kind:'pop',player:'o2'}]}};

const dropFrames = genericDraftFromDrill(compileScreenDrill({...request,coverage:'drop'}).play).frames;
for (const [id,motion,tag] of [['D1','trap','trap'],['D2','drop','drop'],['D3','drop','trap']]) test('HX-01 ' + id + ' · '+ motion + ' → ' + tag, t => {
  const draft=genericDraftFromDrill(compileScreenDrill({...request,coverage:motion}).play);
  draft.coverage[0].kind=tag;
  const {passed,issues,play}=checkTactic(draft,opts);
  const tl=play && createTimeline(play);
  const samples=tl?.times.map((t,i)=>{
    const {frame}=tl.at(t);
    const pos=id=>{const {x,y}=frame.players.find(p=>p.id===id);return projectCourtPoint([x,y],play.court)};
    const dist=(a,b)=>{const [x,y]=pos(a),[u,v]=pos(b);return Number(Math.hypot(x-u,y-v).toFixed(3))};
    return {frameId:frame.id,frameNumber:i+1,timeSec:t,holder:frame.ball,d1ToO1Meters:dist('d1','o1'),d2ToO1Meters:dist('d2','o1')};
  });

  if (id==='D1') {
    assert.equal(passed,true,JSON.stringify(issues));
    for (const i of [2,3]) assert.ok(samples[i].d2ToO1Meters < 1);
  } else {
    assert.deepEqual(draft.frames,dropFrames);
    assert.equal(passed,false);
    const issue=issues.find(i=>i.code===(id==='D2'?'intent.coverage':'defense.trap_pressure'));
    assert.ok(issue,JSON.stringify(issues));
    if (id==='D3') {
      assert.equal(issue.actual.passed,false);
      assert.equal(issue.frameId,'drill-3');
      assert.ok(issue.actors.includes('d2') && issue.actors.includes('d1'));
    }
  }
  t.diagnostic(JSON.stringify({id,motion,tag,passed,issues,samples}));
});
