import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCompetition } from '../lib/competition.mjs';
import { launchBrowser } from './playwright.mjs';
import { resultFile } from './court-checks.mjs';

const combinations = ['half', 'full'].flatMap(court => ['left', 'right'].map(direction => ({ court, direction })));
const lengthOf = court => court === 'full' ? 28 : 14;
const expectedMeters = ([x, y], court) => [(9 * x - 38) * lengthOf(court) / 824, (5.6 * y - 31) * 15 / 498];
const near = (actual, expected, tolerance = .01, description = '') => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${description} ${actual} ≈ ${expected} ±${tolerance}`);
};
const nearPoint = (actual, expected, tolerance, description) => {
  near(actual[0], expected[0], tolerance, `${description} x`);
  near(actual[1], expected[1], tolerance, `${description} y`);
};

let browser;
let page;
let markings;
const evidence = {};

before(async () => {
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.setContent('<style>body{margin:0} svg.pl-court{display:block;width:600px;height:auto}</style><main></main>');
  await page.addScriptTag({ path: fileURLToPath(new URL('../web/court.js', import.meta.url)) });
  markings = await page.evaluate(configurations => configurations.flatMap(options => ['light', 'dark'].map(theme => {
    document.querySelector('main').innerHTML = window.PL.court({}, { ...options, theme });
    const svg = document.querySelector('svg');
    const field = svg.querySelector('[data-court-field]');
    const shape = (container, name) => container.querySelector(`[data-court-line="${name}"]`);
    const pair = (element, x, y) => [Number(element.getAttribute(x)), Number(element.getAttribute(y))];
    const screenPoint = (element, x, y) => {
      const transform = svg.getScreenCTM().inverse().multiply(element.getScreenCTM());
      const result = new DOMPoint(x, y).matrixTransform(transform);
      return [result.x, result.y];
    };
    const measurePath = (element, divisions = 80) => {
      const length = element.getTotalLength();
      return Array.from({ length: divisions + 1 }, (_, i) => {
        const { x, y } = element.getPointAtLength(length * i / divisions);
        return screenPoint(element, x, y);
      });
    };
    const stroke = element => parseFloat(getComputedStyle(element).strokeWidth);
    const vectorLine = element => ['1', '2'].map(i => screenPoint(element, ...pair(element, `x${i}`, `y${i}`)));
    const rim = element => ({ center: screenPoint(element, ...pair(element, 'cx', 'cy')),
      circle: element.localName === 'circle', radius: Number(element.getAttribute('r')) });
    const bounds = element => {
      const { x, y, width, height } = element.getBBox();
      return [x, y, width, height];
    };
    const boundary = shape(svg, 'boundary');
    const middle = shape(svg, 'midline');
    const center = shape(svg, 'center');
    const ends = [...svg.querySelectorAll('[data-court-end]')].map(end => ({
      side: end.dataset.courtEnd,
      rim: rim(shape(end, 'rim')),
      backboard: vectorLine(shape(end, 'backboard')),
      freeThrowLine: vectorLine(shape(end, 'free-throw-line')),
      freeThrow: measurePath(shape(end, 'free-throw')),
      key: measurePath(shape(end, 'key')),
      three: measurePath(shape(end, 'three-point'), 150),
      restricted: measurePath(shape(end, 'no-charge'), 120),
      stroke: stroke(shape(end, 'three-point')),
    }));
    return { ...options, theme, field: bounds(field), boundary: bounds(boundary), boundaryStroke: stroke(boundary),
      midline: vectorLine(middle), center: measurePath(center, 480), centerStroke: stroke(center), ends };
  })), combinations);
});

after(async () => {
  await browser?.close();
  await resultFile('court-geometry.json', evidence);
});

test('CB-T01.1–04 real boundaries, mirrored ends and corresponding full-court cuts', () => {
  for (const model of markings) {
    const length = lengthOf(model.court);
    assert.deepEqual(model.field, [0, 0, length, 15]);
    near(model.boundary[1] + model.boundaryStroke / 2, 0);
    near(model.boundary[1] + model.boundary[3] - model.boundaryStroke / 2, 15);
    const mid = model.court === 'full' || model.direction === 'left' ? 14 : 0;
    near(model.midline[0][0], mid);
    near(model.midline[1][0], mid);
    near(model.boundaryStroke, .05, 1e-6);
    if (model.court === 'full') {
      near(model.boundary[0] + model.boundaryStroke / 2, 0);
      near(model.boundary[0] + model.boundary[2] - model.boundaryStroke / 2, 28);
      assert.deepEqual(model.ends.map(end => end.side), ['left', 'right']);
      const other = markings.find(other => other.court === 'full' && other.direction !== model.direction && other.theme === model.theme);
      assert.deepEqual(model.ends, other.ends);
      assert.deepEqual(model.center, other.center);
      continue;
    }
    assert.deepEqual(model.ends.map(end => end.side), [model.direction]);
    const left = model.direction === 'left';
    const endEdge = left ? model.boundary[0] + model.boundaryStroke / 2
      : model.boundary[0] + model.boundary[2] - model.boundaryStroke / 2;
    near(endEdge, left ? 0 : 14);
    assert.ok(model.center.every(([x]) => left ? x <= mid + .001 : x >= mid - .001));
    near(Math.max(...model.center.map(([x]) => Math.abs(x - mid))) + model.centerStroke / 2, 1.8);

    const full = markings.find(other => other.court === 'full' && other.theme === model.theme);
    const translate = ([x, y]) => [x + (left ? 0 : 14), y];
    const clippedEnd = full.ends.find(end => end.side === model.direction);
    for (const name of ['backboard', 'freeThrowLine', 'freeThrow', 'key', 'three', 'restricted']) {
      model.ends[0][name].forEach((point, i) => nearPoint(translate(point), clippedEnd[name][i], .02, `${name} cropped`));
    }
    for (const halfPoint of model.center) {
      const [x, y] = translate(halfPoint);
      assert.ok(full.center.some(([cx, cy]) => Math.hypot(cx - x, cy - y) <= .02), 'half center arc overlaps full center circle');
    }
  }
  evidence['CB-T01'] = { result:'PASS', markings };
});

test('CB-T02.1–04 rim, key, foul radius, three-point join and no-charge measurements', () => {
  for (const model of markings) {
    const length = lengthOf(model.court);
    const center = model.midline[0][0];
    for (const [x, y] of model.center) near(Math.hypot(x - center, y - 7.5) + model.centerStroke / 2, 1.8);
    for (const end of model.ends) {
      const local = ([x, y]) => [end.side === 'left' ? x : length - x, y];
      const localRim = local(end.rim.center);
      nearPoint(localRim, [1.575, 7.5]);
      assert.ok(end.rim.circle && end.rim.radius > 0);
      const [boardStart, boardStop] = end.backboard.map(local);
      near(boardStart[0], boardStop[0]);
      assert.ok(boardStart[0] > 0 && boardStart[0] < localRim[0] && boardStop[1] > boardStart[1]);
      const [foulStart, foulStop] = end.freeThrowLine.map(local);
      near(foulStart[0], foulStop[0]);
      near(foulStart[0] + end.stroke / 2, 5.8);
      near(foulStop[1] - foulStart[1], 3.6);
      const keyY = end.key.map(point => local(point)[1]);
      near(Math.min(...keyY) - end.stroke / 2, 5.05);
      near(Math.max(...keyY) + end.stroke / 2, 9.95);
      near(Math.max(...keyY) - Math.min(...keyY) + end.stroke, 4.9);
      for (const point of end.freeThrow) {
        const [x, y] = local(point);
        near(Math.hypot(x - foulStart[0], y - 7.5) + end.stroke / 2, 1.8);
        assert.ok(x >= foulStart[0] - .01);
      }

      const three = end.three.map(local);
      near(three[0][1] - end.stroke / 2, .90);
      near(three.at(-1)[1] + end.stroke / 2, 14.10);
      const join = 1.575 + Math.sqrt(6.725 ** 2 - 6.575 ** 2);
      near(join, 2.990, .02);
      for (const [x, y] of three.filter(([x]) => x >= join - .01)) {
        near(Math.hypot(x - localRim[0], y - 7.5) + end.stroke / 2, 6.75);
      }
      assert.ok(three.some(([x, y]) => Math.abs(y - .925) < .01 && x > join - .25));
      assert.ok(three.some(([x, y]) => Math.abs(y - 14.075) < .01 && x > join - .25));

      const noCharge = end.restricted.map(local);
      near(noCharge[0][0], 1.2);
      near(noCharge.at(-1)[0], 1.2);
      near(localRim[0] - noCharge[0][0], .375);
      near(noCharge[0][1], 7.5 - 1.275);
      near(noCharge.at(-1)[1], 7.5 + 1.275);
      for (const [x, y] of noCharge.filter(([x]) => x >= 1.575 - .001)) {
        near(Math.hypot(x - localRim[0], y - 7.5) + end.stroke / 2, 1.3);
      }
    }
  }
  evidence['CB-T02'] = { result:'PASS', measuredIn:'CB-T01.markings' };
});

test('CB-T07.1–03 exact, reversible and unclipped projection for anchors and routes', async () => {
  const box = [-4, 0, 50, 100, 104];
  const old = box.flatMap(x => box.map(y => [x, y]));
  old.push([38 / 9, 31 / 5.6], [862 / 9, 31 / 5.6], [38 / 9, 529 / 5.6], [862 / 9, 529 / 5.6], [20, 35], [-24, 124], [124, -24]);
  const observed = await page.evaluate(({ old, configurations }) => configurations.map(options => {
    const { PL } = window;
    const movement = {kind:'run', player:'o1', points:[[20,35],[43,62],[72,64]]};
    const shot = {kind:'shot', player:'o2', goal:'fixed', points:[[44,38],[86,50]], control:[-24,124]};
    const play = { ball:'o1', flying:[39,60], players:[{id:'o1',x:20,y:35},{id:'d1',x:20,y:35}], actions:[movement,shot] };
    document.querySelector('main').innerHTML = PL.court(play, { ...options, selected:'o1', filter:'offense', showBall:true });
    const svg = document.querySelector('svg');
    const movementGroup = svg.querySelector('[data-action-kind="run"]');
    const track = movementGroup.querySelector('path');
    const result = (name, element) => element.getAttribute(name).split(',').map(Number);
    const pointOnPath = length => {
      const point = track.getPointAtLength(length).matrixTransform(svg.getScreenCTM().inverse().multiply(track.getScreenCTM()));
      return [point.x, point.y];
    };
    const marker = svg.querySelector('[data-court-ball]');
    const playerGroup = svg.querySelector('[data-player="o1"]');
    const shift = new DOMPoint(0,0).matrixTransform(svg.getScreenCTM().inverse().multiply(playerGroup.getScreenCTM()));
    const projection = old.map(point => PL.projectCourtPoint(point, options.court));
    return {
      projection, inverse: projection.map(point => PL.unprojectCourtPoint(point, options.court)),
      original: play.players.map(({x,y}) => [x,y]),
      anchor: result('data-anchor', playerGroup), nudge: [shift.x, shift.y],
      movementStart: result('data-action-start', movementGroup), end: result('data-action-end', movementGroup),
      routeStart: pointOnPath(0), routeMiddle: pointOnPath(track.getTotalLength() * .25),
      control: result('data-action-control', svg.querySelector('[data-action-kind="shot"]')),
      flying: [Number(marker.getAttribute('cx')), Number(marker.getAttribute('cy'))],
    };
  }), { old, configurations:combinations });

  for (const [i, entry] of observed.entries()) {
    const { court } = combinations[i];
    old.forEach((point, index) => {
      nearPoint(entry.projection[index], expectedMeters(point, court), 1e-6, 'legacy projection');
      nearPoint(entry.inverse[index], point, 1e-6, 'inverse projection');
    });
    assert.ok(entry.projection[0][0] < 0 && entry.projection[0][1] < 0);
    assert.ok(entry.projection[24][0] > lengthOf(court) && entry.projection[24][1] > 15);
    assert.ok(box.every((_, index) => index === 0 || entry.projection[index * 5][0] > entry.projection[(index - 1) * 5][0]));
    assert.deepEqual(entry.original, [[20,35],[20,35]]);
    for (const key of ['anchor', 'movementStart', 'routeStart']) nearPoint(entry[key], expectedMeters([20,35], court), .01, key);
    assert.ok(Math.hypot(...entry.anchor.map((n, j) => n - entry.nudge[j])) > .03, 'crowded shirt can move off its real anchor');
    nearPoint(entry.end, expectedMeters([72,64], court), .01);
    nearPoint(entry.control, expectedMeters([-24,124], court), .01);
    nearPoint(entry.flying, expectedMeters([39,60], court), 1e-6);
    const segment = [expectedMeters([20,35], court), expectedMeters([43,62], court)];
    const v = segment[1].map((n, j) => n - segment[0][j]);
    const w = entry.routeMiddle.map((n, j) => n - segment[0][j]);
    near(v[0] * w[1] - v[1] * w[0], 0, .02, 'rendered route follows the projected first leg');
  }
  evidence['CB-T07'] = { result:'PASS', old, combinations, observed };
});

test('CB-T08.1 F1 all four sides and F2 all 30 actual inbound anchors, ties and numbers', async () => {
  const { plays } = await loadCompetition({ mode:'acceptance' });
  const cases = plays.flatMap(({ court, direction, frames }) => frames.filter(frame => frame.players.some(player => player.inbound))
    .map(frame => ({ court, direction, frame })));
  assert.equal(cases.reduce((sum, {frame}) => sum + frame.players.filter(player => player.inbound).length, 0), 30);
  for (const id of ['cba-baseline-lob-01', 'cba-baseline-lob-08', 'wnba-inbound-lane-jump-07', 'wnba-decoy-stagger-back-screen-03']) {
    assert.ok(cases.some(({frame}) => frame.id === id));
  }
  const entryPoints = [[-4,35,'baseline'],[104,65,'baseline'],[36,-4,'sideline'],[64,104,'sideline']];
  for (const options of combinations) {
    const players = entryPoints.map(([x,y,inbound],i) => ({id:`o${i+1}`,x,y,inbound}));
    cases.push({ ...options, frame:{id:'f1',players,ball:'o1',actions:[]} });
  }
  const measurements = await page.evaluate(cases => cases.flatMap(({court,direction,frame}) => {
    document.querySelector('main').innerHTML = window.PL.court(frame,{court,direction,showBall:true});
    const svg = document.querySelector('svg');
    const outer = svg.getBoundingClientRect();
    const transform = element => svg.getScreenCTM().inverse().multiply(element.getScreenCTM());
    const position = (element,x,y) => {
      const p = new DOMPoint(x,y).matrixTransform(transform(element));
      return [p.x,p.y];
    };
    const contained = element => {
      const box = element.getBoundingClientRect();
      return box.left >= outer.left - 1 && box.top >= outer.top - 1 && box.right <= outer.right + 1 && box.bottom <= outer.bottom + 1;
    };
    return frame.players.filter(player => player.inbound).map(player => {
      const marker = svg.querySelector(`[data-inbound-anchor="${player.id}"]`);
      const dot = marker.querySelector('circle');
      const link = marker.querySelector('path');
      const start = link.getPointAtLength(0);
      const tail = link.getPointAtLength(link.getTotalLength());
      const token = svg.querySelector(`[data-player="${player.id}"]`);
      const action = svg.querySelector(`[data-action-kind="pass"][data-action-player="${player.id}"]`) ||
        (frame.ballEvent?.from === player.id && svg.querySelector(`[data-action-kind="${frame.ballEvent.kind}"]`));
      return { id:frame.id, court, player, dot:position(dot,dot.cx.baseVal.value,dot.cy.baseVal.value),
        linkStart:position(link,start.x,start.y), linkEnd:position(link,tail.x,tail.y), tokenCenter:position(token,0,0),
        anchor:marker.dataset.anchor.split(',').map(Number), label:token.querySelector('text').textContent,
        isVisible:contained(dot) && contained(token), passStart:action?.dataset?.actionStart?.split(',').map(Number) };
    });
  }), cases);
  assert.equal(measurements.length, 46);
  for (const item of measurements) {
    const { player, court, id } = item;
    const expected = expectedMeters([player.x,player.y], court);
    for (const key of ['dot','anchor','linkStart']) nearPoint(item[key],expected,.01,`${id} ${key}`);
    nearPoint(item.linkEnd,item.tokenCenter,.01,`${id} tether joins shirt`);
    if (item.passStart) nearPoint(item.passStart,expected,.01,`${id} flight origin`);
    assert.ok(player.inbound === 'baseline' ? item.dot[0] < 0 || item.dot[0] > lengthOf(court) : item.dot[1] < 0 || item.dot[1] > 15);
    assert.ok(item.tokenCenter[0] >= 0 && item.tokenCenter[0] <= lengthOf(court));
    assert.ok(item.tokenCenter[1] >= 0 && item.tokenCenter[1] <= 15);
    assert.equal(item.label, player.id[1]);
    assert.equal(item.isVisible,true,`${id} ${player.id} fits the SVG`);
  }
  evidence['CB-T08.1'] = { result:'PASS', measurements };
});

test('CB-T08.2–03 mirrored/meter glyph vectors, stable short-wall anchors and filter semantics', async () => {
  const { plays } = await loadCompetition({ mode:'acceptance' });
  const ids = ['nba-suns-spain-roll-06','wnba-hedge-low-help-03','wnba-hedge-low-help-04','wnba-hedge-low-help-05',
    'wnba-hedge-low-help-06','nba-spurs-horns-backdoor-03','nba-spurs-horns-backdoor-04'];
  const cases = ids.map(id => {
    const play = plays.find(candidate => candidate.frames.some(frame => frame.id === id));
    return { court:play.court,direction:play.direction,frame:play.frames.find(frame => frame.id === id) };
  });
  for (const options of combinations) {
    const actions = [{kind:'screen',player:'o1',points:[[50,50]],angle:30}, {kind:'boxout',player:'d1',points:[[30,40]],angle:30}];
    cases.push({ ...options, frame:{id:'static',players:[],actions} });
    cases.push({ ...options, frame:{id:'offset',players:[{id:'o1',x:50,y:50}],actions} });
  }
  const results = await page.evaluate(cases => cases.flatMap(({court,direction,frame}) => ['all','offense','defense'].map(filter => {
    document.querySelector('main').innerHTML = window.PL.court(frame,{court,direction,filter});
    const svg = document.querySelector('svg');
    const describe = (glyph, axis) => {
      const matrix = svg.getScreenCTM().inverse().multiply(glyph.getScreenCTM());
      const anchor = new DOMPoint(0,0).matrixTransform(matrix);
      const tip = new DOMPoint(...axis).matrixTransform(matrix);
      return { anchor:[anchor.x,anchor.y], axis:[tip.x-anchor.x,tip.y-anchor.y],
        scales:[Math.hypot(matrix.a,matrix.b),Math.hypot(matrix.c,matrix.d)] };
    };
    const walls = [...svg.querySelectorAll('[data-action-kind="screen"]')].map(group => ({
      player:group.dataset.actionPlayer, anchor:group.dataset.anchor.split(',').map(Number),
      draw:describe(group.querySelector('[data-screen-glyph]'),[0,1]),
    }));
    const visible = [...svg.querySelectorAll('[data-screen-glyph]')].filter(glyph => getComputedStyle(glyph).visibility !== 'hidden');
    const box = svg.querySelector('[data-boxout-glyph]');
    return { id:frame.id, filter,court,walls,visible:visible.map(glyph => describe(glyph,[0,1])),
      box:box ? describe(box,[1,0]) : null };
  })), cases);

  for (const { id, court, filter, walls, visible, box } of results) {
    assert.equal(walls.length, visible.length, `${id} has one visible glyph per structural action`);
    if (ids.slice(4).includes(id)) {
      assert.equal(walls.length,0,`${id} has no screen`);
      continue;
    }
    assert.equal(walls.length,1);
    const geometry = id === ids[0] ? { point:[49,53], player:'o2' }
      : id.startsWith('wnba') ? { point:[46,33],player:'o5',angle:12 }
      : { point:[50,50],player:'o1',angle:30 };
    assert.equal(walls[0].player,geometry.player);
    nearPoint(walls[0].anchor,expectedMeters(geometry.point,court),.01,id);
    nearPoint(walls[0].draw.anchor,walls[0].anchor,.01,id);
    if (id === 'offset') assert.ok(Math.hypot(...visible[0].anchor.map((n,i) => n - walls[0].anchor[i])) > .1);
    if (geometry.angle !== undefined) {
      const angle = geometry.angle * Math.PI / 180;
      const expected = [-Math.sin(angle)*lengthOf(court)/824, Math.cos(angle)*15/498];
      for (const glyph of [walls[0].draw,visible[0]]) {
        near(glyph.scales[0], glyph.scales[1],1e-6);
        const difference = Math.atan2(glyph.axis[1],glyph.axis[0]) - Math.atan2(expected[1],expected[0]);
        near(Math.sin(difference),0,Math.sin(Math.PI / 180));
      }
    }
    if (id === 'static' || id === 'offset') {
      assert.equal(Boolean(box),filter !== 'offense');
      if (box) {
        const angle = Math.PI/6;
        const expected = Math.atan2(Math.sin(angle)*15/498,Math.cos(angle)*lengthOf(court)/824);
        near(Math.sin(Math.atan2(box.axis[1],box.axis[0])-expected),0,Math.sin(Math.PI/180));
        near(box.scales[0],box.scales[1],1e-6);
      }
    }
  }
  evidence['CB-T08.2–3'] = { result:'PASS', results };
});
