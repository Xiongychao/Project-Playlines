import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { calibrateCompetition } from '../content/competition/competition-calibration.mjs';

const sourceDirectory = new URL('../content/competition/', import.meta.url);
export const competitionSourceSha256 = '3ba95852b572693a1ba27a42395366f8eeddb9f5fc1cbff262ffb27dd3eddff4';
const reviewedInventory = {
  NBA: { offense: 7, defense: 2, total: 9 },
  WNBA: { offense: 2, defense: 3, total: 5 },
  CBA: { offense: 2, defense: 3, total: 5 },
  FIBA: { offense: 3, defense: 2, total: 5 }
};
const playerIds = new Set(['o1', 'o2', 'o3', 'o4', 'o5', 'd1', 'd2', 'd3', 'd4', 'd5']);
const actionKinds = new Set(['run', 'defend', 'dribble', 'pop', 'screen', 'over', 'under', 'roll', 'baseline',
  'pass', 'shot', 'pullup', 'rebound', 'stepback', 'boxout']);
const shotKinds = new Set(['shot', 'pullup']);
const flightKinds = new Set(['pass', ...shotKinds, 'rebound']);
const specialEvents = new Set(['interception', 'block']);
const modes = new Set(['release', 'acceptance', 'rollback']);
const teamOf = id => id[0] === 'o' ? 'offense' : 'defense';
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function invariant(condition, location, message) {
  if (!condition) throw new Error('实战战术库 ' + location + ' · ' + message);
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function coordinate(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}

function point(value) {
  return Array.isArray(value) && value.length === 2 && value.every(coordinate);
}

function path(value) {
  return Array.isArray(value) && value.length > 1 && value.every(point);
}

function samePoint(a, b) {
  return a.every((axis, i) => Math.abs(axis - b[i]) < 1e-6);
}

function text(value) {
  return typeof value === 'string' && Boolean(value.trim());
}

function strings(value) {
  return Array.isArray(value) && value.every(text);
}

function https(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function countPlays(plays) {
  const leagues = Object.fromEntries(Object.keys(reviewedInventory).map(league => [league, { offense: 0, defense: 0, total: 0 }]));
  const sides = { offense: 0, defense: 0 };
  let frames = 0;
  for (const play of plays) {
    sides[play.side]++;
    leagues[play.league][play.side]++;
    leagues[play.league].total++;
    frames += play.frames.length;
  }
  return { plays: plays.length, frames, leagues, sides };
}

function validateAction(action, location, legacyEvents) {
  invariant(action && actionKinds.has(action.kind), location, '动作类型无效');
  invariant(playerIds.has(action.player) && action.team === teamOf(action.player), location, '动作角色或归属队伍无效');
  invariant(Array.isArray(action.points) && action.points.every(point) &&
    action.points.length >= (['screen', 'boxout'].includes(action.kind) ? 1 : 2), location, '动作坐标无效');
  invariant(text(action.label), location, '动作说明缺失');
  invariant(!action.target || playerIds.has(action.target), location, '动作目标编号无效');
  invariant(!action.defender || playerIds.has(action.defender), location, '动作防守者编号无效');
  invariant(!action.control || point(action.control), location, '曲线控制点无效');
  invariant(action.angle === undefined || Number.isFinite(action.angle), location, '短墙角度无效');
  invariant(!action.goal || ['default', 'fixed', 'left', 'right'].includes(action.goal), location, '篮筐类型无效');
  if (action.kind === 'pass' && !legacyEvents) {
    invariant(action.target && action.target !== action.player && teamOf(action.target) === action.team, location, '普通传球必须传给同队');
  }
  if (action.kind === 'screen') {
    invariant(action.target && action.target !== action.player && teamOf(action.target) === action.team &&
      action.defender && teamOf(action.defender) !== action.team, location, '短墙的掩护人、受益者及防守人不一致');
  }
}

function validateEvent(frame, previous, legacyEvents) {
  const event = frame.ballEvent;
  const location = frame.id;
  const flights = frame.actions.filter(action => flightKinds.has(action.kind));
  invariant(flights.length + Number(Boolean(frame.ballAction)) <= 1, location, '单段可确认的球路多于一条');
  if (!event) {
    invariant(flights.length === 0 && !frame.ballAction, location, '普通球路缺少对应的球事件');
    invariant(!previous || previous.ball === frame.ball, location, '球权改变缺少事件');
    return;
  }
  invariant(previous && playerIds.has(event.from) && previous.ball === event.from, location, '球事件和前帧持球人不一致');
  if (legacyEvents && ['interception', 'blocked-shot'].includes(event.kind)) {
    const oldInterception = ['wnba-inbound-lane-jump-07', 'cba-full-court-press-10'].includes(location);
    invariant(oldInterception
      ? event.kind === 'interception' && frame.ballAction?.kind === 'pass' && playerIds.has(event.target) &&
        teamOf(event.from) !== teamOf(event.target) && frame.ball === event.target
      : location === 'fiba-france-hedge-recover-block-12' && event.kind === 'blocked-shot' && frame.ball === null,
    location, '出现未知的旧球事件组合');
    return;
  }
  if (specialEvents.has(event.kind)) {
    const receiver = event.receiver ?? event.target;
    invariant(!frame.ballAction && !flights.length, location, '已确认事件仍重复携带旧球路');
    invariant(playerIds.has(event.target) && teamOf(event.target) !== teamOf(event.from), location, '抢断或封盖必须来自对手');
    invariant(path(event.points) && (!event.control || point(event.control)), location, '抢断或封盖的球路无效');
    invariant(Number.isFinite(event.release) && Number.isFinite(event.contact) &&
      event.release >= 0 && event.release < event.contact && event.contact <= 1, location, '抢断或封盖的球路时点无效');
    invariant(!event.intendedTarget || playerIds.has(event.intendedTarget) && event.intendedTarget !== event.from &&
      teamOf(event.intendedTarget) === teamOf(event.from), location, '原拟接球者无效');
    invariant(['possession', 'dead', 'loose'].includes(event.result) &&
      (event.result === 'possession' ? playerIds.has(receiver) && frame.ball === receiver : frame.ball === null) &&
      (event.kind !== 'interception' || event.result === 'possession' && event.target === receiver),
    location, '抢断或封盖的帧末结果与球权不一致');
    invariant(!event.after || path(event.after) && samePoint(event.points.at(-1), event.after[0]), location, '接触后的路线必须从接触点开始');
    return;
  }
  const flight = flights[0] ?? frame.ballAction;
  invariant(flight && flight.player === event.from, location, '球事件缺少对应角色的球路');
  if (event.kind === 'pass') {
    invariant(flight.kind === 'pass' && event.target === flight.target && frame.ball === event.target &&
      playerIds.has(event.target) && event.from !== event.target && teamOf(event.from) === teamOf(event.target),
    location, '传球事件、接球角色与帧末持球不一致');
  } else {
    invariant(event.kind === 'shot' && shotKinds.has(flight.kind) && frame.ball === null, location, '投篮事件与帧末球权不一致');
  }
}

function validatePlays(plays, reservedIds, legacyEvents) {
  invariant(Array.isArray(plays) && plays.length === 24, '库存', '预期恰好 24 套战术');
  const occupied = new Set(reservedIds);
  for (const play of plays) {
    const location = play?.id ?? '库存';
    invariant(idPattern.test(play?.id ?? ''), location, '稳定战术 ID 格式错误');
    invariant(!occupied.has(play.id), location, '战术 ID 重复或与历史示例冲突');
    occupied.add(play.id);
    invariant(Object.hasOwn(reviewedInventory, play.league) && ['offense', 'defense'].includes(play.side),
      location, '联赛或教学视角无效');
    invariant(['half', 'full'].includes(play.court) && ['left', 'right'].includes(play.direction) &&
      play.timeMode === 'duration', location, '进攻方向、场型或演示时间模式无效');
    invariant([play.title, play.description, play.category, play.family, play.source, play.referenceLabel].every(text) &&
      strings(play.tags) && strings(play.keywords) && https(play.referenceUrl), location, '课程卡片字段或 HTTPS 参考链接无效');
    const { game } = play;
    invariant(game && /^\d{4}-\d{2}-\d{2}$/.test(game.date) && Number.isFinite(Date.parse(game.date)) &&
      [game.competition, game.team, game.opponent, game.locator, game.evidence, game.designNotes].every(text) &&
      Array.isArray(game.sources) && game.sources.length > 0 &&
      game.sources.every(source => source && text(source.label) && https(source.url)),
    location, '比赛出处、证据边界或 HTTPS 来源无效');
    if (!legacyEvents) invariant(text(game.reconstruction) && strings(game.aliases), location, '缺少复原口径或检索别名');

    invariant(Array.isArray(play.frames) && [11, 12].includes(play.frames.length), location, '每课应为 11 或 12 帧');
    invariant(Number.isInteger(play.thumbnailFrame) && play.thumbnailFrame >= 0 && play.thumbnailFrame < play.frames.length,
      location, '封面帧超出范围');
    const frameIds = new Map();
    let previous;
    for (const frame of play.frames) {
      const frameLocation = frame?.id ?? location;
      invariant(typeof frame?.id === 'string' && frame.id.startsWith(play.id + '-') && !frameIds.has(frame.id),
        frameLocation, '帧 ID 无效、归属不明或重复');
      invariant(text(frame.title) && text(frame.note), frameLocation, '标题或讲解缺失');
      invariant(Number.isFinite(frame.t) && (previous ? frame.t > previous.t && frame.duration > 0 &&
        Number.isFinite(frame.duration) && Math.abs(frame.t - previous.t - frame.duration) < 1e-6 : frame.t === 0),
      frameLocation, '演示时间或段长无效');
      invariant(Array.isArray(frame.players) && frame.players.length === 10 && new Set(frame.players.map(player => player.id)).size === 10 &&
        frame.players.every(player => playerIds.has(player.id) && coordinate(player.x) && coordinate(player.y)),
      frameLocation, '每帧应含两个队伍各五个不重复角色且坐标有限');
      invariant(frame.ball === null || playerIds.has(frame.ball), frameLocation, '持球编号无效');
      invariant(Array.isArray(frame.actions) && (previous || frame.actions.length === 0),
        frameLocation, '动作列表无效或开场错误附带动作');
      for (const action of frame.actions) {
        validateAction(action, frameLocation, legacyEvents);
        if (action.continuationOf) {
          const origin = frameIds.get(action.continuationOf)?.actions.find(original =>
            original.kind === 'screen' && !original.continuationOf && original.player === action.player &&
            original.target === action.target && original.defender === action.defender &&
            original.angle === action.angle && samePoint(original.points[0], action.points[0]));
          invariant(action.kind === 'screen' && origin && text(frame.teaching), frameLocation,
            '短墙延续需要可追溯的原短墙及教学说明');
        }
      }
      if (frame.ballAction) validateAction(frame.ballAction, frameLocation, legacyEvents);
      validateEvent(frame, previous, legacyEvents);
      frameIds.set(frame.id, frame);
      previous = frame;
    }
  }
  const actual = countPlays(plays);
  invariant(actual.frames === 271 && actual.sides.offense === 14 && actual.sides.defense === 10, '库存', '帧数或教学视角数量与评审基线不符');
  for (const [league, counts] of Object.entries(reviewedInventory)) {
    invariant(Object.entries(counts).every(([key, value]) => actual.leagues[league][key] === value), league, '库存联赛计数与评审基线不符');
  }
}

function checkReviews(review, plays) {
  invariant(review?.schemaVersion === 1 && review.cases &&
    Object.keys(review.cases).length === plays.length, '验收记录', '每套战术应各有一条验收记录');
  return Object.fromEntries(plays.map((play, index) => {
    const item = review.cases[play.id];
    invariant(item && ['pending', 'approved'].includes(item.status) && strings(item.frames) && item.frames.length > 0 &&
      text(item.reason) && item.frames.every(suffix => play.frames.some(frame => frame.id === play.id + '-' + suffix)),
    play.id, '验收记录缺失或引用了不存在的帧');
    const contentSha256 = sha256(JSON.stringify(play));
    if (item.status === 'approved') {
      invariant(strings(item.evidence) && item.evidence.length > 0, play.id, '放行缺少验收证据');
      invariant(item.contentSha256 === contentSha256, play.id, '内容已变更，需以新版本重新验收');
    }
    return [play.id, { ...item, contentSha256, number: index + 1, frames: item.frames.map(suffix => play.id + '-' + suffix) }];
  }));
}

async function readJson(filePath, location) {
  try {
    const bytes = await readFile(filePath);
    return { bytes, value: JSON.parse(bytes) };
  } catch (error) {
    throw new Error('实战战术库 ' + location + ' · 读取 JSON 失败', { cause: error });
  }
}

export async function loadCompetition({
  mode = 'release',
  manifestPath,
  reservedIds = [],
  sourcePath = new URL('playlines-competition-cases.json', sourceDirectory),
  reviewPath = new URL('case-review.json', sourceDirectory)
} = {}) {
  invariant(modes.has(mode), String(mode), '未知导入模式，使用 release、acceptance 或 rollback');
  invariant(mode !== 'acceptance' || !manifestPath, '验收构建', '全量验收使用固定库存，不接受分发清单');
  const source = await readJson(sourcePath, '原始库存');
  invariant(source.value.schemaVersion === 1, '原始库存', '源 schemaVersion 必须为 1');
  validatePlays(source.value.plays, reservedIds, true);
  for (const [league, counts] of Object.entries(reviewedInventory)) {
    invariant(Object.entries(counts).every(([key, value]) => source.value.counts?.[league]?.[key] === value),
      league, '源文件声明的联赛数量与评审基线不符');
  }
  const sourceSha256 = sha256(source.bytes);
  invariant(sourceSha256 === competitionSourceSha256, '原始库存', '源 SHA-256 与已评审库存不符：' + sourceSha256);

  const { plays: curated, changes } = calibrateCompetition(source.value.plays);
  validatePlays(curated, reservedIds, false);
  const review = (await readJson(reviewPath, '验收记录')).value;
  const caseReviews = checkReviews(review, curated);
  const byId = new Map(curated.map(play => [play.id, play]));
  const dataVersion = sha256(JSON.stringify(curated));
  const file = mode === 'rollback' ? 'import-manifest.rollback.json' : 'import-manifest.json';
  const manifest = mode === 'acceptance'
    ? { schemaVersion: 1, id: 'competition-acceptance-all', caseIds: [...byId.keys()] }
    : (await readJson(manifestPath ?? new URL(file, sourceDirectory), '分发清单')).value;
  invariant(manifest?.schemaVersion === 1 && text(manifest.id) && strings(manifest.caseIds), '分发清单', '需要 schemaVersion 1、清单编号和 caseIds');
  const selected = new Set();
  const plays = manifest.caseIds.map(id => {
    invariant(byId.has(id), id, '分发清单含未知战术 ID');
    invariant(!selected.has(id), id, '分发清单含重复战术 ID');
    if (mode !== 'acceptance') {
      invariant(caseReviews[id].status === 'approved', id,
        '课程尚未放行，待复核帧：' + caseReviews[id].frames.join('、'));
    }
    selected.add(id);
    const play = byId.get(id);
    return { ...play, caseRef: { id, dataVersion, game: structuredClone(play.game) } };
  });
  const manifestVersion = sha256(JSON.stringify({ id: manifest.id, caseIds: manifest.caseIds,
    cases: plays.map(play => { const { caseRef, ...content } = play; return content; }) }));
  return {
    mode, sourceSha256, dataVersion, manifestVersion, manifestId: manifest.id,
    counts: countPlays(plays), inventory: countPlays(curated), plays, caseReviews, changes
  };
}
