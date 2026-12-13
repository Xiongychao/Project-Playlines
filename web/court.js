(() => {
  'use strict';

  const PL = window.PL ||= {};
  const width = 900;
  const height = 560;
  const halfRightRimX = 770;
  const fullLeftRimX = 84;
  const legacyField = { left: 38, top: 31, length: 824, width: 498 };
  const fieldWidth = 15;
  const rimDepth = 1.575;
  const lineWidth = 0.05;
  const drawingUnit = 0.03;
  const lengthFor = court => court === 'full' ? 28 : 14;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const colors = {
    line: '#fff7e8', offense: '#b84427', defense: '#216963', tokenInk: '#fffaf2', tokenStroke: '#fff5e2',
    offenseRoute: '#9d341e', defenseRoute: '#115f58', shot: '#723955',
    pass: '#755448', gold: '#f9bf45', wall: '#764a34', collect: '#1c6e62', routeHalo: '#fff0d7'
  };
  const nightColors = {
    ...colors, line: '#77917c', offense: '#ee9a70', defense: '#91c2b3',
    tokenInk: '#202e28', tokenStroke: '#283f36', offenseRoute: '#f6b88e', defenseRoute: '#9ddbc9',
    shot: '#f3cace', pass: '#f6dabc', collect: '#acdaca', routeHalo: '#263e37'
  };
  const diagramColors = {
    ...colors, offense: '#a9282f', defense: '#235992',
    offenseRoute: '#9d242d', defenseRoute: '#214d86',
  };

  const html = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  const px = ([x, y]) => [Number(x) * width / 100, Number(y) * height / 100];
  const pct = ([x, y]) => [x * 100 / width, y * 100 / height];
  const point = ([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`;
  const meterPoint = ([x, y]) => `${(x * drawingUnit).toFixed(4)},${(y * drawingUnit).toFixed(4)}`;
  const mix = ([ax, ay], [bx, by], t) => [ax + (bx - ax) * t, ay + (by - ay) * t];
  const distance = ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay);

  const projectPoint = (oldPoint, length) => {
    const [x, y] = px(oldPoint);
    return [(x - legacyField.left) * length / legacyField.length, (y - legacyField.top) * fieldWidth / legacyField.width];
  };
  PL.projectCourtPoint = (oldPoint, court = 'half') => projectPoint(oldPoint, lengthFor(court));
  PL.unprojectCourtPoint = ([x, y], court = 'half') => pct([
    legacyField.left + x * legacyField.length / lengthFor(court),
    legacyField.top + y * legacyField.width / fieldWidth
  ]);

  PL.courtGeometry = (court = 'half', direction = 'right') => {
    const full = court === 'full';
    const length = lengthFor(court);
    const left = direction === 'left';
    const side = full ? 3 : 1.8;
    const end = 2.1;
    const width = length + 2 * side;
    const height = fieldWidth + 2 * end;
    const hoops = {};
    if (full || left) hoops.left = [rimDepth, fieldWidth / 2];
    if (full || !left) hoops.right = [length - rimDepth, fieldWidth / 2];
    return {
      length, fieldWidth, width, height, aspectRatio: width / height,
      viewBox: [-side, -end, width, height], hoops,
    };
  };

  PL.hoop = (court = 'half', direction = 'right') => {
    const rim = court === 'full' ? width - fullLeftRimX : halfRightRimX;
    return pct([direction === 'left' ? width - rim : rim, height / 2]);
  };

  PL.fibaHoop = (court = 'half', direction = 'right') => {
    const geometry = PL.courtGeometry(court, direction);
    return PL.unprojectCourtPoint(geometry.hoops[direction] || geometry.hoops.right, court);
  };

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

  PL.sampleCourtPath = (points, fraction) => {
    const track = makeTrack(points.map(px));
    return track.length > 0 ? pct(track.at(track.length * fraction)) : points[0];
  };

  PL.courtPathProgress = (points, position) => {
    const path = points.map(px);
    const [x, y] = px(position);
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

  const halfStroke = lineWidth / 2;
  const roundMeters = value => Number(value.toFixed(6));
  const centerY = fieldWidth / 2;
  const circleRadius = 1.8 - halfStroke;
  const arcEnds = (x, radius) => `M${x} ${roundMeters(centerY - radius)}A${radius} ${radius} 0 0`;

  function endLines(dark) {
    const freeThrowX = roundMeters(5.8 - halfStroke);
    const keyTop = 5.05 + halfStroke;
    const keyBottom = 9.95 - halfStroke;
    const freeThrowArc = arcEnds(freeThrowX, circleRadius);
    const freeThrowArcEnd = `${freeThrowX} ${roundMeters(centerY + circleRadius)}`;
    const threeRadius = 6.75 - halfStroke;
    const cornerY = 0.9 + halfStroke;
    const cornerBottom = fieldWidth - cornerY;
    const joinX = roundMeters(rimDepth + Math.sqrt(threeRadius ** 2 - (centerY - cornerY) ** 2));
    const restrictedRadius = 1.3 - halfStroke;
    const restrictedTop = roundMeters(centerY - restrictedRadius);
    const restrictedBottom = roundMeters(centerY + restrictedRadius);
    const ticks = [1.75, 2.6, 3, 3.85, 4.7].map(x =>
      `M${x} ${keyTop}v-.12M${x} ${keyBottom}v.12`).join('');
    return `
      <rect x="0" y="5.05" width="5.8" height="4.9" fill="${dark ? '#8f9b78' : '#9a5b33'}" fill-opacity=".12" stroke="none" />
      <path data-court-line="key" d="M0 ${keyTop}H${freeThrowX}V5.7 M${freeThrowX} 9.3V${keyBottom}H0" />
      <line data-court-line="free-throw-line" x1="${freeThrowX}" y1="5.7" x2="${freeThrowX}" y2="9.3" />
      <path data-court-line="free-throw" d="${freeThrowArc} 1 ${freeThrowArcEnd}" />
      <path data-court-line="free-throw-back" d="${freeThrowArc} 0 ${freeThrowArcEnd}" stroke="${dark ? '#5d7768' : '#be946b'}" stroke-dasharray=".18 .2" />
      <path data-court-line="three-point" d="M0 ${cornerY}H${joinX}A${threeRadius} ${threeRadius} 0 0 1 ${joinX} ${cornerBottom}H0" />
      <path data-court-line="no-charge" d="M1.2 ${restrictedTop}H${rimDepth}A${restrictedRadius} ${restrictedRadius} 0 0 1 ${rimDepth} ${restrictedBottom}H1.2" />
      <line data-court-line="backboard" x1="1.2" y1="6.6" x2="1.2" y2="8.4" stroke-width=".075" />
      <path d="M1.2 7.5H1.335" />
      <circle data-court-line="rim" cx="${rimDepth}" cy="${centerY}" r=".24" />
      <path d="${ticks}" />`;
  }

  function floor(geometry, dark, palette) {
    const { length, viewBox, hoops } = geometry;
    const [left, top, outerWidth, outerHeight] = viewBox;
    const full = length === 28;
    const midline = full ? 14 : hoops.left ? length : 0;
    const baseline = hoops.left ? -halfStroke : length + halfStroke;
    const edgeTop = -halfStroke;
    const edgeBottom = fieldWidth + halfStroke;
    const strip = fieldWidth / 17;
    const boards = Array.from({ length: 17 }, (_, i) => {
      const y = roundMeters(i * strip);
      const stagger = roundMeters(0.2 + i * 2.1 % 10.1);
      const crossgrain = Array.from({ length: 6 }, (_, joint) => stagger + joint * 5.3)
        .filter(x => x < length).map(x => `M${roundMeters(x)} ${y}v${roundMeters(strip)}`).join('');
      const fill = (dark ? ['#335348', '#1c352f', '#29463d'] : ['#f9dfb5', '#ce9659', '#e7bd8c'])[i % 5 === 0 ? 0 : i % 4 === 0 ? 1 : 2];
      return `<rect x="0" y="${y}" width="${length}" height="${roundMeters(strip)}" fill="${fill}" fill-opacity=".35" />
        <path d="M0 ${y}h${length}${crossgrain}" fill="none" stroke="${dark ? '#77917c' : '#ae7d51'}" stroke-opacity=".16" stroke-width=".024" />`;
    }).join('');

    return `
      <rect x="${left}" y="${top}" width="${outerWidth}" height="${outerHeight}" fill="${dark ? '#213833' : '#dbb285'}" />
      <rect x="${left + .16}" y="${top + .16}" width="${roundMeters(outerWidth - .32)}" height="${roundMeters(outerHeight - .32)}" rx=".23" fill="${dark ? '#29423a' : '#e6c397'}" stroke="${dark ? '#40594a' : '#bf956b'}" stroke-width=".02" />
      <rect data-court-field="" x="0" y="0" width="${length}" height="${fieldWidth}" fill="${dark ? '#2b473e' : '#e7bd8c'}" />
      ${boards}
      <g fill="none" stroke="${palette.line}" stroke-width="${lineWidth}">
        ${full ? `<rect data-court-line="boundary" x="${edgeTop}" y="${edgeTop}" width="${length + lineWidth}" height="${fieldWidth + lineWidth}" />`
          : `<path data-court-line="boundary" d="M${midline} ${edgeTop}H${baseline}V${edgeBottom}H${midline}" />`}
        <line data-court-line="midline" x1="${midline}" y1="${-lineWidth}" x2="${midline}" y2="${fieldWidth + lineWidth}" />
        ${full ? `<circle data-court-line="center" cx="${midline}" cy="${centerY}" r="${circleRadius}" />`
          : `<path data-court-line="center" d="${arcEnds(midline, circleRadius)} ${hoops.left ? 0 : 1} ${midline} ${roundMeters(centerY + circleRadius)}" />`}
        ${hoops.left ? `<g data-court-end="left">${endLines(dark)}</g>` : ''}
        ${hoops.right ? `<g data-court-end="right" transform="translate(${length} 0) scale(-1 1)">${endLines(dark)}</g>` : ''}
      </g>`;
  }

  function separateTokens(players, drawing) {
    const { min, max, project, fieldLength, fieldBreadth } = drawing;
    const constrain = (value, axis) => Math.max(min[axis] + 38, Math.min(max[axis] - 38, value));
    const nudge = (token, delta, sign) => token.drawn.map((value, axis) => {
      const moved = constrain(value + sign * delta[axis], axis);
      if (token.edge?.axis !== axis) return moved;
      const edge = token.edge;
      return edge.line + edge.inward * Math.max(33, (moved - edge.line) * edge.inward);
    });
    const tokens = players.filter(player => player.placed !== false && /^[od][1-5]$/.test(player.id)).map(player => {
      const at = project([player.x, player.y]);
      const edge = inboundEdge(player.inbound, at, fieldLength, fieldBreadth);
      const drawn = at.map(constrain);
      if (edge) drawn[edge.axis] = edge.line + edge.inward * 33;
      return { ...player, at, drawn, edge, radius: 19.5 };
    });
    for (let first = 0; first < tokens.length; first += 1) {
      for (let second = first + 1; second < tokens.length; second += 1) {
        const a = tokens[first];
        const b = tokens[second];
        if (distance(a.at, b.at) < 39) {
          a.radius = 15;
          b.radius = 15;
        }
      }
    }
    for (let attempt = 0; attempt < 16; attempt += 1) {
      let adjusted = false;
      for (let first = 0; first < tokens.length; first += 1) {
        for (let second = first + 1; second < tokens.length; second += 1) {
          const a = tokens[first];
          const b = tokens[second];
          const d = distance(a.drawn, b.drawn);
          const overlap = a.radius + b.radius + 2 - d;
          if (overlap < .1) continue;
          const angle = (first * tokens.length + second) * goldenAngle;
          const delta = d
            ? [(b.drawn[0] - a.drawn[0]) / d, (b.drawn[1] - a.drawn[1]) / d]
            : [Math.cos(angle), Math.sin(angle)];
          const shift = delta.map(value => value * overlap / 2);
          a.drawn = nudge(a, shift, -1);
          b.drawn = nudge(b, shift, 1);
          adjusted = true;
        }
      }
      if (!adjusted) break;
    }
    return tokens;
  }

  function inboundEdge(kind, [x, y], length, breadth) {
    if (kind === 'baseline') {
      if (x < 0) return { axis: 0, line: 0, inward: 1 };
      if (x > length) return { axis: 0, line: length, inward: -1 };
    }
    if (kind === 'sideline') {
      if (y < 0) return { axis: 1, line: 0, inward: 1 };
      if (y > breadth) return { axis: 1, line: breadth, inward: -1 };
    }
    return null;
  }

  function outline(id, radius, fill, stroke, strokeWidth, extra = '') {
    const attrs = `fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" ${extra}`;
    return id.startsWith('o')
      ? `<circle r="${radius}" ${attrs} />`
      : `<rect x="${-radius}" y="${-radius}" width="${radius * 2}" height="${radius * 2}" rx="${radius * .22}" ${attrs} />`;
  }

  function tokenSvg({ id, at, drawn, edge, radius }, frame, options, palette) {
    const offense = id[0] === 'o';
    const fill = offense ? palette.offense : palette.defense;
    const held = frame.ball === id;
    const selected = (options.selected ?? frame.selected) === id;
    const candidate = (options.candidates ?? frame.candidates ?? []).includes(id);
    const tether = !edge && distance(at, drawn) > 2.5
      ? `<path d="M${point(at)}L${point(drawn)}" stroke="${fill}" stroke-width="2" opacity=".8" />` : '';
    const faded = options.focusRoles?.length && !options.focusRoles.includes(id);
    return `${tether}<g transform="translate(${point(drawn)})${options.tokenScale ? ` scale(${options.tokenScale})` : ''}" data-player="${id}" data-anchor="${meterPoint(at)}"${held ? ' data-court-holder=""' : ''}${faded ? ' opacity=".38"' : ''}>
      ${held ? outline(id, radius + 6, 'none', '#8e5821', 7)
        + outline(id, radius + 6, 'none', palette.gold, 4.5) : ''}
      ${selected ? outline(id, radius + (held ? 13 : 8), 'none', '#fff7e8', 4.7)
        + outline(id, radius + (held ? 13 : 8), 'none', '#283644', 2.1) : ''}
      ${candidate ? outline(id, radius + (selected ? 16 : 7), 'none', '#582d78', 2.6, 'stroke-dasharray="5 5"') : ''}
      ${outline(id, radius, fill, palette.tokenStroke, 2.2)}
      <text y="1" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif" font-weight="700"
        font-size="${radius + 1}" fill="${palette.tokenInk}" pointer-events="none">${id[1]}</text>
      ${held && options.showBall && !frame.flying ? `<circle cx="${radius * .78}" cy="${radius * -.79}" r="5" fill="#ffdc72" stroke="#743e23" stroke-width="1.7" />` : ''}
    </g>`;
  }

  function inboundMarker({ id, at, drawn, edge }, palette) {
    if (!edge) return '';
    const fill = id[0] === 'o' ? palette.offense : palette.defense;
    return `<g data-inbound-anchor="${id}" data-anchor="${meterPoint(at)}" pointer-events="none" fill="none">
      <path d="M${point(at)}L${point(drawn)}" stroke="${fill}" stroke-width="2.6" stroke-dasharray="5 4" />
      <circle cx="${at[0]}" cy="${at[1]}" r="6" fill="${fill}" stroke="${palette.tokenStroke}" stroke-width="2.7" />
    </g>`;
  }

  const normalizedKind = kind => ({
    movement: 'run', move: 'run', defense: 'defend', screening: 'screen', shoot: 'shot',
    'step-back': 'stepback', 'box-out': 'boxout', 'pull-up': 'pullup',
    'roll-high': 'roll', 'roll-low': 'roll', 'roll-paint': 'roll',
    '挡拆': 'screen', '掩护': 'screen', '挤过': 'over', '绕后': 'under',
    '传球': 'pass', '投篮': 'shot', '跑位': 'run', '运球': 'dribble',
    '顺下': 'roll', '外弹': 'pop', '后撤步': 'stepback', '干拔': 'pullup',
    '卡位': 'boxout', '抢篮板': 'rebound', '溜底线': 'baseline'
  })[kind] || kind;

  function actionTeam(action) {
    return action.team || (action.player?.startsWith('d') ? 'defense' : 'offense');
  }

  PL.actionKind = normalizedKind;
  PL.actionTeam = actionTeam;

  const ballEventKinds = new Set(['interception', 'block']);
  const ballRouteKinds = new Set(['pass', 'shot', 'pullup', 'rebound', ...ballEventKinds]);
  const bodyRouteKinds = new Set(['run','dribble','defend','over','under','roll','pop','stepback','baseline']);
  const isPoint = point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
  const rosterId = id => typeof id === 'string' && /^[od][1-5]$/.test(id);
  PL.ballEventKinds = ballEventKinds;
  PL.isBallRouteAction = action => ballRouteKinds.has(normalizedKind(action.kind));
  PL.transitionEvent = frame => {
    const event = frame?.ballEvent;
    return event && ballEventKinds.has(event.kind) && event.confirmed !== false &&
      rosterId(event.from) && rosterId(event.target) && event.from[0] !== event.target[0] &&
      [event.release, event.contact].every(Number.isFinite) && event.release >= 0 &&
      event.release < event.contact && event.contact <= 1 &&
      Array.isArray(event.points) && event.points.length >= 2 && event.points.every(isPoint)
      ? event : null;
  };

  PL.eventOutcome = event => event?.result === 'possession'
    ? (rosterId(event.receiver) ? event.receiver : event.target) : null;
  PL.eventAction = event => {
    const playerName = id => `${id[0] === 'o' ? '进攻' : '防守'} ${id[1]} 号`;
    const heldBy = PL.eventOutcome(event);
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

  PL.courtGoal = (action, { court = 'half', direction = 'right' } = {}) => {
    const anchor = basketAnchor(normalizedKind(action.kind));
    if (!anchor || action.goal === 'fixed' || action.anchors?.[anchor] === 'fixed') return 'fixed';
    if (['default', 'left', 'right'].includes(action.goal)) return action.goal;
    const endpoint = anchor === 'start' ? action.points?.[0] : action.at || action.points?.at(-1);
    if (!isPoint(endpoint)) return 'fixed';
    const [x, y] = endpoint;
    const roundedRight = court === 'full' ? [90.67] : [85.55, 85.56];
    if (sameCoordinate(y, 50)) {
      for (const side of ['left', 'right']) {
        const rounded = side === 'left' ? roundedRight.map(value => 100 - value) : roundedRight;
        const known = [PL.hoop(court, side)[0], PL.fibaHoop(court, side)[0], ...rounded];
        if (known.some(value => sameCoordinate(x, value))) return court !== 'full' || side === direction ? 'default' : side;
      }
    }
    return action.anchors?.[anchor] === 'basket' ? 'default' : 'fixed';
  };

  PL.resolveCourtAction = (action, { court = 'half', direction = 'right' } = {}) => {
    if (!action.points?.length) return action;
    const goal = PL.courtGoal(action, { court, direction });
    if (goal === 'fixed') return action;
    const anchor = basketAnchor(normalizedKind(action.kind));
    const basket = PL.fibaHoop(court, court !== 'full' || goal === 'default' ? direction : goal);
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
    const kind = normalizedKind(action.kind);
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

  function projectedAngle(value, fieldLength, kind) {
    const radians = (Number(value) || 0) * Math.PI / 180;
    const horizontalScale = fieldLength / legacyField.length;
    const verticalScale = fieldWidth / legacyField.width;
    if (kind === 'boxout') {
      // The two brackets together span the local X axis of the old glyph.
      return Math.atan2(Math.sin(radians) * verticalScale, Math.cos(radians) * horizontalScale) * 180 / Math.PI;
    }
    const dx = -Math.sin(radians) * horizontalScale;
    const dy = Math.cos(radians) * verticalScale;
    return Math.atan2(-dx, dy) * 180 / Math.PI;
  }

  function wallShape(at, angle, palette) {
    return `<path data-screen-glyph="" transform="translate(${point(at)}) rotate(${angle})"
      d="M-5-18H5L9 18H-9Z" fill="#f5c16f" stroke="${palette.wall}" stroke-width="2.5" stroke-linejoin="round" />`;
  }

  function visibleWall(at, angle, tokens, palette, { min, max }) {
    const radians = angle * Math.PI / 180;
    const across = [Math.cos(radians), Math.sin(radians)];
    const along = [-across[1], across[0]];
    const clear = ([x, y]) => x >= min[0] + 22 && x <= max[0] - 22 && y >= min[1] + 22 && y <= max[1] - 22 &&
      tokens.every(({ drawn, radius }) => {
        const [dx, dy] = [drawn[0] - x, drawn[1] - y];
        const tangent = dx * along[0] + dy * along[1];
        const normal = dx * across[0] + dy * across[1];
        return Math.hypot(Math.max(0, Math.abs(tangent) - 18), normal) >= radius + 12;
      });
    if (clear(at)) return null;
    const vectors = [across, across.map(value => -value), along, along.map(value => -value),
      ...[Math.PI / 4, Math.PI * .75, Math.PI * 1.25, Math.PI * 1.75].map(offset =>
        [Math.cos(radians + offset), Math.sin(radians + offset)])];
    const display = [28, 36, 44, 52, 62, 74].flatMap(length =>
      vectors.map(([x, y]) => [at[0] + x * length, at[1] + y * length])).find(clear);
    if (!display) return null;
    return { display, svg: `<g data-screen-mark="" data-anchor="${meterPoint(at)}" pointer-events="none">
      <path d="M${point(at)}L${point(display)}" fill="none" stroke="${palette.wall}" stroke-width="2.4" stroke-dasharray="4 3" />
      ${wallShape(display, angle, palette)}
    </g>` };
  }

  PL.flightOnCourt = (action, fraction, courtOptions) => {
    const { path, at, control } = routeGeometry(courtOptions ? PL.resolveCourtAction(action, courtOptions) : action);
    if (path.length < 2) return null;
    if (control) return pct(mix(mix(path[0], control, fraction), mix(control, at, fraction), fraction));
    const track = makeTrack(path);
    return pct(track.at(track.length * fraction));
  };

  function actionSvg(action, geometry, tokens, palette, project, editTarget) {
    const { kind, at, arc, path, angle: glyphAngle } = geometry;
    if (!at) return '';
    if (kind === 'screen') {
      return wallShape(at, glyphAngle, palette);
    }
    if (kind === 'boxout') {
      return `<path data-boxout-glyph="" transform="translate(${point(at)}) rotate(${glyphAngle})"
        d="M-20-17Q-34 0-20 17M20-17Q34 0 20 17" stroke="${palette.wall}" stroke-width="4" fill="none" stroke-linecap="round" />`;
    }
    if (path.length < 2) return '';
    const team = actionTeam(action);
    let stroke = team === 'defense' ? palette.defenseRoute : palette.offenseRoute;
    if (kind === 'shot' || kind === 'pullup') stroke = palette.shot;
    if (kind === 'pass') stroke = palette.pass;
    if (kind === 'rebound') stroke = palette.collect;
    const track = makeTrack(path);
    if (track.length < 1) return '';
    const receiver = tokens.find(token => token.id === action.target && distance(token.at, at) < 16)
      ?? tokens.find(token => distance(token.at, at) < 16);
    const trim = receiver ? receiver.radius + 5 : arc ? 6 : 2;
    const end = Math.max(track.length * .72, track.length - trim);
    const tip = track.at(end);
    const previous = track.at(end - 10);
    const angle = Math.atan2(tip[1] - previous[1], tip[0] - previous[0]);
    const neck = [tip[0] - Math.cos(angle) * 12, tip[1] - Math.sin(angle) * 12];
    const left = [neck[0] + Math.sin(angle) * 5.7, neck[1] - Math.cos(angle) * 5.7];
    const right = [neck[0] - Math.sin(angle) * 5.7, neck[1] + Math.cos(angle) * 5.7];
    let traveled = 0;
    let shaft = path.filter((p, i) => {
      if (i > 0) traveled += distance(p, path[i - 1]);
      return traveled < end;
    }).concat([tip]);
    if (kind === 'dribble') {
      const count = Math.max(6, Math.ceil(end / 2.7));
      shaft = Array.from({ length: count + 1 }, (_, i) => {
        const d = i * end / count;
        const location = track.at(d);
        const ahead = track.at(d + 2);
        const behind = track.at(d - 2);
        const speed = distance(ahead, behind) || 1;
        const amplitude = Math.sin(d * .205) * 5.3 * Math.min(1, d / 12, (end - d) / 12);
        return [location[0] - (ahead[1] - behind[1]) / speed * amplitude,
          location[1] + (ahead[0] - behind[0]) / speed * amplitude];
      });
    }
    const command = `M${shaft.map(point).join('L')}`;
    const dash = action.lineStyle === 'solid' ? '' : action.lineStyle === 'dashed' || kind === 'pass' || kind === 'interception'
      ? '8 9' : kind === 'rebound' ? '13 5 3 5' : '';
    const style = `fill="none" stroke-linejoin="round" stroke-linecap="round" ${dash ? `stroke-dasharray="${dash}"` : ''}`;
    const thickness = kind === 'pass' ? 3.6 : 4.4;
    const target = editTarget === 'annotation'
      ? `<path d="${command}" fill="none" stroke="transparent" stroke-width="26" stroke-linecap="round" stroke-linejoin="round" pointer-events="stroke" />`
      : editTarget === 'endpoint'
        ? `<circle cx="${tip[0]}" cy="${tip[1]}" r="15" fill="transparent" pointer-events="fill" />`
        : '';
    return `${target}<path d="${command}" stroke="${palette.routeHalo}" stroke-width="${thickness + 2.4}" ${style} />
      <path d="${command}" stroke="${stroke}" stroke-width="${thickness}" ${style} />
      <polygon points="${point(tip)} ${point(left)} ${point(right)}" fill="${stroke}"${editTarget ? ' pointer-events="fill"' : ''} />
      ${kind === 'rebound' ? `<circle cx="${at[0]}" cy="${at[1]}" r="${(receiver?.radius || 3) + 6}" fill="none" stroke="${stroke}" stroke-width="2" />` : ''}
      ${action.after ? `<path d="M${action.after.map(p => point(project(p))).join('L')}" fill="none"
        stroke="${stroke}" stroke-width="3.6" stroke-dasharray="4 5" stroke-linecap="round" />` : ''}`;
  }

  function eventMarker(at, action, tokens, palette) {
    const nearest = tokens.find(token => distance(at, token.drawn) < token.radius + 5);
    const r = nearest ? distance(at, nearest.drawn) + nearest.radius + 10 : 12;
    const details = `fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    const glyph = action.kind === 'block'
      ? `<path d="M${-r * .75} ${-r * .75}L${r * .75} ${r * .75} M${r * .75} ${-r * .75}L${-r * .75} ${r * .75}"
        ${details} visibility="${nearest ? 'hidden' : 'visible'}" />
        <path d="M0 ${-r - 5}L${r + 5} 0 0 ${r + 5} ${-r - 5} 0Z" ${details} />`
      : `<circle cx="0" cy="0" r="${r}" ${details} />`;
    return `<g data-event-marker="${action.kind}" data-contact="${meterPoint(at)}" pointer-events="none"
      transform="translate(${point(at)})">
      <g stroke="${palette.routeHalo}" stroke-width="7">${glyph}</g>
      <g stroke="${action.team === 'defense' ? palette.defenseRoute : palette.offenseRoute}" stroke-width="3.3">${glyph}</g>
    </g>`;
  }

  function noteLeader(tokens, routes, flight, { max, fieldLength }) {
    if (!tokens.length) return '';
    const edge = max[1] - 9;
    const focus = routes.at(-1)?.at?.[0] ?? fieldLength / 2;
    const columns = Array.from({ length: 32 }, (_, i) => (i + 1) * fieldLength / 33)
      .sort((a, b) => Math.abs(a - focus) - Math.abs(b - focus));
    const occupied = tokens.map(({ at, drawn, radius }) => [at, drawn, radius + 9]);
    if (flight) occupied.push([flight, flight, 13]);
    for (const { kind, at, path } of routes) {
      if (!at) continue;
      if (kind === 'screen' || kind === 'boxout') {
        occupied.push([at, at, kind === 'screen' ? 30 : 44]);
      } else {
        path.slice(1).forEach((point, i) => occupied.push([path[i], point, 15]));
      }
    }
    // Retain the legacy search band, projected into the metric overlay.
    const starts = [height - 74, height - 51].map(y => (y - legacyField.top) * fieldWidth / legacyField.width / drawingUnit);
    for (const start of starts) {
      const column = columns.find(x => occupied.every(([[ax, ay], [bx, by], margin]) =>
        x < Math.min(ax, bx) - margin || x > Math.max(ax, bx) + margin ||
        start > Math.max(ay, by) + margin || edge < Math.min(ay, by) - margin));
      if (column) {
        return `<g data-note-leader="" fill="none" stroke="#624f37" opacity=".55">
          <path d="M${column} ${edge}V${start}" stroke-dasharray="4 5" stroke-width="1.8" />
          <circle cx="${column}" cy="${start}" r="3" stroke-width="1.5" />
        </g>`;
      }
    }
    return '';
  }

  function diagramScreens(frame, options) {
    if (!Array.isArray(options.screens)) return '';
    const time = options.diagramTime ?? frame.diagramTime ?? frame.t ?? 0;
    return options.screens.filter(screen => {
      const visible = !screen.hidden || options.showHiddenScreens;
      const active = options.showAllScreens || (time + 1e-9 >= screen.from && time <= screen.to + 1e-9);
      return visible && active && isPoint(screen.center) && isPoint(screen.tangent);
    }).map(screen => {
      const { id, by, beneficiary, against, center: [x, y], tangent: [tx, ty] } = screen;
      const angle = Math.atan2(ty, tx) * 180 / Math.PI;
      const length = Number.isFinite(screen.length) ? screen.length : .86;
      const thickness = Number.isFinite(screen.thickness) ? screen.thickness : .18;
      const selected = options.selectedScreen === id && id != null;
      const marker = selected ? ' stroke="#225886" stroke-width=".045"' : '';
      const hidden = screen.hidden ? ' opacity=".33"' : '';
      return `<rect data-review-screen="" data-screen-id="${html(id)}" data-screen-by="${html(by)}"
        data-screen-against="${html(against)}" data-screen-beneficiary="${html(beneficiary)}"
        data-screen-center="${x},${y}" data-screen-tangent="${tx},${ty}"
        transform="translate(${x} ${y}) rotate(${angle})" x="${-length / 2}" y="${-thickness / 2}"
        width="${length}" height="${thickness}" rx=".02" fill="#3e2a25"${marker}${hidden}
        ${options.editScreens ? '' : 'pointer-events="none"'} />`;
    }).join('');
  }

  PL.court = (frame = {}, options = {}, pixelsPerMeter = 1) => {
    const filter = options.filter ?? 'all';
    const dark = options.theme === 'dark';
    const versioned = options.animationVersion === 'half-court-v1';
    const palette = dark ? nightColors : versioned ? diagramColors : colors;
    const court = options.court === 'full' ? 'full' : 'half';
    const direction = options.direction === 'left' ? 'left' : 'right';
    const metrics = PL.courtGeometry(court, direction);
    const { length, width, height, viewBox, aspectRatio } = metrics;
    const [left, top] = viewBox;
    const project = oldPoint => projectPoint(oldPoint, length).map(value => value / drawingUnit);
    const drawing = {
      project, min: [left, top].map(value => value / drawingUnit),
      max: [left + width, top + height].map(value => value / drawingUnit),
      fieldLength: length / drawingUnit, fieldBreadth: fieldWidth / drawingUnit,
    };
    // Measured teaching diagrams use pre-spaced anchors, including the actual
    // out-of-bounds passer. Avoid drifting away from the marked screen point.
    const tokens = options.measuredDiagram || versioned
      ? (frame.players || []).filter(player => !versioned || player.placed !== false).map(player => {
        const at = project([player.x, player.y]);
        return { ...player, at, drawn: at, radius: options.diagramRadius || (court === 'full' ? 19 : 13) };
      })
      : separateTokens(frame.players || [], drawing);
    const event = PL.transitionEvent(frame);
    const actions = (frame.actions || []).concat(versioned ? frame.annotations || [] : []);
    const routes = (event ? actions.filter(action => !PL.isBallRouteAction(action)) : actions)
      .concat(event ? [PL.eventAction(event)] : [], options.previewActions || []).filter(action => {
      const structural = normalizedKind(action.kind) === 'screen';
      if (versioned && (action.hidden || options.routes === false || structural && Array.isArray(options.screens))) return false;
      if (options.focusRoles?.length && !options.focusRoles.includes(action.player)) return false;
      return filter === 'all' || actionTeam(action) === filter || structural;
    });
    const routesWithGeometry = routes.map(route => {
      const action = PL.resolveCourtAction(route, { court, direction });
      const geometry = routeGeometry(action, project);
      if (geometry.kind === 'screen' || geometry.kind === 'boxout') {
        geometry.angle = projectedAngle(action.angle, length, geometry.kind);
      }
      const glyph = geometry.kind === 'screen' && geometry.at
        ? visibleWall(geometry.at, geometry.angle, tokens, palette, drawing) : null;
      return { action, geometry, glyph };
    });
    const flight = Array.isArray(frame.flying) ? project(frame.flying) : null;
    const looseBall = !flight && Array.isArray(frame.looseBall) ? project(frame.looseBall) : null;
    const ballCenter = (flight || looseBall)?.map(value => value * drawingUnit);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width * pixelsPerMeter}" height="${height * pixelsPerMeter}" viewBox="${viewBox.join(' ')}"
      class="pl-court ${html(options.className)}" data-court-type="${court}" data-court-ratio="${aspectRatio}" style="--court-ratio:${aspectRatio}"
      data-unit-width="${width}" data-unit-height="${height}" role="img"
      ${frame.eventPhase ? `data-event-phase="${html(frame.eventPhase)}"` : ''}
      aria-label="${html(options.label || '篮球战术球场，进攻和防守各 1 至 5 号')}">
      <g pointer-events="none">${floor(metrics, dark, palette)}</g>
      <g transform="scale(${drawingUnit})">
        <g pointer-events="none">${routesWithGeometry.map(({ action, geometry, glyph }) => {
          const { at, path, control } = geometry;
          const points = at ? ` data-anchor="${meterPoint(at)}" data-action-end="${meterPoint(at)}"` : '';
          const start = path.length ? ` data-action-start="${meterPoint(path[0])}"` : '';
          const arc = control ? ` data-action-control="${meterPoint(control)}"` : '';
          let editTarget;
          let marker = '';
          if (versioned && options.editRoutes) {
            if (action.independent && action.id) {
              editTarget = 'annotation';
              marker = ` data-route-annotation="${html(action.id)}"`;
            } else if (bodyRouteKinds.has(geometry.kind) && action.anchors?.end !== 'fixed') {
              const actor = frame.players?.find(player => player.id === action.player && player.placed !== false);
              const end = action.points?.at(-1);
              if (actor && end && distance(end, [actor.x, actor.y]) < .025) {
                editTarget = 'endpoint';
                marker = ` data-route-endpoint="${html(actor.id)}"`;
              }
            }
          }
          return `<g data-action-kind="${html(geometry.kind)}" data-action-team="${html(actionTeam(action))}" data-action-player="${html(action.player)}"${points}${start}${arc}${marker}${glyph ? ' visibility="hidden"' : ''}>${actionSvg(action, geometry, tokens, palette, project, editTarget)}</g>`;
        }).join('')}
          ${routesWithGeometry.map(({ glyph }) => glyph?.svg || '').join('')}
          ${options.notes ? noteLeader(tokens, routesWithGeometry.map(({ geometry, glyph }) =>
            glyph ? { ...geometry, at: glyph.display } : geometry), flight || looseBall, drawing) : ''}
        </g>
        ${tokens.map(token => inboundMarker(token, palette)).join('')}
        ${tokens.map(token => tokenSvg(token, frame, options, palette)).join('')}
        ${routesWithGeometry.filter(({ geometry }) => ballEventKinds.has(geometry.kind) && geometry.at)
          .map(({ action, geometry }) => eventMarker(geometry.at, action, tokens, palette)).join('')}
      </g>
      ${options.showBall && ballCenter ? `<circle ${flight ? 'data-court-ball' : 'data-court-loose-ball'}="" cx="${ballCenter[0]}" cy="${ballCenter[1]}" r=".21" fill="#ffd173" stroke="#844228" stroke-width=".06" />` : ''}${versioned ? diagramScreens(frame, options) : ''}
    </svg>`;
  };

  PL.courtPng = async (frame, options = {}) => {
    const pixelsPerMeter = 60;
    const { width, height } = PL.courtGeometry(options.court, options.direction);
    const svg = new Blob([PL.court(frame, { ...options, notes: false }, pixelsPerMeter)], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svg);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * pixelsPerMeter);
      canvas.height = Math.round(height * pixelsPerMeter);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('图片生成失败')), 'image/png');
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  PL.downloadCourt = async (frame, options = {}, filename = 'Playlines.png') => {
    const blob = await PL.courtPng(frame, options);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename.endsWith('.png') ? filename : `${filename}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Fixture positions use the same opening and screen point in all pick-and-roll views.
  // Coordinates are authored from the baseline facing the half line, then rotated for the landscape workbench.
  const landscape = ([across, down]) => [100 - down, across];
  const setup = [[42,72],[88,25],[15,47],[67,55],[23,18],
                 [43,64.5],[81.5,26],[21,45],[61,51],[29.5,22]];
  const screen = [[42,72],[88,25],[15,47],[48,65],[23,18],
                  [43,64.5],[81.5,26],[21,45],[53,59],[29.5,22]];
  const over = [[66,49],[88,25],[15,47],[48,65],[23,18],
                [65,56.8],[81,29],[21.5,44.5],[61.5,49.5],[29.5,22]];
  const under = [[65,61],[88,25],[15,47],[48,65],[23,18],
                 [59,51],[81,29],[21.5,44.5],[55.5,53],[32,23]];
  const inside = [[66,49],[88,25],[15,47],[51,31],[23,18],
                  [64.5,56],[81,29],[21.5,44.5],[53.5,40.5],[32,23]];
  const finish = [[66,49],[88,25],[15,47],[50,24],[23,18],
                  [64.5,56],[81,29],[21.5,44.5],[55.5,33],[32,23]];
  const outside = [[65,61],[88,25],[15,47],[84,59],[23,18],
                   [61,53],[81,29],[21.5,44.5],[77.5,55],[32,23]];
  const free = [[65,61],[88,25],[15,47],[84,59],[23,18],
                [63,55],[81,29],[21.5,44.5],[77.5,55],[32,23]];
  const zoneOpen = [[50,73],[87,46],[13,46],[86,17],[55,37],
                    [41,56],[60,56],[29,28],[50,25],[71,28]];
  const zoneWing = [[50,73],[87,46],[13,46],[86,17],[55,37],
                    [51,47],[78,44],[40,31],[55,24],[76,23]];
  const zoneRecover = [[50,73],[87,46],[13,46],[86,17],[55,37],
                       [45,53],[65,55],[33,28],[50,25],[74,26]];
  const hoop = [50, 14.45];
  const change = (positions, replacements) => positions.map((p, i) => replacements[i] || p);
  const who = ['o1','o2','o3','o4','o5','d1','d2','d3','d4','d5'];
  const lineup = positions => positions.map((p, i) => {
    const [x, y] = landscape(p);
    return { id: who[i], x, y };
  });
  const name = id => `${id[0] === 'd' ? '防守' : '进攻'} ${id[1]} 号`;
  const act = (kind, player, points, label, extra = {}) => ({
    kind, team: player.startsWith('d') ? 'defense' : 'offense',
    player, points: points.map(landscape), label, ...extra
  });
  const pass = (player, target, start, end) =>
    act('pass', player, [start, end], `${name(player)}传给${name(target)}`, { target });
  const shot = (player, start, control, kind = 'shot', label = `${name(player)}出手`) =>
    act(kind, player, [start, hoop], label, { control: landscape(control) });
  const wall = act('screen', 'o4', [[46.2, 68]], '进攻 4 号为持球 1 号掩护，影响防守 1 号', {
    target: 'o1', defender: 'd1', angle: 15
  });
  const lift = act('run', 'o4', [setup[3], [56.5, 61], screen[3]], '进攻 4 号上提到防守 1 号身侧');
  const driveOver = act('dribble', 'o1', [screen[0], [45, 75], [53, 74], [60, 65], over[0]], '进攻 1 号从短墙持球侧运球借过');
  const driveUnder = act('dribble', 'o1', [screen[0], [47, 75], [56, 73], under[0]], '进攻 1 号借掩护向弧顶横移');
  const chaseOver = act('over', 'd1', [screen[5], [44, 71], [50, 73], [55, 70], [61, 65], over[5]], '防守 1 号从短墙持球侧挤过');
  const chaseUnder = act('under', 'd1', [screen[5], [41, 56], [46.7, 50], [53, 49], under[5]], '防守 1 号从短墙靠篮侧绕后');
  const showOver = act('defend', 'd4', [screen[8], [53, 51], over[8]], '防守 4 号上提延误持球者');
  const containUnder = act('defend', 'd4', [screen[8], [53, 56], under[8]], '防守 4 号保持靠近掩护人的位置');
  const rollIn = act('roll', 'o4', [over[3], [49.5, 50], [50, 39], inside[3]], '进攻 4 号由掩护点顺下到禁区');
  const popOut = act('pop', 'o4', [under[3], [61, 70], [73, 65], outside[3]], '进攻 4 号由掩护点外弹至强侧外线');
  const recoverInside = act('defend', 'd4', [over[8], [58, 46], inside[8]], '防守 4 号跟住顺下人，保护篮下');
  const recoverOutside = act('defend', 'd4', [under[8], [66, 56], outside[8]], '防守 4 号恢复对外弹人的对位');
  const resumeUnder = act('defend', 'd1', [outside[5], free[5]], '防守 1 号补一步封堵出手');
  const tagRoll = act('defend', 'd5', [over[9], [31, 23], inside[9]], '防守 5 号从弱侧底部收缩协防');

  let nextId = 0;
  function key(positions, ball, title, note, actions = [], t) {
    return { id: `k-${++nextId}`, title, note, players: lineup(positions), ball, actions, t };
  }

  const timed = frames => frames.map((frame, i) => ({
    ...frame, duration: i ? Math.round((frame.t - frames[i - 1].t) * 1000) / 1000 : undefined
  }));
  const opening = (note = '进攻 1 号持球。2 号站强侧底角，3 号拉到弱侧翼，5 号守住弱侧短角，给篮下留出通道。') =>
    key(setup, 'o1', '起始站位', note, [], 0);
  PL.opening = () => lineup(setup);

  const offenseRoll = timed([
    opening(),
    key(screen, 'o1', '4 号上提掩护', '4 号靠近防守 1 号侧前方站稳。1 号留在原位等待掩护成形。', [lift, wall], 1.2),
    key(over, 'o1', '1 号借掩护', '1 号贴住 4 号的外侧绕过短墙，把球带向强侧。底角和弱侧空间保持。', [wall, driveOver], 2.8),
    key(inside, 'o4', '4 号顺下接球', '4 号转身顺下到禁区。1 号把球送到 4 号移动后的接球点。', [rollIn, pass('o1','o4',over[0],inside[3])], 4.2),
    key(finish, null, '近筐终结', '4 号在近筐收球出手，持球亮环在出手时消失。', [
      act('run', 'o4', [inside[3], finish[3]], '进攻 4 号跨到近筐'),
      shot('o4', finish[3], [40, 13], 'shot', '进攻 4 号近筐出手')
    ], 5.4)
  ]);

  const defenseOpening = '防守 1 号贴住持球人靠篮侧。2 号守强侧底角，3 号守弱侧翼，4 号对位掩护人，5 号在弱侧短角准备协防。';
  const defenseOver = timed([
    opening(defenseOpening),
    key(screen, 'o1', '识别掩护', '防守 4 号随 4 号上提并提醒队友；防守 1 号贴住持球者，短墙紧邻其追防路线。', [wall, act('defend','d4',[setup[8], screen[8]],'防守 4 号随同号对位人上提')], 1.2),
    key(over, 'o1', '防守 1 号挤过', '防守 1 号从持球一侧挤过短墙，防守 4 号短暂上提限制持球人。', [wall, chaseOver, showOver], 2.8),
    key(inside, 'o4', '恢复顺下对位', '防守 4 号回追顺下人，防守 5 号从弱侧收进禁区一侧，守住到篮筐的通道。', [recoverInside, tagRoll], 4.2),
    key(finish, null, '终结前护筐', '防守 4 号继续贴近顺下人；弱侧在保持自己对位的同时护住篮筐。', [act('defend','d4',[inside[8], finish[8]],'防守 4 号移动到篮下护筐')], 5.4)
  ]);

  const defenseUnder = timed([
    opening(defenseOpening),
    key(screen, 'o1', '识别掩护', '防守 4 号随 4 号上提并提醒队友。双方十人和短墙位置与挤过情景一致。', [wall, act('defend','d4',[setup[8], screen[8]],'防守 4 号跟随自身对位')], 1.2),
    key(under, 'o1', '防守 1 号绕后', '防守 1 号从短墙靠篮的一侧绕后，防守 4 号留在自己对位附近，保护中路。', [wall, chaseUnder, containUnder], 2.8),
    key(outside, 'o1', '恢复外弹对位', '防守 4 号跟向外弹落点，防守 1 号回到进攻 1 号靠篮侧。', [recoverOutside, act('defend','d1',[under[5],outside[5]],'防守 1 号回到持球人靠篮侧')], 4.2),
    key(free, null, '靠近持球人封堵', '防守 1 号向投篮点补一步，防守 4 号守住强侧外线对位。', [act('defend','d1',[outside[5],free[5]],'防守 1 号贴回持球人')], 5.4)
  ]);
  defenseOver[3].ballAction = pass('o1','o4',over[0],inside[3]);
  defenseOver[4].ballAction = shot('o4',finish[3],[40,13]);
  defenseUnder[4].ballAction = shot('o1',free[0],[83,30]);

  const teamOver = timed(offenseRoll.map((frame, i) => ({
    ...frame, id: `team-over-${i}`, note: `${frame.note}${defenseOver[i].note}`,
    actions: [...frame.actions, ...defenseOver[i].actions.filter(action => action.kind !== 'screen')]
  })));
  const teamUnder = timed([
    opening(`${offenseRoll[0].note}${defenseOpening}`),
    key(screen, 'o1', '4 号上提掩护', '4 号站定，防守 4 号上提到同号对位；进攻 1 号继续持球。', [lift, wall, defenseUnder[1].actions[1]], 1.2),
    key(under, 'o1', '绕后让出外线', '防守 1 号从靠篮的一侧绕开。进攻 1 号保留运球，判断外线空间。', [wall, driveUnder, chaseUnder, containUnder], 2.8),
    key(outside, 'o1', '4 号外弹拉开', '4 号外弹将防守 4 号带到强侧外线。1 号继续持球，准备自己出手。', [popOut, recoverOutside], 4.2),
    key(free, null, '1 号外线出手', '1 号读到外线空间后直接出手。防守 1 号补防，球权在出手时结束。', [shot('o1',free[0],[83,30]),resumeUnder], 5.4)
  ]);

  const popFrames = timed([
    opening(),
    offenseRoll[1],
    key(under, 'o1', '1 号借掩护拉出空间', '1 号运球到弧顶右侧，留出 4 号走向外侧接应的空间。', [wall, driveUnder], 2.8),
    key(outside, 'o4', '4 号外弹接球', '4 号向外线打开身体接 1 号的传球。强侧底角继续保持宽度。', [popOut, pass('o1','o4',under[0],outside[3])], 4.2),
    key(outside, null, '4 号外线出手', '4 号在接球后的外线落点直接投篮。', [shot('o4',outside[3],[91,36])], 5.4)
  ]);

  // Teaching focus hides the other team's routes and notes while retaining its footwork.
  for (const [offense, defense] of [[offenseRoll, defenseOver], [popFrames, defenseUnder]]) {
    offense.forEach((frame, index) => {
      frame.motionActions = defense[index].actions.filter(action => action.team === 'defense');
    });
  }
  for (const [defense, offense] of [[defenseOver, offenseRoll], [defenseUnder, teamUnder]]) {
    defense.forEach((frame, index) => {
      frame.motionActions = offense[index].actions.filter(action => action.team === 'offense');
    });
  }

  const cutSetup = change(setup, { 1: [79,47], 6: [72,44], 3: [73,23], 8: [65,25] });
  const cutFinish = change(cutSetup, { 0: [47,26], 5: [51,34], 8: [64,25] });
  const cutFrames = timed([
    key(cutSetup, 'o1', '拉开起始站位', '1 号持球，2 号在侧翼。3、4、5 号拉开，给 1 号留下空切通道。', [], 0),
    key(cutSetup, 'o2', '1 号传给侧翼', '1 号先把球转到侧翼 2 号，防守视线转向球。', [pass('o1','o2',cutSetup[0],cutSetup[1])], 1),
    key(cutFinish, 'o2', '传球后空切', '1 号传球后向篮下切入，2 号持球等待回传窗口。', [act('run','o1',[cutSetup[0],[41,53],cutFinish[0]],'进攻 1 号从外侧弧顶切向篮下')], 2.5),
    key(cutFinish, 'o1', '接回传球', '2 号把球回传到篮下 1 号的落点；4 号在强侧维持牵制。', [pass('o2','o1',cutFinish[1],cutFinish[0])], 3.5)
  ]);

  const zoneFrames = timed([
    key(zoneOpen, 'o1', '2–3 区域布阵', '防守 1、2 号占两个上线，防守 3、4、5 号沿底线保护弱侧、篮下和强侧。', [], 0),
    key(zoneWing, 'o2', '翼侧接球时轮转', '球到强侧翼。近端上线 2 号上前防球，1 号补高位，5 号守强侧底角，4 号护筐，3 号往篮下收。', zoneWing.slice(5).map((p, i) => act('defend', who[i + 5], [zoneOpen[i + 5], p], [
      '防守 1 号补高位', '防守 2 号上前迎侧翼球', '防守 3 号收弱侧',
      '防守 4 号移动到篮下保护区', '防守 5 号补向强侧底角'
    ][i])), 1.7),
    key(zoneRecover, 'o1', '球回弧顶，恢复区域', '球由侧翼回到弧顶。两个上线重新看球，三个下线恢复底部三角覆盖。', zoneRecover.slice(5).map((p, i) => act('defend', who[i + 5], [zoneWing[i + 5], p], `防守 ${i + 1} 号恢复区域位置`)), 3.5)
  ]);
  zoneFrames[1].ballAction = pass('o1','o2',zoneOpen[0],zoneWing[1]);
  zoneFrames[2].ballAction = pass('o2','o1',zoneWing[1],zoneRecover[0]);

  const inbound = [[69,2],[85,37],[15,36],[36,24],[39,61],
                   [65,9],[78,38],[22,33],[42,25],[46,55]];
  const inboundCut = change(inbound, { 3: [53,19], 8: [48,25] });
  const inboundFrames = [
    key(inbound, 'o1', '底线外发球', '1 号站底线外持球，场内队员先拉开，4 号等待切入。', [], 0),
    key(inboundCut, 'o1', '4 号切入空档', '4 号抢到篮下空位，发球队员观察线路。', [act('run','o4',[inbound[3],[43,20],inboundCut[3]],'进攻 4 号横切到篮下')], 1),
    key(inboundCut, 'o4', '发球给 4 号', '1 号从底线外发球，4 号在篮下接球。', [pass('o1','o4',inboundCut[0],inboundCut[3])], 2)
  ];

  function tactic(id, title, category, side, description, frames, extra = {}) {
    return { id, title, category, side, description, frames, court: 'half', direction: 'right',
      timeMode: 'duration', source: '基础示范', tags: [], thumbnailFrame: Math.min(2, frames.length - 1), ...extra };
  }

  PL.teaching = [
    tactic('roll','挡拆顺下','半场进攻','offense','4 号站定掩护，1 号借过后观察顺下路线，最后把球送到篮下。',offenseRoll,{
      family:'挡拆', tags:['掩护','顺下'], keywords:['Pick and Roll','PnR','pick-and-roll'], related:'defense', thumbnailFrame:3
    }),
    tactic('pop','挡拆外弹','半场进攻','offense','读出外线空位。4 号改变掩护后的移动方向，在外线接球出手。',popFrames,{
      family:'挡拆', tags:['掩护','外弹'], keywords:['Pick and Pop','PnR','pick-and-pop'], related:'defense', thumbnailFrame:3
    }),
    tactic('cut','传球后空切','半场进攻','offense','1 号传给侧翼后切向篮下，2 号观察切入和回传时机。',cutFrames,{
      family:'传切', tags:['空切','传球'], keywords:['Give and Go'], thumbnailFrame:3
    }),
    tactic('defense','挡拆防守','人盯人防守','defense','保持同一个五对五开场，对照挤过与绕后，以及掩护人防守者的回位。',defenseOver,{
      family:'挡拆', tags:['挤过','绕后'], keywords:['Pick and Roll defense'], related:'roll',
      scenarios:[{id:'over',name:'挤过',frames:defenseOver},{id:'under',name:'绕后',frames:defenseUnder}]
    }),
    tactic('zone','2–3 联防随球移动','区域防守','defense','从两个上线和三个下线出发，练习球转移到翼侧时的补位。',zoneFrames,{
      family:'联防', tags:['联防','协防'], keywords:['2-3 Zone'], thumbnailFrame:1
    })
  ];

  PL.samples = [
    tactic('team-pnr','本队挡拆应对','个人攻防','personal','记录同一个高位挡拆在两种防守下的进攻读法。',teamOver,{
      family:'挡拆', tags:['攻防演练','挡拆'], status:'updated', thumbnailFrame:2,
      scenarios:[{id:'over',name:'挤过',frames:teamOver},{id:'under',name:'绕后',frames:teamUnder}]
    }),
    tactic('givego','传球后空切','半场进攻','personal','把球送到侧翼后，沿篮下通道切入接回传。',cutFrames,{
      family:'传切', tags:['空切','团队配合'], status:'saved', thumbnailFrame:3
    }),
    tactic('baseline','底线发球练习','边线球与底线球','personal','用底线发球和空切创造近筐接球窗口。',inboundFrames,{
      family:'发球', tags:['底线发球','训练'], status:'draft', timeMode:'auto', thumbnailFrame:1
    })
  ];

  const shotStart = change(setup, { 0: [54,59], 5: [56,51], 3: [58,35], 8: [54,32], 4: [26,24], 9: [35,28] });
  const stepEnd = change(shotStart, { 0: [59,77], 5: [63,66] });
  const baselineEnd = change(stepEnd, { 2: [34,12], 7: [39,22] });
  const boardEnd = change(baselineEnd, { 9: [46,28], 4: [38,34] });
  const stepback = act('stepback','o1',[shotStart[0],[55,66],stepEnd[0]],'进攻 1 号向外线后撤');
  const pullup = shot('o1',stepEnd[0],[79,24],'pullup','进攻 1 号后撤后干拔出手');
  const baselineRun = act('baseline','o3',[stepEnd[2],[15,26],[17,13],[27,12],baselineEnd[2]],'进攻 3 号沿底线切入');
  const boxout = act('boxout','d4',[baselineEnd[8]],'防守 4 号在靠篮侧卡位',{angle:8});
  const rebound = act('rebound','d5',[hoop,boardEnd[9]],'防守 5 号接到篮板球',{
    control:landscape([34,14]), target:'d5'
  });
  const lateClock = [
    key(shotStart,'o1','面框准备','进攻 1 号在中距离持球。弱侧球员保持站位，等后续出手。',[],0),
    key(stepEnd,'o1','后撤步','1 号向外撤，维持持球，先拉开出手空间。',[stepback],1),
    key(stepEnd,null,'干拔出手','1 号从后撤结束的位置干拔。仍用同一条投篮弧线标记。',[pullup],2),
    key(baselineEnd,null,'溜底线与卡位','球在空中时，进攻 3 号贴底线绕行，防守 4 号靠篮侧卡住对位人。',[baselineRun,boxout],3),
    key(boardEnd,'d5','抢到篮板','球从篮筐回弹，防守 5 号在收球点控制球。',[rebound],4)
  ];

  const rollVariants = [
    {id:'roll-high',name:'顺下到高位',end:[50,51],label:'4 号在高位罚球线附近成为传球目标。'},
    {id:'roll-low',name:'顺下到低位',end:[63,29],label:'4 号在近侧低位卡住接球角度。'},
    {id:'roll-paint',name:'顺下到禁区',end:inside[3],label:'4 号深入禁区，压到篮筐正面的接球落点。'}
  ].map(variant => {
    const route = act('roll','o4',[over[3],[49,54],variant.end],`进攻 4 号${variant.name}`);
    const positions = change(inside,{3:variant.end,8:[56,39]});
    return { ...variant, frames: [...offenseRoll.slice(0,3),
      {...key(positions,'o4',`4 号${variant.name}`,variant.label,[route,pass('o1','o4',over[0],variant.end)],4.2),duration:1.4}
    ] };
  });

  const popVariants = [
    {id:'pop-catch',name:'外弹接球',frames:popFrames.slice(0,4)},
    {id:'pop-shot',name:'外弹接球再出手',frames:popFrames},
    {id:'pop-handler',name:'外弹后持球人出手',frames:teamUnder.map(frame=>({...frame,actions:frame.actions.filter(action => action.team === 'offense')}))}
  ];
  PL.actionLab = tactic('action-lab','动作图形练习','个人攻防','personal','比较半场投篮、顺下落点与外弹之后的三种终结。',lateClock,{
    tags:['动作图例','演练'], timeMode:'auto', status:'saved',
    scenarios:[{id:'late-clock',name:'后撤、出手与篮板',frames:lateClock},...rollVariants,...popVariants]
  });

  const gallery = [
    { group:'court', title:'人盯人开场', code:'同号对位', note:'防守 1 号在持球人的靠篮侧。强侧接应、弱侧协防和篮下通道都可从十人站位读出。', frame:offenseRoll[0] },
    { group:'court', title:'持球、选中与候选', code:'外圈状态', note:'亮金环表示持球，双环表示选中，稀疏的紫色虚环提示候选。球员号码留在图形内部。', frame:offenseRoll[0], opts:{selected:'o4',candidates:['d1'],showBall:true}},
    { group:'offense', title:'普通跑位及转向', code:'连续实线路线', note:'按实际转向保留折线，末端一个箭头标出球员落点。', frame:cutFrames[2] },
    { group:'offense', title:'运球', code:'连续波浪线', note:'持球亮环跟随进攻 1 号，波浪线把运球与无球跑位区分开。', frame:offenseRoll[2] },
    { group:'offense', title:'传球', code:'短虚线箭头', note:'路线从出手点指向接球点。接球后亮环转到侧翼 2 号。', frame:cutFrames[1] },
    { group:'offense', title:'掩护', code:'短梯形墙', note:'短墙靠近防守 1 号的追防路线，跟随 4 号的站位角度。', frame:offenseRoll[1] },
    ...rollVariants.map(item => ({group:'offense',title:item.name,code:'向内实线',note:item.label,frame:item.frames.at(-1)})),
    { group:'offense', title:'外弹到外线', code:'向外实线', note:'4 号从同一个掩护位置向外拉开，再在外线落点接球。', frame:popFrames[3] },
    { group:'offense', title:'外弹接球再出手', code:'接球与出手分帧', note:'4 号在上一帧接球，这一帧从外线落点出手。', frame:popFrames[4] },
    { group:'offense', title:'外弹后持球人出手', code:'弧顶持球人出手', note:'4 号外弹拉开，进攻 1 号保留球权直到自己在弧顶出手。', frame:popVariants[2].frames[4] },
    { group:'offense', title:'投篮', code:'出手弧线', note:'出手点到所攻篮筐使用统一弧线，出手时持球亮环消失。', frame:offenseRoll[4] },
    { group:'offense', title:'后撤步', code:'向后短折线', note:'箭头落在后撤结束的位置，此帧仍保留持球亮环。', frame:lateClock[1] },
    { group:'offense', title:'干拔出手', code:'统一出手弧线', note:'从后撤落点接着出手，沿用标准投篮弧线。', frame:lateClock[2] },
    { group:'offense', title:'溜底线', code:'贴底线的实线', note:'从弱侧沿底线向篮下空档移动。落点在该箭头末端。', frame:{...lateClock[3],actions:[baselineRun]} },
    { group:'defense', title:'挤过', code:'短墙的持球侧', note:'防守 1 号从持球侧绕过短墙，防守 4 号短暂上提延误。', frame:defenseOver[2] },
    { group:'defense', title:'绕后', code:'短墙的靠篮侧', note:'保持相同开场与掩护点，防守 1 号选择走靠篮侧，4 号留在对位附近。', frame:defenseUnder[2] },
    { group:'defense', title:'2–3 联防轮转', code:'两上线、三下线', note:'球到侧翼后，近侧上线迎上，其他人补高位、篮下与弱侧。', frame:zoneFrames[1] },
    { group:'defense', title:'卡位', code:'成对弧形括挡', note:'括挡画在卡位人两侧，显示其和进攻人、篮筐的关系。', frame:{...lateClock[3],actions:[boxout]} },
    { group:'defense', title:'抢篮板', code:'回弹曲线与收球点', note:'球从篮筐回弹到收球落点。防守 5 号获得球权，亮环随之转移。', frame:lateClock[4] }
  ];

  PL.renderLegend = (root, { snapshot, labHref } = {}) => {
    const groups = [
      {id:'all',label:'全部标识'}, {id:'court',label:'站位与状态'},
      {id:'offense',label:'进攻动作'}, {id:'defense',label:'防守动作'}
    ];
    const lab = typeof labHref === 'string' ? labHref : '#player?id=action-lab';
    let category = groups.some(group => group.id === snapshot?.category) ? snapshot.category : 'all';
    let selected = Number.isInteger(snapshot?.selected) && gallery[snapshot.selected] ? snapshot.selected : null;
    root.innerHTML = `<section class="court-legend" aria-labelledby="court-legend-title">
      <header class="court-legend-heading">
        <div><h1 id="court-legend-title">场上标识</h1>
          <p>从十人站位、路线和球权读懂战术。点开任一图示可以放大查看。</p></div>
        <a class="court-legend-lab" href="${html(lab)}" data-route="player">打开动作练习 ${PL.icon?.('play',16) || ''}</a>
      </header>
      <div class="court-legend-strip">
        <div class="court-legend-teams" aria-label="球员编号图例">
          <span><i class="court-team-symbol is-offense" aria-hidden="true">1</i> 进攻 1–5 号</span>
          <span><i class="court-team-symbol is-defense" aria-hidden="true">1</i> 防守 1–5 号</span>
        </div>
        <span class="court-legend-strip-note">动作说明、时间与讲解均在球场外</span>
      </div>
      <div class="court-legend-filters" role="group" aria-label="筛选战术标识">
        ${groups.map(({id,label}) => `<button type="button" data-legend-filter="${id}" aria-pressed="${id === category}">${label}</button>`).join('')}
      </div>
      <div class="court-legend-results"></div>
      <dialog class="court-legend-dialog" aria-labelledby="court-dialog-title">
        <header><div><p class="court-legend-meta" data-legend-code></p><h2 id="court-dialog-title"></h2></div>
          <form method="dialog"><button class="court-legend-close" aria-label="关闭图示">×</button></form></header>
        <div class="court-legend-large"></div>
        <footer><p data-legend-note></p><button type="button" data-legend-save>保存 PNG</button></footer>
      </dialog>
    </section>`;
    const section = root.querySelector('.court-legend');
    const dialog = section.querySelector('dialog');
    let trigger = null;

    function draw() {
      const results = section.querySelector('.court-legend-results');
      results.innerHTML = groups.slice(1).filter(group => category === 'all' || group.id === category).map(group => `
        <section class="court-legend-group" aria-label="${group.label}">
          <h2>${group.label}</h2>
          <div class="court-legend-grid">
            ${gallery.filter(item => item.group === group.id).map(item => `<button type="button" class="court-legend-card" data-legend-item="${gallery.indexOf(item)}">
              <div class="court-legend-preview">${PL.court(item.frame,item.opts)}</div>
              <div class="court-legend-card-body"><div><strong>${item.title}</strong><span>${item.code}</span></div>
                <span class="court-legend-expand" aria-hidden="true">${PL.icon?.('maximize',16) || '+'}</span></div>
              <p>${item.note}</p>
            </button>`).join('')}
          </div>
        </section>`).join('');
    }

    section.addEventListener('click', event => {
      const filter = event.target.closest('[data-legend-filter]');
      const card = event.target.closest('[data-legend-item]');
      if (filter) {
        category = filter.dataset.legendFilter;
        section.querySelectorAll('[data-legend-filter]').forEach(button =>
          button.setAttribute('aria-pressed', String(button === filter)));
        draw();
      }
      if (card) {
        trigger = card;
        selected = Number(card.dataset.legendItem);
        const item = gallery[selected];
        dialog.querySelector('[data-legend-code]').textContent = item.code;
        dialog.querySelector('h2').textContent = item.title;
        dialog.querySelector('[data-legend-note]').textContent = item.note;
        dialog.querySelector('.court-legend-large').innerHTML = PL.court(item.frame, item.opts);
        dialog.querySelector('[data-legend-save]').textContent = '保存 PNG';
        dialog.showModal();
      }
    });

    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => trigger?.focus());
    dialog.querySelector('[data-legend-save]').addEventListener('click', async event => {
      const button = event.currentTarget;
      const item = gallery[selected];
      button.disabled = true;
      try {
        await PL.downloadCourt(item.frame, item.opts, `Playlines-${item.title}.png`);
        button.textContent = '已下载 PNG';
      } catch {
        button.textContent = '重试保存';
      } finally {
        button.disabled = false;
      }
    });
    draw();
    PL.pageLifecycle({
      snapshot: () => ({category, selected}),
      dispose() {
        trigger = null;
        if (dialog.open) dialog.close();
      }
    });
  };
})();
