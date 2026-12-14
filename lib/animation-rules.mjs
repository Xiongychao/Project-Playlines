import { createTimeline, projectCourtPoint, unprojectCourtPoint, actionKind, courtPathProgress, transitionEvent } from './timeline-core.mjs';

export const ANIMATION_VERSION = 'half-court-v1';
const roster = ['o1', 'o2', 'o3', 'o4', 'o5', 'd1', 'd2', 'd3', 'd4', 'd5'];
const running = new Set(['run', 'dribble', 'defend', 'over', 'under', 'roll', 'pop', 'stepback', 'baseline']);
const transfers = new Set(['pass', 'handoff', 'shot', 'pullup', 'rebound', 'block', 'interception', 'steal']);
const shotKinds = new Set(['shot', 'pullup']);
const ruleDescriptions = {
  R01: '方向、人数与开场', R02: '强弱侧空间', R03: '普通盯人篮侧', R04: '防守触发',
  R05: '真掩护与延阻', R06: '防守职责交接', R07: '进攻选择与终结',
  R08: '球权与事件', R09: '边界及连续轨迹', R10: '动作与讲解一致'
};

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const metricDistance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const pair = player => [player.x, player.y];
const lengthOf = play => play.court === 'full' ? 28 : 14;
const attackRim = play => [play.direction === 'left' ? 1.575 : lengthOf(play) - 1.575, 7.5];
const metric = (point, play) => projectCourtPoint(point,play.court);
const board = (point, play) => unprojectCourtPoint(point,play.court);
const playable = action => action.confirmed !== false && !['candidate', 'review'].includes(action.status);
const frameActions = frame => [...(frame?.actions || []), ...(frame?.motionActions || [])].filter(playable)
  .map(action=>({...action,kind:actionKind(action.kind)}));
const finitePoint = value => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
const unique = values => [...new Set(values)];
const canonical = value => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
};

export function animationFingerprint(play) {
  const { confirmations, validation, contentRevision, editorFrame, editorSelection, editorScenario, ...content } = play;
  const serialized = JSON.stringify(canonical(content));
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(serialized)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}

export function animationRuleIssue(rule, code, message, details = {}) {
  const { branch = 'main', severity = 'error', ...fields } = details;
  return { rule, code, message, severity, branch, ...fields };
}

export function confirmAnimationIssue(play, issue, reason) {
  if (issue.severity !== 'confirm' || typeof reason !== 'string' || !reason.trim()) return false;
  const { rule, code, branch, frameId, actors } = issue;
  const key = animationFingerprint(play);
  play.confirmations = [...(play.confirmations || []), {
    fingerprint:key, rule, code, branch, frameId, actors:actors || [], reason:reason.trim().slice(0,240)
  }];
  return true;
}

export function animationConstraints(play, constraints = {}) {
  const issues = [];
  const mismatch = (code, message, expected, actual, actors = []) =>
    issues.push(animationRuleIssue('R07', code, message, { expected, actual, actors }));
  for (const field of ['court', 'direction']) {
    if (constraints[field] && play[field] !== constraints[field]) {
      mismatch(`intent.${field}`, '候选场型或攻筐方向与教练要求不符。', constraints[field], play[field]);
    }
  }
  const actions = play.frames.flatMap(frameActions);
  const holder = constraints.openingBall;
  if (holder && play.frames[0]?.ball !== holder) {
    mismatch('intent.opening_ball', '开场持球者与教练要求不符。', holder, play.frames[0]?.ball, [holder]);
  }
  const entryPasses = actions.filter(action => action.kind === 'pass');
  const finishes = actions.filter(action => shotKinds.has(action.kind));
  if (constraints.receiver && !entryPasses.some(action => action.target === constraints.receiver)) {
    mismatch('intent.receiver', '缺少传给指定接球人的动作。', constraints.receiver, entryPasses.map(a => a.target), [constraints.receiver]);
  }
  if (constraints.finisher && finishes.at(-1)?.player !== constraints.finisher) {
    mismatch('intent.finisher', '最后出手者与教练要求不符。', constraints.finisher, finishes.at(-1)?.player, [constraints.finisher]);
  }
  if (constraints.screen && !(play.screens ?? []).some(screen=>
    screen.by===constraints.screen.by && screen.beneficiary===constraints.screen.beneficiary)) {
    mismatch('intent.screen','应保留指定的掩护者和受益人。',constraints.screen,play.screens,
      [constraints.screen.by,constraints.screen.beneficiary]);
  }
  if (constraints.coverage && !(play.responsibilities ?? []).some(task=>task.kind===constraints.coverage)) {
    mismatch('intent.coverage','指定的防守应对需有可检查的真实路线和职责。',constraints.coverage,
      (play.responsibilities ?? []).map(task=>task.kind));
  }
  return issues;
}

const location = (branch, frames, index, actors = [], detail = {}) => ({
  branch, frameId:frames[index]?.id, stableFrameIds:frames.slice(Math.max(0,index-1),index+1).map(frame=>frame.id),
  actors, timeMs:Math.round((frames[index]?.t || 0) * 1000), ...detail
});

function pathFor(previous, frame, player, play) {
  const start = previous.players.find(candidate => candidate.id === player.id);
  if (!start || start.placed === false || player.placed === false) return [];
  const actions=frameActions(frame).filter(action=>!action.independent);
  const action = actions.find(action => action.player === player.id && running.has(action.kind));
  const middle = (action?.points ?? []).slice(1,-1).filter(finitePoint);
  const points = [pair(start), ...middle, pair(player)];
  const legacyLength = (a,b) => Math.hypot((a[0]-b[0])*9,(a[1]-b[1])*5.6);
  const project = point=>metric(point,play);
  const distances = points.slice(1).map((point,index)=>play.measuredDiagram?legacyLength(points[index],point):
    metricDistance(project(points[index]),project(point)));
  const total = distances.reduce((sum,distance)=>sum+distance,0);
  const delay = clamp(frame.reviewStarts?.[player.id] || 0,0,1);
  const startPoint = project(points[0]);
  const track = [{ t:0, point:startPoint }];
  if (!total) return [...track,{t:1,point:startPoint}];
  const special=transitionEvent(frame);
  const flight=special?null:frame.ballAction ?? actions.find(entry=>transfers.has(entry.kind)&&entry.points?.length>1);
  const release=frame.ballEvent?.release ?? (shotKinds.has(flight?.kind)?.55:flight?.kind==='rebound'?.12:.2);
  let fractions;
  if (delay > 0) fractions=[[0,0],[delay,0],[1,1]];
  else if (special?.from===player.id || special?.target===player.id) {
    const sender=special.from===player.id;
    const time=sender?special.release:special.contact;
    const target=sender?special.points[0]:special.points.at(-1);
    fractions=[[0,0],[time,courtPathProgress(points,target,play.measuredDiagram?undefined:play.court)],[1,1]];
  } else if (flight && frame.ballEvent && !play.measuredDiagram && frame.ballEvent.target===player.id) {
    fractions=[[0,0],[frame.ballEvent.contact ?? 1,1],[1,1]];
  } else if (flight?.player===player.id && flight.kind!=='rebound') {
    const origin=flight.points[0];
    if (frame.ballEvent && !frame.ballEvent.inferred) {
      fractions=[[0,0],[release,courtPathProgress(points,origin,play.measuredDiagram?undefined:play.court)],[1,1]];
    } else {
      const before=metricDistance(pair(start),origin);
      const after=metricDistance(pair(player),origin);
      fractions=after<=before?[[0,0],[release,1],[1,1]]:[[0,0],[release,0],[1,1]];
    }
  } else fractions=[[0,0],[1,1]];
  const knots=[{ t:0,point:startPoint }];
  let covered = 0;
  distances.forEach((distance,index) => {
    covered += distance;
    if (distance > 0) knots.push({ t:covered/total,point:project(points[index+1]) });
  });
  for (let index=1;index<fractions.length;index++) {
    const [startTime,startPart]=fractions[index-1], [endTime,endPart]=fractions[index];
    if (endTime<=startTime) continue;
    for (const knot of knots.filter(knot=>knot.t>startPart&&knot.t<endPart)) {
      track.push({ t:startTime+(endTime-startTime)*(knot.t-startPart)/(endPart-startPart),point:knot.point });
    }
    track.push({t:endTime,point:trackPoint(knots,endPart)});
  }
  return track;
}

function trackPoint(track,time) {
  const end = track.findIndex(sample=>sample.t>=time);
  if (end <= 0) return track[end < 0 ? track.length-1 : 0].point;
  const a = track[end-1], b = track[end];
  const t = (time-a.t)/(b.t-a.t);
  return [a.point[0]+(b.point[0]-a.point[0])*t,a.point[1]+(b.point[1]-a.point[1])*t];
}

function closestTracks(a,b,from=0,to=1) {
  const times = unique([from, to, ...a.map(point=>point.t), ...b.map(point=>point.t)])
    .filter(time => time >= from && time <= to).sort((x,y)=>x-y);
  let closest = { distance:Infinity, phase:from };
  for (let index = 1; index < times.length; index++) {
    const first = times[index-1], last = times[index];
    const pa = trackPoint(a,first), pb = trackPoint(b,first);
    const ea = trackPoint(a,last), eb = trackPoint(b,last);
    const separation = [pa[0]-pb[0],pa[1]-pb[1]];
    const change = [ea[0]-eb[0]-separation[0],ea[1]-eb[1]-separation[1]];
    const norm = change[0] ** 2 + change[1] ** 2;
    const phase = norm ? clamp(-(change[0]*separation[0]+change[1]*separation[1])/norm,0,1) : 0;
    const distance = Math.hypot(separation[0]+phase*change[0],separation[1]+phase*change[1]);
    if (distance < closest.distance) closest = { distance, phase:first+(last-first)*phase };
  }
  return closest;
}

// Split at every change of velocity and possession, then re-read the actual playback.
// Endpoint interpolation is linear only inside those intervals.
export function animationSpans(play, timeline, index, actors) {
  const before = play.frames[index-1], frame = play.frames[index];
  const start = timeline.times[index-1], duration = timeline.times[index] - start;
  if (!before || !frame || !(duration > 0)) return [];
  const phases = new Set([0,1]);
  for (const id of actors) {
    const player = frame.players.find(item=>item.id===id);
    if (!player || !before.players.some(item=>item.id===id)) return [];
    for (const knot of pathFor(before,frame,player,play)) phases.add(knot.t);
  }
  const event = animationEvent(frame);
  if (event.kind) {
    phases.add(event.release ?? (shotKinds.has(event.kind) ? .55 : .2));
    phases.add(event.contact ?? 1);
  }
  const ticks = [...phases].filter(t=>t>=0 && t<=1).sort((a,b)=>a-b).map(t=>start+t*duration);
  const positions = ticks.map(t=>{
    const people = timeline.at(t).frame.players;
    return Object.fromEntries(actors.map(id=>[id,metric(pair(people.find(p=>p.id===id)),play)]));
  });
  return ticks.slice(1).map((to,i)=>({
    from:ticks[i],to,holder:timeline.at((ticks[i]+to)/2).frame.ball,
    point(id,u) {
      const a=positions[i][id], b=positions[i+1][id];
      return [a[0]+u*(b[0]-a[0]),a[1]+u*(b[1]-a[1])];
    }
  }));
}

// The signed area of three uniformly moving players is quadratic in time.
// Solve on the unit interval, retaining endpoints for crossings on a knot.
export function animationRoots(fn) {
  const c=fn(0), end=fn(1), a=2*(c+end-2*fn(.5)), b=end-c-a;
  const disc=b*b-4*a*c;
  const roots=Math.abs(a)<1e-10 ? Math.abs(b)<1e-10 ? [] : [-c/b]
    : disc < -1e-10 ? [] : [(-b-Math.sqrt(Math.max(0,disc)))/(2*a),(-b+Math.sqrt(Math.max(0,disc)))/(2*a)];
  return roots.filter(t=>t>=-1e-9 && t<=1+1e-9).map(t=>clamp(t,0,1));
}

// D-04 has a 1.57 m second defender. D1 measures 0.76–0.83 m, D3 2.38–2.39 m.
// The 1.60 m teaching tolerance is applied to BOTH defenders over the SAME interval.
const trapTolerance = { radius:1.6, minAngle:60, seconds:.2 };
export function measureTrap(play, timeline, {attacker, defender, partner}, start, end) {
  const actors=[attacker,defender,partner], intervals=[];
  const radius2=trapTolerance.radius**2;
  const tangent=Math.tan(trapTolerance.minAngle*Math.PI/180);
  for (let i=Math.max(1,start);i<=end;i++) {
    for (const span of animationSpans(play,timeline,i,actors)) {
      if (span.holder!==attacker) continue;
      function values(u) {
        const [x,y]=span.point(attacker,u);
        const [a,b]=span.point(defender,u), [c,d]=span.point(partner,u);
        const dx=a-x, dy=b-y, ex=c-x, ey=d-y;
        const dot=dx*ex+dy*ey, cross=dx*ey-dy*ex;
        // angle >= 60° iff |cross| >= tan(60°) * dot (also true at obtuse angles).
        return [dx*dx+dy*dy-radius2,ex*ex+ey*ey-radius2,tangent*dot-cross,tangent*dot+cross];
      }
      const cuts=unique([0,1,...[0,1,2,3].flatMap(k=>animationRoots(u=>values(u)[k]))]).sort((a,b)=>a-b);
      for (let j=1;j<cuts.length;j++) {
        const [r,s,v,w]=values((cuts[j]+cuts[j-1])/2);
        if (r>0 || s>0 || Math.min(v,w)>0) continue;
        const from=span.from+cuts[j-1]*(span.to-span.from), to=span.from+cuts[j]*(span.to-span.from);
        const last=intervals.at(-1);
        if (last && Math.abs(from-last.to)<1e-8) last.to=to;
        else if (to>from) intervals.push({from,to});
      }
    }
  }
  const interval=intervals.find(({from,to})=>to-from>=trapTolerance.seconds-1e-8);
  return {actors,intervals,interval,passed:!!interval};
}

function checkResponsibilities(play, frames, times, branch, add) {
  const find = id => frames.findIndex(frame=>frame.id===id);
  for (const task of play.responsibilities ?? []) {
    const index = find(task.frameId);
    const involved = unique([task.defender, task.attacker, task.fromAttacker, task.partner].filter(Boolean));
    if (index < 0 || !task.defender?.startsWith('d') || !involved.every(id=>roster.includes(id))) {
      add('R06','defense.reference','防守职责必须引用存在的关键帧和角色。',{ branch, actors:involved, actual:task });
      continue;
    }
    const current = frames[index];
    const start = Math.max(0,index-1);
    const startPhase = current.reviewStarts?.[task.defender] || 0;
    const actual = (times[start]+(times[index]-times[start])*startPhase)*1000;
    if (Number.isFinite(task.notBeforeMs) && actual < task.notBeforeMs - .001) {
      add('R04',task.kind==='switch'?'defense.early_takeover':'defense.early_trigger',
        task.message || '防守者在指定触发事件之前启动。',location(branch,frames,index,involved,{
          timeMs:actual, expectedStartMs:task.notBeforeMs, actualStartMs:actual, expected:task.notBeforeMs, actual,
          path:`play.frames[${index}].reviewStarts.${task.defender}`
        }));
    }
    const eventIndex=task.eventFrameId ? find(task.eventFrameId) : -1;
    if (eventIndex>0 && ['catch','release'].includes(task.trigger)) {
      const event=animationEvent(frames[eventIndex]);
      const phase=task.trigger==='release'?event.release ?? .2:event.contact ?? 1;
      const expected=(times[eventIndex-1]+(times[eventIndex]-times[eventIndex-1])*phase)*1000;
      if ((!event.kind || actual < expected-.001) && !Number.isFinite(task.notBeforeMs)) {
        add('R04','defense.early_trigger','守人要等指定的球权事件发生再启动。',location(branch,frames,index,involved,{
          timeMs:actual,expectedStartMs:expected,actualStartMs:actual
        }));
      }
    }
    if (task.afterScreen) {
      const wall = (play.screens ?? []).findLast(item=>[task.attacker,task.fromAttacker].includes(item.beneficiary) && item.from<=times[index]);
      if (!wall || actual<wall.from*1000+.001) {
        add('R04','defense.early_takeover','掩护建立后才可执行指定的换防或上提延误。',location(branch,frames,index,involved,{
          timeMs:actual,expectedStartMs:wall?wall.from*1000:null,actualStartMs:actual
        }));
      }
    }
    if (task.kind==='trap') {
      // Some authored drills mark the start of the closeout, not its completion.
      // Stop at the first release instead of borrowing a later possession.
      const turnover=frames.findIndex((frame,j)=>j>=index && frame.ball!==task.attacker);
      const established=Math.min(turnover<0 ? frames.length-1 : turnover,
        task.establishedFrameId ? find(task.establishedFrameId) : frames.length-1);
      const proof=task.partner && task.defender!==task.partner && task.partner.startsWith('d') &&
        measureTrap(play,createTimeline(play,frames),task,index,established);
      if (!proof?.passed) {
        add('R06','defense.trap_pressure','夹击须由两人同时从不同方向压迫同一持球者，持续至少 0.2 秒。',
          location(branch,frames,index,involved,{expected:trapTolerance,actual:proof || null}));
      }
    }
    if (task.kind==='drop') {
      const at=task.establishedFrameId ? find(task.establishedFrameId) : index;
      const get=id=>frames[at]?.players.find(player=>player.id===id);
      if (get(task.attacker) && get(task.defender)) {
        const a=metric(pair(get(task.attacker)),play), d=metric(pair(get(task.defender)),play);
        const rim=attackRim(play);
        const depth=metricDistance(a,rim)-metricDistance(d,rim);
        if (depth<1 || metricDistance(a,d)<=trapTolerance.radius) {
          add('R06','defense.drop_depth','沉退者应留在持球人和篮筐之间，保持防突破纵深。',
            location(branch,frames,at,involved,{expected:{depth:1},actual:{depth,distance:metricDistance(a,d)}}));
        }
      }
    }
    if (task.kind === 'normal') {
      const defender = current.players.find(player=>player.id===task.defender);
      const attacker = current.players.find(player=>player.id===task.attacker);
      if (!defender || !attacker) continue;
      const a=metric(pair(attacker),play), d=metric(pair(defender),play), h=attackRim(play);
      const dx=h[0]-a[0], dy=h[1]-a[1];
      const axis = Math.hypot(dx,dy);
      if (axis < .02) continue;
      const along = ((d[0]-a[0])*dx+(d[1]-a[1])*dy)/(axis**2);
      const lateral = Math.abs((d[0]-a[0])*dy-(d[1]-a[1])*dx)/axis;
      const distance = metricDistance(a,d);
      if (!(along > 0 && along < 1 && lateral <= .75 && distance >= .55 && distance <= 1.5)) {
        add('R03','defense.wrong_side','普通盯人应在所防球员和篮筐之间。',location(branch,frames,index,involved,{
          expected:{ along:[0,1], lateralMax:.75, distance:[.55,1.5] },actual:{along,lateral,distance}
        }));
      }
    }
    if (task.kind === 'chase' && index>0) {
      const prior=frames[index-1];
      const lookup=(frame,id)=>frame.players.find(player=>player.id===id);
      const from=lookup(prior,task.attacker), to=lookup(current,task.attacker);
      const defenderFrom=lookup(prior,task.defender), defenderTo=lookup(current,task.defender);
      if ([from,to,defenderFrom,defenderTo].every(Boolean)) {
        const [a,b,c,d]=[from,to,defenderFrom,defenderTo].map(player=>metric(pair(player),play));
        const departure=current.reviewStarts?.[task.attacker] || 0;
        const retreat=metricDistance(d,b)-metricDistance(c,a);
        const against=(d[0]-c[0])*(b[0]-a[0])+(d[1]-c[1])*(b[1]-a[1]);
        if (startPhase<departure && metricDistance(c,d)>.08 && !task.preposition) {
          add('R04','defense.chase_early','普通跟防须等进攻人启动。',location(branch,frames,index,involved,{
            timeMs:actual,expectedStartMs:(times[start]+(times[index]-times[start])*departure)*1000
          }));
        } else if (against<-.15 && retreat>.6 && !task.detour) {
          add('R04','defense.unexplained_reversal','普通跟防过渡反向且脱离对位。请补充绕屏或协防触发依据。',location(branch,frames,index,involved,{
            actual:{against,retreat}
          }));
        }
      }
    }
    if (task.kind==='front' || task.kind==='denial') {
      const player=id=>current.players.find(item=>item.id===id && item.placed!==false);
      const participants=[player(task.passer),player(task.attacker),player(task.defender)];
      if (participants.some(item=>!item) || task.passer===task.attacker) {
        add('R04','defense.denial_reference','绕前或拒接需说明传球者、接球者和防守者。',location(branch,frames,index,involved,{
          severity:'confirm',actual:task.passer
        }));
      } else {
        const [a,b,c]=participants.map(item=>metric(pair(item),play));
        const dx=b[0]-a[0],dy=b[1]-a[1];
        const length=Math.hypot(dx,dy);
        const between=length?((c[0]-a[0])*dx+(c[1]-a[1])*dy)/length**2:0;
        const off=length?Math.abs((c[0]-a[0])*dy-(c[1]-a[1])*dx)/length:Infinity;
        if (!(between>0&&between<1&&off<=(task.kind==='front'?.5:.75))) {
          add('R04','defense.denial_geometry','防守者要实际介于传球双方，并压住传球线。',location(branch,frames,index,
            [...involved,task.passer],{expected:{between:[0,1],off:task.kind==='front'?.5:.75},actual:{between,off}}));
        }
        if (task.kind==='front') {
          const help=player(task.partner);
          const rim=attackRim(play);
          const position=help && metric(pair(help),play);
          const ballSide=a[1]-rim[1];
          const wrongSide=position && Math.abs(ballSide)>.25 && (position[1]-rim[1])*Math.sign(ballSide)>.25;
          if (!position || task.partner===task.defender || wrongSide || metricDistance(position,rim)>3.4) {
            add('R06','defense.front_help','完全绕前时应安排弱侧防守者保护过顶球。',location(branch,frames,index,involved,{
              severity:'confirm',expected:'弱侧篮前协防',actual:{position:position || null,ballSide}
            }));
          }
        }
      }
    }
    if (task.kind === 'switch' && task.attacker && task.fromAttacker && task.partner) {
      const establishedIndex = task.establishedFrameId ? find(task.establishedFrameId) : index;
      const established = frames[establishedIndex];
      const locate = id => established?.players.find(player => player.id===id);
      const people = [task.defender,task.attacker,task.partner,task.fromAttacker].map(locate);
      if (people.every(Boolean)) {
        const [d,a,p,s] = people.map(player=>metric(pair(player),play));
        if (metricDistance(d,a) > metricDistance(d,s) + .35 || metricDistance(p,s) > metricDistance(p,a)
            || metricDistance(d,a) > 2.25 || metricDistance(p,s) > 2.25) {
          add('R06','defense.missing_handoff','换防后两名防守者都必须接到自己的新对位。',location(branch,frames,establishedIndex,involved,{
            expected:{[task.defender]:task.attacker,[task.partner]:task.fromAttacker},
            actual:{ first:metricDistance(d,a),partner:metricDistance(p,s) }
          }));
        }
      } else {
        add('R06','defense.missing_handoff','缺少用于确认换防交接的关键帧或角色。',location(branch,frames,index,involved));
      }
    }
  }
}

export function animationEvent(frame) {
  const candidates = frameActions(frame).filter(action=>transfers.has(action.kind));
  if (frame.ballEvent && typeof frame.ballEvent.kind === 'string') {
    return { ...frame.ballEvent, player:frame.ballEvent.from, target:frame.ballEvent.receiver ?? frame.ballEvent.target, count:candidates.length || 1 };
  }
  return { ...candidates[0], count:candidates.length };
}

function checkScreens(play,frames,times,branch,add) {
  const ids = new Set();
  for (const screen of play.screens ?? []) {
    const index = Math.max(0,times.findIndex(time=>time+1e-8 >= screen.from));
    const info = location(branch,frames,index,[screen.by,screen.beneficiary,screen.against].filter(Boolean),{
      timeMs: screen.from * 1000, path:`screens.${screen.id}`
    });
    if (!screen.id || ids.has(screen.id) || !screen.by?.startsWith('o') || !screen.against?.startsWith('d') ||
        !screen.beneficiary?.startsWith('o') || screen.by === screen.beneficiary ||
        ![screen.by,screen.against,screen.beneficiary].every(id=>roster.includes(id)) ||
        !Number.isFinite(screen.from) || !Number.isFinite(screen.to) || screen.from < 0 ||
        screen.to <= screen.from || screen.to > times.at(-1)+1e-8 ||
        !finitePoint(screen.center) || !finitePoint(screen.tangent)) {
      add('R05','screen.definition','掩护需要稳定标识、三方角色、有效时间和固定几何。',info);
      continue;
    }
    ids.add(screen.id);
    if (screen.annotationOnly || screen.visualOnly) continue;
    const length = screen.length ?? .86;
    const thickness = screen.thickness ?? .18;
    if (length < .65 || length > .9 || thickness < .14 || thickness > .2 ||
        Math.abs(Math.hypot(...screen.tangent)-1) > .02) {
      add('R05','screen.geometry','掩护应使用规定尺寸与方向的实心矩形。',info);
    }
    // Reviewed lessons preserve their fixed measured screens. Newly positioned or manually moved
    // screens need the actual relationship to their participants checked.
    if (screen.handAdjusted || !play.templateVersion) {
      const frame = frames[index];
      const by = frame?.players.find(player=>player.id===screen.by);
      const against = frame?.players.find(player=>player.id===screen.against);
      if (by && against) {
        const a = metric(pair(by),play), b = metric(pair(against),play);
        const size = metricDistance(a,b);
        const dx=b[0]-a[0],dy=b[1]-a[1];
        const cx=screen.center[0]-a[0],cy=screen.center[1]-a[1];
        const portion = size ? (cx*dx+cy*dy)/size**2 : 0;
        const deviation = size ? Math.abs(cx*dy-cy*dx)/size : Infinity;
        if (portion < .25 || portion > .75 || deviation > .15) {
          add('R05','screen.manual_offset','掩护偏离两名球员之间，请归位或保留为独立教学注记。',{
            ...info,severity:'confirm',expected:{portion:[.25,.75],deviationMax:.15},actual:{portion,deviation}
          });
        }
      }
    }
  }
  for (const route of play.screenRoutes ?? []) {
    const screen=(play.screens ?? []).find(item=>item.id===route.screenId);
    const index=frames.findIndex(frame=>frame.id===route.frameId);
    const actor=frames[index]?.players.find(player=>player.id===route.actor);
    if (!screen || !actor || index<1) continue;
    const [cx,cy]=screen.center;
    const [tx,ty]=screen.tangent;
    const track=pathFor(frames[index-1],frames[index],actor,play);
    const local = point=>[(point[0]-cx)*tx+(point[1]-cy)*ty,-(point[0]-cx)*ty+(point[1]-cy)*tx];
    let actual;
    for (let i=1;i<track.length;i++) {
      const before=local(track[i-1].point), after=local(track[i].point);
      if (before[1]*after[1]>0 || before[1]===after[1]) continue;
      const phase=-before[1]/(after[1]-before[1]);
      const along=before[0]+(after[0]-before[0])*phase;
      const toward=(attackRim(play)[0]-cx)*tx+(7.5-cy)*ty;
      actual={along,towardBasket:along*toward>0};
      break;
    }
    if (!actual || actual.towardBasket!==(route.side==='under') || Math.abs(actual.along)<.12) {
      add('R05','screen.wrong_side','守人过屏路线与选定的挤过或绕后侧别不符。',location(branch,frames,index,[route.actor,screen.by],{
        expected:{side:route.side,towardBasket:route.side==='under'},actual
      }));
    }
  }
}

function checkSequence(play, frames, branch, add) {
  const times = createTimeline(play,frames).times;
  const established = new Set();
  if (!frames.length) {
    add('R01','frame.missing','至少需要一个初始站位帧。',{branch});
    return;
  }
  if (times.some((time,index)=>!Number.isFinite(time) || (index && time <= times[index-1]))) {
    add('R01','time.order','各基本过渡必须有有限且递增的时间。',{branch,actual:times});
  }
  const idSet = new Set();
  for (const [index,frame] of frames.entries()) {
    const ids = frame.players?.filter(player=>player.placed!==false).map(player=>player.id) ?? [];
    const practice=play.rosterMode==='practice';
    const validRoster = new Set(ids).size === ids.length && ids.every(id=>roster.includes(id))
      && (practice ? ids.length >= 2 : ids.length === 10);
    const info = location(branch,frames,index);
    if (!frame.id || idSet.has(frame.id) || !validRoster) {
      add('R01','frame.roster',practice?'关键帧 ID 必须唯一，少人练习每帧需要至少两名不同球员。':
        '关键帧 ID 必须唯一，五对五需要十个不同球员。',{...info,actual:ids});
    }
    idSet.add(frame.id);
    if (!Array.isArray(frame.players) || frame.players.some(player=>!Number.isFinite(player.x)||!Number.isFinite(player.y))) {
      add('R09','trajectory.point','球员坐标必须为有限数值。',info);
      continue;
    }
    const prior = frames[index-1];
    if (frame.ball !== null && !ids.includes(frame.ball)) {
      add('R08','ball.holder','持球者必须是本帧在场球员。',{...info,actors:[frame.ball],actual:frame.ball});
    }
    const actions = frameActions(frame).filter(action=>!action.independent);
    for (const action of actions) {
      if (!ids.includes(action.player) || (action.target && !['own','other','default','target'].includes(action.target) &&
          !ids.includes(action.target)) || (action.points ?? []).some(point=>!finitePoint(point))) {
        add('R09','action.reference','动作只能引用在场球员和有限路径节点。',{...info,actors:[action.player,action.target].filter(Boolean)});
      }
    }
    for (const player of frame.players.filter(player => player.placed !== false)) {
      const [x,y] = metric(pair(player),play);
      const onCourt = x >= -.025 && x <= lengthOf(play)+.025 && y >= -.025 && y <= 15.025;
      if ((!onCourt && !player.inbound) || (player.inbound && (onCourt || x < -1.6 || x > lengthOf(play)+1.6 || y < -1.8 || y > 16.8))) {
        add('R09',player.inbound?'inbound.position':'trajectory.bounds',
          player.inbound?'发球人应在有效的界外侧。':'球员路径端点越过实际场线。',{...info,actors:[player.id],actual:[x,y]});
      }
      if (index===0 && player.inbound) established.add(player.id);
      if (established.has(player.id) && !player.inbound &&
          !frames.slice(1,index+1).some(next=>animationEvent(next).player===player.id && animationEvent(next).kind==='pass')) {
        add('R09','inbound.early_entry','发球人需要等球离手后再进场。',{...info,actors:[player.id]});
      }
      if (player.inbound && animationEvent(frame).target===player.id) {
        add('R09','inbound.outside_catch','发球人进场后才能接回传。',{...info,actors:[player.id]});
      }
    }
    if (!prior) {
      if (actions.length || frame.ballEvent) add('R01','opening.action','首帧只放初始站位和球权。',info);
      const distanceToMidline=x=>play.direction==='left'?14-x:x;
      if (play.court==='half' && play.opening?.weakSide?.length) for (const id of play.opening.weakSide) {
        const player=frame.players.find(item=>item.id===id);
        if (!player) continue;
        const [x,y]=metric(pair(player),play);
        const onWeakSide=play.direction==='left'?y>7.75:y<7.25;
        if (!onWeakSide || distanceToMidline(x)<=2) {
          add('R02','spacing.weak_side','弱侧接应人需要拉开，并离中线超过两米。',{...info,actors:[id],actual:[x,y]});
        }
      }
      if (play.court==='half' && !play.caseRef && !play.measuredDiagram) {
        const assigned=new Set([...(play.opening?.strongSide || []),...(play.opening?.weakSide || []),
          ...Object.entries(play.opening?.roles || {}).filter(([,role])=>role?.kind && role.reason?.trim()).map(([id])=>id)]);
        for (const task of play.responsibilities ?? []) if (task.frameId===frame.id) {
          for (const id of [task.defender,task.attacker,task.partner,task.passer]) assigned.add(id);
        }
        for (const player of frame.players.filter(item=>item.placed!==false && !item.inbound && !assigned.has(item.id))) {
          const [x,y]=metric(pair(player),play);
          if (distanceToMidline(x)<=2) add('R02','spacing.midline_unassigned','半场无职责球员需离中线超过两米，或记录特殊站位的职责。',{
            ...info,actors:[player.id],severity:'confirm',expected:{distanceToMidlineMin:2},actual:[x,y]
          });
        }
      }
      continue;
    }
    const event = animationEvent(frame);
    const moveIds = actions.filter(action=>running.has(action.kind)).map(action=>action.player);
    if (moveIds.length !== new Set(moveIds).size) {
      add('R09','trajectory.multiple','一名球员在过渡中只能有一条身体轨迹。',{...info,actors:moveIds});
    }
    if (event.count > 1) add('R08','ball.multiple','一个基本过渡只能有一次球权事件。',info);
    if (!event.kind && prior.ball !== frame.ball) {
      add('R08','ball.unexplained_transfer','持球者改变时必须有对应球权事件。',{
        ...info,actors:[prior.ball,frame.ball].filter(Boolean),path:`frames[${index}].ball`,expected:prior.ball,actual:frame.ball
      });
    }
    if (event.kind==='pass' || event.kind==='handoff') {
      if (event.player!==prior.ball || event.target!==frame.ball || event.player===event.target ||
          !event.player || !event.target || event.player[0]!==event.target[0]) {
        add('R08','ball.pass_order','必须由原持球者出球，球到达后才由接球者持有。',{
          ...info,actors:[event.player,event.target].filter(Boolean),expected:[prior.ball,frame.ball],actual:[event.player,event.target]
        });
      }
    }
    if (shotKinds.has(event.kind) && (event.player!==prior.ball || frame.ball!==null)) {
      add('R08','ball.shot_order','必须由已接稳的持球者出手，出手后清除持球。',{...info,actors:[event.player]});
    }
    if (event.kind==='rebound' && (prior.ball!==null || frame.ball!==event.player ||
        !frames.slice(1,index).some(next=>shotKinds.has(animationEvent(next).kind)))) {
      add('R08','ball.rebound_order','篮板必须接在球已出手之后。',{...info,actors:[event.player]});
    }
    if (frame.ballEvent && (event.release != null || event.contact != null) &&
        (!(event.release>=0 && event.release<event.contact && event.contact<=1))) {
      add('R08','ball.event_timing','球离手必须早于触球，且两者均在段内。',info);
    }
    if (!Array.isArray(prior.players) || prior.players.some(player=>!Number.isFinite(player.x)||!Number.isFinite(player.y))) continue;
    const participantPathBad=actions.filter(action=>running.has(action.kind)&&action.points?.slice(1,-1).some(point=>{
      const [x,y]=metric(point,play);
      return x<-.025 || x>lengthOf(play)+.025 || y<-.025 || y>15.025;
    }));
    for (const action of participantPathBad) {
      const participant=frame.players.find(player=>player.id===action.player);
      if (participant?.inbound || prior.players.find(player=>player.id===action.player)?.inbound) continue;
      add('R09','trajectory.path_bounds','路线中间点越出场线，请移动明确的途经点。',{...info,actors:[action.player]});
    }
    const tracks = frame.players.map(player=>[player.id,pathFor(prior,frame,player,play)]).filter(([,track])=>track.length);
    for (let i=0;i<tracks.length;i++) for (let j=i+1;j<tracks.length;j++) {
      const [first,a]=tracks[i], [second,b]=tracks[j];
      const nearest = closestTracks(a,b);
      if (nearest.distance >= .18) continue;
      const screen = (play.screens ?? []).find(item => [first,second].includes(item.by) && [first,second].includes(item.against) &&
        times[index-1] + (times[index]-times[index-1])*nearest.phase >= item.from &&
        times[index-1] + (times[index]-times[index-1])*nearest.phase <= item.to);
      add(screen?'R05':'R09',screen?'screen.defender_crosses':'trajectory.overlap',
        screen?'防守路线在掩护有效期间穿过掩护人。':'两名球员的连续路线在过渡中重合。',{
          ...info,actors:[first,second],expected:{distanceMin:.18},actual:nearest,
          timeMs:Math.round((times[index-1]+(times[index]-times[index-1])*nearest.phase)*1000)
        });
    }
  }
  checkScreens(play,frames,times,branch,add);
  checkResponsibilities(play,frames,times,branch,add);
}

export function validateAnimation(play, options = {}) {
  const issues = [];
  const attempted = new Set();
  const add = (rule,code,message,details) => issues.push(animationRuleIssue(rule,code,message,details));
  if (!play || play.animationVersion == null) {
    return { passed:true, issues, rules:Object.entries(ruleDescriptions).map(([rule,description])=>({ rule,description,status:'not_applicable',reason:'历史动画按原版读取。' })) };
  }
  if (play.animationVersion !== ANIMATION_VERSION || play.rulesVersion !== ANIMATION_VERSION) {
    add('R01','version.unsupported','当前版本无法编辑或覆盖这份战术。',{actual:[play.animationVersion,play.rulesVersion]});
  } else {
    ['R01','R08','R09'].forEach(rule=>attempted.add(rule));
    if (play.court==='half' || play.opening?.roles) attempted.add('R02');
    if (play.screens?.length) attempted.add('R05');
    if (play.responsibilities?.length) ['R03','R04','R06'].forEach(rule=>attempted.add(rule));
    if (play.constraints || options.constraints) attempted.add('R07');
    if (['half','full'].includes(play.court) && ['left','right'].includes(play.direction) && Array.isArray(play.frames)) {
      checkSequence(play,play.frames,'main',add);
      const branches = new Map();
      for (const branch of [...(play.branches ?? []), ...(play.scenarios ?? [])]) branches.set(branch.id,branch);
      for (const branch of branches.values()) {
        if (!branch.id || !Array.isArray(branch.frames)) add('R01','branch.shape','分支需要独立标识和完整的帧。',{branch:branch.id});
        else if (branch.id!=='main' || JSON.stringify(branch.frames)!==JSON.stringify(play.frames)
          || (branch.screens && JSON.stringify(branch.screens)!==JSON.stringify(play.screens))
          || (branch.responsibilities && JSON.stringify(branch.responsibilities)!==JSON.stringify(play.responsibilities))) {
          checkSequence({...play,...branch},branch.frames,branch.id,add);
        }
      }
      if (play.constraints || options.constraints) issues.push(...animationConstraints(play,options.constraints || play.constraints));
    } else add('R01','court.shape','战术需要明确场型、攻筐方向和关键帧。',{actual:[play.court,play.direction]});
  }
  const stage = options.stage ?? 'save';
  const fingerprint = stage === 'editor' && !play.confirmations?.length ? null : animationFingerprint(play);
  const results = issues.map(issue => {
    const confirmation = (play.confirmations ?? []).find(item=>item.fingerprint===fingerprint &&
      item.rule===issue.rule && item.code===issue.code && item.branch===issue.branch && item.frameId===issue.frameId &&
      JSON.stringify(item.actors)===JSON.stringify(issue.actors || []) &&
      typeof item.reason==='string' && item.reason.trim());
    return issue.severity === 'confirm' && confirmation ? {...issue,confirmed:true} : issue;
  });
  const status = issue => issue.severity === 'error' ? 'fail' :
    issue.severity === 'confirm' && !issue.confirmed ? 'needs_confirmation' : 'pass';
  return {
    passed:results.every(issue=>status(issue)==='pass'), fingerprint, issues:results,
    rules:Object.entries(ruleDescriptions).map(([rule,description])=>{
      const related=results.filter(issue=>issue.rule===rule);
      if (related.some(issue=>status(issue)==='fail')) return { rule,description,status:'fail' };
      if (related.some(issue=>status(issue)==='needs_confirmation')) return { rule,description,status:'needs_confirmation' };
      if (!attempted.has(rule)) return { rule,description,status:'not_applicable',reason:'本次未声明此类动作职责或约束。' };
      return { rule,description,status:'pass' };
    })
  };
}

export function rotateAnimationPoint(point, court = 'half') {
  const play = { court };
  const [x,y] = metric(point,play);
  return board([lengthOf(play)-x,15-y],play);
}

export function makeAnimationOpening(play,{strongSide=['o1','o2','o3'],holder=strongSide[0],fourth='corner'} = {}) {
  if (![3,4].includes(strongSide.length) || unique(strongSide).length!==strongSide.length ||
      strongSide.some(id=>!/^o[1-5]$/.test(id)) || !strongSide.includes(holder)) return null;
  const weakSide=roster.filter(id=>id[0]==='o' && !strongSide.includes(id));
  const side=lengthOf(play)-14;
  const strongPositions=[[4.9,11.3],[7.6,10.2],[12.3,13.6],[6.6,8.3]];
  const weakPositions=weakSide.length===2?[[7.2,2.8],[12.2,1.2]]:fourth==='wing'?[[7.2,2.8]]:[[12.2,1.2]];
  const pairs = [...strongSide.map((id,index)=>[id,strongPositions[index]]),...weakSide.map((id,index)=>[id,weakPositions[index]])];
  const toward=[12.425,7.5];
  const player=(id,[x,y])=>{
    const point=board([x+side,y],play);
    const [a,b]=play.direction==='left'?rotateAnimationPoint(point,play.court):point;
    return { id,x:a,y:b,placed:true };
  };
  const offense=pairs.map(([id,point])=>player(id,point));
  const defense=pairs.map(([id,[x,y]])=>{
    const dx=toward[0]-x,dy=toward[1]-y;
    const length=Math.hypot(dx,dy);
    return player('d'+id[1],[x+.95*dx/length,y+.95*dy/length]);
  });
  return { players:[...offense,...defense],ball:holder,
    opening:{ strongSide,weakSide,formation:'attack-right',...(weakSide.length===1&&{
      supportPosition:fourth,roles:{[strongSide[3]]:{kind:'receive',reason:'从中路接应右侧进攻'}}
    }) },
    responsibilities:play.frames?.[0]?.id?pairs.map(([id])=>({
      kind:'normal',frameId:play.frames[0].id,defender:'d'+id[1],attacker:id
    })):[] };
}

export function animationPreflight(text) {
  const normalized = String(text || '').replace(/【|】/g,'');
  const record = {};
  if (/全场/.test(normalized) && !/半场/.test(normalized)) record.court='full';
  if (/半场/.test(normalized) && !/全场/.test(normalized)) record.court='half';
  if (/(?:面向|朝向|攻|打向|进攻)\s*左(?:侧)?(?:篮|筐)/.test(normalized)) record.direction='left';
  if (/(?:面向|朝向|攻|打向|进攻)\s*右(?:侧)?(?:篮|筐)/.test(normalized)) record.direction='right';
  const opening=normalized.match(/(?:开场|开球|开局|起手|起始)[^，。；]{0,12}?(?:由|让)?\s*(?:红|进攻|攻)?\s*([1-5])\s*(?:号位?|号)?\s*持球/)
    || normalized.match(/(?:要求|先|由)\s*(?:红|进攻|攻)?\s*([1-5])\s*(?:号位?|号)?\s*持球/);
  if (opening) record.openingBall='o'+opening[1];
  const finish=normalized.match(/(?:最终由|由|让|给|红|攻|进攻)\s*([1-5])\s*(?:号位?|号)?\s*接(?:球|应)(?:后)?\s*(?:投|上篮|终结|出手|扣篮)/);
  if (finish) record.receiver=record.finisher='o'+finish[1];
  const actors=normalized.match(/(?:红|攻|进攻)?\s*([1-5])\s*号?\s*给\s*(?:持球)?\s*(?:红|攻|进攻)?\s*([1-5])\s*(?:号位?|号)?\s*(?:做|设|补)?\s*(?:持球)?掩护/);
  if (actors) record.screen={by:'o'+actors[1],beneficiary:'o'+actors[2]};
  if (/换防/.test(normalized) && !/(?:不|别|不要)\s*换防/.test(normalized)) record.coverage='switch';
  else if (/大延误|上提延误/.test(normalized)) record.coverage='hedge';
  else if (/挤过/.test(normalized)) record.coverage='over';
  else if (/绕后/.test(normalized)) record.coverage='under';
  else if (/沉退/.test(normalized)) record.coverage='drop';
  else if (/夹击/.test(normalized)) record.coverage='trap';
  if (/短顺下/.test(normalized)) record.screenOutcome='short-roll';
  else if (/外弹/.test(normalized)) record.screenOutcome='pop';
  else if (/顺下/.test(normalized)) record.screenOutcome='roll';
  const explicitSwitch=normalized.match(/(?:蓝|守|防守)\s*([1-5])\s*号?\s*(?:和|与|、|及)\s*(?:蓝|守|防守)?\s*([1-5])\s*号?\s*换防/);
  if (explicitSwitch) {
    record.switchPlayers=explicitSwitch.slice(1).map(id=>'d'+id);
    const declared=normalized.match(/(?:蓝|守|防守)\s*([1-5])\s*号?\s*(?:原本|开场|原|先)?\s*(?:对位|盯防|守)\s*(?:持球人|(?:红|攻|进攻)\s*([1-5])\s*号?)/);
    const defaultMarker=record.screen&&'d'+record.screen.beneficiary[1];
    const marker=declared && (!declared[2] || record.screen?.beneficiary==='o'+declared[2])
      ? 'd'+declared[1] : defaultMarker;
    if (record.switchPlayers.includes(marker)) {
      record.coverageMarker=marker;
      record.coveragePartner=record.switchPlayers.find(id=>id!==marker);
    }
  }
  const hedge=normalized.match(/(?:蓝|守|防守)\s*([1-5])\s*号?\s*(?:大延误|上提延误)/);
  if (hedge) record.coveragePartner='d'+hedge[1];
  if (/右侧执行|右侧发起/.test(normalized)) {
    const strong=normalized.match(/([1-5](?:\s*[、,，]\s*[1-5]){2,3})\s*(?:号)?\s*在右侧/);
    if (strong) record.strongSide=strong[1].match(/[1-5]/g).map(id=>'o'+id);
  }
  const singleDuration=normalized.match(/(?:时长|全长|用时|总计)\s*(?:为|设为|是|约)?\s*(\d{1,2}(?:\.\d+)?)\s*秒/);
  if (singleDuration && Number(singleDuration[1])>0) record.duration=Number(singleDuration[1]);
  return record;
}

function decorateAIFrame(frame,previous) {
  const indexed=frame.actions.map((action,index)=>({
    ...action,id:action.id ?? `${frame.id}-a${index+1}`,fromFrameId:previous?.id ?? frame.id,toFrameId:frame.id,
    pathMode:action.points?.length>2?'explicit':'bound'
  }));
  const event = indexed.find(action=>transfers.has(action.kind));
  return {
    ...frame,actions:indexed,
    ...(event && !frame.ballEvent ? {ballEvent:{
      id:`${frame.id}-ball`,kind:event.kind,from:event.player,...(event.target?{target:event.target}:{}),
      release:shotKinds.has(event.kind)?.55:event.kind==='rebound'?.12:.2,contact:1,inferred:true
    }}:{})
  };
}

export function animationCoverageTasks(input,frames,constraints) {
  if (input==null) return [];
  if (!Array.isArray(input) || input.length>12) throw new Error('防守职责需是最多 12 项的列表。');
  return input.map(item=>{
    const {kind, index, established, defender, attacker, partner, previousAttacker} = item || {};
    if (!['normal','switch','hedge','closeout','trap','over','under','drop'].includes(kind) ||
      !Number.isInteger(index) || index<0 || index>=frames.length || !/^d[1-5]$/.test(defender||'') ||
      !/^o[1-5]$/.test(attacker||'') || (partner!=null && (!/^d[1-5]$/.test(partner) || partner===defender)) ||
      (previousAttacker!=null && (!/^o[1-5]$/.test(previousAttacker)||previousAttacker===attacker)) ||
      (established!=null && (!Number.isInteger(established)||established<index||established>=frames.length))) {
      throw new Error('防守职责的角色、动作和阶段索引必须有效。');
    }
    if (kind==='switch' && (index===0 || !partner || !previousAttacker || established==null)) {
      throw new Error('换防必须同时标注接管和换出者、原新对位及交接完成帧。');
    }
    if (kind==='switch' && constraints.switchPlayers && !constraints.switchPlayers.every(id=>[defender,partner].includes(id))) {
      throw new Error('换防人员与教练指定的两人不符。');
    }
    return {kind,frameId:frames[index].id,defender,attacker,
      ...(established!=null?{establishedFrameId:frames[established].id}:{}),
      ...(previousAttacker?{fromAttacker:previousAttacker}:{}),...(partner?{partner}:{}),
      ...(kind==='switch'||kind==='hedge'?{afterScreen:true}:{}) };
  });
}

export function compileAnimationDraft(draft,{source,locked=0,constraints = {},responsibilities = []} = {}) {
  if (source && !source.animationVersion) return draft;
  const play = {
    ...draft,animationVersion:ANIMATION_VERSION,rulesVersion:ANIMATION_VERSION,
    rosterMode:'five-on-five',constraints:{ ...(source?.constraints ?? {}), ...constraints }
  };
  if (!source && constraints.strongSide) {
    play.opening={strongSide:constraints.strongSide,weakSide:roster.filter(id=>id[0]==='o'&&!constraints.strongSide.includes(id))};
  }
  if (!source && constraints.duration) {
    const duration = constraints.duration/(play.frames.length-1);
    play.timeMode='duration';
    play.frames=play.frames.map((frame,index)=>({...frame,t:index*duration,duration:index?duration:0}));
  }
  const priorTimeline = source ? createTimeline(source) : null;
  let initial = createTimeline(play);
  const anchor = locked ? priorTimeline.times[locked-1] : 0;
  if (locked && anchor>=priorTimeline.duration) throw new Error('没有可用的后缀时间，请选更早的关键帧。');
  const weights = play.frames.slice(locked).map(frame=>frame.weight || 1);
  const weightTotal = weights.reduce((sum,weight)=>sum+weight,0);
  const remaining = priorTimeline ? priorTimeline.duration-anchor : initial.duration;
  const lockedIds = new Set(play.frames.slice(0,locked).map(frame=>frame.id));
  const counted = play.frames.slice(1,locked).reduce((sum,frame)=>sum+(frame.weight || 1),0);
  const sourceWeight = source?.frames.slice(1).reduce((sum,frame)=>sum+(frame.weight || 1),0);
  let assignedWeight = counted;
  play.frames = play.frames.map((frame,index)=>{
    if (index<locked) return frame;
    const decorated = decorateAIFrame(frame,play.frames[index-1]);
    if (locked) {
      const portion = weights[index-locked]/weightTotal;
      // Keep the total weight stable even if the new suffix divides it unevenly.
      const weight = index===play.frames.length-1 ? sourceWeight-assignedWeight : (sourceWeight-counted)*portion;
      assignedWeight += weight;
      return {...decorated,decisionT:frame.decisionT ?? frame.t,duration:remaining*portion,weight};
    }
    return {...decorated,decisionT:frame.decisionT ?? frame.t,t:initial.times[index]};
  });
  initial = createTimeline(play);
  // The editor also persists createTimeline().times. Summing fractional seconds
  // separately here made a revision change on its first save (e.g. 8 vs 7.999999999999999).
  if (locked) for (let i=locked;i<play.frames.length;i++) play.frames[i].t=initial.times[i];
  const placements = play.frames.flatMap((frame,index)=>
    index<locked?[]:frame.actions.filter(action=>action.kind==='screen' && action.defender).map(action=>({frame,index,action})));
  const screens = (source?.screens ?? []).filter(item=>item.from<=anchor);
  for (const segment of play.templateRefs ?? []) {
    const from=initial.times[play.frames.findIndex(frame=>frame.id===segment.after)];
    const to=initial.times[play.frames.findIndex(frame=>frame.id===segment.before)];
    if (!Number.isFinite(from)||!(to>from)||from<anchor) continue;
    for (const screen of segment.screens ?? []) screens.push({...screen,from:from+(to-from)*screen.from,to:from+(to-from)*screen.to});
  }
  for (const {frame,index,action} of placements) {
    const get = id=>frame.players.find(player=>player.id===id);
    const here=get(action.player), defender=get(action.defender);
    if (!here || !defender) continue;
    const start = initial.times[index];
    const following = play.frames[index+1]?.players.find(player=>player.id===action.player);
    const next=initial.times[index+1];
    const stationary = following && metricDistance(metric(pair(here),play),metric(pair(following),play))<=.02;
    const hold = stationary ? .45 : (play.frames[index+1]?.reviewStarts?.[action.player] || 0);
    const [x,y]=metric(pair(here),play), [u,v]=metric(pair(defender),play);
    const positive=Math.hypot(u-x,v-y) || 1;
    screens.push({id:`${action.id}-wall`,actionId:action.id,by:action.player,beneficiary:action.target,
      against:action.defender,from:start,to:next>start ? start+Math.min(.45,(next-start)*hold) : start,
      center:[(x+u)/2,(y+v)/2],tangent:[(v-y)/positive,(x-u)/positive],length:.86,thickness:.18});
  }
  play.screens=screens;
  // Persist the screen/route binding so a changed path is checked on edit and save too.
  const routes=(source?.screenRoutes ?? []).filter(route=>lockedIds.has(route.frameId));
  for (const task of responsibilities.filter(item=>['over','under'].includes(item.kind))) {
    const i=play.frames.findIndex(frame=>frame.id===task.frameId);
    const wall=screens.findLast(s=>s.against===task.defender && s.beneficiary===task.attacker &&
      s.from<=initial.times[i-1] && s.to>initial.times[i-1]);
    if (!wall) throw new Error('挤过或绕后需指向同一防守者当前遇到的有效掩护。');
    routes.push({screenId:wall.id,frameId:task.frameId,actor:task.defender,side:task.kind});
  }
  if (routes.length || source?.screenRoutes) play.screenRoutes=routes;
  play.responsibilities=[...(source?.responsibilities ?? []).filter(item=>lockedIds.has(item.frameId)),...responsibilities];
  return play;
}
