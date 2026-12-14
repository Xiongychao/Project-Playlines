import assert from 'node:assert/strict';
import { solveEvents } from '../../lib/agent-solver.mjs';
import { checkTactic } from '../../lib/tactic-agent-rules.mjs';

// Generate a real validated 8 s animation and revise it after the drive frame.
// The two versions differ in the receiver and the finishing action.
export function pickAndRoll(source) {
  const receiver = source ? 'o3' : 'o5';
  const ctx = source ? { source, anchor:source.frames[2] } : {};
  const steps = [
    ...(source ? [] : [
      ['hold',{player:'o1'}], ['screen',{by:['o5'],for:'o1',against:'d1'}], ['dribble',{player:'o1'}]
    ]),
    ['roll',{player:'o5'}], ['pass',{from:'o1',to:receiver}],
    ['shot',{player:receiver},receiver==='o3'?'three':'layup']
  ];
  const eventPlan = { court:'half', direction:'right', events:steps.map(([kind,actors,finish],i)=>({
    id:'e'+i, kind, actors, finish, zone:'auto', requires:[], with:[], after:i?['e'+(i-1)]:[]
  })) };
  const solved = solveEvents(eventPlan,ctx);
  assert.ok(solved.ok,JSON.stringify(solved.issues));
  const result = checkTactic(solved.draft,{ ...ctx,animation:true,eventPlan,eventFrames:solved.eventFrames });
  assert.ok(result.passed,JSON.stringify(result.issues));
  return JSON.parse(JSON.stringify(result.play));
}
