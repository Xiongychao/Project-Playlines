import assert from 'node:assert/strict';
import test from 'node:test';
import { loadHalfCourtCatalog } from '../lib/half-court-catalog.mjs';
import { animationFingerprint, animationPreflight, confirmAnimationIssue, makeAnimationOpening, validateAnimation } from '../lib/animation-rules.mjs';
import { compileScreenDrill } from '../lib/screen-drill.mjs';
import { createTimeline, projectCourtPoint, unprojectCourtPoint } from '../lib/timeline-core.mjs';
import { generatePlan } from '../lib/generation.mjs';
import { checkTactic } from '../lib/tactic-agent-rules.mjs';
import { plan, upstreamResult } from './model-fixture.mjs';

const catalog = await loadHalfCourtCatalog();
const lesson = id=>structuredClone(catalog.plays.find(play=>play.displayNumber===id));
const without = (play,id) => play.frames.find(frame=>frame.id===id);
const issue = (play,code)=>validateAnimation(play).issues.find(item=>item.code===code);

test('reviewed main paths pass the shared validator without writing to the frozen payload',()=>{
  for (const play of catalog.plays) {
    const before=animationFingerprint(play);
    const result=validateAnimation(play);
    assert.equal(result.passed,true,JSON.stringify([play.displayNumber,result.issues]));
    assert.equal(result.rules.length,10);
    assert.equal(animationFingerprint(play),before);
  }
});

test('HC-04 early handoff differs inside a segment with the same endpoints',()=>{
  const play=lesson('O-03');
  const old=createTimeline(structuredClone(play));
  const turn=play.responsibilities[0];
  assert.equal(turn.frameId,'O-03-9');
  without(play,turn.frameId).reviewStarts.d4=0;
  const updated=createTimeline(play);
  for (const time of [3.92,4.36]) {
    assert.deepEqual(old.at(time).frame.players,updated.at(time).frame.players);
  }
  const p = timeline=>timeline.at(4).frame.players.find(({id})=>id==='d4');
  const [a,b]=[old,updated].map(p).map(({x,y})=>projectCourtPoint([x,y]));
  assert.ok(Math.abs(Math.hypot(a[0]-b[0],a[1]-b[1])-.125)<.004);
  const problem=issue(play,'defense.early_takeover');
  assert.ok(problem && Math.abs(problem.expectedStartMs-4043.2)<1e-8 && Math.abs(problem.actualStartMs-3920)<1e-8);
  assert.equal(problem.path,'play.frames[8].reviewStarts.d4');
  assert.deepEqual(problem.actors,['d4','o2','o4','d2']);
  without(play,turn.frameId).reviewStarts.d4=.28;
  const established=without(play,turn.establishedFrameId);
  const blueTwo=established.players.find(({id})=>id==='d2');
  const redTwo=established.players.find(({id})=>id==='o2');
  blueTwo.x=redTwo.x;
  blueTwo.y=redTwo.y+3;
  assert.ok(issue(play,'defense.missing_handoff'));
});

test('HC-05 checks inbound location, early entry and outside reception',()=>{
  for (const id of ['O-04','O-07']) {
    const original=lesson(id);
    const play=structuredClone(original);
    const player=play.frames[0].players.find(({id})=>id==='o1');
    [player.x,player.y]=unprojectCourtPoint([6,8]);
    assert.ok(issue(play,'inbound.position'));
    const next=lesson(id);
    const receiver=next.frames.find(frame=>frame.ballEvent?.target==='o1');
    const incoming=receiver.players.find(({id})=>id==='o1');
    incoming.inbound={side:'right'};
    assert.ok(issue(next,'inbound.outside_catch'));
  }
});

test('HC-06 detects a premature low-post trap and a pre-release closeout',()=>{
  const trap=lesson('D-04'), low=trap.responsibilities[0];
  low.frameId=trap.frames[3].id;
  without(trap,low.frameId).reviewStarts={d4:0};
  assert.ok(issue(trap,'defense.early_trigger'));
  const closeout=lesson('D-05'), wide=closeout.responsibilities[0];
  without(closeout,wide.frameId).reviewStarts.d3=0;
  assert.ok(issue(closeout,'defense.early_trigger'));
});

test('HC-07 forms a balanced 5-on-5 opening and rotates without changing the ball owner',()=>{
  const source={frames:[{id:'open'}],court:'half',direction:'right'};
  for(const group of [['o1','o2','o3'],['o1','o2','o3','o4']]){
    const r=makeAnimationOpening(source,{strongSide:group});
    const l=makeAnimationOpening({...source,direction:'left'},{strongSide:group});
    assert.equal(r.players.length,10);
    assert.equal(r.ball,l.ball);
    for (const [index,player] of r.players.entries()) {
      const mirror=l.players[index];
      const [x,y]=projectCourtPoint([player.x,player.y]);
      const [a,b]=projectCourtPoint([mirror.x,mirror.y]);
      assert.ok(Math.abs(x+a-14)<1e-8 && Math.abs(y+b-15)<1e-8);
    }
    const play={ ...source, animationVersion:'half-court-v1',rulesVersion:'half-court-v1',opening:r.opening,
      responsibilities:r.responsibilities, frames:[{id:'open',players:r.players,ball:r.ball,actions:[]}] };
    assert.equal(validateAnimation(play).passed,true);
    const d1=play.frames[0].players.find(p=>p.id==='d1');
    [d1.x,d1.y]=unprojectCourtPoint([3.95,11.3]);
    assert.ok(issue(play,'defense.wrong_side'));
  }
});

test('HC-08 tests six different coverages, four finish pairings and an empty exchange',()=>{
  const pairings=[['switch','roll'],['over','pop'],['under','holder-shot'],['hedge','short-roll'],['drop','pop'],['trap','short-roll']];
  const tracks=new Set();
  for (const [coverage,outcome] of pairings) {
    const result=compileScreenDrill({ handler:'o1',screener:'o2',marker:'d1',partner:'d2',direction:'right',coverage,outcome });
    assert.equal(result.ok,true,JSON.stringify(result.issues));
    const timeline=createTimeline(result.play);
    for (let ms=0;ms<=8000;ms+=10) {
      const positions=timeline.at(ms/1000).frame.players.map(({x,y})=>projectCourtPoint([x,y]));
      for (const [index,first] of positions.entries()) for (const point of positions.slice(index+1)) {
        assert.ok(Math.hypot(first[0]-point[0],first[1]-point[1])>=.55,`${coverage} ${ms} ms`);
      }
    }
    tracks.add(JSON.stringify([1.8,2.4,3.6,4.2].map(t=>timeline.at(t).frame.players.filter(player=>['d1','d2'].includes(player.id)))));
    if (coverage==='switch') {
      const last=result.play.frames[4];
      const d1=last.players.find(p=>p.id==='d1');
      [d1.x,d1.y]=unprojectCourtPoint([6.5,6.7]);
      assert.ok(issue(result.play,'defense.missing_handoff'));
    }
  }
  assert.equal(tracks.size,6);
});

test('HC-10 and HC-11 use same trajectory guard for direct generation, Agent candidates and saved content',async()=>{
  const raw=plan();
  const correct=structuredClone(raw);
  for(const frame of raw.frames) frame.positions.d2={x:58.4,y:61};
  const proposal={mode:'create',...raw,frames:raw.frames.map((frame,index)=>({...frame,id:'guard-'+index,t:index}))};
  const response=checkTactic(proposal,{animation:true});
  assert.equal(response.passed,false);
  assert.ok(response.issues.some(item=>item.code==='trajectory.overlap'&&item.actors.includes('d2')));
  const requests=[];
  const generated=await generatePlan('半场，1 号传给 2 号', {
    environment:{PLAYLINES_AI_API_KEY:'fixture'},
    fetcher:async(_,{body,signal})=>{
      requests.push({body:JSON.parse(body),signal});
      return Response.json(upstreamResult(requests.length===1?raw:correct));
    }
  });
  assert.equal(requests.length,2);
  assert.equal(requests[0].signal,requests[1].signal);
  assert.equal(JSON.parse(requests[1].body.input).validation.code,'trajectory.overlap');
  generated.frames[1].ball='o2';
  assert.ok(issue(generated,'ball.unexplained_transfer'));
});

test('HC-10 reports the same carrier, receiver and time for an unexplained transfer across entry points',async()=>{
  const raw=plan();
  const valid=await generatePlan('半场底线反切',{
    environment:{PLAYLINES_AI_API_KEY:'fixture'},fetcher:()=>Response.json(upstreamResult(raw))
  });
  const altered=structuredClone(valid);
  altered.frames.at(-1).actions=[];
  delete altered.frames.at(-1).ballEvent;
  const manual=validateAnimation(altered).issues.find(item=>item.code==='ball.unexplained_transfer');
  const invalid=structuredClone(raw);
  invalid.frames.at(-1).actions=[];
  let direct;
  await assert.rejects(generatePlan('半场底线反切',{
    environment:{PLAYLINES_AI_API_KEY:'fixture'},fetcher:()=>Response.json(upstreamResult(invalid))
  }),error=>{direct=error.issue;return error.status===502;});
  const agent=checkTactic({mode:'create',...invalid,frames:invalid.frames.map((frame,index)=>({...frame,id:`wrong-${index}`,t:index}))},
    {animation:true,requirements:{requiredActions:[{kind:'pass',player:'o1',target:'o2'}]}}).issues[0];
  const signature=({rule,code,actors,timeMs,branch})=>({rule,code,actors,timeMs,branch});
  assert.deepEqual(signature(agent),signature(manual));
  assert.deepEqual(signature(direct),signature(manual));
  assert.equal(agent.frameId,'wrong-2');
  assert.deepEqual(signature(manual),{rule:'R08',code:'ball.unexplained_transfer',actors:['o1','o2'],timeMs:8000,branch:'main'});
});

test('HC-13 checks hidden branches and ties confirmations to latest content',()=>{
  const play=lesson('O-09');
  const frames=structuredClone(play.frames);
  const received=frames.find(frame=>frame.ball==='o4');
  received.actions=received.actions.filter(action=>action.kind!=='pass');
  delete received.ballEvent;
  play.scenarios=[{id:'variation',frames}];
  assert.equal(issue(play,'ball.unexplained_transfer').branch,'variation');
  delete play.scenarios;
  play.screens[0].handAdjusted=true;
  play.screens[0].center[0]+=1;
  const pending=issue(play,'screen.manual_offset');
  assert.ok(pending && pending.severity==='confirm');
  assert.equal(confirmAnimationIssue(play,pending,'教学用途保留手调符号。'),true);
  assert.equal(validateAnimation(play).passed,true);
  play.frames[0].note='后续修改';
  assert.equal(validateAnimation(play).passed,false);
});

test('preflight locks declared direction, roles, coverage and keeps implicit duration at 8 s',()=>{
  const text='半场攻左篮，红 2 给持球红 1 掩护，蓝 1 和蓝 2 换防，红 2 顺下接红 1 传球上篮。';
  const locked=animationPreflight(text);
  assert.deepEqual(locked.screen,{by:'o2',beneficiary:'o1'});
  assert.deepEqual(locked.switchPlayers,['d1','d2']);
  assert.deepEqual([locked.coverageMarker,locked.coveragePartner],['d1','d2']);
  const choices={handler:'o1',screener:'o2',marker:'d1',partner:'d2',direction:'left',coverage:'switch',outcome:'roll'};
  assert.equal(compileScreenDrill({...choices,direction:'right'},locked).ok,false);
  assert.equal(compileScreenDrill({...choices,marker:'d2',partner:'d1'},locked).issues[0].code,'drill.intent');
  assert.equal(createTimeline(compileScreenDrill(choices,locked).play).duration,8);
});
