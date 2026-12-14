// Shared Agent plan validation and model configuration.
const roster = ['o1', 'o2', 'o3', 'o4', 'o5', 'd1', 'd2', 'd3', 'd4', 'd5'];
const movement = ['run', 'dribble', 'defend', 'over', 'under', 'roll', 'pop', 'stepback', 'baseline'];
const ballEvents = ['pass', 'shot', 'pullup', 'rebound'];
const actionKinds = [...movement, 'screen', 'pass', 'shot', 'pullup', 'boxout', 'rebound'];
const categories = ['挡拆', '半场进攻', '个人攻防', '边线球与底线球', '人盯人防守', '区域防守', '其他'];

export class GenerationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

class InvalidPlanError extends GenerationError {
  constructor(path, requirement, issue) {
    super(502, issue?.message || '模型结果缺少完整或一致的五对五战术，请重试。');
    this.issue = { path, requirement, ...issue };
  }
}

function assertData(valid, path, requirement) {
  if (!valid) throw new InvalidPlanError(path, requirement);
}

function shortText(value, limit, path) {
  assertData(typeof value === 'string' && value.trim(), path, '填写非空文字。');
  return value.trim().slice(0, limit);
}

function point(value, path) {
  assertData([value?.x, value?.y].every((axis) => Number.isFinite(axis) && axis >= 0 && axis <= 100), path, '填写 x、y 均在 0 至 100 之间的坐标。');
  return [value.x, value.y];
}

function playerOrNull(id, path) {
  assertData(id === null || roster.includes(id), path, '填写 o1–o5、d1–d5 中的球员编号或 null。');
  return id;
}

function basket(court, direction) {
  const right = court === 'full' ? 90.67 : 85.56;
  return [direction === 'left' ? 100 - right : right, 50];
}

function convertAction(raw, current, previous, play, path) {
  assertData(raw && actionKinds.includes(raw.kind) && roster.includes(raw.player), path, '使用支持的动作类型和已登记的球员编号。');
  assertData(Array.isArray(raw.via) && raw.via.length <= 6, `${path}.via`, '填写至多 6 个路径拐点，直线用空数组。');
  const { kind, player } = raw;
  const target = playerOrNull(raw.target, `${path}.target`);
  const defender = playerOrNull(raw.defender, `${path}.defender`);
  const start = previous.positions[player];
  const end = current.positions[player];
  const hoop = basket(play.court, play.direction);
  const team = player[0] === 'o' ? 'offense' : 'defense';
  const action = { kind, player, team, label: shortText(raw.label, 85, `${path}.label`), confirmed: true };
  if (kind === 'screen') {
    assertData(target && target !== player && target[0] === player[0] && defender && defender[0] !== player[0], path, '掩护的 target 是另一名队友，defender 是对手。');
    const [x, y] = current.positions[defender];
    return { ...action, points: [end], target, defender, angle: Math.atan2((y - end[1]) * 560 / 900, x - end[0]) * 180 / Math.PI };
  }
  if (kind === 'pass') {
    assertData(target && target !== player && target[0] === player[0] && previous.ball === player && current.ball === target,
      path, '传球人是上一帧持球者，target 是接球队友，本帧 ball 为 target。');
    return { ...action, target, points: [start, current.positions[target]] };
  }
  if (kind === 'shot' || kind === 'pullup') {
    assertData(previous.ball === player && current.ball === null, path, '出手人是上一帧持球者，本帧 ball 为 null。');
    return { ...action, goal: 'default', points: [end, hoop] };
  }
  if (kind === 'rebound') {
    assertData(current.ball === player, path, '篮板帧的 ball 为抢到篮板的球员。');
    return { ...action, goal: 'default', target: player, points: [hoop, end] };
  }
  if (kind === 'boxout') return { ...action, points: [end] };
  return { ...action, points: [start, ...raw.via.map((item, index) => point(item, `${path}.via[${index}]`)), end] };
}

export function normalizePlan(raw, { maximumFrames = 7 } = {}) {
  assertData(raw && ['half', 'full'].includes(raw.court), 'court', '填写 half 或 full。');
  assertData(['left', 'right'].includes(raw.direction), 'direction', '填写 left 或 right。');
  assertData(Array.isArray(raw.frames) && raw.frames.length >= 3 && raw.frames.length <= maximumFrames,
    'frames', `返回 3 至 ${maximumFrames} 帧。`);
  assertData(Array.isArray(raw.tags), 'tags', '返回文字标签数组。');
  assertData(categories.includes(raw.category), 'category', '使用战术类别枚举中的值。');
  const play = {
    title: shortText(raw.title, 75, 'title'), description: shortText(raw.description, 240, 'description'),
    category: raw.category, tags: [...new Set(raw.tags.slice(0, 6).map((tag, index) => shortText(tag, 20, `tags[${index}]`)))],
    court: raw.court, direction: raw.direction, side: 'personal', timeMode: 'auto'
  };
  let previous;
  let motion = false;
  play.frames = raw.frames.map((frame, index) => {
    const path = `frames[${index}]`;
    const actionPath = `${path}.actions`;
    assertData(frame && Array.isArray(frame.actions) && frame.actions.length <= 8, actionPath, '填写至多 8 项动作。');
    const positions = Object.fromEntries(roster.map((id) => [id, point(frame.positions?.[id], `${path}.positions.${id}`)]));
    const ball = playerOrNull(frame.ball, `${path}.ball`);
    const current = { positions, ball };
    const players = roster.map((id) => ({ id, x: positions[id][0], y: positions[id][1] }));
    const starts = frame.starts ?? [];
    assertData(Array.isArray(starts) && starts.length<=10 && new Set(starts.map(item=>item?.player)).size===starts.length &&
      starts.every(item=>roster.includes(item?.player) && Number.isFinite(item.after) && item.after>=0 && item.after<1),
      `${path}.starts`, '为每位有延迟的球员仅提供一次启动比例，范围为 0 至小于 1。');
    let actions = [];
    if (previous) {
      assertData(frame.actions.filter((action) => ballEvents.includes(action?.kind)).length <= 1, actionPath,
        '每帧至多一个球权事件。将传球与投篮拆成接球帧和出手帧；接球帧 ball 为接球员，出手帧 ball 为 null。');
      actions = frame.actions.map((action, actionIndex) => convertAction(action, current, previous, play, `${actionPath}[${actionIndex}]`));
      const movers = actions.filter((action) => movement.includes(action.kind));
      assertData(new Set(movers.map((action) => action.player)).size === movers.length, actionPath, '每名球员在一帧中至多一条移动线。');
      motion ||= actions.length > 0 || ball !== previous.ball || roster.some((id) => {
        const [x, y] = positions[id];
        const [beforeX, beforeY] = previous.positions[id];
        return Math.hypot(x - beforeX, y - beforeY) > .05;
      });
    } else {
      assertData(frame.actions.length === 0, actionPath, '首帧只放站位与初始球权，actions 为 []。');
    }
    previous = current;
    return { id: `ai-frame-${index + 1}`, t: index, title: shortText(frame.title, 75, `${path}.title`),
      note: shortText(frame.note, 240, `${path}.note`), players, ball, actions,
      ...(starts.length?{reviewStarts:Object.fromEntries(starts.map(item=>[item.player,item.after]))}:{}) };
  });
  assertData(motion, 'frames', '添加至少一次实际跑动或动作。');
  return play;
}

export function modelKey(environment) {
  return environment.PLAYLINES_AI_API_KEY || environment.DEEPSEEK_API_KEY;
}
