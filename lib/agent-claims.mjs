import { searchKnowledge } from './agent-knowledge.mjs';

const claimId = /^[a-zA-Z0-9_-]{1,96}$/;
const claimPlayer = /^[od][1-5]$/;
const correction = /不对|改成|改为|改由|改让|说错|换成|换为|而是|更正|改口/u;
const delegation = /你.{0,4}(?:定|决定|选|安排|来|发挥|看着办)|随便|都行|自行|自由发挥|任意|交给你/u;
const negative = /(?<!分)别|不要|不能|不可|不许|禁止|不让|不打|不做|不投|不传|不准|不用|去掉|取消/u;
const termGap = /电梯门|电梯(?:双)?掩护|elevator\s*(?:doors?|screen)/iu;
const gapWords = /穿门|留.{0,2}门|开门|(?:两人|中间|之间|空隙|缝里).{0,12}(?:穿|钻|挤)|(?:穿|钻|挤).{0,8}(?:中间|之间|空隙|缝里)/u;
const closeWords = /关门|合门|合拢|合上|收拢|并拢|关上|夹紧/u;
const finishWords = /三分|3分|３分|上篮|中投|扣篮|终结|[投扔](?!入)|出手|打板/u;
const catchWords = /接(?:球|到|稳|了|过)?(?:直接|就|后|再|个|立刻|马上|起手|拔起|干拔|跳|扔|拔|投|\s)*(?:投|扔|出手|三分|[3３]分)/u;
const rejectedClaim = (code, message) => ({ok:false, code, message});
const uniqueValues = values => [...new Set(values)];
const sameMembers = (a,b) => a.length === b.length && a.every(v => b.includes(v));
export const claimRoles = {
  hold:{player:'o'}, space:{by:'oo'}, cross_between:{player:'o',by:'oo'}, screen:{by:'o+',for:'o',against:'d'},
  pass:{from:'o',to:'o'}, shot:{player:'o'}, move:{player:'*'}, dribble:{player:'o'}, chase:{player:'d',against:'o'},
  switch:{defenders:'dd',attackers:'oo'}, trap:{defenders:'dd',against:'o'}, roll:{player:'o'}, pop:{player:'o'},
  clear:{player:'o'}, cut:{player:'o'}, receive:{player:'o'}, stop:{player:'*'},
  ...Object.fromEntries(['guard','hedge','drop','over','under','help','recover'].map(kind => [kind,{player:'d',against:'o'}]))
};

function locateQuote(source, messages, current) {
  const messageId = source?.messageId ?? current.id;
  const quote = source?.quote;
  const text = messages.get(messageId);
  if (!text || typeof quote !== 'string' || !quote.trim() || quote.length > 1400)
    return rejectedClaim('UNSUPPORTED_QUOTE','必须逐字引用对应的教练消息。');
  const hits = [];
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + quote.length)) hits.push(at);
  const occurrence = source.occurrence ?? 1;
  if (!Number.isInteger(occurrence) || !Number.isInteger(hits[occurrence - 1]))
    return rejectedClaim('UNSUPPORTED_QUOTE', '原文找不到这处引用，请核对消息、空格和标点。');
  if (hits.length > 1 && source.occurrence == null)
    return rejectedClaim('AMBIGUOUS_QUOTE','同一引文出现多次，请用 occurrence 从 1 开始指明位置。');
  return {messageId, quote, occurrence, start:hits[occurrence-1], end:hits[occurrence-1] + quote.length};
}

// Original offsets always refer to unmodified UTF-16. Only the selected digit is normalized.
function scanPlayers(text, messageId) {
  const players = [];
  for (const match of text.matchAll(/(进攻|防守|红队?|蓝队?|[oOdD]|老)?\s*([1-5１-５一二三四五])\s*(号位?|号球员)?/gu)) {
    const [,prefix,digit,suffix] = match;
    const start = match.index + match[0].indexOf(digit);
    const after = text.slice(start + 1).trimStart();
    const before = text.slice(0, start).trimEnd();
    if (!suffix && !prefix && (/^(?:分(?!别)|秒|米|帧|人|位|个|套|次|下|场|种|步|回合|条|起|直|边|侧|对|点|号线)/u.test(after) ||
      /(?:第|\d)$/u.test(before) || (/^[一二三四五]$/u.test(digit) && !/^(?:[一二三四五]号|[、与及和/]|给|为|持|控|拿|接|投|传|从|跑|挡|切|穿|钻|关|合|掩|打|突|顺|外弹|换防)/u.test(after) &&
      !/[、与及和/一二三四五]$/u.test(before)))) continue;
    const team = /^(?:防守|蓝|d)/iu.test(prefix || '') ? 'd' : 'o';
    const number = '一二三四五'.indexOf(digit) + 1 || Number(digit.normalize('NFKC'));
    const left = prefix ? match.index : start;
    const end = match.index + match[0].trimEnd().length;
    players.push({messageId, player:team + number, start:left, digitAt:start, end, quote:text.slice(left,end)});
  }
  return players;
}

function sourceOfSpan(span, text) {
  const {messageId,quote,start} = span;
  let occurrence = 1;
  for (let i = text.indexOf(quote); i >= 0 && i < start; i = text.indexOf(quote,i+quote.length)) occurrence++;
  return {messageId,quote,occurrence,start,end:start + quote.length};
}

function inspectWords(current, players, pending) {
  const {text, id:messageId} = current;
  const facts = [], spans = [];
  const choices = [];
  const prior = pending?.requirements;
  const firstTarget = prior?.requiredActions?.find(a => a.kind === 'screen')?.target;
  let implicit = firstTarget || prior?.requiredActions?.filter(a => a.kind === 'pass').at(-1)?.target;
  const gate = termGap.test(text) || (gapWords.test(text) && closeWords.test(text));
  const correctionIndex = text.search(correction);
  for (const phrase of text.matchAll(/[^，,。；;！？!?\n]+/gu)) {
    const quote = phrase[0], start = phrase.index, end = start + quote.length;
    const span = {messageId,start,end,quote,roles:players.filter(t => t.digitAt >= start && t.digitAt < end)};
    const names = span.roles.filter(t => t.player[0] === 'o');
    const ids = names.map(t => t.player);
    const forbid = negative.test(quote);
    span.status = delegation.test(quote) ? 'delegated' : span.roles.length || finishWords.test(quote) ||
      termGap.test(quote) || /掩护|挡拆|换防|上篮|夹击|投篮|篮筐|半场|全场|延误|顺下|外弹/u.test(quote) ? 'explicit' : 'context';
    const add = (kind,value) => facts.push({kind, ...value, span, forbid});
    const before = n => names.filter(t => t.digitAt < start + n);
    const after = n => names.filter(t => t.digitAt >= start + n);
    if (termGap.test(quote) || gate && closeWords.test(quote)) {
      const priorPair = closeWords.test(quote) && !ids.length &&
        facts.findLast(f => f.kind === 'screen' && f.by.length === 2 && f.target && !f.forbid);
      add('gap',priorPair ? {by:priorPair.by,target:priorPair.target} : {});
    }
    if (/或者|还是|或是|或/u.test(quote) && ids.length === 2 && !delegation.test(text)) choices.push(ids);
    const hold = quote.search(/持球|控球|拿着?球|带球开场|运球开场|开场有球|起手有球|掌球/u);
    if (hold >= 0 && !/接球后|传给|之后|然后/u.test(quote.slice(0,hold)) && !/给持球|为持球/u.test(quote)) {
      const holder = before(hold).at(-1)?.player || (ids.length === 1 ? ids[0] : undefined);
      if (holder) {
        add('hold',{player:holder});
        implicit = holder;
      }
    }
    const drive = quote.search(/突破|运球|突分/u);
    if (drive >= 0 && before(drive).length) {
      implicit = before(drive).at(-1).player;
      const side = quote.match(/(?:往|向|从|走|沿)\s*([左右])(?:侧|路|边)?(?:运球)?(?:突破|突分|突)/u);
      if (side) add('drive',{player:implicit,side:side[1]});
    }
    const basket = quote.match(/(?:攻|向|打|进攻)\s*([左右])(?:侧)?篮|([左右])攻/u);
    if (basket) add('direction',{setting:(basket[1] || basket[2]) === '左' ? 'left' : 'right'});
    const court = quote.match(/[半全]场/u);
    if (court) add('court',{setting:court[0] === '半场' ? 'half' : 'full'});
    const assist = quote.search(/给|为|帮|替/u);
    if (assist >= 0 && /掩护|做挡|挡拆|挡(?:一下|住|$)|架墙|关门|合门/u.test(quote.slice(assist))) {
      const by = before(assist).map(t => t.player);
      const target = after(assist)[0]?.player;
      if (by.length && target && !by.includes(target)) {
        add('screen',{by,target});
        implicit = target;
      }
    } else if ((gapWords.test(quote) || /留.{0,2}门|关门|合门|两扇门|双掩护/u.test(quote)) && ids.length >= 2) {
      // “甲乙让丙钻过” and “丙从甲乙之间钻过” bind the same beneficiary.
      const pivot = quote.search(/让|供|放|等/u);
      const follows = pivot >= 0 && before(pivot).length === 2 && after(pivot).length === 1;
      const target = ids.length === 3 ? (follows ? ids[2] : ids[0]) : undefined;
      add('screen',{by:follows ? ids.slice(0,2) : ids.slice(-2),target,spacingOnly:!gate && !/掩护/u.test(quote)});
      implicit = target || implicit;
    }
    if (/给(?:他|她|穿出的人|切出的人)/u.test(quote) && ids.length === 1 && implicit && ids[0] !== implicit)
      add('pass',{from:ids[0],to:implicit});
    const pass = quote.search(/传给|传到|分给|分到|再传|再分|转给|甩给|把球给/u);
    if (pass >= 0 && after(pass).length) {
      const from = before(pass).at(-1)?.player || implicit, to = after(pass)[0].player;
      if (from && from !== to) add('pass',{from,to,implied:!before(pass).length});
      implicit = to;
    }
    const shot = quote.search(finishWords);
    if (shot >= 0 && !/终结(?:交给|你|方式)|如何终结|怎么终结|选.{0,3}终结|由你|不对/u.test(quote)) {
      const catchFrom = /接.{0,12}传球/u.test(quote);
      const player = catchFrom ? names[0]?.player || implicit : before(shot).at(-1)?.player || implicit;
      const finish = /三分|[3３]分/u.test(quote) ? 'three' : /上篮/u.test(quote) ? 'layup' : /中投/u.test(quote) ? 'midrange' : /扣篮/u.test(quote) ? 'dunk' : undefined;
      if (player) add('shot',{player,finish,catchShot:catchWords.test(quote),corner:quote.includes('底角')});
    }
    if (names.length === 1 && /接|钻|穿|切|跑|走|顺下/u.test(quote) && !/接.{0,12}传球/u.test(quote)) implicit = ids[0];
    spans.push(span);
  }
  if (correctionIndex >= 0) {
    for (const fact of facts) if (fact.span.end <= correctionIndex && facts.some(other =>
      other.kind === fact.kind && other.span.start >= correctionIndex)) fact.span.status = 'retired';
    const prev = spans.findLast(s => s.end <= correctionIndex);
    if (prev?.roles.length === 1 && /^\s*(?:老)?[一二三四五1-5]\s*(?:号位?)?\s*$/u.test(prev.quote)) prev.status = 'retired';
  }
  return {facts:facts.filter(f => f.span.status !== 'retired'),spans,choices};
}

function actorPairs(value) {
  if (value.relation) {
    const p = value.participants;
    if (!Array.isArray(p) || !p.length || p.length > 5 || p.some(v => !claimPlayer.test(v)) || new Set(p).size !== p.length) return null;
    if (value.relation === 'gap_then_close') return p.length === 3 && p.every(v => v[0] === 'o') ?
      [['by',p[0]],['by',p[1]],['for',p[2]]] : null;
    if (value.relation === 'catch_and_shoot') return p.length === 1 && p[0][0] === 'o' ? [['player',p[0]]] : null;
    return ['switch_after_screen','inside_out'].includes(value.relation) ? p.map(id => ['participants',id]) : null;
  }
  if (value.court) return ['half','full'].includes(value.court) ? [] : null;
  if (value.direction) return ['left','right'].includes(value.direction) ? [] : null;
  if (value.zone) return claimPlayer.test(value.player) && ['auto','top','left_corner','right_corner','left_wing','right_wing',
    'left_elbow','right_elbow','paint','rim','perimeter','backcourt','sideline'].includes(value.zone) ? [['player',value.player]] : null;
  if (value.before) return claimId.test(value.before) && claimId.test(value.then || '') && value.before !== value.then ? [] : null;
  if (!Object.hasOwn(claimRoles,value.kind) || !value.actors || !Object.keys(value.actors).length) return null;
  if (value.finish != null && (value.kind !== 'shot' || !['three','layup','dunk','midrange','unspecified'].includes(value.finish))) return null;
  const roles = claimRoles[value.kind], pairs = [];
  for (const [role,actors] of Object.entries(value.actors)) {
    if (!Object.hasOwn(roles,role)) return null;
    const type = roles[role];
    if (type.length === 2 ? !Array.isArray(actors) || !actors.length || actors.length > 2 || (type[1] !== '+' && actors.length !== 2) : typeof actors !== 'string') return null;
    for (const id of [actors].flat()) {
      if (typeof id !== 'string' || !claimPlayer.test(id) || type !== '*' && type[0] !== id[0] || pairs.some(p => p[1] === id)) return null;
      pairs.push([role,id]);
    }
  }
  return pairs;
}

function verifyClaim(input, ctx, index) {
  const {current,messages,players,allPlayers,spans,facts,pending,inherited} = ctx;
  const id = input?.id ?? 'r' + (index + 1);
  const force = input?.force ?? 'must';
  const value = structuredClone(input?.value);
  if (!claimId.test(id) || !['must','must_not','delegated'].includes(force) || !value || typeof value !== 'object' ||
    !Array.isArray(input.bindings ?? []) || (input.bindings?.length || 0) > 10 || !Array.isArray(input.replaces ?? []))
    return rejectedClaim('INVALID_CLAIM','请按意图格式登记编号、要求类型、内容和绑定。');
  const source = locateQuote(input.source || {quote:input.quote || current.text,messageId:input.messageId,occurrence:input.occurrence},messages,current);
  if (source.ok === false) return source;
  if (source.messageId !== current.id)
    return rejectedClaim('STALE_QUOTE','请只登记本轮变化，旧要求由程序从已确认的版本或待答问题继承。');
  if (force === 'delegated' && !delegation.test(source.quote))
    return rejectedClaim('CLAIM_DELEGATION','未找到对应的教练委托。普通战术选择请记入假设。');
  if (input.replaces?.length && !pending && !correction.test(current.text))
    return rejectedClaim('CLAIM_REPLACEMENT','只有教练明确更正或回答时才能撤销先前要求。');
  // Normalize equivalent optional role spellings. Contradictory roles are not aliases.
  const actors = value.actors;
  if (actors && typeof actors === 'object') {
    for (const [key,actor] of Object.entries(actors)) if (actor == null || Array.isArray(actor) && !actor.length) delete actors[key];
    if (value.kind === 'pass' && actors.player && (!actors.from || actors.from === actors.player)) {
      actors.from = actors.player;
      delete actors.player;
    }
    if (value.kind === 'screen' && actors.player && (!actors.by || Array.isArray(actors.by) && actors.by.includes(actors.player))) {
      actors.by ??= [actors.player];
      delete actors.player;
    }
  }
  if (value.finish == null) delete value.finish;
  // A location carried on an action belongs to the shooter / receiver, not to the action kind.
  const zone = value.kind && value.zone;
  if (zone) delete value.zone;
  if (value.kind === 'dribble') delete value.direction;
  if (value.kind === 'shot' && force === 'must_not' && !/三分|[3３]分|上篮|扣篮|中投/u.test(source.quote)) delete value.finish;
  const glance = source.quote.match(/(?:攻|向|打|进攻)\s*([左右])(?:侧)?篮/u);
  if (value.court && !/[半全]场/u.test(source.quote) && glance) {
    delete value.court;
    value.direction = glance[1] === '左' ? 'left' : 'right';
  }
  const pairs = actorPairs(value);
  if (!pairs) return rejectedClaim('INVALID_CLAIM','动作、参与人数、队别或角色字段不符合约定。');
  const bindings = [], used = new Set();
  const provided = input.bindings || [];
  for (const [role,player] of pairs) {
    const aliases = {hold:{handler:'player'},pass:{player:'from',passer:'from',receiver:'to'},
      shot:{shooter:'player',finisher:'player'},screen:{screener:'by',beneficiary:'for',defender:'against'}};
    const explicit = provided.find(b => b?.player === player && (b?.role === role || aliases[value.kind]?.[b?.role] === role));
    const evidence = explicit ? locateQuote(explicit.source || explicit, messages,current) : source;
    if (evidence.ok === false) return evidence;
    let mention = (allPlayers.get(evidence.messageId) || []).find(t => t.player === player && t.digitAt >= evidence.start && t.digitAt < evidence.end);
    const context = spans.filter(s => s.start < source.end && s.end > source.start && s.status !== 'retired');
    const connected = context.some(s => s.roles.some(t => t.player === player));
    const verified = facts.some(f => f.span.start < source.end && f.span.end > source.start && [f.target,f.player,f.from,f.to,...f.by || []].includes(player));
    const earlier = inherited?.evidence?.find(e => [e.value?.target,e.value?.player,e.value].includes(player));
    if (!explicit && !mention && (value.relation || connected || verified)) {
      mention = players.find(t => t.player === player && context.some(s => s.roles.includes(t))) ||
        players.find(t => t.player === player && !spans.some(s => s.status === 'retired' && s.roles.includes(t)));
    }
    if (!explicit && !mention && earlier) mention = allPlayers.get(earlier.messageId)?.find(t => t.player === player);
    const inheritedRole = earlier && mention?.messageId === earlier.messageId;
    const outside = explicit && !value.relation && connected && !context.some(s => s.roles.includes(mention));
    if (outside || !mention || (mention.messageId !== current.id && !inheritedRole) ||
        (!value.relation && !connected && !verified && !inheritedRole) ||
        (mention.messageId === current.id && spans.some(s => s.status === 'retired' && s.roles.includes(mention)))) {
      if (!explicit && force === 'delegated') continue;
      return rejectedClaim('CLAIM_BINDING', '请用对应从句的原文绑定 ' + role + ' 的 ' + player + '。没有指定的角色应放入假设。');
    }
    if (explicit) used.add(explicit);
    bindings.push({role,player,source:explicit ? evidence : sourceOfSpan(mention,messages.get(mention.messageId))});
  }
  if (used.size !== provided.length) return rejectedClaim('CLAIM_BINDING','绑定中的角色和号码必须分别对应声明的演员。');
  return {id,force,value,source,bindings,...(zone ? {actionZone:zone} : {}),...(input.replaces?.length ? {replaces:input.replaces} : {})};
}

function legacyActions(value) {
  const {kind,actors:a,finish} = value;
  if (!kind) return [];
  if (kind === 'screen') return (a.by || []).map(player => ({kind,player,...(a.for ? {target:a.for} : {}),...(a.against ? {defender:a.against} : {})}));
  if (kind === 'pass') return a.from ? [{kind,player:a.from,...(a.to ? {target:a.to} : {})}] : [];
  if (kind === 'shot') return [{kind,player:a.player,...(['layup','three'].includes(finish) ? {finish} : {})}];
  if (['roll','pop','dribble','under','over'].includes(kind) && a.player) return [{kind,player:a.player}];
  if (['cut','move','clear'].includes(kind) && a.player) return [{kind:a.player[0] === 'o' ? 'run' : 'defend',player:a.player}];
  return [];
}

function convertClaim(claim, active) {
  const {force,value:v,source:{quote,messageId}} = claim;
  const forbid = force === 'must_not';
  const item = (field,value) => ({field,value,quote,messageId});
  if (force === 'delegated') return [];
  if (v.court || v.direction) {
    const field = v.court ? 'court' : 'direction';
    const inverse = {left:'right',right:'left',half:'full',full:'half'};
    return [item(field, forbid ? inverse[v[field]] : v[field])];
  }
  if (v.kind === 'hold' && !forbid) return [item('opening_ball',v.actors.player)];
  if (v.relation === 'gap_then_close') return [item('geometry',forbid ? 'forbid_gap_then_close' : '电梯门')];
  if (v.before) {
    const actions = [v.before,v.then].map(id => active.find(c => c.id === id)).flatMap(c => c ? legacyActions(c.value) : []);
    return actions.length === 2 && !forbid ? [item('order',actions)] : [];
  }
  const actions = legacyActions(v);
  if (actions.length) return actions.map(a => item(forbid ? 'forbidden_action' : 'required_action',a));
  if (v.zone && /corner/u.test(v.zone) && !forbid) return [item('geometry',v.zone === 'left_corner' ? '左底角' : '右底角')];
  // Relations without a lossless v1 representation remain in the signed claims.
  return [];
}

function auditDeclarations(args, ctx, strict) {
  const {current, facts} = ctx;
  const local = args.constraints.filter(c => c?.messageId === current.id);
  const actions = (ban,kind) => local.flatMap(c => c.field === (ban ? 'forbidden_action' : 'required_action') ?
    [c.value] : !ban && c.field === 'order' && Array.isArray(c.value) ? c.value : []).filter(a => a?.kind === kind);
  const add = (field,value,span) => {
    if (!args.constraints.some(c => c?.field === field && JSON.stringify(c?.value) === JSON.stringify(value)))
      args.constraints.push({field,value,quote:span.quote,messageId:current.id});
  };
  for (const f of facts) {
    const fields = {hold:['handler'],shot:['receiver','finisher','finish'],pass:['receiver','handler'],screen:['screen']};
    const unresolved = args.unresolved.some(b => b?.kind === 'conflict' && fields[f.kind]?.includes(b?.field));
    if (strict && !f.forbid && ['direction','court'].includes(f.kind) &&
        !args.unresolved.some(b => b?.field === f.kind)) {
      const records = local.filter(c => c.field === f.kind);
      if (records.some(c => c.value !== f.setting)) return rejectedClaim('INTENT_COURT','场型和目标篮筐必须按原话登记。');
      if (!records.length) add(f.kind,f.setting,f.span);
    }
    if (strict && f.kind === 'drive' && !f.forbid) add('geometry',f.player + '往' + f.side + '突破',f.span);
    if (f.kind === 'gap') {
      if (f.forbid && local.some(c => c.field === 'geometry' && termGap.test(c.value)))
        return rejectedClaim('CLAIM_NEGATION','教练明确禁用了穿门合拢，不能登记为必须执行。');
      if (!local.some(c => c.field === 'geometry' && termGap.test(c.value)))
        add('geometry',f.forbid ? 'forbid_gap_then_close' : '电梯门',f.span);
    }
    if (f.kind === 'hold' && !f.forbid) {
      const holds = local.filter(c => c.field === 'opening_ball');
      if (holds.some(c => c.value !== f.player) && !unresolved)
        return rejectedClaim('INTENT_HOLDER','请核对开场持球者，应为 ' + f.player + '。');
      if (strict && !holds.length && !unresolved) return rejectedClaim('INTENT_HOLDER','漏记教练明确指定的持球人 ' + f.player + '。');
    }
    if (f.kind === 'screen' && !unresolved && !f.spacingOnly && (strict || f.by.length === 2)) {
      const screens = actions(f.forbid,'screen').filter(a => !f.target || a.target === f.target);
      const listed = uniqueValues(screens.map(a => a.player));
      if (!f.by.every(id => listed.includes(id)) || (f.by.length === 2 && !sameMembers(listed,f.by)))
        return rejectedClaim('INTENT_SCREEN_ROLES','请分别核对掩护角色 ' + f.by.join('、') + (f.target ? '，受益人 ' + f.target : '') + '。不能省略、替换或反向绑定。');
    }
    if (f.kind === 'shot' && !unresolved) {
      const shots = [...actions(f.forbid,'shot'),...actions(f.forbid,'pullup')];
      if (shots.length && !shots.some(a => a.player === f.player &&
          (!['three','layup'].includes(f.finish) || a.finish === f.finish)))
        return rejectedClaim('INTENT_FINISH','请核对' + (f.forbid ? '禁止' : '要求') + '的出手人 ' + f.player + ' 和出手方式 ' + (f.finish || '投篮') + '。');
      if (strict && !shots.length) return rejectedClaim('INTENT_FINISH','请登记' + (f.forbid ? '禁止' : '要求') + '的出手人 ' + f.player + ' 和方式。');
      if (f.corner && !f.forbid) add('geometry','底角',f.span);
    }
    if (strict && f.kind === 'pass' && !unresolved && !actions(f.forbid,'pass').some(a => a.player === f.from && a.target === f.to) &&
      !(f.implied && ctx.claims?.some(c => c.value.kind === 'pass' && !c.value.actors.from && c.value.actors.to === f.to)))
      return rejectedClaim('INTENT_PASS','请核对传球方向 ' + f.from + ' → ' + f.to + '。');
  }
  return null;
}

function completeClaims(claims,ctx) {
  const {facts,current} = ctx;
  const nextId = suffix => {
    let id = 'derived_' + suffix;
    while (claims.some(c => c.id === id)) id += '_';
    return id;
  };
  for (const claim of [...claims]) {
    const zone = claim.actionZone;
    if (!zone) continue;
    delete claim.actionZone;
    const actor = claim.bindings.find(b => b.role === (claim.value.kind === 'pass' ? 'to' : 'player'));
    if (zone === 'auto' || claim.force === 'delegated') continue;
    if (!actor || !actorPairs({zone,player:actor.player}))
      return rejectedClaim('INVALID_CLAIM','动作中的区域必须绑定到合法的跑动人、接球人或投手。');
    if (!claims.some(c=>c.value.zone === zone && c.value.player === actor.player)) claims.push({
      id:nextId('zone'),source:claim.source,force:claim.force,value:{zone,player:actor.player},
      bindings:[{...actor,role:'player'}],derived:true,actionKind:claim.value.kind
    });
  }
  const derive = (source,relation,bindings) => {
    const participants = bindings.map(b => b.player);
    const claimed = claims.find(c => c.value.relation === relation && c.force === 'must');
    if (claimed) {
      if (relation === 'gap_then_close' ? claimed.value.participants[2] !== participants[2] ||
          !sameMembers(participants.slice(0,2),claimed.value.participants.slice(0,2)) : claimed.value.participants[0] !== participants[0])
        return rejectedClaim('CLAIM_RELATION','关系中的受益人、掩护人或接投人和已核实角色不符。');
      return;
    }
    claims.push({id:nextId(relation),source,force:'must',value:{relation,participants},bindings,derived:true});
  };
  for (const fact of facts) {
    if (fact.forbid) continue;
    const source = sourceOfSpan(fact.span,current.text);
    if (fact.kind === 'hold' && !claims.some(c=>c.value.kind === 'hold')) {
      const drive = claims.find(c=>c.force === 'must' && c.value.kind === 'dribble' &&
        c.value.actors.player === fact.player && c.source.start < source.end && c.source.end > source.start);
      if (drive) claims.push({id:nextId('hold'),source,force:'must',value:{kind:'hold',actors:{player:fact.player}},
        bindings:drive.bindings,derived:true});
    }
    if (fact.kind === 'gap') {
      const screens = claims.filter(c => c.force === 'must' && c.value.kind === 'screen');
      const by = new Map(screens.flatMap(c => c.bindings).filter(b => b.role === 'by').map(b => [b.player,b]));
      const beneficiary = screens.flatMap(c => c.bindings).find(b => b.role === 'for');
      if (by.size === 2 && beneficiary) {
        const error = derive(source,'gap_then_close',[...by.values(),beneficiary]);
        if (error) return error;
      }
    } else if (fact.kind === 'shot') {
      const shot = claims.find(c => c.force === 'must' && c.value.kind === 'shot' && c.value.actors.player === fact.player);
      if (!shot) continue;
      if (fact.finish && (!shot.value.finish || shot.value.finish === 'unspecified')) shot.value.finish = fact.finish;
      if (fact.catchShot) {
        const error = derive(source,'catch_and_shoot',shot.bindings);
        if (error) return error;
      }
    }
  }
}

function resolveTerms(inputs, current, spans) {
  const known = new Map(), unknown = [];
  const labels = [...current.text.matchAll(/[“「『"]([^”」』"]{1,30})[”」』"]/gu)].map(m => m[1]);
  for (const term of uniqueValues([...inputs,...labels,...spans.map(s => s.quote)])) {
    const matches = searchKnowledge({term})?.matches || [];
    if (matches.length) known.set(matches[0].id,matches[0]);
    else if (labels.includes(term) && /我们队|队内|叫作|叫做|战术|来个/u.test(current.text)) unknown.push(term);
  }
  return {terms:[...known.values()], unknown};
}

// A coach can select a receiver and describe the movement/finish in the same reply.
// Only bind a unique affirmative role in this answer, never a name in the old alternatives.
function resolveReceiver({pending,current:{text},facts,spans,choices}) {
  if (pending?.field!=='receiver' || choices.length || delegation.test(text) || negative.test(text) ||
      /不选|不确定|不要|不给|不接|还是|或者|要么|也许|可能|[?？]|吗|两种|二选一/u.test(text)) return null;
  const active=spans.filter(s=>s.status!=='retired');
  const players=uniqueValues(active.flatMap(s=>s.roles.map(r=>r.player)).filter(p=>p.startsWith('o')));
  if (players.length!==1) return null;
  const [id]=players;
  const explicit=active.some(s=>s.roles.some(r=>r.player===id) &&
    (/接(?:球|到|稳|了|传球)|接投|传给|分给/u.test(s.quote) ||
      (/选定?|确定用|就让|就用/u.test(s.quote) && !/掩护|防守|传球|持球/u.test(s.quote))));
  const finishes=facts.some(f=>f.kind==='shot' && f.player===id && !f.forbid);
  if (!explicit && !finishes) return null;
  return id;
}

function clarifyClaims(args,ctx,unknown) {
  const {current:{text},facts,choices,pending} = ctx;
  const ask = (kind,field,detail,alternatives = []) => {
    if (!args.unresolved.some(b => b?.field === field)) args.unresolved.push({kind,field,detail,alternatives});
  };
  const alternativeReceivers=[...new Set(facts.filter(f=>f.kind==='shot' && !f.forbid && /接球|接传球/u.test(f.span.quote)).map(f=>f.player))];
  if (alternativeReceivers.length>1 && /另一(?:份|种|套)|还是|或者|要么|两种/u.test(text) && !delegation.test(text))
    ask('conflict','receiver','请确认这次由哪位球员接球。',alternativeReceivers.map(p=>p[1]+' 号'));
  if (choices.length) ask('conflict','receiver','请确认本次由哪位球员接球。',choices[0].map(p => p[1] + ' 号'));
  if (unknown.length && !/(?:穿|钻|掩护|顺下|换防|挡拆|夹击|夹防|突分)/u.test(text))
    ask('essential','action','“' + unknown[0] + '”是怎样的配合？请说明核心动作。');
  if (pending?.field === 'finish' && delegation.test(text)) args.unresolved = args.unresolved.filter(b => b?.field !== 'finish');
  if (!pending && !delegation.test(text) && !/为止|结束|停在|只演示|只画|终结|出手|上篮|投|扔|三分|[3３]分|扣篮|打板/u.test(text) &&
    (gapWords.test(text) || termGap.test(text) || facts.some(f => f.kind === 'screen' && !f.forbid)) &&
    !/防守|换防|夹击|延误|沉退/u.test(text)) ask('essential','finish','这次配合之后怎么结束？',['接球投篮','继续传球','由你安排']);
}

// Model declarations and independent scans are compared before creating a requirements snapshot.
export function groundClaims(input,{messages = [],pending,selection,versions = [],mode,checkedTerms} = {}) {
  const current = messages.at(-1);
  if (!input || typeof input !== 'object' || current?.role !== 'user' || !current.text)
    return rejectedClaim('INVALID_INTENT','缺少本轮教练原话。');
  const strict = Object.hasOwn(input,'claims');
  if (strict && (!Array.isArray(input.claims) || input.claims.length > 30 || !Array.isArray(input.terms ?? []) ||
      !Array.isArray(input.unresolved ?? []) || !Array.isArray(input.assumptions ?? [])))
    return rejectedClaim('INVALID_INTENT','请按工具格式提交完整的意图。');
  const texts = new Map(messages.filter(m => m.role === 'user').map(m => [m.id,m.text]));
  const allPlayers = new Map([...texts].map(([id,text]) => [id,scanPlayers(text,id)]));
  const players = allPlayers.get(current.id);
  const {facts,spans,choices} = inspectWords(current,players,pending);
  const inherited = pending?.requirements ?? (selection && versions.find(v => v.id === selection.versionId)?.requirements);
  const ctx = {messages:texts,current,players,allPlayers,facts,spans,choices,pending,inherited};
  const {terms,unknown} = resolveTerms(strict ? input.terms || [] : [],current,spans);
  const unsearched = unknown.find(term=>checkedTerms && !checkedTerms.has(term));
  if (strict && unsearched && !/(?:穿|钻|掩护|顺下|换防|挡拆|夹击|夹防|突分)/u.test(current.text)) {
    return {...rejectedClaim('UNKNOWN_TERM','请先用 search_knowledge 查询教练说的“' + unsearched + '”。无匹配时只询问未说明的配合。'),term:unsearched};
  }
  let claims = [], args;
  if (strict) {
    const retired = new Set();
    for (const item of input.claims) {
      const claim = verifyClaim(item,ctx,claims.length);
      if (claim.ok === false) return claim;
      if (claims.some(c => c.id === claim.id)) return rejectedClaim('CLAIM_ID','同一轮的要求编号不能重复。');
      for (const id of claim.replaces || []) {
        const old = [...claims,...(inherited?.claims || [])].find(c => c.id === id);
        if (!old || old.value.kind !== claim.value.kind || old.value.relation !== claim.value.relation)
          return rejectedClaim('CLAIM_REPLACEMENT','只能更改明确指定的同类要求。');
        if (claims.includes(old)) retired.add(id);
      }
      claims.push(claim);
    }
    claims = claims.filter(c => !retired.has(c.id));
    for (const c of claims) if (c.value.before && ![c.value.before,c.value.then].every(id => claims.some(x => x.id === id && x.value.kind)))
      return rejectedClaim('CLAIM_ORDER','先后顺序必须指向生效中的动作。');
    const error = completeClaims(claims,ctx);
    if (error) return error;
    args = {operation:input.operation || mode || 'create', constraints:claims.flatMap(c => convertClaim(c,claims)),
      assumptions:structuredClone(input.assumptions || []),unresolved:structuredClone(input.unresolved || [])};
    if (input.referenceOpening || /参考|参照|借鉴|照着教学/u.test(current.text)) args.referenceOpening = true;
    clarifyClaims(args,ctx,unknown);
  } else {
    args = structuredClone(input);
    if (!Array.isArray(args.constraints) || !Array.isArray(args.unresolved)) return rejectedClaim('INVALID_INTENT','请按工具格式提交完整的意图。');
  }
  const receiverAnswer = strict ? resolveReceiver(ctx) : null;
  if (receiverAnswer) {
    const shot=facts.some(f=>f.kind==='shot' && !f.forbid && f.player===receiverAnswer);
    args.unresolved=args.unresolved.filter(b=>b?.field!=='receiver' && !(shot && ['finisher','finish'].includes(b?.field)));
  }
  const error = auditDeclarations(args,{...ctx,claims},strict);
  if (error) return error;
  const reviewNeeded = strict && (correction.test(current.text) || negative.test(current.text) || delegation.test(current.text) ||
    /他|她|原来那|还是那个|之前的/u.test(current.text));
  return {ok:true,args,claims,spans,terms,reviewNeeded,receiverAnswer};
}
