import { normalizePlan } from './generation.mjs';
import { createTimeline } from './timeline-core.mjs';
import { animationCoverageTasks, animationRoots, animationSpans, measureTrap, compileAnimationDraft, validateAnimation } from './animation-rules.mjs';
import { expandGenerationTemplates } from './generation-template.mjs';

const tacticRoster = ['o1', 'o2', 'o3', 'o4', 'o5', 'd1', 'd2', 'd3', 'd4', 'd5'];
const tacticPackedLength = tacticRoster.length * 2;
const tacticMovement = new Set(['run', 'dribble', 'defend', 'over', 'under', 'roll', 'pop', 'stepback', 'baseline']);
const tacticShots = new Set(['shot', 'pullup']);
const tacticBallActions = new Set(['pass', ...tacticShots, 'rebound']);
const tacticActions = new Set([...tacticMovement, ...tacticBallActions, 'screen', 'boxout']);
const tacticCourts = ['half', 'full'];
const tacticDirections = ['left', 'right'];
const tacticCategories = ['挡拆', '半场进攻', '个人攻防', '边线球与底线球', '人盯人防守', '区域防守', '其他'];
const tacticFinishes = ['layup', 'three', 'midrange', 'dunk'];

const tacticObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const tacticId = value => typeof value === 'string' && /^[a-z0-9_-]{1,80}$/i.test(value);
const tacticPlayer = value => tacticRoster.includes(value);
const tacticNumber = value => Number.isFinite(value) && value >= 0 && value <= 100;
const tacticText = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const tacticPoint = value => Array.isArray(value) && value.length === 2 && value.every(tacticNumber);
const tacticNear = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= 0.05;
const tacticKeys = (value, allowed) => Object.keys(value).filter(key => !allowed.includes(key));
const tacticIssue = (rule, frameId, expected, actual) => ({ rule, frameId: frameId ?? null, expected, actual: actual ?? null });
const tacticReject = (...issues) => ({ passed: false, issues });

function tacticPositions(frame) {
  if (Array.isArray(frame?.players) && frame.players.length === tacticRoster.length &&
      frame.players.every(player => tacticPlayer(player?.id) && tacticNumber(player.x) && tacticNumber(player.y))) {
    const entries = new Map(frame.players.map(({ id, x, y }) => [id, { x, y }]));
    if (entries.size === tacticRoster.length) return Object.fromEntries(tacticRoster.map(id => [id, entries.get(id)]));
  }
  if (frame?.players === undefined && Array.isArray(frame?.positions)) {
    const packed = Array.from(frame.positions);
    if (packed.length !== tacticPackedLength || !packed.every(tacticNumber)) return null;
    return Object.fromEntries(tacticRoster.map((id, index) => [id, { x: packed[index * 2], y: packed[index * 2 + 1] }]));
  }
  if (frame?.players === undefined && tacticObject(frame?.positions) &&
      Object.keys(frame.positions).length === tacticRoster.length && tacticRoster.every(id => {
        const position = frame.positions[id];
        return tacticObject(position) && tacticNumber(position.x) && tacticNumber(position.y);
      })) {
    return Object.fromEntries(tacticRoster.map(id => [id, { x: frame.positions[id].x, y: frame.positions[id].y }]));
  }
  return null;
}

function tacticOpeningFamily(value) {
  const name = String(value ?? '').toLowerCase().replace(/[\s_\-]/g, '');
  if (/^(pnr|picknroll|pickandroll|highpickandroll|highscreen|挡拆|高位挡拆|高位掩护|有球掩护)$/.test(name)) return '挡拆';
  if (/^(transition|fastbreak|反击|快攻|攻守转换)$/.test(name)) return '转换';
  if (/^(inbound|inbounds|界外发球|界外球|发球)$/.test(name)) return '发球';
  return name;
}

function tacticOpeningRoles(value = {}) {
  if (!tacticObject(value)) return null;
  const accepted = {
    ball: 'ball', ballHandler: 'ball', ballhandler: 'ball', holder: 'ball', handler: 'ball', passer: 'ball',
    screener: 'screener', beneficiary: 'beneficiary', receiver: 'receiver', finisher: 'finisher', defender: 'defender'
  };
  const roles = {};
  for (const [key, player] of Object.entries(value)) {
    const canonical = accepted[key];
    if (!Object.hasOwn(accepted, key) || !tacticPlayer(player) || (roles[canonical] && roles[canonical] !== player)) return null;
    roles[canonical] = player;
  }
  return roles;
}

export function searchOpenings(query, { catalog } = {}) {
  if (!tacticObject(query) || !tacticText(query.family, 60) || !tacticCourts.includes(query.court) ||
      !tacticDirections.includes(query.direction) || tacticKeys(query, ['family', 'court', 'direction', 'roles']).length) {
    return { matches: [], issues: [tacticIssue('opening.query', null, '战术家族、场型和篮筐方向', query)] };
  }
  const roles = tacticOpeningRoles(query.roles);
  if (!roles) return { matches: [], issues: [tacticIssue('opening.roles', null, '合法且不冲突的球员角色', query.roles)] };
  const plays = Array.isArray(catalog) ? catalog : catalog?.plays ?? [];
  const family = tacticOpeningFamily(query.family);
  const matches = [];
  for (const play of plays) {
    if (play.court !== query.court || play.direction !== query.direction) continue;
    const fields = [play.family, play.category, ...(play.tags ?? []), ...(play.keywords ?? [])].map(tacticOpeningFamily).filter(Boolean);
    const familyMatch = fields.some(value => value === family || value.includes(family));
    if (!familyMatch) continue;
    const opening = play.frames?.[0];
    const positions = tacticPositions(opening);
    const sourceVersion = play.caseRef?.dataVersion ?? play.sourceVersion ?? catalog?.dataVersion;
    if (!tacticId(play.id) || !positions || typeof sourceVersion !== 'string' ||
        (!tacticPlayer(opening.ball) && opening.ball !== null) || (roles.ball && roles.ball !== opening.ball)) continue;
    const actions = play.roleActions ?? play.frames.flatMap(frame => [...(frame.actions ?? []), ...(frame.motionActions ?? [])]);
    if ((roles.screener || roles.beneficiary || roles.defender) && !actions.some(action => action.kind === 'screen' &&
        (!roles.screener || roles.screener === action.player) && (!roles.beneficiary || roles.beneficiary === action.target) &&
        (!roles.defender || roles.defender === action.defender))) continue;
    if (roles.receiver && !actions.some(action => action.kind === 'pass' && action.target === roles.receiver)) continue;
    if (roles.finisher && !actions.some(action => tacticShots.has(action.kind) && action.player === roles.finisher)) continue;
    matches.push({ id: play.id, title: play.title, sourceVersion, family: play.family, court: play.court,
      direction: play.direction, positions, ball: opening.ball });
    if (matches.length === 3) break;
  }
  return { matches, issues: [] };
}

export function readRevision(reference, { selection, versions, sessionId } = {}) {
  const { versionId, frameId } = reference ?? {};
  const fail = (rule, expected, actual) => ({ found: false, ...tacticReject(tacticIssue(rule, frameId, expected, actual)) });
  if (!tacticObject(reference) || !tacticId(versionId) || !tacticId(frameId) || tacticKeys(reference, ['versionId', 'frameId']).length) {
    return fail('revision.reference', '已选版本 ID 与关键帧 ID', reference);
  }
  if (selection?.versionId !== versionId || selection?.frameId !== frameId) {
    return fail('revision.selection', selection, { versionId, frameId });
  }
  const matches = Array.isArray(versions) ? versions.filter(version => version?.id === versionId) : [];
  const [version] = matches;
  if (matches.length !== 1 || !version?.play || (sessionId && version.sessionId && version.sessionId !== sessionId)) {
    return fail('revision.version', '本次明确提供的同会话已校验版本', versionId);
  }
  const source = version.play;
  const decisionIds=source.decisionFrameIds ?? source.frames?.map(frame=>frame.id);
  if (!tacticCourts.includes(source.court) || !tacticDirections.includes(source.direction) ||
      !Array.isArray(source.frames) || source.frames.length>25 || decisionIds?.length < 3 || decisionIds?.length > 7) {
    return fail('revision.snapshot', '现有的 3–7 帧五对五战术', versionId);
  }
  const index = source.frames.findIndex(frame => frame?.id === frameId);
  const decisionIndex=decisionIds.indexOf(frameId);
  if (index < 0 || decisionIndex<0 || source.frames.filter(frame => frame?.id === frameId).length !== 1) {
    return fail('revision.frame', decisionIds, frameId);
  }
  const anchor = source.frames[index];
  if (!tacticPositions(anchor) || (!tacticPlayer(anchor.ball) && anchor.ball !== null) || !Number.isFinite(anchor.t)) {
    return fail('revision.anchor', '锚点的时间、十人站位与球权', frameId);
  }
  return { found: true, passed: true, versionId, frameId, source: structuredClone(source), anchor: structuredClone(anchor),
    anchorIndex: index, lockedFrameIds: source.frames.slice(0, index + 1).map(frame => frame.id),
    maxSuffixFrames: 6 - decisionIndex, requirements: structuredClone(version.requirements ?? {}), issues: [] };
}

function tacticFrame(raw, index, seen, issues, locked = false) {
  const id = tacticId(raw?.id) ? raw.id : `第 ${index + 1} 帧`;
  const add = (rule, expected, actual) => issues.push(tacticIssue(rule, id, expected, actual));
  if (!tacticObject(raw)) {
    add('frame.shape', '关键帧对象', null);
    return null;
  }
  const unknown = tacticKeys(raw, ['id', 't', 'title', 'note', 'ball', 'players', 'positions', 'actions', 'starts']);
  if (!locked && unknown.length) add('frame.fields', '仅提交关键帧标准字段', unknown);
  if (!tacticId(raw.id) || seen.has(id)) add('frame.id', '合法且唯一的帧 ID', raw.id);
  seen.add(id);
  const t = locked ? raw.decisionT ?? raw.t : raw.t;
  if (!Number.isFinite(t) || t < 0) add('frame.time', '有限且非负的顺序值', t);
  if (!tacticText(raw.title, 75) || !tacticText(raw.note, 240)) add('frame.description', '有效的标题和简短讲解', id);
  const positions = tacticPositions(raw);
  if (raw.players === undefined && Array.isArray(raw.positions) && !positions) {
    if (raw.positions.length !== tacticPackedLength) {
      add('frame.roster', { ids: tacticRoster, coordinateCount: tacticPackedLength }, { coordinateCount: raw.positions.length });
    } else {
      const invalid = Array.from(raw.positions).flatMap((value, index) => tacticNumber(value) ? [] : [{
        id: tacticRoster[Math.floor(index / 2)], axis: index % 2 ? 'y' : 'x', value,
      }]);
      add('frame.coordinates', '每个球员的 x/y 都是 0–100 的有限值', { invalid });
    }
  } else if (!positions || (raw.players !== undefined && raw.positions !== undefined)) {
    const players = Array.isArray(raw.players) ? raw.players : Object.entries(raw.positions ?? {}).map(([id, p]) => ({ id, ...p }));
    const ids = players.map(player => player?.id);
    const invalid = players.filter(player => !tacticNumber(player?.x) || !tacticNumber(player?.y))
      .map(player => [player?.id, player?.x, player?.y]);
    add(invalid.length ? 'frame.coordinates' : 'frame.roster', { ids: tacticRoster, coordinates: '0–100 的有限值' }, { ids, invalid });
  }
  if (!tacticPlayer(raw.ball) && raw.ball !== null) add('frame.ball', '一个合法持球人或 null', raw.ball);
  if (!Array.isArray(raw.actions) || raw.actions.length > 8) add('frame.actions', '0–8 个经过明确描述的动作', raw.actions?.length);
  if (index === 0 && raw.actions?.length) add('frame.opening', '首帧只有开场状态，动作列表为空', raw.actions.length);
  return { id, t, title: raw.title, note: raw.note, ball: raw.ball, positions,
    ...(raw.starts ? { starts:raw.starts } : {}),actions: Array.isArray(raw.actions) ? raw.actions : [] };
}

function tacticAction(raw, frame, before, play, issues) {
  const add = (rule, expected, actual) => issues.push(tacticIssue(rule, frame.id, expected, actual));
  if (!tacticObject(raw) || !tacticActions.has(raw.kind) || !tacticPlayer(raw.player)) {
    add('action.roles', '受支持的动作及合法执行球员', { kind: raw?.kind, player: raw?.player });
    return null;
  }
  const { kind, player, target = null, defender = null, via = [], points, label, finish = null } = raw;
  const unknown = tacticKeys(raw, ['kind', 'player', 'target', 'defender', 'via', 'points', 'label', 'finish']);
  if (unknown.length) add('action.fields', '使用受支持的动作字段，投篮随已确认篮筐', unknown);
  if (!tacticText(label, 85)) add('action.description', '有效的动作说明', kind);
  if (!Array.isArray(via) || via.length > 6 || !via.every(p => tacticObject(p) && tacticNumber(p.x) && tacticNumber(p.y))) {
    add('action.coordinates', '最多 6 个归一化路径拐点', via);
  } else if (via.length && !tacticMovement.has(kind)) {
    add('action.coordinates', '只有移动线具有中间拐点', kind);
  }
  if (points !== undefined && (!Array.isArray(points) || points.length < 1 || points.length > 8 || !points.every(tacticPoint))) {
    add('action.coordinates', '至多 8 个合法归一化路径点', points);
  }
  if (finish !== null && (!tacticShots.has(kind) || !tacticFinishes.includes(finish))) {
    add('action.finish', '投篮可以标注上篮、三分、中投或扣篮', finish);
  }
  const teammate = tacticPlayer(target) && target !== player && target[0] === player[0];
  const opponent = tacticPlayer(defender) && defender[0] !== player[0];
  const moving = tacticMovement.has(kind);
  if (kind === 'pass') {
    if (!teammate || defender !== null) add('ball.pass-teammate', '接球人为不同的同队球员', { player, target, defender });
    if (before.ball !== player) add('ball.pass-owner', { from: before.ball }, { from: player });
    if (frame.ball !== target) add('ball.pass-receiver', { ball: target }, { ball: frame.ball });
  } else if (kind === 'screen') {
    if (!teammate || !opponent) add('action.screen-roles', '受益人是其他队友，被挡球员是对手', { player, target, defender });
  } else if (kind === 'rebound') {
    if ((target !== null && target !== player) || defender !== null) add('action.roles', '篮板只指定收球者', { target, defender });
    if (before.ball !== null || frame.ball !== player) {
      add('ball.rebound', { before: null, after: player }, { before: before.ball, after: frame.ball });
    }
  } else {
    if (target !== null || defender !== null) add('action.roles', '此动作只指定执行球员', { kind, target, defender });
    if (tacticShots.has(kind) && (before.ball !== player || frame.ball !== null)) {
      add('ball.shot-owner', { from: before.ball, after: null }, { from: player, after: frame.ball });
    }
    if (kind === 'dribble' && before.ball !== player) add('ball.dribble-owner', before.ball, player);
  }

  const xy = (state, id) => {
    const position = state.positions?.[id];
    return position && [position.x, position.y];
  };
  const rimX = play.court === 'full' ? 90.67 : 85.56;
  const rim = [play.direction === 'left' ? 100 - rimX : rimX, 50];
  let route = [xy(frame, player)];
  if (moving) route = [xy(before, player), xy(frame, player)];
  if (kind === 'pass') route = [xy(before, player), xy(frame, target)];
  if (tacticShots.has(kind)) route = [xy(frame, player), rim];
  if (kind === 'rebound') route = [rim, xy(frame, player)];
  let waypoints = via;
  if (Array.isArray(points) && points.length && points.every(tacticPoint) && route.every(Boolean)) {
    const endpoints = moving && points.length >= 2 ? [points[0], points.at(-1)] : points;
    if (endpoints.length !== route.length || !endpoints.every((point, index) => tacticNear(point, route[index]))) {
      add('action.endpoints', route, points);
    } else if (moving) {
      const provided = points.slice(1, -1).map(([x, y]) => ({ x, y }));
      if (Array.isArray(via) && via.length && JSON.stringify(via) !== JSON.stringify(provided)) add('action.endpoints', provided, via);
      waypoints = provided;
    }
  }
  return { kind, player, target, defender, via: waypoints, label, finish };
}

const tacticCanonicalKind = requirement => ({ layup: 'shot', three: 'shot', midrange: 'shot', dunk: 'shot' })[requirement.kind] ?? requirement.kind;

function tacticRequiredMatch(entry, requirement) {
  const kind = tacticCanonicalKind(requirement);
  const finish = requirement.finish || (kind !== requirement.kind ? requirement.kind : null);
  const action = entry.action;
  const sameKind = kind === 'shot' ? tacticShots.has(action.kind) : action.kind === kind;
  return sameKind && (!finish || finish === action.finish) &&
    ['player', 'target', 'defender'].every(role => requirement[role] == null || requirement[role] === action[role]);
}

// Match projectCourtPoint and courtGeometry in web/court.js.
export const tacticCourtLength = court => court === 'full' ? 28 : 14;
const tacticCourtWidth = 15;
const tacticRimDepth = 1.575;
const tacticMetricRim = (length, direction) => [
  direction === 'left' ? tacticRimDepth : length - tacticRimDepth, tacticCourtWidth / 2
];

export function tacticAttackRim(court, direction) {
  const length = tacticCourtLength(court);
  return tacticBoardPoint(tacticMetricRim(length, direction), length);
}

export function tacticBoardPoint([x, y], length) {
  return [(38 + x * 824 / length) * 100 / 900, (31 + y * 498 / tacticCourtWidth) * 100 / 560];
}

export function tacticMetricPoint(point, length) {
  return [(point[0] * 900 / 100 - 38) * length / 824,
    (point[1] * 560 / 100 - 31) * tacticCourtWidth / 498];
}

function attackAxes([x, y], length, direction) {
  return direction === 'left' ? [length - x, tacticCourtWidth - y] : [x, y];
}

export function tacticAttackPositions(frame, court, direction) {
  const positions = tacticPositions(frame);
  if (!positions) return null;
  const length = tacticCourtLength(court);
  return Object.fromEntries(Object.entries(positions).map(([id, { x, y }]) => {
    const [u, v] = attackAxes(tacticMetricPoint([x, y], length), length, direction);
    return [id, { x: Number(u.toFixed(4)), y: Number(v.toFixed(4)) }];
  }));
}

function resolveAttackMeterFrames(frames, { court, direction, anchor }) {
  const length = tacticCourtLength(court);
  let previous = tacticPositions(anchor);
  const positionOnSegment = (value) => {
    const { between, along, offset } = value;
    if (tacticKeys(value, ['between', 'along', 'offset']).length || !Array.isArray(between) || between.length !== 2 ||
        !between.every(id => tacticPlayer(id) && previous?.[id]) || !Number.isFinite(along) || along < 0 || along > 1 ||
        !Number.isFinite(offset)) return null;
    const [a, b] = between.map(id => {
      const { x, y } = previous[id];
      return attackAxes(tacticMetricPoint([x, y], length), length, direction);
    });
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const distance = Math.hypot(dx, dy);
    return distance < 0.001 ? null : [a[0] + dx * along + dy * offset / distance, a[1] + dy * along - dx * offset / distance];
  };
  const point = (value) => {
    if (!tacticObject(value)) return null;
    const metric = Object.hasOwn(value, 'between') ? positionOnSegment(value)
      : !tacticKeys(value, ['x', 'y']).length && [value.x, value.y].every(Number.isFinite) ? [value.x, value.y] : null;
    if (!metric) return null;
    const [x, y] = tacticBoardPoint(attackAxes(metric, length, direction), length);
    return tacticNumber(x) && tacticNumber(y) ? { x, y } : null;
  };
  const resolved = [];
  for (const frame of frames) {
    if (!tacticObject(frame) || !tacticObject(frame.positions) || frame.players !== undefined) {
      return tacticReject(tacticIssue('frame.meter-shape', frame?.id,
        '使用 positions 对象填写以米为单位的球员坐标。', null));
    }
    const positions = Object.fromEntries(Object.entries(frame.positions).map(([id, value]) => [id, point(value)]));
    const invalid = Object.keys(positions).filter(id => !tacticPlayer(id) || positions[id] === null);
    if (invalid.length) return tacticReject(tacticIssue('frame.meter-coordinates', frame.id,
      '提供合法球员编号、图幅内米制坐标，或引用上一帧的两位不同球员。', { invalid }));
    const merged = { ...previous, ...positions };
    const missing = tacticRoster.filter(id => !Object.hasOwn(merged, id));
    if (missing.length) return tacticReject(tacticIssue('frame.roster', frame.id, '开场必须给全十人坐标。', { missing }));
    const actions = Array.isArray(frame.actions) ? frame.actions.map(action => !Array.isArray(action?.via) ? action :
      { ...action, via: action.via.map(point) }) : frame.actions;
    const invalidPaths = Array.isArray(actions) ? actions.filter(action => action?.via?.includes?.(null)) : [];
    if (invalidPaths.length) return tacticReject(tacticIssue('action.meter-waypoint', frame.id,
      '提供图幅内的米制路线拐点，或引用上一帧的两位不同球员。', invalidPaths.map(action => action.player)));
    resolved.push({ ...frame, positions: merged, actions });
    previous = merged;
  }
  return { frames: resolved };
}

function tacticReleaseLocation(point, court, direction) {
  const length = tacticCourtLength(court);
  const [rimX, rimY] = tacticMetricRim(length, direction);
  const [x, y] = tacticMetricPoint(point, length);
  const fromBaseline = direction === 'left' ? x : length - x;
  const fromSideline = Math.min(y, tacticCourtWidth - y);
  const onCourt = x > 0 && x < length && y > 0 && y < tacticCourtWidth;
  const rimDistance = Math.hypot(x - rimX, y - rimY);
  return { point, positionMeters: [x, y], fromBaseline, fromSideline, onCourt, rimDistance };
}

function tacticThreePointRelease(location) {
  // Use the same arc-to-corner join as endLines in web/court.js, then test outside the whole painted line.
  const arcRadius = 6.75;
  const cornerWidth = 0.9;
  const halfLine = 0.025;
  const join = Number((tacticRimDepth + Math.sqrt((arcRadius - halfLine) ** 2 -
    (tacticCourtWidth / 2 - cornerWidth - halfLine) ** 2)).toFixed(6));
  const corner = location.fromBaseline <= join;
  const outside = location.onCourt && (corner ? location.fromSideline < cornerWidth : location.rimDistance > arcRadius);
  return { ...location, corner, outside };
}

// Teaching tolerances in meters describe visible spacing and do not adjudicate contact or fouls.
const elevatorSpacing = {
  openMin: 1.2, openMax: 4.2, openDrift: 0.28, edgeClearance: 0.25,
  contraction: 0.35, closedMin: 0.45, closedMax: 1.65, defenderMin: 0.2, defenderMax: 2.7,
};
export function tacticHasElevator(requirements) {
  return requirements?.geometry?.some(geometry => /电梯门|电梯掩护|elevator|^gap_then_close$|(?:之间|中间|两人间).{0,12}(?:穿|钻).{0,15}(?:合拢|收窄|关门|合门)/i.test(geometry)) ?? false;
}

export function tacticGeometryGuidance(requirements) {
  if (!tacticHasElevator(requirements)) return [];
  const {openMin,openMax,openDrift,edgeClearance,closedMin,closedMax,contraction,defenderMin,defenderMax} = elevatorSpacing;
  return [
    `双人无球掩护的空间约束：开门间距 ${openMin}–${openMax} m，穿越期间两人保持各自原位（漂移不超过 ${openDrift} m）。穿过门线时从两人之间通过，离两端至少 ${edgeClearance} m，穿门前后分居门线两侧。`,
    '最直观的检查方法是先在开门帧把两人放在同一 x、不同 y，切入者起点和终点的 x 一大一小。用 between 引用两位掩护者：穿门段用 along:0.5,offset:0 作 via，终点用相反侧的非零 offset，入口和出口的 y 保持在门中心。先计算并保证穿越发生在一个完整的过渡段。',
    `双人收窄 ${contraction} m 以上至 ${closedMin}–${closedMax} m 后才记录两条 screen，两条掩护要指向同一追防者，关门时追防者仍在入口侧 ${defenderMin}–${defenderMax} m 内且对准门口。两人合门就位后保持站稳。`,
    '只在合门帧登记 screen，开门站位帧和穿门帧都没有 screen。掩护动作 target 填借掩护的队友，defender 必须填一个实际追防的对手，未指定编号也要为动画选定。',
    '若没有指定外线出手区域，优先选择向外的一次穿越，门中心 y 可选。几何计算示例：若门在 x=8，穿门者由 x=9.7 跑至 x=6.1，途经门中心，且终点不会留在线上；追防者从 x=10.8 到 x=9.4，合门帧仍在 x=9.4 并对准门中心。两位掩护人的 x 在这三帧保持 x=8，开门分别离门中心 y 约 1.3 米，收门分别距中心 y 约 0.5 米；两人只在收门结束帧登记 screen。计算本稿自己的合法开门站位，并按本稿的门中心检查所有与示例不同的坐标。外线接投时穿门者继续远离篮筐至三分线外，接稳后在原地出手。其余球员和持球者保持在整条通道外。'
  ];
}
const tacticDistance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const tacticMeterPosition = (frame, id, length) => {
  const { x, y } = frame.players.find(player => player.id === id);
  return tacticMetricPoint([x, y], length);
};

function tacticMeterRoute(before, after, id, length) {
  const movement = after.actions.find(action => action.player === id && tacticMovement.has(action.kind));
  const middle = movement?.points.slice(1, -1).map(point => tacticMetricPoint(point, length)) ?? [];
  return [tacticMeterPosition(before, id, length), ...middle, tacticMeterPosition(after, id, length)];
}

function tacticGateSegment(frame, screeners, length) {
  const [a, b] = screeners.map(id => tacticMeterPosition(frame, id, length));
  const gap = tacticDistance(a, b);
  const [dx, dy] = gap ? [(b[0] - a[0]) / gap, (b[1] - a[1]) / gap] : [0, 0];
  return {
    a, b, gap, axis: [dx, dy],
    center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    along: ([x, y]) => (x - a[0]) * dx + (y - a[1]) * dy,
    side: ([x, y]) => (y - a[1]) * dx - (x - a[0]) * dy,
  };
}

// Compute crossings in the moving gate's local coordinates. Endpoints and cutter
// are read from the same playback instant, even with delayed starts and via points.
function tacticCrossingPoint(play, timeline, index, screeners, cutter, gate, lastIndex=index) {
  const spans=[];
  for (let i=index;i<=lastIndex;i++) spans.push(...animationSpans(play,timeline,i,[...screeners,cutter]));
  const actors=[...screeners,cutter];
  if (!spans.length || spans.some(span=>actors.includes(span.holder))) return null;
  function measure(span,u) {
    const [a,b,p]=actors.map(id=>span.point(id,u));
    const gap=tacticDistance(a,b);
    const dx=b[0]-a[0],dy=b[1]-a[1],px=p[0]-a[0],py=p[1]-a[1];
    const area=dx*py-dy*px;
    return {area,point:p,side:area/gap,gap,along:(dx*px+dy*py)/gap,time:span.from+u*(span.to-span.from)};
  }
  const start=measure(spans[0],0), end=measure(spans.at(-1),1), entrySign=Math.sign(start.side);
  if (Math.abs(start.side)<.25 || end.side*entrySign>-.25 || gate.side(end.point)*entrySign>-.25) return null;
  let sign=entrySign, intersection;
  for (const span of spans) {
    const roots=animationRoots(u=>measure(span,u).area);
    const cuts=[0,...roots.filter(u=>u>0 && u<1),1].sort((a,b)=>a-b);
    for (let j=1;j<cuts.length;j++) {
      if (cuts[j]-cuts[j-1]<1e-9) continue;
      const middle=measure(span,(cuts[j-1]+cuts[j])/2);
      if (Math.abs(middle.area)<1e-9) continue;
      const next=Math.sign(middle.area);
      if (next===sign) continue;
      const at=measure(span,cuts[j-1]);
      const {openMin,openMax,edgeClearance}=elevatorSpacing;
      if (intersection || at.gap<openMin || at.gap>openMax || at.along<edgeClearance ||
          at.along>at.gap-edgeClearance) return null;
      intersection={point:at.point,entrySign,time:at.time};
      sign=next;
    }
  }
  return intersection;
}

function tacticGateShape(play, { screeners, defender, screenIndex }, receiver, catchIndex, timeline, locked, throughFrames) {
  const { frames } = play;
  const length = tacticCourtLength(play.court);
  const position = (frame, id) => tacticMeterPosition(frame, id, length);
  const inCourt = ([x, y]) => x >= 0 && x <= length && y >= 0 && y <= tacticCourtWidth;
  const { openMin, openMax, openDrift, contraction, closedMin, closedMax, defenderMin, defenderMax } = elevatorSpacing;
  const actors = { screenFrameId: frames[screenIndex].id, screeners, defender };
  let furthest = { level: 0, actual: actors };
  for (let throughIndex = Math.max(1,locked); throughIndex < screenIndex; throughIndex++) {
    if (throughFrames && throughFrames.at(-1)!==frames[throughIndex].id) continue;
    const start=throughFrames ? frames.findIndex(frame=>frame.id===throughFrames[0]) : throughIndex;
    if (start<Math.max(1,locked) || start>throughIndex) continue;
    const [before, through] = [frames[start - 1], frames[throughIndex]];
    const open = tacticGateSegment(before, screeners, length);
    const trajectory=id=>frames.slice(start,throughIndex+1).flatMap((frame,j)=>
      tacticMeterRoute(frames[start+j-1],frame,id,length));
    const route = trajectory(receiver);
    const stillOpen = screeners.every(id => trajectory(id)
      .every(point => inCourt(point) && tacticDistance(point, position(before, id)) <= openDrift));
    const crossing = stillOpen && open.gap >= openMin && open.gap <= openMax && route.every(inCourt) &&
      tacticCrossingPoint(play,timeline,start,screeners,receiver,open,throughIndex);
    const measured = { ...actors, openFrameId: before.id, throughFrameId: through.id,
      openGapMeters: open.gap, gateEndpointsMeters: [open.a, open.b], cutterPathMeters: route };
    if (!crossing) {
      if (furthest.level === 0) furthest = { level: 0, actual: measured };
      continue;
    }
    const cut = { ...measured, crossingPointMeters: crossing.point, crossingTime: crossing.time };
    if (furthest.level < 1) furthest = { level: 1, actual: cut };
    for (let closeIndex = throughIndex + 1; closeIndex <= screenIndex; closeIndex++) {
      const close = tacticGateSegment(frames[closeIndex], screeners, length);
      const closeOutcome = { ...cut, closeFrameId: frames[closeIndex].id, closedGapMeters: close.gap,
        contractionMeters: open.gap - close.gap };
      if (furthest.level === 1) furthest = { level: 1, actual: closeOutcome };
      const closeAlong = [open.along(close.a), open.along(close.b)];
      const closesInPlace = inCourt(close.a) && inCourt(close.b) && closeAlong[0] >= -openDrift &&
        closeAlong[1] <= open.gap + openDrift && closeAlong[1] > closeAlong[0] && Math.abs(open.side(close.center)) <= 0.8;
      const heldUntilMarked = frames.slice(closeIndex + 1, screenIndex + 1).every((frame, index) =>
        screeners.every((id, side) => tacticMeterRoute(frames[closeIndex + index], frame, id, length)
          .every(point => tacticDistance(point, side === 0 ? close.a : close.b) <= openDrift)));
      if (!closesInPlace || !heldUntilMarked || close.gap < closedMin || close.gap > closedMax ||
        open.gap - close.gap < contraction) continue;
      const { entrySign } = crossing;
      const receiverStaysPastGate = frames.slice(throughIndex + 1, catchIndex + 1).every((frame, index) =>
        tacticMeterRoute(frames[throughIndex + index], frame, receiver, length)
          .every(point => inCourt(point) && open.side(point) * entrySign < -0.2));
      if (!defender) return {level:2,actual:closeOutcome};
      const chase = position(frames[closeIndex], defender);
      const depth = close.side(chase) * entrySign;
      const alignment = close.along(chase);
      const chaseStayedBehind = frames.slice(start, closeIndex + 1).every((frame, index) =>
        tacticMeterRoute(frames[start + index - 1], frame, defender, length)
          .every(point => inCourt(point) && open.side(point) * entrySign > 0));
      const guard = { ...closeOutcome, defenderApproachMeters: depth, defenderAlongGateMeters: alignment,
        entrySideSign: entrySign, defenderStayedOnEntrySide: chaseStayedBehind, receiverStayedOnExitSide: receiverStaysPastGate };
      if (furthest.level < 2) furthest = { level: 2, actual: guard };
      if (receiverStaysPastGate && chaseStayedBehind && depth >= defenderMin && depth <= defenderMax &&
        alignment >= -0.6 && alignment <= close.gap + 0.6) return { level: 3, actual: guard };
    }
  }
  return furthest;
}

function tacticElevatorGate(play, actions, terminalShot, requirements, {cross,screen,eventFrames,locked,timeline}) {
  const requested=[...(requirements.requiredActions ?? []), ...(requirements.actionOrder ?? [])];
  const requestedShot=requested.findLast(action=>tacticShots.has(tacticCanonicalKind(action)) && action.player);
  const requiredScreens=requested.filter(action=>action.kind==='screen');
  // The person running through the opening need not be the final shooter.
  const receiver=cross?.actors.player ?? requiredScreens.find(action=>action.target)?.target ??
    requestedShot?.player ?? terminalShot?.action.player ?? null;
  const designated=new Set([...requiredScreens.filter(action=>!action.target || action.target===receiver)
    .map(action=>action.player).filter(Boolean),...(cross?.actors.by ?? [])]);
  const shooter=terminalShot?.action.player ?? null;
  const finalShotMatches=terminalShot && (!requestedShot || tacticRequiredMatch(terminalShot,requestedShot));
  const transfers=actions.filter(({action,index})=>index>=locked && index<terminalShot?.index && tacticBallActions.has(action.kind));
  const catchEntry=finalShotMatches && transfers.findLast(({action})=>action.kind==='pass' && action.target===receiver);
  const relay=catchEntry ? transfers.filter(entry=>entry.index>catchEntry.index) : [];
  const connected=catchEntry && relay.every(({action},i)=>action.kind==='pass' &&
    action.player===(i ? relay[i-1].action.target : receiver)) && (relay.at(-1)?.action.target ?? receiver)===shooter;
  const screenFrames=connected ? play.frames.slice(1,catchEntry.index+1).map((frame,index)=>{
    const before=play.frames[index];
    const screens=frame.actions.filter(({kind,player,target})=>kind==='screen' &&
      target===receiver && player!==before.ball && player!==frame.ball);
    return {frameId:frame.id,index:index+1,screens};
  }).filter(item=>item.index>=locked && item.screens.length &&
    (!screen || eventFrames?.[screen.id]?.includes(item.frameId))) : [];
  const expected='指定两位队友为同一无球人开门，穿过后对同一追防者关门。接稳后本人出手或再传给投手。';
  const actual={receiver,shooter,catchFrameId:catchEntry?.frameId ?? null,shotFrameId:terminalShot?.frameId ?? null,
    requiredScreeners:[...designated],relayFrameIds:relay.map(entry=>entry.frameId)};
  const rule='geometry.elevator-gate';
  const pairs=screenFrames.flatMap(({index,screens})=>screens.flatMap((a,i)=>screens.slice(i+1)
    .filter(b=>a.player!==b.player && a.defender===b.defender && (!screen || a.defender===screen.actors.against))
    .map(b=>({screenIndex:index,screeners:[a.player,b.player],defender:a.defender}))));
  const measured=pairs.map(pair=>tacticGateShape(play,pair,receiver,catchEntry.index,timeline,locked,
    cross ? eventFrames?.[cross.id] ?? [] : undefined));
  const shapes=measured.filter(item=>[...designated].every(id=>item.actual.screeners.includes(id)));
  const geometry=shapes.find(({level})=>level===3) ?? shapes.reduce((best,item)=>
    !best || item.level>best.level ? item : best,null);
  if (geometry?.level===3) return {passed:true,record:{rule,frameId:geometry.actual.screenFrameId,
    expected,actual:{...actual,...geometry.actual}}};
  const substitute=measured.find(item=>item.level===3);
  if (substitute) return {passed:false,record:tacticIssue('geometry.elevator-actors',substitute.actual.screenFrameId,
    expected,{...actual,...substitute.actual})};
  if (geometry) {
    const problems = [
      ['crossing', '两位掩护人先站稳并相距 1.2–4.2 米，接球人的实际走位从门段内部穿过，再离开门线。'],
      ['closure', '接球人穿过后，两人原地收门至少 0.35 米，关门间距 0.45–1.65 米。'],
      ['pressure', '接球人关门后仍在出口侧，追防者仍从入口侧靠近，位于合门口附近。'],
    ];
    const [failure, expectation] = problems[geometry.level];
    return { passed: false, record: tacticIssue(`geometry.elevator-${failure}`, geometry.actual.screenFrameId,
      expectation, { ...actual, ...geometry.actual }) };
  }
  return { passed: false, record: tacticIssue(rule, catchEntry?.frameId ?? terminalShot?.frameId ?? play.frames.at(-1).id,
    expected, { ...actual, shooter: terminalShot?.action.player ?? null, screenFrames }) };
}

function tacticReleaseAt(play,timeline,index,action) {
  const phase=play.frames[index].ballEvent?.release ?? .55;
  const from=timeline.times[index-1];
  const time=from+(timeline.times[index]-from)*phase;
  const {x,y}=timeline.at(time).frame.players.find(person=>person.id===action.player);
  return {...tacticReleaseLocation([x,y],play.court,play.direction),time};
}

// Physical prohibitions are independent of the presence or absence of a screen label.
function tacticForbiddenClosure(play,timeline,locked,participants) {
  const offense=tacticRoster.slice(0,5);
  for (let i=Math.max(2,locked+1);i<play.frames.length;i++) {
    for (let a=0;a<offense.length;a++) for (const b of offense.slice(a+1)) {
      const screeners=[offense[a],b];
      const gap=tacticGateSegment(play.frames[i],screeners,tacticCourtLength(play.court)).gap;
      if (gap<elevatorSpacing.closedMin || gap>elevatorSpacing.closedMax) continue;
      for (const cutter of offense.filter(id=>!screeners.includes(id))) {
        if (participants && (cutter!==participants[2] || !screeners.every(id=>participants.slice(0,2).includes(id)))) continue;
        const proof=tacticGateShape(play,{screeners,screenIndex:i},cutter,i,timeline,locked);
        // Level two already proves a physical closure. A missing defender cannot hide it.
        if (proof.level>=2) return {frameId:play.frames[i].id,screeners,cutter,crossingTime:proof.actual.crossingTime};
      }
    }
  }
}

export function tacticZoneMatches(zone,point,length,direction) {
  const [x,y]=attackAxes(point,length,direction);
  const side=zone?.startsWith('left_') ? -1 : zone?.startsWith('right_') ? 1 : 0;
  const depth=length-x;
  if (side && (y-7.5)*side<=0) return false;
  switch (zone?.replace(/^(?:left|right)_/,'')) {
    case 'corner': return depth<=4.3 && Math.min(y,15-y)<=2;
    case 'wing': return depth>=3 && depth<=10.5 && Math.abs(y-7.5)>2;
    case 'top': return depth>=6 && Math.abs(y-7.5)<=3;
    case 'elbow': return depth>=4.3 && depth<=7.3 && Math.abs(y-7.5)<=4;
    case 'paint': return depth<=5.8 && Math.abs(y-7.5)<=2.45;
    case 'rim': return Math.hypot(depth-1.575,y-7.5)<=2.5;
    case 'perimeter': return Math.hypot(depth-1.575,y-7.5)>=5.5;
    case 'backcourt': return length===28 && x<=14;
    case 'sideline': return Math.min(y,15-y)<2;
    default: return !zone || zone==='auto';
  }
}

// Event ids locate intervals. The measurements below come from the compiled player,
// not from the solver's success flag, suggested coordinates or prose.
function tacticEventProofs(play, timeline, plan, eventFrames, locked, checks, issues) {
  const {frames}=play, {times}=timeline;
  const length=tacticCourtLength(play.court);
  const position=(i,id)=>tacticMeterPosition(timeline.at(times[i]).frame,id,length);
  const rim=tacticMetricRim(length,play.direction);
  const bindings=new Map();
  if (!Array.isArray(plan.events) || !plan.events.length || ['court','direction'].some(k=>plan[k] && plan[k]!==play[k])) {
    issues.push(tacticIssue('proof.plan',frames[0].id,'事件和场型必须与本稿一致。',{court:play.court,direction:play.direction}));
    return;
  }
  for (const event of plan.events) {
    const ids=eventFrames?.[event.id];
    const indices=Array.isArray(ids) ? ids.map(id=>frames.findIndex(f=>f.id===id)) : [];
    const state=['hold','space'].includes(event.kind);
    const min=state ? Math.max(0,locked-1) : Math.max(1,locked);
    if (bindings.has(event.id) || !event.actors || Object.values(event.actors).flat().some(id=>!tacticPlayer(id)) ||
        !indices.length || indices.some((index,k)=>index<min || (k && index!==indices[k-1]+1))) {
      issues.push(tacticIssue('proof.binding',ids?.[0],'每个事件引用同一版本中连续、可用的帧及真实在场球员。',{eventId:event.id,ids}));
      continue;
    }
    const start=indices[0], end=indices.at(-1), before=Math.max(0,start-1);
    bindings.set(event.id,{event,start,end,before,indices,ids,from:times[before],to:times[end]});
  }
  for (const bound of bindings.values()) {
    const {event,start,end,before,indices,ids,from,to}=bound;
    const {kind,actors:a,id}=event;
    const expected={eventId:id,kind,actors:a,zone:event.zone,finish:event.finish};
    const actual={eventId:id,frameIds:ids,timeRange:[from,to],actors:a,requires:event.requires ?? []};
    const frameId=frames[end].id;
    const after=(event.after ?? []).every(key=>bindings.has(key) && bindings.get(key).end<start);
    const parallel=(event.with ?? []).every(key=>{
      const other=bindings.get(key);
      return other && key!==id && Math.max(from,other.from)<Math.min(to,other.to);
    });
    if (!after || !parallel) {
      issues.push(tacticIssue('proof.order',frameId,{...expected,after:event.after,with:event.with},actual));
      continue;
    }
    const at=(p,i=end)=>position(i,p);
    const moved=p=>indices.reduce((sum,i)=>sum+animationSpans(play,timeline,i,[p]).reduce((s,span)=>
      s+tacticDistance(span.point(p,0),span.point(p,1)),0),0);
    const has=(i,action)=>frames[i].actions.some(item=>tacticRequiredMatch({action:item},action));
    const p=a.player, target=a.against;
    const distance=(x,y,i=end)=>tacticDistance(at(x,i),at(y,i));
    let verified=false;
    let zonePlayer=p ?? a.to;
    switch (kind) {
      case 'hold':
        actual.holder=frames[end].ball;
        verified=actual.holder===p;
        break;
      case 'space':
        actual.gapMeters=distance(...a.by);
        verified=actual.gapMeters>=.45;
        break;
      case 'cross_between': {
        const open=tacticGateSegment(frames[before],a.by,length);
        const stable=indices.every(index=>a.by.every(actor=>tacticMeterRoute(frames[index-1],frames[index],actor,length)
          .every(q=>tacticDistance(q,at(actor,before))<=elevatorSpacing.openDrift)));
        const crossing=stable && tacticCrossingPoint(play,timeline,start,a.by,p,open,end);
        if (crossing) {
          actual.crossingTime=crossing.time;
          actual.crossingPointMeters=crossing.point;
          verified=true;
        }
        break;
      }
      case 'screen': {
        actual.distances=a.by.map(player=>distance(player,target));
        verified=indices.some(i=>a.by.every(player=>has(i,{kind,player,target:a.for,defender:target}) &&
          distance(player,target,i)<=3 && (!play.animationVersion || play.screens?.some(s=>
            s.by===player && s.against===target && s.beneficiary===a.for && s.to>s.from && Math.abs(s.from-times[i])<1e-6))));
        break;
      }
      case 'receive':
        verified=frames[end].ball===p && frames[end].actions.some(action=>action.kind==='pass' && action.target===p);
        break;
      case 'pass': case 'shot': {
        const shot=kind==='shot';
        const actor=shot ? p : a.from;
        const finish=event.finish==='unspecified' ? undefined : event.finish;
        const transfer=frames[end].ballEvent;
        const phase=transfer?.release ?? (shot ? .55 : .2);
        const contact=transfer?.contact ?? 1;
        const delta=times[end]-times[end-1];
        actual.release=times[end-1]+delta*phase;
        actual.contact=times[end-1]+delta*contact;
        actual.from=timeline.at(times[end-1]).frame.ball;
        actual.to=timeline.at(actual.contact).frame.ball;
        const flight=timeline.at((actual.release+actual.contact)/2).frame;
        verified=actual.from===actor && actual.to===(shot ? null : a.to) && !flight.ball && !!flight.flying &&
          has(end,{kind,player:actor,target:a.to,finish});
        if (shot) actual.releaseMeters=tacticReleaseAt(play,timeline,end,{player:p}).positionMeters;
        break;
      }
      case 'trap': {
        const [defender,partner]=a.defenders;
        const proof=measureTrap(play,timeline,{attacker:target,defender,partner},start,end);
        actual.intervals=proof.intervals;
        verified=proof.passed;
        break;
      }
      case 'switch': {
        const [d,b]=a.defenders,[u,v]=a.attackers;
        const task=play.responsibilities?.find(t=>t.kind==='switch' && ids.includes(t.frameId) &&
          ((t.defender===d && t.partner===b && t.attacker===u && t.fromAttacker===v) ||
           (t.defender===b && t.partner===d && t.attacker===v && t.fromAttacker===u)));
        const settled=frames.findIndex(f=>f.id===task?.establishedFrameId);
        const old=i=>[distance(d,v,i),distance(b,u,i)], next=i=>[distance(d,u,i),distance(b,v,i)];
        const cost=values=>values[0]+values[1];
        actual.before=old(before);
        actual.established=settled>=0 ? next(settled) : null;
        const change=play.responsibilities?.find(t=>t!==task && [t.partner,t.defender].some(w=>a.defenders.includes(w)) &&
          frames.findIndex(f=>f.id===t.frameId)>settled);
        const stop=change ? frames.findIndex(f=>f.id===change.frameId) : frames.length;
        verified=task && settled>=start && cost(actual.before)<cost(next(before)) &&
          actual.established.every(m=>m<=2.25) && frames.slice(settled,stop).every((_,i)=>
            cost(next(i+settled))<cost(old(i+settled)));
        break;
      }
      case 'guard': case 'chase': case 'help': case 'recover': case 'hedge': case 'drop': case 'over': case 'under': {
        const [x,y]=at(p,before),[u,v]=at(p),[a,b]=at(target);
        const advance=(u-x)*(a-x)+(v-y)*(b-y);
        actual.direction=advance;
        actual.distance=distance(p,target);
        actual.pathMeters=moved(p);
        if (kind==='drop') verified=actual.distance>1.6 && tacticDistance([a,b],rim)-tacticDistance([u,v],rim)>=1;
        else if (kind==='guard') verified=actual.distance<=2.7;
        else if (kind==='under' || kind==='over') verified=actual.pathMeters>.1 && indices.some(i=>has(i,{kind,player:p}));
        else verified=actual.pathMeters>.05 && advance>0 && actual.distance<=(kind==='chase'?5:3);
        break;
      }
      case 'move': case 'clear': case 'cut': case 'dribble': case 'roll': case 'pop': case 'stop':
        actual.pathMeters=moved(p);
        verified=kind==='stop' ? actual.pathMeters<=.05 : actual.pathMeters>.05;
        if (kind==='dribble') verified &&= frames[before].ball===p && indices.every(i=>frames[i].ball===p);
        if (['dribble','roll','pop'].includes(kind)) verified &&= indices.some(i=>has(i,{kind,player:p}));
        if (kind==='roll') verified &&= tacticDistance(at(p),rim)<tacticDistance(at(p,before),rim);
        if (kind==='pop') verified &&= tacticDistance(at(p),rim)>tacticDistance(at(p,before),rim);
        break;
    }
    if (zonePlayer && event.zone && event.zone!=='auto') {
      actual.zonePoint=actual.releaseMeters ?? at(zonePlayer);
      verified &&= tacticZoneMatches(event.zone,actual.zonePoint,length,play.direction);
    }
    const record=tacticIssue('proof.'+kind,frameId,expected,actual);
    (verified ? checks : issues).push(record);
  }
}

function tacticMatchActors(actual,expected) {
  return Object.entries(expected).every(([role,value])=>Array.isArray(value) ?
    Array.isArray(actual[role]) && value.every(id=>actual[role].includes(id)) : actual[role]===value);
}

// Intersect actual paths with zone boundaries. A traversal of a forbidden area
// counts even when both of the bounding decision frames are outside the area.
function tacticVisitsZone(play,timeline,index,id,zone) {
  const length=tacticCourtLength(play.court);
  const inside=point=>tacticZoneMatches(zone,point,length,play.direction);
  if (!index) return inside(tacticMeterPosition(play.frames[0],id,length));
  return animationSpans(play,timeline,index,[id]).some(span=>{
    const coords=t=>attackAxes(span.point(id,t),length,play.direction);
    const [x,y]=coords(0),[u,v]=coords(1);
    const cuts=[0,1];
    if (u!==x) for (const depth of [3,4.3,5.8,6,7.3,10.5,14]) cuts.push((length-depth-x)/(u-x));
    if (v!==y) for (const line of [2,3.5,4.5,5.05,5.5,7.5,9.5,9.95,10.5,11.5,13]) cuts.push((line-y)/(v-y));
    for (const radius of [2.5,5.5]) cuts.push(...animationRoots(t=>{
      const [a,b]=coords(t);
      return (a-length+1.575)**2+(b-7.5)**2-radius**2;
    }));
    const sorted=cuts.filter(t=>t>=0 && t<=1).sort((a,b)=>a-b);
    return sorted.some((t,i)=>inside(span.point(id,t)) || i>0 && inside(span.point(id,(t+sorted[i-1])/2)));
  });
}

function tacticClaimProofs(play,timeline,claims,locked,checks,issues) {
  const {frames}=play, length=tacticCourtLength(play.court);
  const scope=frames.map((_,i)=>i).filter(i=>i>=locked);
  const byId=new Map(), facts=[];
  const add=(kind,actors,i,detail={})=>facts.push({kind,actors,frameId:frames[i].id,index:i,...detail});
  const pos=(i,id)=>tacticMeterPosition(frames[i],id,length);
  for (const record of checks.filter(c=>c.rule.startsWith('proof.'))) {
    const {eventId,kind,actors,finish}=record.expected;
    add(kind,actors,frames.findIndex(f=>f.id===record.frameId),{eventId,finish});
  }
  for (const i of scope) {
    const frame=frames[i];
    if (frame.ball) add('hold',{player:frame.ball},i);
    for (const action of frame.actions) {
      const {kind,player,target,defender,finish}=action;
      if (kind==='pass') {
        add('pass',{from:player,to:target},i);
        add('receive',{player:target},i);
      } else if (tacticShots.has(kind)) add('shot',{player},i,{finish});
      else if (kind==='screen') add(kind,{by:[player],for:target,against:defender},i);
      else if (tacticMovement.has(kind)) add(kind,{player},i);
    }
  }
  function evidence(value,negative) {
    const {kind,actors:a,participants:p,relation}=value;
    if (value.court || value.direction) return ['court','direction'].some(k=>value[k]===play[k]) ? [{frameId:frames[0].id}] : [];
    if (value.zone) {
      const matches=scope.filter(i=>negative ? tacticVisitsZone(play,timeline,i,value.player,value.zone) :
        tacticZoneMatches(value.zone,pos(i,value.player),length,play.direction));
      return matches.map(index=>({frameId:frames[index].id,index}));
    }
    if (value.before) {
      const before=byId.get(value.before) ?? [], then=byId.get(value.then) ?? [];
      const prior=before.find(f=>then.some(g=>g.index>f.index));
      return prior ? [prior,then.find(g=>g.index>prior.index)] : [];
    }
    if (relation==='gap_then_close') {
      if (negative) {
        const match=tacticForbiddenClosure(play,timeline,locked,p);
        return match ? [match] : [];
      }
      const gate=checks.find(c=>c.rule==='geometry.elevator-gate' &&
        c.actual.receiver===p[2] && p.slice(0,2).every(id=>c.actual.screeners.includes(id)));
      return gate ? [gate,...facts.filter(f=>(f.kind==='screen' && f.frameId===gate.actual.screenFrameId ||
        f.kind==='cross_between' && f.frameId===gate.actual.throughFrameId) && p.slice(0,2).every(id=>f.actors.by.includes(id)))] : [];
    }
    if (relation==='catch_and_shoot') {
      const shots=facts.filter(f=>f.kind==='shot' && f.actors.player===p[0]);
      return shots.flatMap(shot=>{
        const reception=facts.findLast(f=>f.index<shot.index && f.kind==='receive' && f.actors.player===p[0]);
        if (!reception || frames.slice(reception.index+1,shot.index).some(frame=>frame.ball!==p[0] ||
            frame.actions.some(action=>action.kind==='dribble' && action.player===p[0]))) return [];
        const origin=tacticReleaseAt(play,timeline,shot.index,{player:p[0]}).positionMeters;
        return tacticDistance(pos(reception.index,p[0]),origin)<=.5 ? [reception,shot] : [];
      });
    }
    if (relation==='switch_after_screen') return facts.filter(f=>f.kind==='switch' && facts.some(prev=>
      prev.kind==='screen' && prev.index<f.index && f.actors.defenders.includes(prev.actors.against) &&
      p.every(id=>Object.values(prev.actors).flat().includes(id) || Object.values(f.actors).flat().includes(id))));
    if (relation==='inside_out') return facts.filter(f=>f.kind==='pass' && p.every(id=>[f.actors.from,f.actors.to].includes(id)) &&
      tacticZoneMatches('paint',pos(f.index-1,f.actors.from),length,play.direction) &&
      tacticZoneMatches('perimeter',pos(f.index,f.actors.to),length,play.direction));
    if (!kind || !a) return [];
    if (negative && kind==='move') return scope.filter(i=>i>0 && animationSpans(play,timeline,i,[a.player])
      .some(span=>tacticDistance(span.point(a.player,0),span.point(a.player,1))>.001)).map(i=>({frameId:frames[i].id,index:i}));
    if (negative && kind==='trap' && a.against && a.defenders) {
      const [defender,partner]=a.defenders;
      const proof=measureTrap(play,timeline,{attacker:a.against,defender,partner},locked,frames.length-1);
      if (proof.passed) return [{interval:proof.interval,actors:a}];
    }
    if (negative && kind==='cross_between' && a.by && a.player) return scope.filter(i=>i>0 &&
      tacticCrossingPoint(play,timeline,i,a.by,a.player,tacticGateSegment(frames[i-1],a.by,length)))
      .map(i=>({frameId:frames[i].id,index:i}));
    return facts.filter(f=>(f.kind===kind || kind==='cut' && f.kind==='cross_between') && tacticMatchActors(f.actors,a) &&
      (!value.finish || value.finish==='unspecified' || value.finish===f.finish) &&
      (kind!=='switch' || !a.attackers || !a.defenders ||
        a.defenders.every((id,i)=>a.attackers[i]===f.actors.attackers[f.actors.defenders.indexOf(id)])));
  }
  for (const claim of [...claims].sort((a,b)=>Number(!!a.value.before)-Number(!!b.value.before))) {
    if (claim.force==='delegated') continue;
    const negative=claim.force==='must_not';
    const matches=evidence(claim.value,negative);
    byId.set(claim.id,matches);
    const actual={claimId:claim.id,eventIds:[...new Set(matches.map(f=>f.eventId).filter(Boolean))],
      frameIds:[...new Set(matches.map(f=>f.frameId).filter(Boolean))],observed:!!matches.length};
    (negative===actual.observed ? issues : checks).push(tacticIssue(negative?'claim.forbidden':'claim.required',
      actual.frameIds[0] ?? frames.at(-1).id,{claimId:claim.id,value:claim.value},actual));
  }
}

function tacticConstraints(play, requirements, locked, eventPlan, eventFrames) {
  const timeline = createTimeline(play);
  const issues = [];
  const checks = [];
  const frameId = play.frames.at(-1).id;
  const actions = play.frames.flatMap((frame, index) => frame.actions.map(action => ({ frameId: frame.id, index, action })));
  // A checked assignment belongs to a coverage event. It need not add a second
  // movement arrow to the same player in order to satisfy a coaching constraint.
  for (const task of play.responsibilities ?? []) {
    if (task.kind!=='switch') continue;
    const frame=task.establishedFrameId || task.frameId;
    const index=play.frames.findIndex(item=>item.id===frame);
    if (index<0) continue;
    actions.push({ frameId:frame,index,action:{kind:'defend',player:task.defender,target:task.attacker} });
    if (task.partner && task.fromAttacker) {
      actions.push({ frameId:frame,index,action:{kind:'defend',player:task.partner,target:task.fromAttacker} });
    }
  }
  actions.sort((a,b)=>a.index-b.index);
  const present = ({ kind, player, target, defender, finish }) => ({ kind, player, target, defender, finish });
  for (const field of ['court', 'direction']) {
    const expected = requirements[field];
    if (expected != null) {
      if (expected !== play[field]) issues.push(tacticIssue(`constraint.${field}`, play.frames[0].id, expected, play[field]));
      else checks.push({ rule: `constraint.${field}`, expected, actual: play[field] });
    }
  }
  if (requirements.openingBall != null) {
    const initial = play.frames[0];
    const expected = requirements.openingBall;
    if (expected !== initial.ball) issues.push(tacticIssue('constraint.opening-ball', initial.id, expected, initial.ball));
    else checks.push({ rule: 'constraint.opening-ball', frameId: initial.id, expected, actual: initial.ball });
  }
  for (const expected of requirements.requiredActions ?? []) {
    const match = actions.find(entry => tacticRequiredMatch(entry, expected));
    if (match) checks.push({ rule: 'constraint.required', frameId: match.frameId, expected, actual: present(match.action) });
    else {
      const actual = actions.find(entry => tacticCanonicalKind(expected) === entry.action.kind);
      issues.push(tacticIssue('constraint.required', actual?.frameId ?? frameId, expected, actual && present(actual.action)));
    }
  }
  for (const expected of requirements.forbiddenActions ?? []) {
    const match = actions.find(entry => tacticRequiredMatch(entry, expected));
    if (match) issues.push(tacticIssue('constraint.forbidden', match.frameId, { absent: expected }, present(match.action)));
    else checks.push({ rule: 'constraint.forbidden', expected: { absent: expected }, actual: 'absent' });
  }
  const elevator = tacticHasElevator(requirements);
  let last = -1;
  let prior;
  for (const expected of requirements.actionOrder ?? []) {
    const parallelScreens = elevator && expected.kind === 'screen' && prior?.kind === 'screen' && expected.player && prior.player &&
      expected.player !== prior.player && expected.target && expected.target === prior.target;
    const match = actions.find(entry => (entry.index > last || parallelScreens && entry.index === last) && tacticRequiredMatch(entry, expected));
    if (match) {
      checks.push({ rule: 'constraint.order', frameId: match.frameId, expected, actual: present(match.action) });
      last = match.index;
      prior = expected;
    } else {
      const actual = actions.find(entry => tacticRequiredMatch(entry, expected));
      issues.push(tacticIssue('constraint.order', actual?.frameId ?? frameId, { action: expected, after: play.frames[last]?.id },
        actual ? { action: present(actual.action), at: actual.frameId } : null));
    }
  }
  const terminalShot = actions.findLast(entry => tacticShots.has(entry.action.kind));
  const cross=eventPlan?.events?.find(event=>event.kind==='cross_between');
  const screen=cross && eventPlan.events.find(event=>event.kind==='screen' && event.actors.for===cross.actors.player &&
    cross.actors.by.every(id=>event.actors.by.includes(id)));
  if (elevator || cross && screen) {
    // A preserved gate may start before the revision anchor. Only an explicitly
    // requested new crossing must be proved entirely by the replacement suffix.
    const newCrossing=cross || requirements.claims?.some(c=>c.force==='must' && c.value.relation==='gap_then_close');
    const { passed, record } = tacticElevatorGate(play,actions,terminalShot,requirements,
      {cross,screen,eventFrames,locked:newCrossing?locked:0,timeline});
    (passed ? checks : issues).push(record);
  }
  if (requirements.geometry?.includes('forbid_gap_then_close') &&
      !requirements.claims?.some(c=>c.force==='must_not' && c.value.relation==='gap_then_close')) {
    const forbidden=tacticForbiddenClosure(play,timeline,locked);
    (forbidden ? issues : checks).push(tacticIssue('constraint.forbidden',forbidden?.frameId ?? frameId,
      {absent:'gap_then_close'},forbidden ?? 'absent'));
  }
  if (eventPlan) tacticEventProofs(play,timeline,eventPlan,eventFrames,locked,checks,issues);
  if (requirements.claims?.length) tacticClaimProofs(play,timeline,requirements.claims,locked,checks,issues);
  for (const detail of requirements.geometry ?? []) {
    const match=/^(o[1-5])往([左右])突破$/.exec(detail);
    if (!match) continue;
    const [,player,side]=match, sign=side==='右' ? 1 : -1;
    const from=Array.isArray(requirements.suffixGeometry) && !requirements.suffixGeometry.includes(detail)?0:locked;
    const runs=actions.filter(entry=>entry.index>=from && entry.action.kind==='dribble' && entry.action.player===player)
      .map(({index,frameId})=>{
        const point=i=>{
          const length=tacticCourtLength(play.court);
          return attackAxes(tacticMeterPosition(timeline.at(timeline.times[i]).frame,player,length),length,play.direction);
        };
        const [x,y]=point(index-1),[u,v]=point(index);
        return {frameId,player,advance:u-x,lateral:v-y};
      });
    const found=runs.find(run=>run.lateral*sign>.05);
    (found ? checks : issues).push(tacticIssue('geometry.drive-direction',found?.frameId ?? runs[0]?.frameId ?? frameId,
      detail,found ?? runs));
  }
  const cornerRequired = (requirements.geometry ?? []).some(detail => detail.includes('底角'));
  const checkedFinishes = actions.filter(({ action, index }) => index >= locked && tacticShots.has(action.kind) &&
    ['three', 'layup'].includes(action.finish));
  for (const entry of checkedFinishes) {
    const location = tacticReleaseAt(play,timeline,entry.index,entry.action);
    if (entry.action.finish === 'layup') {
      const expected = '场内且距进攻篮筐不超过 2.5 米的上篮出手点';
      if (!location.onCourt || location.rimDistance > 2.5) {
        const actual = { ...location, player: entry.action.player, releaseFromFrameId: play.frames[entry.index - 1].id };
        issues.push(tacticIssue('geometry.layup-release', entry.frameId, expected, actual));
      } else checks.push({ rule: 'geometry.layup-release', frameId: entry.frameId, expected, actual: location });
      continue;
    }
    const actual = tacticThreePointRelease(location);
    const corner = entry === terminalShot && cornerRequired;
    const expected = corner ? '底角内的三分线外出手点' : '场内三分线外出手点';
    if (!actual.outside || (corner && !actual.corner)) issues.push(tacticIssue('geometry.three-point-release', entry.frameId, expected, actual));
    else checks.push({ rule: 'geometry.three-point-release', frameId: entry.frameId, expected, actual });
  }
  return { issues, checks };
}

function tacticCandidate(proposal, source, anchor) {
  const suffix = proposal.mode === 'replace_suffix';
  if (proposal.mode !== 'create' && !suffix) return tacticReject(tacticIssue('candidate.mode', null, ['create', 'replace_suffix'], proposal.mode));
  if (!suffix && (source || anchor)) return tacticReject(tacticIssue('candidate.mode', anchor?.id, 'replace_suffix', proposal.mode));
  const keys = suffix ? ['mode', 'frames', 'coverage', 'subactions', 'coordinateSpace']
    : ['mode', 'title', 'description', 'category', 'tags', 'court', 'direction', 'frames', 'coverage', 'subactions', 'coordinateSpace'];
  const unknown = tacticKeys(proposal, keys);
  if (unknown.length) return tacticReject(tacticIssue(suffix ? 'suffix.scope' : 'candidate.fields', anchor?.id, keys, unknown));
  let prefix = [];
  let decisions=0;
  if (suffix) {
    const index = Array.isArray(source?.frames) ? source.frames.findIndex(frame => frame?.id === anchor?.id) : -1;
    if (index === -1 || JSON.stringify(source.frames[index]) !== JSON.stringify(anchor)) {
      return tacticReject(tacticIssue('suffix.anchor', anchor?.id, '使用选中版本的原始锚点', anchor?.id));
    }
    prefix = source.frames.slice(0, index + 1);
    decisions = source.decisionFrameIds?.indexOf(anchor.id)+1 || prefix.length;
    if (decisions >= 7 || (source.decisionFrameIds&&!source.decisionFrameIds.includes(anchor.id))) {
      return tacticReject(tacticIssue('suffix.budget', anchor.id, source.decisionFrameIds
        ? '请选择更早的决策帧或新建战术' : '请改选更早的帧或新建战术', { locked: decisions, max: 7 }));
    }
  }
  const meta = suffix ? source : proposal;
  if (!Array.isArray(proposal.frames) || proposal.frames.length < (suffix ? 1 : 3) ||
      decisions + proposal.frames.length < 3 || decisions + proposal.frames.length > 7 || prefix.length+proposal.frames.length>25) {
    return tacticReject(tacticIssue('candidate.frame-count', anchor?.id, { combined: '3–7', minimumNew: suffix ? 1 : 3 },
      { locked: prefix.length, submitted: proposal.frames?.length }));
  }
  if (!tacticCourts.includes(meta.court) || !tacticDirections.includes(meta.direction)) {
    return tacticReject(tacticIssue('candidate.court', anchor?.id, { court: tacticCourts, direction: tacticDirections },
      { court: meta.court, direction: meta.direction }));
  }
  if (!tacticText(meta.title, 75) || !tacticText(meta.description, 240) || !tacticCategories.includes(meta.category) ||
      !Array.isArray(meta.tags) || meta.tags.length > 6 || !meta.tags.every(tag => tacticText(tag, 20))) {
    return tacticReject(tacticIssue('candidate.description', anchor?.id, '有效的名称、描述、分类和最多 6 个标签', meta.category));
  }
  return { meta, prefix };
}

function tacticRevisionText(play, locked) {
  const actions = play.frames.slice(locked).flatMap(frame => frame.actions);
  const pass = actions.findLast(action => action.kind === 'pass');
  const shot = actions.findLast(action => tacticShots.has(action.kind));
  const playerName = id => `${id[0] === 'o' ? '进攻' : '防守'} ${id[1]} 号`;
  const finishText = { layup: '上篮', three: '投三分', midrange: '中投', dunk: '扣篮' };
  const result = [
    pass && { action: pass, text: `${playerName(pass.player)}传给${playerName(pass.target)}` },
    shot && { action: shot, text: `${playerName(shot.player)}${finishText[shot.finish] ?? (shot.kind === 'pullup' ? '急停投篮' : '出手')}` },
  ].filter(Boolean).sort((a, b) => actions.indexOf(a.action) - actions.indexOf(b.action)).map(item => item.text);
  return {
    title: `${play.category} · ${result.join('，') || `第 ${locked} 帧后续编`}`,
    description: `保留来源战术的前 ${locked} 帧。${result.length ? `续编段${result.join('，')}。` : `随后重新编排 ${play.frames.length - locked} 帧。`}`,
  };
}

export function checkTactic(proposal, { requirements = {}, source, anchor, animation, animationIntent,templates,eventPlan,eventFrames } = {}) {
  if (!tacticObject(proposal)) return tacticReject(tacticIssue('candidate.shape', null, '新建战术或指定帧后的候选对象', null));
  const setup = tacticCandidate(proposal, source, anchor);
  if (setup.passed === false) return setup;
  const { meta, prefix } = setup;
  if (proposal.coordinateSpace !== undefined) {
    if (proposal.coordinateSpace !== 'attack-meters') return tacticReject(tacticIssue('candidate.coordinate-space', null,
      'attack-meters，或省略此字段使用球场图幅坐标。', proposal.coordinateSpace));
    const decoded = resolveAttackMeterFrames(proposal.frames, { ...meta, anchor });
    if (decoded.passed === false) return decoded;
    proposal = { ...proposal, frames: decoded.frames };
  }
  const useAnimation = animation && (!source || source.animationVersion);
  const hasSubactions = useAnimation && templates && Array.isArray(proposal.subactions) && proposal.subactions.length;
  const issues = [];
  const seen = new Set();
  let motion = false;
  let lastBallAction;
  let before;
  const frames = [...prefix, ...proposal.frames].map((raw, index) => {
    const locked = index < prefix.length;
    const frame = tacticFrame(raw, index, seen, issues, locked);
    if (!frame) return null;
    if (!before) {
      before = frame;
      return frame;
    }
    if (!locked && !(frame.t > before.t)) issues.push(tacticIssue('frame.time-order', frame.id, { after: before.t, previous: before.id }, frame.t));
    const actions = frame.actions.map(action => {
      if (locked && tacticObject(action)) {
        const { kind, player, target, defender, points, label, finish } = action;
        return tacticAction({ kind, player, target, defender, ...(!source.animationVersion?{points}:{}), label, finish }, frame, before, meta, issues);
      }
      return tacticAction(action, frame, before, meta, issues);
    }).filter(Boolean);
    const ballActions = actions.filter(action => tacticBallActions.has(action.kind));
    const movers = actions.filter(action => tacticMovement.has(action.kind));
    const moved = new Set(movers.map(action => action.player));
    if (ballActions.length > 1) {
      issues.push(tacticIssue('ball.event-count', frame.id, '每段至多一次球权事件', ballActions.map(action => action.kind)));
    }
    if (moved.size !== movers.length) {
      issues.push(tacticIssue('action.movement-count', frame.id, '每名球员每段至多一条移动线路', movers.map(action => action.player)));
    }
    if (!useAnimation && !ballActions.length && before.ball !== frame.ball) {
      issues.push(tacticIssue('ball.unexplained', frame.id, { ball: before.ball }, { ball: frame.ball }));
    }
    if (ballActions[0]?.kind === 'rebound' && !tacticShots.has(lastBallAction)) {
      issues.push(tacticIssue('ball.rebound-source', frame.id, '先有投篮离手，再收下篮板', lastBallAction));
    }
    lastBallAction = ballActions[0]?.kind ?? lastBallAction;
    motion ||= (useAnimation && before.ball !== frame.ball) ||
      actions.some(action => !tacticMovement.has(action.kind) || (before.positions && Array.isArray(action.via) &&
      action.via.some(point => tacticNumber(point?.x) && tacticNumber(point?.y) &&
        !tacticNear([point.x, point.y], [before.positions[action.player].x, before.positions[action.player].y])))) || (frame.positions && before.positions &&
      tacticRoster.some(id => {
        const a = frame.positions[id];
        const b = before.positions[id];
        return !tacticNear([a.x, a.y], [b.x, b.y]);
      }));
    before = frame;
    return { ...frame, actions };
  });
  if (!motion && !hasSubactions) issues.push(tacticIssue('candidate.motion', frames.at(-1)?.id, '至少有一段可演示的移动或有效动作', '全部站位与球权静止'));
  if (issues.length) return tacticReject(...issues);
  let compiled;
  try {
    compiled = normalizePlan({ ...meta, frames },{maximumFrames:source?.decisionFrameIds?25:7});
  } catch (error) {
    const issue=error.issue;
    return tacticReject(issue ? {...tacticIssue('candidate.compile',anchor?.id,issue.requirement, null),...issue} :
      tacticIssue('candidate.compile', anchor?.id, '可以由现有五对五播放器正常读取的候选', null));
  }
  const generated = compiled.frames.map((frame, index) => {
    const raw = frames[index];
    return { ...frame, id: raw.id, t: raw.t, actions: frame.actions.map((action, actionIndex) => {
      const finish = raw.actions[actionIndex]?.finish;
      return finish ? { ...action, finish } : action;
    }) };
  });
  let play = prefix.length ? { ...structuredClone(source), frames: [...structuredClone(prefix), ...generated.slice(prefix.length)] } :
    { ...compiled, frames: generated };
  if (source?.decisionFrameIds) {
    play.decisionFrameIds=play.frames.filter(frame=>frame.decision!==false).map(frame=>frame.id);
    const retained = new Set(prefix.map(frame=>frame.id));
    play.templateRefs = (source.templateRefs ?? []).filter(reference=>retained.has(reference.before));
  }
  if (useAnimation) {
    const grounded = { ...animationIntent };
    for (const field of ['court','direction','openingBall']) if (requirements[field]!=null) grounded[field]=requirements[field];
    try {
      const responsibilities=animationCoverageTasks(proposal.coverage,play.frames,grounded);
      if (responsibilities.some(task=>prefix.some(frame=>frame.id===task.frameId))) {
        return tacticReject(tacticIssue('suffix.coverage',anchor?.id,'新防守职责只能引用锚点之后的帧',proposal.coverage));
      }
      const expanded=expandGenerationTemplates(play,proposal.subactions,templates,prefix.length);
      play=compileAnimationDraft(expanded,{ source,locked:prefix.length,constraints:grounded,responsibilities });
    } catch (error) {
      return tacticReject(error.issue || {...tacticIssue('defense.coverage',anchor?.id,'有效的防守职责和后缀',error.message),message:error.message});
    }
  }
  if (prefix.length) {
    if (JSON.stringify(play.frames.slice(0,prefix.length))!==JSON.stringify(prefix)) {
      return tacticReject(tacticIssue('suffix.prefix',anchor.id,'锁定前缀逐字段不变。','编译改变了原帧。'));
    }
    Object.assign(play, tacticRevisionText(play, prefix.length));
  }
  const checks = useAnimation ? validateAnimation(play,{stage:'generation'}) : null;
  const unexplained = checks?.issues.find(issue=>issue.code==='ball.unexplained_transfer');
  if (unexplained) return tacticReject(unexplained);
  const constraints = tacticConstraints(play, requirements, prefix.length, eventPlan, eventFrames);
  const failedChecks = checks?.issues.filter(issue => issue.severity === 'error' || issue.severity === 'confirm' && !issue.confirmed) ?? [];
  if (constraints.issues.length || failedChecks.length) return tacticReject(...constraints.issues, ...failedChecks);
  if (useAnimation) {
    constraints.checks.push(...checks.rules);
    play.validation={fingerprint:checks.fingerprint,rules:checks.rules};
  }
  return { passed: true, issues: [], play, checks: constraints.checks };
}
