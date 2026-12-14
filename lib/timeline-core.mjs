export const animationVersion = 'half-court-v1';
export const playbackSpeeds = Object.freeze([0.2, 0.5, 1, 1.2, 1.5, 2]);

const motionKinds = new Set(['run', 'dribble', 'defend', 'over', 'under', 'roll', 'pop', 'stepback', 'baseline']);
const tolerance = 0.0005;
const eventPrecision = 1e-9;
const emptyFrame = { title: '起始站位', players: [], actions: [], ball: null };

function actionsOf(frame) {
  return (frame.actions || []).filter(action => action.confirmed !== false &&
    !['candidate', 'review'].includes(action.status));
}

function buildTiming(frames, mode, modern) {
  const segments = frames.map((frame, index) => {
    if (index === 0) return 0;
    const duration = Number(frame.duration);
    if (mode === 'duration' && Number.isFinite(duration) && duration > 0) return duration;
    if (modern && mode === 'auto' && Number.isFinite(frame.weight) && frame.weight > 0) return frame.weight;
    return 1;
  });

  const anchors = [];
  if (mode === 'clock') {
    frames.forEach((frame, index) => {
      const number = Number(frame.clock);
      const prior = anchors.at(-1);
      if (frame.clock == null || frame.clock === '' || !(number >= 0 && number <= 24)) return;
      if (prior && prior.value <= number) return;
      if (prior) {
        const length = (prior.value - number) / (index - prior.index);
        segments.fill(length, prior.index + 1, index + 1);
      }
      anchors.push({ index, value: number });
    });
  }

  const weight = segments.reduce((sum, segment) => sum + segment, 0);
  let total = 0;
  const times = segments.map(length => {
    total += length;
    return modern && mode === 'auto' && weight ? (total / weight) * 8 : total;
  });
  total = times.at(-1) ?? 0;
  return { times, total, anchors, mode };
}

function clockAt(timing, time) {
  const { anchors, times } = timing;
  const right = anchors.findIndex((anchor) => times[anchor.index] >= time - tolerance);
  if (right < 0) return null;
  const current = anchors[right];
  const currentTime = times[current.index];
  if (Math.abs(time - currentTime) < tolerance) return current.value;
  if (right === 0) return null;
  return current.value + currentTime - time;
}

function movementPortion(player, start, flight, release, ratio) {
  const origin = flight?.points?.[0];
  if (!origin || flight.player !== player.id || actionKind(flight.kind) === 'rebound') return ratio;
  const before = Math.hypot(origin[0] - start.x, origin[1] - start.y);
  const after = Math.hypot(origin[0] - player.x, origin[1] - player.y);
  return after <= before ? Math.min(1, ratio / release) : Math.max(0, (ratio - release) / (1 - release));
}

function authorMovement(path, anchor, phase, ratio, court) {
  const portion = courtPathProgress(path, anchor, court);
  if (phase > 0 && ratio <= phase) return portion * ratio / phase;
  if (phase < 1) return portion + (1 - portion) * (ratio - phase) / (1 - phase);
  return portion;
}

function eventPlayback(event, ratio, previousBall) {
  // Times are computed from decimal durations; the same contact is reachable by seek, step and playback.
  const reached = phase => ratio + eventPrecision >= phase;
  if (!reached(event.release)) return { ball: previousBall, flying: null, eventPhase: 'before' };
  if (!reached(event.contact)) {
    const portion = (ratio - event.release) / (event.contact - event.release);
    return {
      ball: null, flying: flightOnCourt(eventAction(event), Math.max(0, portion)), eventPhase: 'flight',
    };
  }
  const ball = eventOutcome(event);
  const { after } = eventAction(event);
  const flying = !ball && after && event.contact < 1
    ? sampleCourtPath(after, Math.max(0, (ratio - event.contact) / (1 - event.contact))) : null;
  return { ball, flying, eventPhase: 'contact' };
}

function seekFrame(frames, times, time, geometry) {
  const exactNodes = geometry.modern && !geometry.measuredDiagram;
  const metricCourt = exactNodes ? geometry.court || 'half' : undefined;
  const nodePrecision = index => exactNodes || transitionEvent(frames[index]) || transitionEvent(frames[index + 1])
    ? eventPrecision : tolerance;
  const nextIndex = times.findIndex((value, index) => value >= time - nodePrecision(index));
  if (nextIndex < 0) return { frame: frames.at(-1), index: frames.length - 1, atNode: true };
  const next = frames[nextIndex];
  const event = transitionEvent(next);
  if (nextIndex === 0 || Math.abs(time - times[nextIndex]) < nodePrecision(nextIndex)) {
    const looseBall = event?.result === 'loose' ? eventAction(event).after?.at(-1) : null;
    const settled = event ? { ball: eventOutcome(event), flying: null, eventPhase: 'settled', ...(looseBall ? { looseBall } : {}) } : {};
    return { frame: { ...next, ...settled, actions: actionsOf(next) }, index: nextIndex, atNode: true };
  }

  const previous = frames[nextIndex - 1];
  const ratio = (time - times[nextIndex - 1]) / (times[nextIndex] - times[nextIndex - 1]);
  // A teaching diagram can cue a defender after the cut or pass has begun.
  // Apply the same delay to the arrow and token, never to stored game footage.
  const starts = (geometry.measuredDiagram || geometry.modern) && next.reviewStarts;
  const active = actionsOf(next);
  const actions = starts ? active.filter(a => !(ratio < starts[a.player])) : active;
  const movement = geometry.modern
    ? active.concat(next.motionActions || []).filter(action => !action.independent)
    : next.motionActions ? actions.concat(next.motionActions) : actions;
  const flight = event ? null : next.ballAction || movement.find(action => isBallRouteAction(action) && action.points?.length > 1);
  const flightKind = flight && actionKind(flight.kind);
  const isShot = ['shot', 'pullup'].includes(flightKind);
  const markedTransfer = geometry.modern && next.ballEvent && flight;
  const release = markedTransfer && Number.isFinite(next.ballEvent.release) ? next.ballEvent.release
    : isShot ? 0.55 : flightKind === 'rebound' ? 0.12 : 0.2;
  const contact = markedTransfer && Number.isFinite(next.ballEvent.contact) ? next.ballEvent.contact : 1;
  const players = next.players.map((player) => {
    const start = previous.players.find(({ id }) => id === player.id);
    if (!start || start.placed === false || player.placed === false) return player;
    const action = movement.find(({ player: actor, kind }) => actor === player.id && motionKinds.has(actionKind(kind)));
    const path = [[start.x, start.y], ...(action?.points?.slice(1, -1) || []), [player.x, player.y]];
    let portion = movementPortion(player, start, flight, release, ratio);
    if (player.id === event?.from) portion = authorMovement(path, event.points[0], event.release, ratio, metricCourt);
    else if (player.id === event?.target) portion = authorMovement(path, event.points.at(-1), event.contact, ratio, metricCourt);
    else if (next.ballEvent && !next.ballEvent.inferred && flight?.player === player.id && flightKind !== 'rebound' && flight.points?.length) {
      portion = authorMovement(path, flight.points[0], release, ratio, metricCourt);
    }
    if (!geometry.measuredDiagram && markedTransfer && next.ballEvent.target === player.id && flight.points?.length) {
      portion = authorMovement(path, flight.points.at(-1), contact, ratio, metricCourt);
    }
    const startAt = starts && starts[player.id];
    if (startAt > 0 && startAt < 1) portion = Math.max(0, (ratio - startAt) / (1 - startAt));
    const [x, y] = sampleCourtPath(path, portion, metricCourt);
    const inbound = player.inbound || start.inbound;
    return { ...player, ...(inbound ? { inbound } : {}), x, y };
  });

  if (event) {
    return { frame: { ...next, players, actions, ...eventPlayback(event, ratio, previous.ball) }, index: nextIndex, atNode: false };
  }
  let ball = previous.ball;
  let flying = null;
  if (flight && ratio >= release) {
    if (markedTransfer && ratio + eventPrecision >= contact) ball = next.ball;
    else {
      flying = flightOnCourt(flight, (ratio - release) / (contact - release), geometry);
      if (flying) ball = null;
    }
  }

  return { frame: { ...next, players, ball, flying, actions }, index: nextIndex, atNode: false };
}

export function createTimeline(play, sourceFrames = play.frames) {
  const frames = sourceFrames?.length ? sourceFrames : [emptyFrame];
  const mode = ['duration', 'clock'].includes(play.timeMode) ? play.timeMode : 'auto';
  const modern = play.animationVersion === animationVersion;
  const timing = buildTiming(frames, mode, modern);
  const geometry = { court: play.court, direction: play.direction, measuredDiagram: play.measuredDiagram, modern };
  const bounds = (time) => Number.isFinite(time) ? Math.max(0, Math.min(timing.total, time)) : 0;
  return {
    duration: timing.total,
    times: timing.times,
    mode,
    at: time => {
      const diagramTime = bounds(time);
      const sampled = seekFrame(frames, timing.times, diagramTime, geometry);
      return modern ? { ...sampled, frame: { ...sampled.frame, diagramTime } } : sampled;
    },
    clockAt: (time) => clockAt(timing, bounds(time)),
  };
}

const width = 900;
const height = 560;
const halfRightRimX = 770;
const fullLeftRimX = 84;
const legacyField = { left: 38, top: 31, length: 824, width: 498 };
const fieldWidth = 15;
const rimDepth = 1.575;
const lengthFor = court => court === 'full' ? 28 : 14;
const px = ([x, y]) => [Number(x) * width / 100, Number(y) * height / 100];
const pct = ([x, y]) => [x * 100 / width, y * 100 / height];
const mix = ([ax, ay], [bx, by], t) => [ax + (bx - ax) * t, ay + (by - ay) * t];
const distance = ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay);

const projectPoint = (oldPoint, length) => {
  const [x, y] = px(oldPoint);
  return [(x - legacyField.left) * length / legacyField.length, (y - legacyField.top) * fieldWidth / legacyField.width];
};
export const projectCourtPoint = (oldPoint, court = 'half') => projectPoint(oldPoint, lengthFor(court));
export const unprojectCourtPoint = ([x, y], court = 'half') => pct([
  legacyField.left + x * legacyField.length / lengthFor(court),
  legacyField.top + y * legacyField.width / fieldWidth
]);

const hoop = (court = 'half', direction = 'right') => {
  const rim = court === 'full' ? width - fullLeftRimX : halfRightRimX;
  return pct([direction === 'left' ? width - rim : rim, height / 2]);
};

const fibaHoop = (court = 'half', direction = 'right') =>
  unprojectCourtPoint([direction === 'left' ? rimDepth : lengthFor(court)-rimDepth, fieldWidth/2], court);

function makeTrack(points) {
  const lengths = points.slice(1).map((p, i) => distance(points[i], p));
  const length = lengths.reduce((sum, value) => sum + value, 0);
  function at(d) {
    let remaining = Math.min(Math.max(d, 0), length);
    for (let i = 0; i < lengths.length; i += 1) {
      if (lengths[i] === 0) continue;
      if (remaining <= lengths[i]) return mix(points[i], points[i + 1], remaining / lengths[i]);
      remaining -= lengths[i];
    }
    return points.at(-1);
  }
  return { length, at };
}

export const sampleCourtPath = (points, fraction, court) => {
  const path = points.map(point => court ? projectCourtPoint(point, court) : px(point));
  const track = makeTrack(path);
  if (track.length <= 0) return points[0];
  const point = track.at(track.length * fraction);
  return court ? unprojectCourtPoint(point, court) : pct(point);
};

export const courtPathProgress = (points, position, court) => {
  const project = point => court ? projectCourtPoint(point, court) : px(point);
  const path = points.map(project);
  const [x, y] = project(position);
  let length = 0;
  let closest = Infinity;
  let along = 0;
  for (let i = 1; i < path.length; i += 1) {
    const [ax, ay] = path[i - 1];
    const dx = path[i][0] - ax;
    const dy = path[i][1] - ay;
    const segment = Math.hypot(dx, dy);
    if (segment === 0) continue;
    const portion = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / segment ** 2));
    const gap = Math.hypot(x - ax - dx * portion, y - ay - dy * portion);
    if (gap < closest) {
      closest = gap;
      along = length + segment * portion;
    }
    length += segment;
  }
  return length ? along / length : 0;
};

export const actionKind = kind => ({
  movement: 'run', move: 'run', defense: 'defend', screening: 'screen', shoot: 'shot',
  'step-back': 'stepback', 'box-out': 'boxout', 'pull-up': 'pullup',
  'roll-high': 'roll', 'roll-low': 'roll', 'roll-paint': 'roll',
  '挡拆': 'screen', '掩护': 'screen', '挤过': 'over', '绕后': 'under',
  '传球': 'pass', '投篮': 'shot', '跑位': 'run', '运球': 'dribble',
  '顺下': 'roll', '外弹': 'pop', '后撤步': 'stepback', '干拔': 'pullup',
  '卡位': 'boxout', '抢篮板': 'rebound', '溜底线': 'baseline'
})[kind] || kind;

const ballEventKinds = new Set(['interception', 'block']);
const ballRouteKinds = new Set(['pass', 'shot', 'pullup', 'rebound', ...ballEventKinds]);
const isPoint = point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
const rosterId = id => typeof id === 'string' && /^[od][1-5]$/.test(id);
const isBallRouteAction = action => ballRouteKinds.has(actionKind(action.kind));
export const transitionEvent = frame => {
  const event = frame?.ballEvent;
  return event && ballEventKinds.has(event.kind) && event.confirmed !== false &&
    rosterId(event.from) && rosterId(event.target) && event.from[0] !== event.target[0] &&
    [event.release, event.contact].every(Number.isFinite) && event.release >= 0 &&
    event.release < event.contact && event.contact <= 1 &&
    Array.isArray(event.points) && event.points.length >= 2 && event.points.every(isPoint)
    ? event : null;
};

const eventOutcome = event => event?.result === 'possession'
  ? (rosterId(event.receiver) ? event.receiver : event.target) : null;
const eventAction = event => {
  const playerName = id => `${id[0] === 'o' ? '进攻' : '防守'} ${id[1]} 号`;
  const heldBy = eventOutcome(event);
  const contact = event.kind === 'interception'
    ? `${playerName(event.target)}截断${playerName(event.from)}的传球`
    : `${playerName(event.target)}封盖${playerName(event.from)}的出手`;
  const result = heldBy ? `${playerName(heldBy)}接管` : event.result === 'dead' ? '无持球，死球' : '无持球';
  return {
    kind: event.kind,
    team: event.target[0] === 'd' ? 'defense' : 'offense',
    player: event.target, from: event.from, target: event.target,
    points: event.points,
    control: isPoint(event.control) ? event.control : null,
    after: Array.isArray(event.after) && event.after.length >= 2 && event.after.every(isPoint) ? event.after : null,
    label: `${contact}，${result}`,
  };
};

const basketAnchor = kind => kind === 'rebound' ? 'start' : ['shot', 'pullup'].includes(kind) ? 'end' : null;
const sameCoordinate = (a, b) => Math.abs(a - b) < 1e-7;
const automaticControl = ([start, end]) => [(start[0] + end[0]) / 2, Math.min(start[1], end[1]) - 8.6];

const courtGoal = (action, { court = 'half', direction = 'right' } = {}) => {
  const anchor = basketAnchor(actionKind(action.kind));
  if (!anchor || action.goal === 'fixed' || action.anchors?.[anchor] === 'fixed') return 'fixed';
  if (['default', 'left', 'right'].includes(action.goal)) return action.goal;
  const endpoint = anchor === 'start' ? action.points?.[0] : action.at || action.points?.at(-1);
  if (!isPoint(endpoint)) return 'fixed';
  const [x, y] = endpoint;
  const roundedRight = court === 'full' ? [90.67] : [85.55, 85.56];
  if (sameCoordinate(y, 50)) {
    for (const side of ['left', 'right']) {
      const rounded = side === 'left' ? roundedRight.map(value => 100 - value) : roundedRight;
      const known = [hoop(court, side)[0], fibaHoop(court, side)[0], ...rounded];
      if (known.some(value => sameCoordinate(x, value))) return court !== 'full' || side === direction ? 'default' : side;
    }
  }
  return action.anchors?.[anchor] === 'basket' ? 'default' : 'fixed';
};

const resolveCourtAction = (action, { court = 'half', direction = 'right' } = {}) => {
  if (!action.points?.length) return action;
  const goal = courtGoal(action, { court, direction });
  if (goal === 'fixed') return action;
  const anchor = basketAnchor(actionKind(action.kind));
  const basket = fibaHoop(court, court !== 'full' || goal === 'default' ? direction : goal);
  const points = action.points.slice();
  points[anchor === 'start' ? 0 : points.length - 1] = basket;
  const resolved = { ...action, points };
  if (anchor === 'end' && action.at) resolved.at = basket;
  if (points.length === 2 && (action.anchors?.curve === 'automatic' ||
    (!action.anchors?.curve && isPoint(action.control) && distance(action.control, automaticControl(action.points)) < .025))) {
    resolved.control = automaticControl(points);
  }
  return resolved;
};

function sampledCurve(start, control, end) {
  return Array.from({ length: 32 }, (_, i) => {
    const t = i / 31;
    return mix(mix(start, control, t), mix(control, end, t), t);
  });
}

function routeGeometry(action, project = px) {
  const kind = actionKind(action.kind);
  const source = (action.points || []).filter(p => Array.isArray(p) && p.length === 2);
  const endpoint = action.at || source.at(-1);
  const points = source.map(project);
  const at = endpoint && project(endpoint);
  const arc = ['shot', 'pullup', 'rebound'].includes(kind) || ballEventKinds.has(kind) && !!action.control;
  let control = null;
  if (arc && source.length === 2) {
    if (action.control) control = project(action.control);
    else {
      const [first, last] = [px(source[0]), px(endpoint)];
      control = project(pct([mix(first, last, .5)[0], Math.min(first[1], last[1]) - 48]));
    }
  }
  const path = control ? sampledCurve(points[0], control, at) : points;
  return { kind, at, arc, path, control };
}

export const flightOnCourt = (action, fraction, courtOptions) => {
  const metricCourt = courtOptions?.modern && !courtOptions.measuredDiagram ? courtOptions.court || 'half' : undefined;
  const adjusted = courtOptions ? resolveCourtAction(action, courtOptions) : action;
  const project = metricCourt ? point => projectCourtPoint(point, metricCourt) : px;
  const { path, at, control } = routeGeometry(adjusted, project);
  if (path.length < 2) return null;
  const track = makeTrack(path);
  const point = control ? mix(mix(path[0], control, fraction), mix(control, at, fraction), fraction)
    : track.at(track.length * fraction);
  return metricCourt ? unprojectCourtPoint(point, metricCourt) : pct(point);
};
