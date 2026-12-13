import test from 'node:test';
import assert from 'node:assert/strict';
import { runTacticAgent } from '../lib/tactic-agent.mjs';
import { normalizeEvents } from '../lib/agent-events.mjs';

const input='3号持球突破到禁区，分给外线的2号接球投三分。';
const claim=(id,kind,actors,quote,finish)=>({id,value:{kind,actors,finish},source:{quote}});
const intent={operation:'create',claims:[
  claim('c1','hold',{player:'o3'},'3号持球'),
  claim('c2','dribble',{player:'o3'},'3号持球突破到禁区'),
  claim('c3','pass',{from:'o3',to:'o2'},input),
  claim('c4','shot',{player:'o2'},'2号接球投三分','three')
]};
const plan={court:'half',direction:'right',events:[
  {id:'h',kind:'hold',actors:{player:'o3'}},
  {id:'d',kind:'dribble',actors:{player:'o3'},zone:'paint',after:['h']},
  {id:'p',kind:'pass',actors:{from:'o3',to:'o2'},after:['d']},
  {id:'s',kind:'shot',actors:{player:'o2'},finish:'three',after:['p']}
]};
const record=['record_intent',intent];
const check=({snapshotId})=>['check_tactic',{snapshotId,plan}];
async function drive(sequence,extra={}){
  let n=0,snapshotId;
  const observed=[];
  const result=await runTacticAgent({sessionId:'harness',requestId:'new-input',input,...extra},{
    environment:{PLAYLINES_AGENT_HARNESS:'v3',PLAYLINES_AI_API_KEY:'fixture'},
    fetcher:async(url,options)=>{
      const request=JSON.parse(options.body),last=request.input.at(-1);
      const state=JSON.parse(last.output??last.content);
      snapshotId??=state.snapshotId;
      observed.push({allowed:request.tools.map(t=>t.name),state});
      const step=sequence[n++];
      if(!step)return Response.json({output:[]});
      const [name,params]=typeof step==='function'?step({snapshotId,state}):step;
      return Response.json({output:[{type:'function_call',name,call_id:'i'+n,arguments:JSON.stringify(params)}]});
    }
  });
  return {result,observed};
}

test('v3 · planning is optional, only a measured and grounded play becomes ready',async()=>{
  const {result,observed}=await drive([record, check]);
  assert.equal(result.status,'ready',JSON.stringify(observed));
  assert.deepEqual(observed[0].allowed,['record_intent']);
  assert.equal(result.trace.harness,'v3');
  assert.equal(result.trace.checks.find(c=>c.rule==='opening.shape').actual.duels.length,5);
  assert.equal(result.trace.tools.length,2);
  assert.deepEqual(result.version.play.frames.map(f=>f.ball),['o3','o3','o2',null]);
});

test('v3 · model may use all working tools, repeat reads, inspect real motion and submit only the active revision',async()=>{
  const {result,observed}=await drive([
    record,['search_openings',{family:'挡拆'}],['search_knowledge',{term:'挡拆'}],['search_knowledge',{term:'挡拆'}],
    ({snapshotId})=>['create_action',{snapshotId,base:0,plan}],
    ['inspect_court',{subject:'draft',draftRevision:1,eventId:'s'}],
    ['simulate',{draftRevision:1}],['preview',{draftRevision:1,atMs:[0,3000,8000]}],
    ({snapshotId})=>['update_action',{snapshotId,base:0,changes:[{op:'remove',id:'s'}]}],
    ({snapshotId})=>['update_action',{snapshotId,base:1,changes:[{op:'remove',id:'p'}]}],
    ['check_tactic',{snapshotId:'stale',draftRevision:1}],
    ({snapshotId})=>['check_tactic',{snapshotId,draftRevision:1}]
  ]);
  assert.equal(result.status,'ready',JSON.stringify(result.trace.tools));
  assert.ok(observed[4].state.cached);
  assert.equal(observed[6].state.events[0].id,'s');
  assert.ok(observed[7].state.feasible);
  assert.equal(observed[8].state.samples.length,3);
  assert.equal(Object.keys(observed[8].state.samples[0].positions).length,10);
  assert.equal(observed[9].state.code,'STALE_DRAFT');
  assert.equal(observed[10].state.code,'INVALID_PLAN');
  assert.equal(observed[11].state.code,'STALE_DRAFT');
  assert.equal(result.trace.modelCalls,12);
  assert.equal(result.trace.repairs,0);
});

test('v3 · a failed candidate can be changed once and immediately rechecked, never simulated into a version',async()=>{
  const wrong=structuredClone(plan);
  wrong.events.at(-1).actors.player='o5';
  const {result,observed}=await drive([
    record,({snapshotId})=>['check_tactic',{snapshotId,plan:wrong}],['simulate',{draftRevision:1}],
    ['inspect_court',{subject:'failure'}],
    ({snapshotId})=>['update_action',{snapshotId,base:1,changes:[{op:'upsert',event:plan.events.at(-1)}]}]
  ]);
  assert.equal(result.status,'ready',JSON.stringify(result.trace.tools));
  assert.ok(!observed[2].allowed.includes('simulate'));
  assert.equal(observed[3].state.code,'TOOL_PHASE');
  assert.equal(observed[4].state.issues[0].rule,'solver.shot-owner');
  assert.equal(result.trace.tools.at(-1).trigger,'server');
  assert.equal(result.trace.repairs,1);
  wrong.events.at(-1).actors.player='o1';
  const bad=await drive([record,({snapshotId})=>['check_tactic',{snapshotId,plan:wrong}],
    ({snapshotId})=>['update_action',{snapshotId,base:1,changes:[{op:'upsert',event:{...wrong.events.at(-1),actors:{player:'o5'}}}]}],check]);
  assert.equal(bad.result.status,'failed');
  assert.equal(bad.result.code,'DRAFT_CHECK_FAILED');
  assert.equal(bad.result.trace.modelCalls,3);
  assert.equal(bad.result.session.versions.length,0);
});

test('v3 · the coach resolves ambiguity, the next turn inherits the confirmed opening and a suffix preserves its prefix',async()=>{
  const short='3号持球突破到禁区，分给外线的2号。';
  const question=await drive([['record_intent',{...intent,claims:intent.claims.slice(0,3).map(c=>({...c,source:{quote:short}})),
      unresolved:[{kind:'essential',field:'finish',detail:'2号怎么终结？',alternatives:['投三分','继续传球']}]}],
    ({state})=>['ask_coach',{issueId:state.blocker.id,question:'2号怎么终结？',choices:['投三分','继续传球']}]],{input:short});
  const q=question.result;
  assert.equal(q.status,'awaiting_coach',JSON.stringify(q.trace.tools));
  const answer='2号接球投三分';
  const {result}=await drive([['record_intent',{operation:'create',claims:[intent.claims[3]]}],check],
    {session:q.session,requestId:'answer',input:answer,questionId:q.question.id});
  assert.equal(result.status,'ready',JSON.stringify(result.trace.tools));
  assert.equal(result.version.play.frames[0].ball,'o3');
  const frame=result.version.play.frames[1];
  const selection={versionId:result.version.id,frameId:frame.id};
  const change='之后3号传给4号，4号投三分';
  const suffix={...plan,events:[{id:'p',kind:'pass',actors:{from:'o3',to:'o4'}},
    {id:'s',kind:'shot',actors:{player:'o4'},finish:'three',after:['p']}]};
  const revised=await drive([['record_intent',{operation:'replace_suffix',claims:[
    claim('a','pass',{from:'o3',to:'o4'},change),claim('b','shot',{player:'o4'},change,'three')]}],
    ['read_revision',selection],['inspect_court',{subject:'anchor'}],
    ({snapshotId})=>['check_tactic',{snapshotId,plan:suffix}]],
    {input:change,session:result.session,selection,requestId:'revision'});
  assert.equal(revised.result.status,'ready',JSON.stringify([revised.result.trace.tools,revised.result.issues]));
  assert.deepEqual(revised.result.version.play.frames.slice(0,2),result.version.play.frames.slice(0,2));
  assert.equal(revised.result.previous.id,result.version.id);
});
test('v3 · reject model-supplied results, duplicate actors, cycles, dangling references and source spoofing',()=>{
  const changes=[p=>p.passed=true,p=>p.events[0].actors.player='d1',p=>p.events[2].actors.to='o3',
    p=>p.events[0].after=['s'],p=>p.events[0].with=['s'],p=>p.events[1].after=['missing'],
    p=>p.events[1].requires=['fake'],p=>p.openingId='not-read',p=>p.events[0].positions={},p=>p.events.push(p.events[0])];
  for(const change of changes){
    const proposal=structuredClone(plan);change(proposal);
    assert.equal(normalizeEvents(proposal).ok,false,change.toString());
  }
});
