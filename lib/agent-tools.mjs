import { normalizeEvents, patchEvents, invalidPlan } from './agent-events.mjs';
import { searchKnowledge } from './agent-knowledge.mjs';
import { solveEvents } from './agent-solver.mjs';
import { checkOpening } from './agent-opening.mjs';
import { checkTactic, tacticAttackPositions } from './tactic-agent-rules.mjs';
import { createTimeline } from './timeline-core.mjs';

export function availableTools(state) {
  if(state.stop || state.question || state.candidate)return [];
  if(state.phase==='intent')return state.unknownTerm?['record_intent','search_knowledge']:['record_intent'];
  if(state.phase==='clarify')return ['ask_coach'];
  if(state.phase==='source')return ['read_revision'];
  const choices=['check_tactic','search_knowledge'];
  if(!state.revision && !state.checks)choices.push('search_openings');
  if(state.revision || state.work)choices.push('inspect_court');
  if(!state.work)choices.push('create_action');
  else {
    choices.push('update_action');
    if(!state.checks)choices.push('simulate');
    if(state.simulation?.play)choices.push('preview');
  }
  return choices;
}

const fields=(object,allowed)=>Object.keys(object).every(k=>allowed.includes(k));
const stale=()=>invalidPlan('工作稿或快照已过期，请使用最近回执中的编号。','STALE_DRAFT');
const bad=()=>invalidPlan('参数不在本轮授权范围内。','INVALID_TOOL_FIELDS');
function simulate(state,context){
  if(state.simulation)return state.simulation;
  const plan=state.work.plan;
  const {requirements,animationIntent}=state.plan;
  const {source,anchor}=state.revision??{};
  const options={source,anchor,requirements,animationIntent,opening:state.openings.get(plan.openingId),
    templates:context.catalog?.templates,signal:context.signal,deadline:context.deadline};
  for(const c of requirements.claims??[]){
    if(c.force!=='must' || c.value.relation!=='gap_then_close')continue;
    const [a,b,receiver]=c.value.participants;
    const pair=e=>e.actors.by?.includes(a) && e.actors.by.includes(b);
    const cross=plan.events.findIndex(e=>e.kind==='cross_between' && e.actors.player===receiver && pair(e));
    const close=plan.events.findIndex(e=>e.kind==='screen' && e.actors.for===receiver && pair(e));
    if(cross<0 || close<=cross)return {passed:false,issues:[{rule:'relation.gap_then_close',frameId:null,
      expected:'用 cross_between 表示无球人从两人之间穿出，再由这两人一起 screen。普通 cut 或 dribble 不能证明穿越。',
      actual:{receiver,pair:[a,b],cross,close}}]};
  }
  const solved=solveEvents(plan,options);
  if(!solved.ok)return {passed:false,issues:solved.issues};
  const openingOptions={plan,assignments:solved.assignments,requirements,source};
  const preflight=checkOpening(solved.draft.frames[0],{...openingOptions,metric:true});
  if(preflight.issues.length)return {passed:false,issues:preflight.issues};
  const result=checkTactic(solved.draft,{...options,animation:true,eventPlan:plan,eventFrames:solved.eventFrames});
  if(!result.passed)return result;
  const measured=checkOpening(result.play.frames[0],openingOptions);
  if(measured.issues.length)return {passed:false,issues:measured.issues};
  result.checks.push(...measured.checks);
  return result;
}

function verify(state,context){
  const checked=state.simulation=simulate(state,context);
  state.checks++;
  const draftRevision=state.work.revision;
  if(checked.passed){
    state.candidate=checked;
    return {ok:true,passed:true,draftRevision,candidateId:context.versionKey};
  }
  state.issues=checked.issues;
  const message='这版动作还没有满足要求，已保留原指令和之前的回放。';
  const result={ok:false,passed:false,code:'DRAFT_CHECK_FAILED',message,issues:checked.issues,
    repairsRemaining:2-state.checks,draftRevision,snapshotId:context.snapshotId};
  if(state.checks===2)state.stop=result;
  return result;
}

function edit(name,args,state,context) {
  if(args.snapshotId!==context.snapshotId)return stale();
  if(name==='check_tactic' && Object.hasOwn(args,'draftRevision')){
    if(!fields(args,['snapshotId','draftRevision']) || !state.work || args.draftRevision!==state.work.revision)return stale();
    if(state.checks)return invalidPlan('原稿已检查，请直接提交修订计划或原子修改。','UNCHANGED_DRAFT');
    return verify(state,context);
  }
  const update=name==='update_action', direct=name==='check_tactic';
  if(!fields(args,direct?['snapshotId','plan']:['snapshotId','base',update?'changes':'plan']))return bad();
  const base=state.work?.revision??0;
  if(!direct && (args.base!==base || update!==!!base))return stale();
  const changed=update?patchEvents(state.work.plan,args.changes):{ok:true,plan:args.plan};
  if(!changed.ok)return changed;
  const normalized=normalizeEvents(changed.plan,{requirements:state.plan.requirements,revision:state.revision,openings:state.openings});
  if(!normalized.ok)return normalized;
  const same=state.work && JSON.stringify(normalized.plan)===JSON.stringify(state.work.plan);
  if(same && (state.checks || !direct))return invalidPlan('当前动作没有变化。请按上次差异修订。','UNCHANGED_DRAFT');
  if(!same){
    state.work={revision:base+1,plan:normalized.plan};
    state.simulation=null;
  }
  if(direct)return verify(state,context);
  if(state.checks){
    const began=performance.now();
    state.autoCheck={result:verify(state,context),durationMs:Math.round(performance.now()-began)};
  }
  return {ok:true,draftRevision:state.work.revision,snapshotId:context.snapshotId,...(state.autoCheck?{check:state.autoCheck.result}:{})};
}
export function actionTool(name,args,state,context){
  if(['create_action','update_action','check_tactic'].includes(name))return edit(name,args,state,context);
  if(name==='search_knowledge')return fields(args,['term','context'])?searchKnowledge(args):bad();
  const draftRevision=state.work?.revision;
  if(name==='inspect_court'){
    if(!fields(args,['subject','draftRevision','eventId']))return bad();
    if(args.draftRevision!==undefined && args.draftRevision!==draftRevision)return stale();
    const anchor=state.revision?.anchor;
    if(args.subject==='anchor' && anchor)return {ok:true,anchor:anchor.id,ball:anchor.ball,
      positions:tacticAttackPositions(anchor,state.revision.source.court,state.revision.source.direction)};
    if(args.subject==='failure' && state.issues)return {ok:true,issues:state.issues,draftRevision};
    if(args.subject==='draft' && state.work){
      const events=state.work.plan.events.filter(e=>!args.eventId || e.id===args.eventId);
      return events.length?{ok:true,draftRevision,events}:bad();
    }
    return bad();
  }
  if(!state.work || args.draftRevision!==draftRevision)return stale();
  if(name==='simulate' && fields(args,['draftRevision'])){
    const result=state.simulation=simulate(state,context);
    return {ok:true,feasible:result.passed,issues:result.issues,draftRevision,
      opening:result.checks?.find(c=>c.rule==='opening.shape')?.actual,
      timesMs:result.play?createTimeline(result.play).times.map(t=>Math.round(t*1000)):undefined};
  }
  if(name==='preview' && fields(args,['draftRevision','atMs']) && state.simulation?.play){
    const play=state.simulation.play, timeline=createTimeline(play);
    if(!Array.isArray(args.atMs)|| !args.atMs.length || args.atMs.length>12 || new Set(args.atMs).size!==args.atMs.length ||
      args.atMs.some(t=>!Number.isInteger(t)||t<0||t>timeline.duration*1000))return bad();
    return {ok:true,draftRevision,samples:args.atMs.map(atMs=>{
      const {frame}=timeline.at(atMs/1000);
      return {atMs,ball:frame.ball,positions:tacticAttackPositions(frame,play.court,play.direction)};
    })};
  }
  return bad();
}
