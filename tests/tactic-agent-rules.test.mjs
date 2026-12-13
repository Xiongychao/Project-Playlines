import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { loadCompetition } from '../lib/competition.mjs';
import { checkTactic, readRevision, searchOpenings } from '../lib/tactic-agent-rules.mjs';
import { browserTimelineSource } from '../scripts/timeline-source.mjs';

const roster = ['o1', 'o2', 'o3', 'o4', 'o5', 'd1', 'd2', 'd3', 'd4', 'd5'];
const starting = [[27,49], [54,19], [84,86], [71,20], [43,43], [34,52], [60,25], [79,78], [72,31], [54,47]];
const spots = overrides => roster.map((id, index) => {
  const [x, y] = overrides?.[id] ?? starting[index];
  return { id, x, y };
});
const action = (kind, player, properties = {}) => ({ kind, player, label: `${player} 执行动作 ${kind}`, ...properties });
const keyframe = (id, t, players, ball, actions = []) => ({ id, t, title: id, note: '观察相邻两帧动作与球权。', players, ball, actions });

const evidenceFile = process.env.PLAYLINES_AGENT_RULES_EVIDENCE;
const evidence = [];
const variantKey = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function observe(caseId, variant, checkpointId, expected, actual) {
  evidence.push({ caseId, environmentId: 'S', variantId: variantKey(variant), checkpointId, status: 'PASS', expected, actual,
    evidence: ['rules.tap'] });
}
after(() => { if (evidenceFile) writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2) + '\n'); });

function highScreen(receiver = 'o5') {
  const catchPositions = { o1: [57, 34], o5: [77, 52], [receiver]: receiver === 'o5' ? [77, 52] : [82, 45] };
  return {
    mode: 'create', court: 'half', direction: 'right', title: '挡拆后传给顺下队友', description: '五对五半场演示。',
    category: '挡拆', tags: ['高位挡拆'], frames: [
      keyframe('start', 0, spots(), 'o1'),
      keyframe('screen', 1, spots({ o5: [32,47] }), 'o1', [action('screen', 'o5', { target: 'o1', defender: 'd1' })]),
      keyframe('drive', 2, spots({ o1: [57,34], o5: [61,51] }), 'o1', [action('dribble', 'o1'), action('roll', 'o5')]),
      keyframe('pass', 3, spots(catchPositions), receiver, [action('pass', 'o1', { target: receiver })]),
      keyframe('shot', 4, spots(catchPositions), null, [action('shot', receiver, { finish: 'layup' })])
    ]
  };
}

function highScreenRequirements(receiver = 'o5', direction = 'right') {
  const requiredActions = [
    { kind: 'screen', player: 'o5', target: 'o1' }, { kind: 'dribble', player: 'o1' },
    { kind: 'pass', player: 'o1', target: receiver }, { kind: 'shot', player: receiver }
  ];
  return { court: 'half', direction, requiredActions, actionOrder: requiredActions, forbiddenActions: [{ kind: 'shot', player: 'o1' }] };
}

function mirror(proposal) {
  proposal.direction = 'left';
  for (const frame of proposal.frames) for (const player of frame.players) player.x = 100 - player.x;
  return proposal;
}

function packPositions(frame) {
  frame.positions = frame.players.flatMap(({ x, y }) => [x, y]);
  delete frame.players;
}

function diagnostics(result, rule, frameId) {
  assert.equal(result.passed, false);
  assert.equal(result.play, undefined);
  const issue = result.issues.find(issue => issue.rule === rule);
  assert.ok(issue, JSON.stringify(result.issues));
  assert.equal(issue.frameId, frameId);
  assert.ok(Object.hasOwn(issue, 'expected') && Object.hasOwn(issue, 'actual'));
  return issue;
}

test('TA-T11 searches audited openings, recognizes family aliases and honors confirmed roles and context', async () => {
  const catalog = await loadCompetition();
  const query = { family: 'high pick-and-roll', court: 'half', direction: 'right', roles: { ball: 'o1', screener: 'o5', beneficiary: 'o1' } };
  const result = searchOpenings(query, { catalog });
  assert.ok(result.matches.length > 0 && result.matches.length <= 3);
  assert.deepEqual(result.issues, []);
  observe('TA-T11', 'audited match', 'lookup-result', '1–3 audited openings with source and confirmed roles',
    result.matches.map(({ id, sourceVersion, ball }) => ({ id, sourceVersion, ball })));
  for (const opening of result.matches) {
    const entry = catalog.plays.find(play => play.id === opening.id);
    assert.equal(entry.caseRef.dataVersion, opening.sourceVersion);
    assert.equal(opening.ball, 'o1');
    assert.deepEqual(Object.keys(opening.positions), roster);
    assert.equal(opening.direction, 'right');
    assert.equal(opening.court, 'half');
  }
  assert.deepEqual(searchOpenings({ ...query, family: '冷门无对应开场' }, { catalog }), { matches: [], issues: [] });
  observe('TA-T11', 'no matching family', 'lookup-result', 'no matches', []);
  assert.deepEqual(searchOpenings({ ...query, roles: { ball: 'o3' } }, { catalog }), { matches: [], issues: [] });
  observe('TA-T11', 'opening owner conflict', 'lookup-result', 'exclude templates with a different initial holder', []);
  assert.deepEqual(searchOpenings({ ...query, direction: 'left' }, { catalog }), { matches: [], issues: [] });
  observe('TA-T11', 'different direction', 'lookup-result', 'exclude templates with an incompatible basket', []);
  assert.deepEqual(searchOpenings({ ...query, roles: { ball: 'x7' } }, { catalog }).issues.map(issue => issue.rule), ['opening.roles']);
  observe('TA-T11', 'invalid opening role', 'lookup-result', 'opening.roles', 'opening.roles');
  const projection = { dataVersion: catalog.dataVersion, plays: catalog.plays.map(play => ({
    id: play.id, title: play.title, court: play.court, direction: play.direction, family: play.family,
    sourceVersion: play.caseRef.dataVersion, tags: play.tags, keywords: play.keywords, frames: [play.frames[0]],
    roleActions: play.frames.flatMap(frame => frame.actions).map(({ kind, player, target, defender }) => ({ kind, player, target, defender }))
  })) };
  assert.deepEqual(searchOpenings(query, { catalog: projection }), result);
  observe('TA-T11', 'worker opening projection', 'lookup-result', 'projected server catalog returns the same openings as full lessons',
    result.matches.map(({ id }) => id));
  const first = catalog.plays.find(play => play.id === result.matches[0].id);
  const original = first.frames[0].players[0].x;
  result.matches[0].positions.o1.x = 100 - original;
  assert.equal(first.frames[0].players[0].x, original);
});

test('TA-T12 reads the explicitly selected revision and diagnoses missing, stale and foreign references', async context => {
  const play = checkTactic(highScreen()).play;
  const version = { id: 'version-1', sessionId: 'current', play, requirements: highScreenRequirements() };
  const selection = { versionId: version.id, frameId: 'drive' };
  const scope = { selection, versions: [version], sessionId: 'current' };
  await context.test('authorized version and anchor', () => {
    const revision = readRevision(selection, scope);
    assert.equal(revision.found, true);
    assert.equal(revision.anchorIndex, 2);
    assert.deepEqual(revision.lockedFrameIds, ['start', 'screen', 'drive']);
    assert.equal(revision.anchor.ball, 'o1');
    assert.deepEqual(revision.anchor, play.frames[2]);
    assert.notStrictEqual(revision.anchor, play.frames[2]);
    assert.deepEqual(revision.requirements, version.requirements);
    observe('TA-T12', 'authorized version and anchor', 'anchor', { frame: 'drive', ball: 'o1', locked: 3 },
      { frame: revision.anchor.id, ball: revision.anchor.ball, locked: revision.lockedFrameIds.length });
  });
  await context.test('missing frame in the selected version', () => {
    const reference = { ...selection, frameId: 'gone' };
    const issue = diagnostics(readRevision(reference, { ...scope, selection: reference }), 'revision.frame', 'gone');
    observe('TA-T12', 'missing frame in the selected version', 'rejected', 'revision.frame', issue);
  });
  await context.test('stale selected version', () => {
    const reference = { ...selection, versionId: 'expired' };
    const issue = diagnostics(readRevision(reference, { ...scope, selection: reference }), 'revision.version', 'drive');
    observe('TA-T12', 'stale selected version', 'rejected', 'revision.version', issue);
  });
  await context.test('another session and an unauthorized selection', () => {
    const foreign = diagnostics(readRevision(selection, { ...scope, sessionId: 'other' }), 'revision.version', 'drive');
    const unselected = diagnostics(readRevision({ ...selection, frameId: 'pass' }, scope), 'revision.selection', 'pass');
    observe('TA-T12', 'another session', 'rejected', 'revision.version', foreign);
    observe('TA-T12', 'unauthorized selection', 'rejected', 'revision.selection', unselected);
  });
});

test('TA-T14 validates independent structural variants before normalization', async context => {
  const variants = [
    ['missing player', 'frame.roster', 'screen', draft => draft.frames[1].players.pop()],
    ['duplicate player', 'frame.roster', 'screen', draft => { draft.frames[1].players[9] = draft.frames[1].players[0]; }],
    ['out of range', 'frame.coordinates', 'screen', draft => { draft.frames[1].players[0].x = 100.1; }],
    ['nonfinite', 'frame.coordinates', 'screen', draft => { draft.frames[1].players[0].y = Number.NaN; }],
    ['duplicate frame ID', 'frame.id', 'start', draft => { draft.frames[1].id = 'start'; }],
    ['nonincreasing time', 'frame.time-order', 'screen', draft => { draft.frames[1].t = 0; }],
    ['below 3 frames', 'candidate.frame-count', null, draft => draft.frames.splice(2)],
    ['above 7 frames', 'candidate.frame-count', null, draft => draft.frames.push(...draft.frames)],
    ['action in initial frame', 'frame.opening', 'start', draft => draft.frames[0].actions.push(action('run', 'o1'))],
    ['no demonstrable action', 'candidate.motion', 'shot', draft => {
      draft.frames = draft.frames.map(frame => ({ ...frame, players: spots(), ball: 'o1', actions: [] }));
    }],
    ['extra roster key in object form', 'frame.roster', 'screen', draft => {
      const frame = draft.frames[1];
      frame.positions = Object.fromEntries(frame.players.map(({ id, x, y }) => [id, { x, y }]));
      frame.positions.o6 = { x: 25, y: 45 };
      delete frame.players;
    }]
  ];
  for (const [name, rule, frame, mutate] of variants) await context.test(name, () => {
    const draft = highScreen();
    mutate(draft);
    const issue = diagnostics(checkTactic(draft), rule, frame);
    observe('TA-T14', name, 'rejected', { rule, frame }, issue);
  });
  for (const [name, rule, mutate] of [
    ['packed 18 coordinates', 'frame.roster', positions => positions.splice(18)],
    ['packed 21 coordinates', 'frame.roster', positions => positions.push(1)],
    ['packed nonfinite value', 'frame.coordinates', positions => { positions[0] = Number.NaN; }],
    ['packed out of range', 'frame.coordinates', positions => { positions[19] = 101; }],
    ['packed coordinate string', 'frame.coordinates', positions => { positions[12] = '50'; }],
  ]) await context.test(name, () => {
    const draft = highScreen();
    packPositions(draft.frames[1]);
    mutate(draft.frames[1].positions);
    const issue = diagnostics(checkTactic(draft), rule, 'screen');
    observe('TA-T14', name, 'rejected', { rule, frame: 'screen' }, issue);
  });
});

test('TA-T15 rejects independent illegal transitions and action role assignments', async context => {
  const variants = [
    ['pass by nonholder', 'ball.pass-owner', 'pass', draft => { draft.frames[3].actions[0].player = 'o2'; }],
    ['cross-team pass', 'ball.pass-teammate', 'pass', draft => { draft.frames[3].actions[0].target = 'd5'; }],
    ['wrong receiving possession', 'ball.pass-receiver', 'pass', draft => { draft.frames[3].ball = 'o4'; }],
    ['shot by nonholder', 'ball.shot-owner', 'shot', draft => { draft.frames[4].actions[0].player = 'o1'; }],
    ['two ball events', 'ball.event-count', 'pass', draft => draft.frames[3].actions.push(action('pass', 'o1', { target: 'o5' }))],
    ['duplicate movement', 'action.movement-count', 'drive', draft => draft.frames[2].actions.push(action('run', 'o1'))],
    ['cross-team screen beneficiary', 'action.screen-roles', 'screen', draft => { draft.frames[1].actions[0].target = 'd1'; }],
    ['same-team screened defender', 'action.screen-roles', 'screen', draft => { draft.frames[1].actions[0].defender = 'o3'; }],
    ['normalization would conceal incorrect route', 'action.endpoints', 'shot', draft => { draft.frames[4].actions[0].points = [[77,52], [14.44, 50]]; }],
    ['new ball owner without event', 'ball.unexplained', 'pass', draft => { draft.frames[3].actions = []; }],
    ['rebound without preceding shot', 'ball.rebound-source', 'screen', draft => {
      draft.frames[0].ball = null;
      draft.frames[1].actions = [action('rebound', 'o1')];
    }],
    ['invalid waypoints do not throw or normalize away', 'action.coordinates', 'drive', draft => {
      Object.assign(draft.frames[2].actions[0], { points: [[27,49], [57,34]], via: null });
    }]
  ];
  for (const [name, rule, frame, mutate] of variants) await context.test(name, () => {
    const draft = highScreen();
    mutate(draft);
    const issue = diagnostics(checkTactic(draft), rule, frame);
    observe('TA-T15', name, 'rejected', { rule, frame }, issue);
  });
  const draft = highScreen();
  draft.frames.push(keyframe('rebound', 5, spots({ d5: [85,50] }), 'd5', [action('rebound', 'd5')]));
  assert.equal(checkTactic(draft).play.frames.at(-1).actions[0].target, 'd5');
  observe('TA-T15', 'valid rebound after a shot', 'possession', 'd5', 'd5');
});

test('TA-T16 independently enforces machine-checkable requirements and leaves geometry for playback review', async context => {
  const pass = { kind: 'pass', player: 'o1', target: 'o5' };
  const shot = { kind: 'shot', player: 'o5' };
  const variants = [
    ['court mismatch', 'constraint.court', 'start', { court: 'full' }, 'half'],
    ['direction mismatch', 'constraint.direction', 'start', { direction: 'left' }, 'right'],
    ['screener mismatch', 'constraint.required', 'screen', { requiredActions: [{ kind: 'screen', player: 'o4', target: 'o1' }] }, 'o5'],
    ['beneficiary mismatch', 'constraint.required', 'screen', { requiredActions: [{ kind: 'screen', player: 'o5', target: 'o2' }] }, 'o1'],
    ['receiver mismatch', 'constraint.required', 'pass', { requiredActions: [{ ...pass, target: 'o4' }] }, 'o5'],
    ['finisher mismatch', 'constraint.required', 'shot', { requiredActions: [{ ...shot, player: 'o4' }] }, 'o5'],
    ['forbidden shot', 'constraint.forbidden', 'shot', { forbiddenActions: [shot] }, 'o5'],
    ['required order reversed', 'constraint.order', 'pass', { actionOrder: [shot, pass] }, 'o5'],
    ['opening possession mismatch', 'constraint.opening-ball', 'start', { openingBall: 'o3' }, 'o1']
  ];
  for (const [name, rule, frame, requirements, actual] of variants) await context.test(name, () => {
    const issue = diagnostics(checkTactic(highScreen(), { requirements }), rule, frame);
    assert.ok(JSON.stringify(issue.actual).includes(actual), JSON.stringify(issue));
    observe('TA-T16', name, 'rejected', { rule, frame, actual }, issue);
  });
  await context.test('geometry stays separate from the machine-check results', () => {
    const result = checkTactic(highScreen(), { requirements: { ...highScreenRequirements(), openingBall: 'o1', geometry: ['往右突破'] } });
    assert.equal(result.passed, true);
    assert.equal(result.checks.length, 13);
    assert.equal(result.checks.at(-1).rule, 'geometry.layup-release');
    assert.ok(!JSON.stringify(result.checks).includes('往右突破'));
    observe('TA-T16', 'geometry separate from machine checks', 'reported-validation', 'only formal checks are reported', result.checks);
  });
});

test('elevator gate requires two distinct off-ball screeners before or with the terminal shooter’s catch', async context => {
  const pass = { kind: 'pass', player: 'o4', target: 'o1' };
  const shot = { kind: 'shot', player: 'o1', finish: 'midrange' };
  const requirements = { openingBall: 'o4', geometry: ['电梯门'], requiredActions: [pass, shot], actionOrder: [pass, shot] };
  const draftForGate = () => {
    const setup = { o1: [78,49], o2: [64,37], o5: [64,59], d1: [78,53] };
    const through = { ...setup, o1: [57,48], d1: [69,48] };
    const closed = { ...through, o2: [64,45], o5: [64,51], d1: [66,48] };
    const screen = { target: 'o1', defender: 'd1' };
    return {
      mode: 'create', court: 'half', direction: 'right', title: '电梯门接投', description: '突破防守后接球投篮。',
      category: '半场进攻', tags: ['电梯门'], frames: [
        keyframe('start', 0, spots(setup), 'o4'),
        keyframe('through', 1, spots(through), 'o4', [action('run', 'o1')]),
        keyframe('close', 2, spots(closed), 'o4', [action('screen', 'o2', screen), action('screen', 'o5', screen)]),
        keyframe('catch', 3, spots(closed), 'o1', [action(pass.kind, pass.player, { target: pass.target })]),
        keyframe('release', 4, spots(closed), null, [action(shot.kind, shot.player, { finish: shot.finish })]),
      ]
    };
  };
  for (const gateFrame of ['close', 'catch']) await context.test(`accepts a valid gate on the ${gateFrame} frame`, () => {
    const draft = draftForGate();
    if (gateFrame === 'catch') draft.frames[3].actions.push(...draft.frames[2].actions.splice(0));
    const result = checkTactic(draft, { requirements });
    assert.equal(result.passed, true, JSON.stringify(result.issues));
    const record = result.checks.find(({ rule }) => rule === 'geometry.elevator-gate');
    assert.equal(record.frameId, gateFrame);
    const { receiver, catchFrameId, shotFrameId, screeners, defender, openFrameId, throughFrameId, closeFrameId } = record.actual;
    assert.deepEqual({ receiver, catchFrameId, shotFrameId, screeners, defender, openFrameId, throughFrameId, closeFrameId }, {
      receiver: 'o1', catchFrameId: 'catch', shotFrameId: 'release', screeners: ['o2', 'o5'], defender: 'd1',
      openFrameId: 'start', throughFrameId: 'through', closeFrameId: 'close',
    });
    assert.ok(record.actual.openGapMeters > 3.7);
    assert.ok(record.actual.closedGapMeters < 1.02);
  });
  for (const court of ['half', 'full']) await context.test(`accepts a mirrored ${court} court gate using a waypoint on the opening`, () => {
    const draft = mirror(draftForGate());
    draft.court = court;
    draft.frames[1].actions[0].via = [{ x: 36, y: 49 }];
    const result = checkTactic(draft, { requirements });
    assert.equal(result.passed, true, JSON.stringify(result.issues));
    const { crossingPointMeters } = result.checks.find(({ rule }) => rule === 'geometry.elevator-gate').actual;
    assert.ok(crossingPointMeters[0] >= 4.8 && crossingPointMeters[0] <= 9.8);
  });
  for (const [name, mutate] of [
    ['a single screener', draft => draft.frames[2].actions.pop()],
    ['the same screener twice', draft => { draft.frames[2].actions[1].player = 'o2'; }],
    ['separate transitions', draft => draft.frames[1].actions.push(draft.frames[2].actions.pop())],
    ['a screener holding the ball', draft => { draft.frames[2].actions[1].player = 'o4'; }],
    ['screening for a different teammate', draft => { draft.frames[2].actions[1].target = 'o3'; }],
    ['screening different defenders', draft => { draft.frames[2].actions[1].defender = 'd2'; }],
    ['screening only after the catch', draft => draft.frames[4].actions.push(...draft.frames[2].actions.splice(0))],
  ]) await context.test(`rejects ${name}`, () => {
    const draft = draftForGate();
    mutate(draft);
    diagnostics(checkTactic(draft, { requirements }), 'geometry.elevator-gate', 'catch');
  });
  const adjust = (draft, index, id, point) => Object.assign(draft.frames[index].players.find(player => player.id === id), point);
  for (const [name, rule, mutate] of [
    ['going around the pair', 'crossing', draft => { draft.frames[1].actions[0].via = [{ x: 64, y: 70 }]; }],
    ['a pair still moving into its open positions during the crossing', 'crossing', draft => adjust(draft, 1, 'o2', { x: 61 })],
    ['an open gate that stays open', 'closure', draft => {
      adjust(draft, 2, 'o2', { y: 37 }); adjust(draft, 2, 'o5', { y: 59 });
    }],
    ['a gate moved away before closing', 'closure', draft => {
      adjust(draft, 2, 'o2', { x: 75 }); adjust(draft, 2, 'o5', { x: 75 });
    }],
    ['a defender already past the gate', 'pressure', draft => adjust(draft, 2, 'd1', { x: 59 })],
    ['a defender crossing the door before returning to the entry side', 'pressure', draft => {
      draft.frames[2].actions.push(action('defend', 'd1', { via: [{ x: 59, y: 49 }] }));
    }],
    ['a receiver who returns to the entry side for the catch', 'pressure', draft => adjust(draft, 3, 'o1', { x: 78 })],
  ]) await context.test(`rejects ${name}`, () => {
    const draft = draftForGate();
    mutate(draft);
    diagnostics(checkTactic(draft, { requirements }), `geometry.elevator-${rule}`, 'close');
  });
  await context.test('rejects the captured false-ready path that never entered the door gap', () => {
    const draft = draftForGate();
    // Reproduce the captured receiver polyline and screen endpoints. The door never narrows.
    const elevatorPoints = [
      [[12, 88], [46, 62], [52, 62], [15, 80]], [[20, 74], [46, 66], [54, 66], [21, 68]],
      [[44, 50], [47, 62], [55, 62], [35, 58]], [[52, 40], [47, 58], [55, 58], [54, 48]],
      [[52, 40], [47, 58], [55, 58], [53, 46]],
    ];
    for (const [index, points] of elevatorPoints.entries()) {
      for (const [actor, id] of ['o1','o2','o5','d1'].entries()) {
        adjust(draft, index, id, { x: points[actor][0], y: points[actor][1] });
      }
    }
    draft.frames[1].actions.push(...draft.frames[2].actions);
    draft.frames[2].actions = [action('run', 'o1', { via: [{ x: 40, y: 62 }] })];
    draft.frames[3].actions.push(...draft.frames[1].actions.slice(1));
    const issue = diagnostics(checkTactic(draft, { requirements }), 'geometry.elevator-crossing', 'through');
    assert.equal(issue.actual.receiver, 'o1');
  });
  await context.test('rejects a shot by a player who already had possession', () => {
    const draft = draftForGate();
    draft.frames[3].actions = [];
    for (const frame of draft.frames.slice(0, -1)) frame.ball = 'o1';
    const issue = diagnostics(checkTactic(draft, { requirements: { geometry: ['电梯门'] } }), 'geometry.elevator-gate', 'release');
    assert.equal(issue.actual.catchFrameId, null);
  });
  await context.test('rejects another shooter after the requested catch and shot', () => {
    const draft = draftForGate();
    draft.frames.splice(1, 1);
    draft.frames.push(
      keyframe('rebound', 5, spots(), 'o3', [action('rebound', 'o3')]),
      keyframe('extra-catch', 6, spots(), 'o2', [action('pass', 'o3', { target: 'o2' }),
        action('screen', 'o1', { target: 'o2', defender: 'd2' }), action('screen', 'o5', { target: 'o2', defender: 'd2' })]),
      keyframe('extra-shot', 7, spots(), null, [action('shot', 'o2')]),
    );
    const issue = diagnostics(checkTactic(draft, { requirements }), 'geometry.elevator-gate', 'extra-shot');
    assert.equal(issue.actual.receiver, 'o1');
    assert.equal(issue.actual.shooter, 'o2');
  });
});

function cornerSuffix(receiver = 'o3') {
  const corner = [84,90];
  const afterDrive = { o1: [57,34], o5: [79,51], [receiver]: corner };
  return { mode: 'replace_suffix', frames: [
    keyframe('corner-pass', 3, spots(afterDrive), receiver, [action('pass', 'o1', { target: receiver }), action('roll', 'o5')]),
    keyframe('corner-shot', 4, spots(afterDrive), null, [action('shot', receiver, { finish: 'three' })])
  ] };
}

test('TA-T23 only replaces an authorized suffix and diagnoses the first transition and remaining frame budget', async context => {
  const source = checkTactic(highScreen()).play;
  const anchor = source.frames[2];
  const setup = { source, anchor, requirements: highScreenRequirements('o3') };
  await context.test('source, anchor and prefix parameters cannot override the trusted range', () => {
    for (const [field, value] of Object.entries({ source: 'other-version', anchor: 'pass', prefix: source.frames.slice(0,2), court: 'full' })) {
      const issue = diagnostics(checkTactic({ ...cornerSuffix(), [field]: value }, setup), 'suffix.scope', 'drive');
      assert.deepEqual(issue.actual, [field]);
      observe('TA-T23', `candidate changes locked ${field}`, 'rejected', 'suffix.scope', issue);
    }
    const anchorOverwrite = structuredClone(anchor);
    anchorOverwrite.ball = 'o3';
    const spoofed = diagnostics(checkTactic(cornerSuffix(), { ...setup, anchor: anchorOverwrite }), 'suffix.anchor', 'drive');
    observe('TA-T23', 'altered anchor snapshot', 'rejected', 'suffix.anchor', spoofed);
    const draft = cornerSuffix();
    draft.frames[0].id = 'drive';
    const duplicate = diagnostics(checkTactic(draft, setup), 'frame.id', 'drive');
    observe('TA-T23', 'suffix reuses locked frame ID', 'rejected', 'frame.id', duplicate);
  });
  await context.test('first suffix pass must start with the anchor holder and authored position', () => {
    const wrongHolder = cornerSuffix();
    wrongHolder.frames[0].actions[0].player = 'o4';
    const issue = diagnostics(checkTactic(wrongHolder, setup), 'ball.pass-owner', 'corner-pass');
    assert.deepEqual(issue.expected, { from: 'o1' });
    assert.deepEqual(issue.actual, { from: 'o4' });
    observe('TA-T23', 'first pass contradicts anchor possession', 'rejected', { from: 'o1' }, issue);
    const wrongPosition = cornerSuffix();
    wrongPosition.frames[0].actions[0].points = [[30,45], [84,90]];
    const endpoints = diagnostics(checkTactic(wrongPosition, setup), 'action.endpoints', 'corner-pass');
    observe('TA-T23', 'first pass starts at another position', 'rejected', 'action.endpoints', endpoints);
    const wrongTime = cornerSuffix();
    wrongTime.frames[0].t = anchor.t;
    const timestamp = diagnostics(checkTactic(wrongTime, setup), 'frame.time-order', 'corner-pass');
    observe('TA-T23', 'first suffix timestamp collides with anchor', 'rejected', 'frame.time-order', timestamp);
  });
  await context.test('seven locked frames leave no successor capacity', () => {
    const fullDraft = highScreen();
    fullDraft.frames.push(keyframe('wait-1', 5, spots(), null), keyframe('wait-2', 6, spots(), null));
    const full = checkTactic(fullDraft).play;
    const version = { id: 'version-7', play: full };
    const selection = { versionId: version.id, frameId: full.frames.at(-1).id };
    const revision = readRevision(selection, { selection, versions: [version] });
    assert.equal(revision.maxSuffixFrames, 0);
    const issue = diagnostics(checkTactic(cornerSuffix(), revision), 'suffix.budget', 'wait-2');
    assert.match(issue.expected, /改选更早的帧或新建/);
    observe('TA-T23', 'seven locked frames leave no capacity', 'rejected', 'suffix.budget plus actionable options', issue);
  });
  await context.test('valid suffix deep-copies all original prefix fields', () => {
    anchor.teaching = '锚点自定义说明逐字段保留';
    anchor.players[0].custom = 'authored';
    const snapshot = structuredClone(source);
    const result = checkTactic(cornerSuffix(), setup);
    assert.equal(result.passed, true, JSON.stringify(result.issues));
    assert.deepEqual(result.play.frames.slice(0, 3), snapshot.frames.slice(0, 3));
    assert.notStrictEqual(result.play.frames[2], source.frames[2]);
    assert.deepEqual(source, snapshot);
    assert.equal(result.play.frames[3].ball, 'o3');
    assert.equal(result.play.frames[4].actions[0].finish, 'three');
    result.play.frames[2].players[0].x = 1;
    assert.equal(source.frames[2].players[0].x, 57);
    observe('TA-T23', 'valid suffix retains exact locked prefix', 'deep-compare', { locked: 3, changed: false },
      { locked: snapshot.frames.slice(0, 3).length, changed: false });
  });
});

test('revised play describes its checked pass and new finish in the editor and personal library metadata', () => {
  const source = checkTactic(highScreen()).play;
  source.title = '高位挡拆｜5 号顺下上篮';
  source.description = '进攻 1 号传给进攻 5 号上篮。';
  const original = structuredClone(source);
  const options = { source, anchor: source.frames[2], requirements: highScreenRequirements('o3') };
  const result = checkTactic(cornerSuffix(), options);
  assert.equal(result.passed, true);
  assert.equal(result.play.title, '挡拆 · 进攻 1 号传给进攻 3 号，进攻 3 号投三分');
  assert.match(result.play.description, /保留来源战术的前 3 帧。续编段进攻 1 号传给进攻 3 号，进攻 3 号投三分。/);
  assert.deepEqual([result.play.category, result.play.court, result.play.direction], ['挡拆', 'half', 'right']);
  assert.deepEqual(result.play.frames.slice(0, 3), original.frames.slice(0, 3));
  assert.deepEqual(source, original);
  diagnostics(checkTactic({ ...cornerSuffix(), title: '模型冒充的标题' }, options), 'suffix.scope', 'drive');
});

test('labeled threes use the shared court projection and reject an inside-line or non-corner release', () => {
  const scope = createContext({ window: {} });
  runInContext(readFileSync(new URL('../web/court.js', import.meta.url), 'utf8'), scope);
  const replay = scope.window.PL;
  for (const direction of ['right', 'left']) {
    const source = checkTactic(direction === 'right' ? highScreen() : mirror(highScreen())).play;
    const requirements = { ...highScreenRequirements('o3', direction), geometry: ['底角三分'] };
    const setup = { source, anchor: source.frames[2], requirements };
    const create = point => {
      const draft = cornerSuffix();
      if (direction === 'left') for (const frame of draft.frames) for (const player of frame.players) player.x = 100 - player.x;
      for (const frame of draft.frames) {
        const receiver = frame.players.find(player => player.id === 'o3');
        [receiver.x, receiver.y] = point;
      }
      return draft;
    };
    const x = direction === 'right' ? 90 : 10;
    const issue = diagnostics(checkTactic(create([x,88]), setup), 'geometry.three-point-release', 'corner-shot');
    assert.equal(issue.actual.outside, false);
    assert.ok(issue.actual.fromSideline > .9);
    const good = checkTactic(create([x,92]), setup);
    assert.equal(good.passed, true, JSON.stringify(good.issues));
    const checked = good.checks.find(check => check.rule === 'geometry.three-point-release');
    assert.equal(checked.actual.corner, true);
    replay.projectCourtPoint([x,92], 'half').forEach((meter, index) => assert.ok(Math.abs(meter - checked.actual.positionMeters[index]) < 1e-9));
    const arc = [direction === 'right' ? 20 : 80, 50];
    const notCorner = diagnostics(checkTactic(create(arc), setup), 'geometry.three-point-release', 'corner-shot');
    assert.equal(notCorner.actual.outside, true);
    assert.equal(notCorner.actual.corner, false);
    assert.equal(checkTactic(create(arc), { ...setup, requirements: { ...requirements, geometry: [] } }).passed, true);
  }
});

test('labeled layups must release near the selected rim and explicit finish constraints match their style', () => {
  const shot = { kind: 'shot', player: 'o3' };
  const draft = mirror(highScreen('o3'));
  draft.court = 'full';
  const shooter = draft.frames.at(-1).players.find(player => player.id === 'o3');
  [shooter.x, shooter.y] = [5,18];
  const observed = diagnostics(checkTactic(draft), 'geometry.layup-release', 'shot');
  assert.ok(Math.abs(observed.actual.rimDistance - 5.56075) < .001);
  assert.equal(observed.actual.onCourt, true);
  [shooter.x, shooter.y] = [10,48];
  const good = checkTactic(draft, { requirements: { requiredActions: [{ ...shot, finish: 'layup' }] } });
  assert.equal(good.passed, true, JSON.stringify(good.issues));
  assert.ok(good.checks.find(check => check.rule === 'geometry.layup-release').actual.rimDistance < 1);
  diagnostics(checkTactic(draft, { requirements: { requiredActions: [{ ...shot, finish: 'three' }] } }), 'constraint.required', 'shot');
  const finishingAction = draft.frames.at(-1).actions[0];
  [shooter.x, shooter.y] = [10,92];
  Object.assign(finishingAction, { kind: 'pullup', finish: 'three' });
  assert.equal(checkTactic(draft, { requirements: { requiredActions: [{ ...shot, kind: 'pullup', finish: 'three' }] } }).passed, true);
  assert.equal(checkTactic(draft, { requirements: { requiredActions: [shot] } }).passed, true);
  [shooter.x, shooter.y] = [3,50];
  Object.assign(finishingAction, { kind: 'shot', finish: 'layup' });
  assert.equal(diagnostics(checkTactic(draft), 'geometry.layup-release', 'shot').actual.onCourt, false);
});

test('F1–F4 canonical frames carry consistent possession, both baskets and an editable comparison anchor', async context => {
  const scope = createContext({ window: {} });
  runInContext(await browserTimelineSource(), scope);
  for (const source of ['court.js', 'player.js']) {
    runInContext(readFileSync(new URL(`../web/${source}`, import.meta.url), 'utf8'), scope);
  }
  const { PL } = scope.window;
  await context.test('packed coordinate vectors and named positions compile identically for new plans and suffixes', () => {
    const draft = highScreen();
    const packed = structuredClone(draft);
    packed.frames.forEach(packPositions);
    for (const frame of draft.frames) {
      frame.positions = Object.fromEntries(frame.players.map(({ id, x, y }) => [id, { x, y }]));
      delete frame.players;
    }
    const checked = checkTactic(draft, { requirements: highScreenRequirements() });
    assert.equal(checked.passed, true);
    assert.deepEqual(checkTactic(packed, { requirements: highScreenRequirements() }), checked);
    const unpackedSuffix = cornerSuffix();
    const packedSuffix = structuredClone(unpackedSuffix);
    packedSuffix.frames.forEach(packPositions);
    const context = { source: checked.play, anchor: checked.play.frames[2], requirements: highScreenRequirements('o3') };
    const revised = checkTactic(unpackedSuffix, context);
    assert.equal(revised.passed, true);
    assert.deepEqual(checkTactic(packedSuffix, context), revised);
  });
  for (const direction of ['right', 'left']) await context.test(`F1 half-court normalizer and shared playback ${direction}`, () => {
    const draft = direction === 'left' ? mirror(highScreen()) : highScreen();
    const result = checkTactic(draft, { requirements: highScreenRequirements('o5', direction) });
    assert.equal(result.passed, true, JSON.stringify(result.issues));
    assert.deepEqual(result.play.frames.map(frame => frame.id), ['start', 'screen', 'drive', 'pass', 'shot']);
    assert.deepEqual(result.play.frames.map(frame => frame.t), [0, 1, 2, 3, 4]);
    const timeline = PL.makeTimeline(result.play);
    assert.deepEqual(Array.from(timeline.times.map(time => timeline.at(time).frame.ball)), ['o1', 'o1', 'o1', 'o5', null]);
    const shot = result.play.frames.at(-1).actions[0];
    const hoop = PL.hoop('half', direction);
    assert.ok(Math.abs(shot.points.at(-1)[0] - hoop[0]) < .01);
    assert.equal(shot.finish, 'layup');
    assert.ok(result.play.frames[1].actions[0].confirmed);
  });
  await context.test('F2 only the confirmed receiver is changed in the accepted plan', () => {
    const a = checkTactic(highScreen('o4'), { requirements: highScreenRequirements('o4') });
    const b = checkTactic(highScreen('o5'), { requirements: highScreenRequirements('o5') });
    assert.ok(a.passed && b.passed);
    assert.deepEqual(a.play.frames.slice(0, 3), b.play.frames.slice(0, 3));
    assert.equal(a.play.frames[3].ball, 'o4');
    assert.equal(b.play.frames[3].ball, 'o5');
  });
  await context.test('F3 full-court left long pass and left rim accept compact roster-object form', () => {
    const draft = {
      ...highScreen(), court: 'full', direction: 'left', frames: [
        keyframe('setup', 0, spots({ o1: [85,49], o3: [76,17] }), 'o1'),
        keyframe('long-pass', 1, spots({ o1: [85,49], o3: [18,17] }), 'o3', [
          action('pass', 'o1', { target: 'o3' }), action('run', 'o3')
        ]),
        keyframe('left-layup', 2, spots({ o1: [85,49], o3: [12,51] }), null, [action('shot', 'o3', { finish: 'layup' })])
      ]
    };
    for (const frame of draft.frames) {
      frame.positions = Object.fromEntries(frame.players.map(({ id, x, y }) => [id, { x, y }]));
      delete frame.players;
    }
    const requiredActions = [{ kind: 'pass', player: 'o1', target: 'o3' }, { kind: 'shot', player: 'o3' }];
    const result = checkTactic(draft, { requirements: { court: 'full', direction: 'left', requiredActions, actionOrder: requiredActions } });
    assert.equal(result.passed, true, JSON.stringify(result.issues));
    assert.deepEqual(result.play.frames[1].actions[0].points, [[85,49], [18,17]]);
    assert.ok(Math.abs(result.play.frames[2].actions[0].points.at(-1)[0] - PL.hoop('full','left')[0]) < .01);
  });
  await context.test('F4 compare identical real playback node after draft storage and check the replacement pass', () => {
    const source = checkTactic(highScreen()).play;
    const revision = checkTactic(cornerSuffix(), { source, anchor: source.frames[2], requirements: highScreenRequirements('o3') });
    assert.ok(revision.passed);
    const stored = JSON.parse(JSON.stringify(revision.play));
    const oldTimeline = PL.makeTimeline(source);
    const newTimeline = PL.makeTimeline(stored);
    assert.equal(oldTimeline.times[2], newTimeline.times[2]);
    assert.deepEqual(oldTimeline.at(oldTimeline.times[2]).frame, newTimeline.at(newTimeline.times[2]).frame);
    assert.equal(oldTimeline.at(oldTimeline.times[3]).frame.ball, 'o5');
    assert.equal(newTimeline.at(newTimeline.times[3]).frame.ball, 'o3');
    assert.deepEqual(stored.frames[3].actions[0].points, [[57,34], [84,90]]);
    assert.equal(stored.frames[4].actions[0].finish, 'three');
  });
});
