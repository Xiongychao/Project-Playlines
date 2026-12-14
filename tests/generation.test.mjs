import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizePlan } from '../lib/generation.mjs';
import { plan } from './model-fixture.mjs';

test('uses ten fixed identities and anchors movement and passing to adjacent frames', () => {
  const result = normalizePlan(plan());
  assert.equal(result.frames.length, 3);
  assert.ok(result.frames.every((frame) => new Set(frame.players.map((player) => player.id)).size === 10));
  assert.deepEqual(result.frames[1].actions[0].points, [[26.4, 28], [90, 91], [77, 79]]);
  assert.deepEqual(result.frames[2].actions[0].points, [[20, 61], [77, 79]]);
  assert.equal(result.frames[2].ball, 'o2');
});

test('rejects missing players, bad coordinates, wrong possession and duplicate movement', () => {
  for (const invalidate of [
    (raw) => delete raw.frames[0].positions.o2,
    (raw) => raw.frames[0].positions.o2.y = 101,
    (raw) => raw.frames[2].ball = 'o1',
    (raw) => raw.frames[1].actions.push(raw.frames[1].actions[0])
  ]) {
    const raw = plan();
    invalidate(raw);
    assert.throws(() => normalizePlan(raw), { status: 502 });
  }
});

function elevatorDraft() {
  const draft = plan();
  const [opening, cut, reception] = draft.frames;
  const path = { x: 62, y: 40 };
  const pass = { kind: 'pass', player: 'o4', target: 'o1', defender: null, via: [], label: '4 号传给 1 号。' };
  const shot = { kind: 'shot', player: 'o1', target: null, defender: null, via: [], label: '1 号接球投篮。' };
  draft.title = '电梯门接球投篮';
  opening.ball = 'o4';
  cut.ball = 'o4';
  cut.positions = { ...cut.positions, o1: path };
  cut.actions = [{ kind: 'run', player: 'o1', target: null, defender: null, via: [], label: '1 号空切。' }];
  reception.ball = 'o1';
  reception.positions = { ...reception.positions, o1: path };
  reception.actions = [pass];
  const repaired = { ...draft, frames: [...draft.frames, { ...reception, ball: null, actions: [shot], title: '接球出手' }] };
  const invalid = { ...draft, frames: [opening, cut, { ...reception, ball: null, actions: [pass, shot] }] };
  return { invalid, repaired };
}

test('Agent plan parser rejects combined pass/shot and accepts a corrected version', () => {
  const { invalid, repaired } = elevatorDraft();
  assert.throws(() => normalizePlan(invalid),error => {
    assert.equal(error.issue.path,'frames[2].actions');
    assert.match(error.issue.requirement,/接球帧.*出手帧/);
    return true;
  });
  const result = normalizePlan(repaired);
  assert.deepEqual(result.frames.map((frame) => frame.ball), ['o4', 'o4', 'o1', null]);
  assert.deepEqual(result.frames[2].actions.map(({ kind, player, target }) => [kind, player, target]), [['pass', 'o4', 'o1']]);
  assert.deepEqual(result.frames[3].actions.map(({ kind, player }) => [kind, player]), [['shot', 'o1']]);
});
