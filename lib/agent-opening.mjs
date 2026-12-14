import { tacticAttackPositions, tacticZoneMatches } from './tactic-agent-rules.mjs';

// A spacing preference for new, ordinary half-court possessions. Existing diagrams
// (including inbound plays) and the locked part of a revision are never repositioned.
const rim = { x:12.425, y:7.5 };
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const round = n => Math.round(n*1000)/1000;
const offense = ['o1','o2','o3','o4','o5'];
const outside = p => 14-p.x <= 1.575+Math.sqrt(6.725**2-6.575**2)
  ? Math.min(p.y,15-p.y)<.9 : distance(p,rim)>6.75;

// Motion targets do not describe where a possession starts, even when quoted
// together with the holder. A direct instruction such as 在低位持球 still applies.
export function isOpeningZone(claim) {
  if(claim.force!=='must' || !claim.value?.zone || claim.value.zone==='auto')return false;
  if(claim.actionKind && claim.actionKind!=='hold')return false;
  const quote=claim.source?.quote??'';
  const setting=quote.split(/(?:突破|突入|运到|切入|空切|顺下|外弹|接球|跑到|移动|传给|分给|改传|运球到)/u)[0];
  const area={paint:/低位|禁区|油漆区|三秒区/u,rim:/篮下|篮筐下/u,elbow:/肘区|肘部|高位/u,
    corner:/底角/u,wing:/侧翼|翼侧|两翼/u,perimeter:/外线|三分线外|外围/u,top:/弧顶/u,sideline:/边线/u};
  const word=area[claim.value.zone.replace(/^(?:left|right)_/,'')];
  return !!word && word.test(setting) && /开场|起手|起步|发起|持球|拿球|站|落位|埋伏|开始|起始/u.test(setting);
}

export function checkOpening(frame, {plan, assignments, requirements={}, source, metric=false}={}) {
  const issues=[], checks=[];
  if (source || plan.court!=='half') return {issues,checks};
  const id=frame.id;
  const fail=(rule,expected,actual)=>issues.push({rule,frameId:id,expected,actual});
  const positions=metric?frame.positions:tacticAttackPositions(frame,plan.court,plan.direction);
  const holder=frame.ball, support=[], duels=[];
  if (!positions || !offense.includes(holder) || !offense.every(o=>positions[o] && positions['d'+o[1]])) {
    fail('opening.roster','十名球员与开场持球人齐全。',holder);
    return {issues,checks};
  }
  const claims=requirements.claims??[];
  const starts=claims.filter(isOpeningZone);
  const specified=player=>starts.some(c=>c.value.player===player);
  for (const c of starts) {
    const {player,zone}=c.value;
    const at=positions[player];
    if (!at || !tacticZoneMatches(zone,[at.x,at.y],14,'right'))
      fail('opening.specified','开场保留教练指定的球员位置。',{player,zone,at});
  }
  const rimDistance=round(distance(positions[holder],rim));
  if (!specified(holder) && (!outside(positions[holder]) || rimDistance>9.8))
    fail('opening.handler','普通半场从弧顶或侧翼三分线外发起。',{player:holder,rimDistance});
  const active=new Set([holder]);
  for (const {kind,actors} of plan.events) {
    if (['screen','cross_between','space'].includes(kind))
      for(const o of [...actors.by,actors.for,actors.player]) if (o) active.add(o);
    if (['cut','roll','pop','dribble'].includes(kind)) active.add(actors.player);
  }
  for (const player of offense) {
    const p=positions[player];
    if(active.has(player) || specified(player)) continue;
    const nearest=Math.min(...offense.filter(k=>k!==player).map(o=>distance(p,positions[o])));
    const radial=distance(p,rim);
    const entry={player,rimDistance:round(radial),nearest:round(nearest)};
    support.push(entry);
    if (nearest>5.5 || radial>8.5 || !outside(p))
      fail('opening.support','弱侧队友在外线接应，距篮心不超过 8.5 米，距最近队友不超过 5.5 米。',entry);
  }
  const paired=new Set();
  for (const o of offense) {
    const defender='d'+o[1], attacker=assignments?.[defender]??o;
    if (!offense.includes(attacker) || paired.has(attacker)) {
      fail('opening.assignment','开场每名进攻人都有明确的防守责任人。',{attacker,defender});
      continue;
    }
    paired.add(attacker);
    const a=positions[attacker], d=positions[defender], r=distance(a,rim), gap=distance(a,d);
    const x=rim.x-a.x,y=rim.y-a.y,dx=d.x-a.x,dy=d.y-a.y;
    const along=r?(x*dx+y*dy)/(r*r):0, lateral=r?Math.abs(x*dy-y*dx)/r:gap;
    const entry={defender,attacker,distance:round(gap),along:round(along),lateral:round(lateral)};
    duels.push(entry);
    if (!(along>0 && along<1 && lateral<=.7501 && gap>=.5499 && gap<=1.5001))
      fail('opening.defender','盯防人站在对手与篮筐之间，相距 0.55–1.50 米，横向偏离不超过 0.75 米。',entry);
  }
  if(!issues.length) checks.push({rule:'opening.shape',frameId:id,expected:'开场发起、接应及五组篮侧对位',actual:{holder,rimDistance,support,duels}});
  return {issues,checks};
}
