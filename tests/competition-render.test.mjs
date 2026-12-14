import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { meters, near } from './court-checks.mjs';
import { browserTimelineSource } from '../scripts/timeline-source.mjs';

const scope = createContext({ window: {} });
runInContext(await browserTimelineSource(), scope);
for (const source of ['court.js', 'player.js']) {
  runInContext(readFileSync(new URL(`../web/${source}`, import.meta.url), 'utf8'), scope);
}
const { PL } = scope.window;
const keep = pair => Array.from(pair, value => Math.round(value * 100) / 100);
const settledAt = (event) => event.result === 'possession' ? event.target : null;
function assertAnchor(markup, marker, point) {
  const value = markup.match(marker)?.[1]?.split(',').map(Number);
  assert.ok(value, 'Marker has a logical anchor');
  meters(point, 'half').forEach((expected, axis) => near(value[axis], expected, .002, 'Marker axis'));
}

function eventFrames(event) {
  const ball = settledAt(event);
  const start = {
    title: '开场', ball: event.from, actions: [],
    players: [{ id: event.from, x: event.points[0][0], y: event.points[0][1] }, { id: event.target, x: 48, y: 68 }],
  };
  const end = { ...start, title: '球权结果', ball, ballEvent: event,
    players: [start.players[0], { id: event.target, x: event.points.at(-1)[0], y: event.points.at(-1)[1] }] };
  return [start, end];
}

const steal = { kind: 'interception', from: 'o1', target: 'd5', points: [[46, 98], [50, 77]],
  release: .2, contact: .8, result: 'possession' };
const block = { kind: 'block', from: 'o2', target: 'd2', points: [[78, 59], [81, 56]],
  release: .2, contact: .8, result: 'dead' };

test('interception commits possession at contact rather than at the end of the keyframe', () => {
  const timeline = PL.makeTimeline({ frames: eventFrames(steal) });
  assert.equal(timeline.at(.19).frame.ball, 'o1');
  assert.equal(timeline.at(.2).frame.ball, null);
  assert.deepEqual(keep(timeline.at(.2).frame.flying), [46, 98]);
  assert.equal(timeline.at(.799).frame.ball, null);
  assert.equal(timeline.at(.8).frame.flying, null);
  assert.equal(timeline.at(.8).frame.ball, 'd5');
  assert.equal(timeline.at(.9).frame.ball, 'd5');
  assert.equal(timeline.at(1).frame.ball, 'd5');
  assert.equal(timeline.at(.8).frame.players[1].x, 50);
  assert.equal(timeline.at(.8).frame.players[1].y, 77);
  const nearEnd = PL.makeTimeline({ frames: eventFrames({ ...steal, contact: .9999 }) });
  assert.equal(nearEnd.at(.99985).frame.ball, null);
  assert.equal(nearEnd.at(.9999).frame.ball, 'd5');
});

test('dead block stops at authored contact regardless of the selected basket', () => {
  const timeline = PL.makeTimeline({ frames: eventFrames(block) });
  assert.equal(timeline.at(.19).frame.ball, 'o2');
  assert.deepEqual(keep(timeline.at(.79999).frame.flying), [81, 56]);
  assert.equal(timeline.at(.8).frame.flying, null);
  assert.equal(timeline.at(.8).frame.ball, null);
  assert.equal(timeline.at(1).frame.ball, null);
  for (const direction of ['left', 'right']) {
    const svg = PL.court(timeline.at(.8).frame, { direction, filter: 'defense', showBall: false });
    assert.match(svg, /data-event-phase="contact"/);
    assertAnchor(svg, /data-event-marker="block" data-contact="([^"]+)"/, [81,56]);
  }
});

test('static and filtered renderers use just one authoritative event route and only show the correct team', () => {
  const frame = eventFrames(steal).at(-1);
  frame.actions = [{ kind: 'pass', player: 'o1', target: 'd5', points: steal.points }];
  frame.ballAction = frame.actions[0];
  for (const filter of ['all', 'defense']) {
    const svg = PL.court(frame, { filter });
    assert.equal((svg.match(/data-action-kind="interception"/g) || []).length, 1);
    assert.equal((svg.match(/data-event-marker="interception"/g) || []).length, 1);
    assert.doesNotMatch(svg, /data-action-kind="pass"/);
    assert.match(svg, /data-action-team="defense"/);
  }
  const offense = PL.court(frame, { filter: 'offense' });
  assert.doesNotMatch(offense, /data-action-kind="interception"|data-event-marker/);
  assert.match(offense, /data-player="d5"[^>]*>[\s\S]*?stroke="#8e5821"/);
});

test('known loose-ball deviation continues without assigning a holder', () => {
  const event = { ...block, result: 'loose', after: [[81, 56], [90, 55]] };
  const timeline = PL.makeTimeline({ frames: eventFrames(event) });
  assert.deepEqual(keep(timeline.at(.8).frame.flying), [81, 56]);
  assert.deepEqual(keep(timeline.at(.9).frame.flying), [85.5, 55.5]);
  assert.equal(timeline.at(.9).frame.ball, null);
  assert.equal(timeline.at(1).frame.flying, null);
});

test('legacy tactical pass and hidden ballAction keep their original semantics', () => {
  const start = { ball: 'o1', players: [], actions: [] };
  const next = { ball: 'o2', players: [], actions: [], ballEvent: { kind: 'pass', from: 'o1', target: 'o2' },
    ballAction: { kind: 'pass', player: 'o1', target: 'o2', points: [[30, 40], [50, 60]] } };
  const timeline = PL.makeTimeline({ frames: [start, next] });
  assert.equal(timeline.at(.1).frame.ball, 'o1');
  assert.equal(timeline.at(.6).frame.ball, null);
  assert.deepEqual(keep(timeline.at(.6).frame.flying), [40, 50]);
  assert.equal(timeline.at(1).frame.ball, 'o2');
  assert.doesNotMatch(PL.court(next, { filter: 'defense' }), /data-action-kind|data-event-marker/);
  assert.equal(PL.transitionEvent({ ballEvent: { kind: 'interception', from: 'o1', target: 'd2' } }), null);
});

test('an authored release point precedes movement away from the pass', () => {
  const start = { ball: 'o1', players: [{ id: 'o1', x: 22, y: 51 }, { id: 'o5', x: 43, y: 79 }], actions: [] };
  const release = { kind: 'pass', player: 'o1', target: 'o5', points: [[22, 51], [43, 79]] };
  const movement = { kind: 'run', player: 'o1', points: [[22, 51], [24, 42]] };
  const next = { ball: 'o5', players: [{ id: 'o1', x: 24, y: 42 }, start.players[1]],
    actions: [release, movement], ballEvent: { kind: 'pass', from: 'o1', target: 'o5' } };
  const timeline = PL.makeTimeline({ frames: [start, next] });
  assert.equal(timeline.at(.199).frame.players[0].x, 22);
  assert.deepEqual(keep(timeline.at(.2).frame.flying), [22, 51]);
  assert.ok(timeline.at(.5).frame.players[0].y < 51);
  assert.equal(timeline.at(1).frame.players[0].y, 42);
});

test('an outside anchor is distinct from the jersey and a dense screen retains its exact location', () => {
  const svg = PL.court({
    players: [{ id: 'o1', x: 98.4, y: 60, inbound: 'baseline' }, { id: 'o5', x: 50, y: 55 }],
    ball: 'o1', actions: [{ kind: 'screen', player: 'o5', target: 'o1', defender: 'd5', points: [[50, 55]], angle: 30 }],
  });
  assertAnchor(svg, /data-inbound-anchor="o1" data-anchor="([^"]+)"/, [98.4,60]);
  assertAnchor(svg, /data-screen-mark="" data-anchor="([^"]+)"/, [50,55]);
  const wall = svg.match(/visibility="hidden"><path data-screen-glyph="" transform="translate\(([^)]+)\) rotate\(([^)]+)/);
  assert.ok(wall, 'The hidden logical short wall remains at its original anchor');
  const localScale = Number(svg.match(/<g transform="scale\(([^)]+)\)"[^>]*>/)?.[1] ?? 'NaN');
  wall[1].split(',').map(Number).forEach((axis, index) => near(axis * localScale, meters([50,55], 'half')[index], .002, 'Original wall anchor'));
  const angle = Math.atan2(14 / 824 * .5, 15 / 498 * Math.sqrt(3) / 2) * 180 / Math.PI;
  near(Number(wall[2]), angle, .01, 'Projected wall angle');
  assert.equal((svg.match(/data-player=/g) || []).length, 2);
  assert.doesNotMatch(PL.court({ players: [{ id: 'o1', x: 85, y: 60, inbound: 'baseline' }] }), /data-inbound-anchor/);
});
