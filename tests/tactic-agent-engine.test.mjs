import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { loadCompetition } from '../lib/competition.mjs';
import { runTacticAgent, tacticAgentTools } from '../lib/tactic-agent.mjs';
import { tacticBoardPoint, tacticCourtLength } from '../lib/tactic-agent-rules.mjs';
import { compileScreenDrill } from '../lib/screen-drill.mjs';
import { plan } from './model-fixture.mjs';

const environment = { PLAYLINES_AI_API_KEY: 'isolated-engine-fixture' };
const versioned = (receiver = 'o2') => {
  const known = plan();
  const frames = known.frames.map((frame, index) => ({ ...frame, id: 'fixture-' + index, t: index }));
  if (receiver !== 'o2') {
    frames[2].ball = receiver;
    frames[2].actions[0].target = receiver;
  }
  return { mode: 'create', ...known, frames };
};
const intent = (constraints = [], unresolved = [], operation = 'create', assumptions = []) => ({
  operation, constraints, assumptions, unresolved
});
const quote = (messageId, original, field, value) => ({ quote: original, messageId, field, value });
const call = (name, args) => ({ name, args });
const lastToolState = (history) => {
  const last = history.at(-1);
  return JSON.parse(last.output ?? last.content);
};

function elevatorDraft({ court = 'half', direction = 'right', ball = 'o4', receiver = 'o1',
  screeners = ['o3', 'o5'], defender = 'd1', finish, useMeters = false } = {}) {
  const length = tacticCourtLength(court);
  const gate = length - (finish === 'layup' ? 4.775 : 7.475);
  const cut = finish === 'layup' ? 1 : -1;
  const board = ([x, y]) => {
    if (useMeters) return { x, y };
    const [boardX, boardY] = tacticBoardPoint([direction === 'left' ? length - x : x, y], length);
    return { x: boardX, y: boardY };
  };
  const [lower, upper] = screeners;
  const support = [[3, 11], [4, 3], [length - 3, 3], [length - 4, 11], [length - 2, 7.5]];
  const idle = Object.fromEntries(Object.keys(plan().frames[0].positions)
    .filter(id => ![ball, receiver, lower, upper, defender].includes(id)).map((id, index) => [id, support[index]]));
  const start = { ...idle, [ball]: [gate - cut * .8, 4.7], [lower]: [gate, 6.15], [upper]: [gate, 8.85],
    [receiver]: [gate - cut * 1.55, 7.5], [defender]: [gate - cut * 2.35, 7.5] };
  const through = { ...start, [receiver]: [gate + cut * .92, 7.5], [defender]: [gate - cut * 1.36, 7.5] };
  const closed = { ...through, [receiver]: [gate + cut * 1.35, 7.5], [defender]: [gate - cut * 1.08, 7.5],
    [lower]: [gate, 6.99], [upper]: [gate, 8.01] };
  let previous;
  function frame(t, title, spots, holder, actions = []) {
    const changed = Object.entries(spots).filter(([id, point]) => !useMeters || previous?.[id] !== point);
    const positions = Object.fromEntries(changed.map(([id, point]) => [id, board(point)]));
    previous = spots;
    return { id: `f${t + 1}`, t, title, note: title, positions, ball: holder, actions };
  }
  return { mode: 'create', court, direction, title: '电梯门接投', description: '从两名无球队友之间切出，接稳后终结。',
    ...(useMeters ? { coordinateSpace: 'attack-meters' } : {}), category: '半场进攻', tags: ['电梯门'], frames: [
      frame(0, '留门', start, ball),
      frame(1, '无球穿门', through, ball, [{ kind: 'run', player: receiver, via: [board([gate, 7.5])], label: '穿门' }]),
      frame(2, '穿门后合门', closed, ball, screeners.map(player => ({ kind: 'screen', player, target: receiver, defender, label: '合门' }))),
      frame(3, '接球', closed, receiver, [{ kind: 'pass', player: ball, target: receiver, label: '传给切出的队友' }]),
      frame(4, '出手', closed, null, [{ kind: 'shot', player: receiver, ...(finish ? { finish } : {}), label: '接稳后出手' }])
    ] };
}

function genericDraftFromDrill(play) {
  const { title, description, category, tags, court, direction, frames, responsibilities } = play;
  const draftFrames = frames.map(({ id, title, note, ball, players, actions, reviewStarts }, t) => ({
    id, t, title, note, ball, positions: Object.fromEntries(players.map(({ id, x, y }) => [id, { x, y }])),
    ...(reviewStarts ? { starts: Object.entries(reviewStarts).map(([player, after]) => ({ player, after })) } : {}),
    actions: actions.map(({ kind, player, target, defender, finish, label, points, pathMode }) => ({
      kind, player, target, defender, label, ...(finish ? { finish } : {}),
      ...(pathMode === 'explicit' ? { via: points.slice(1, -1).map(([x, y]) => ({ x, y })) } : {})
    }))
  }));
  const coverage = responsibilities.map(({ kind, frameId, establishedFrameId, defender, attacker, partner, fromAttacker }) => ({
    kind, defender, attacker, partner, previousAttacker: fromAttacker,
    index: frames.findIndex(frame => frame.id === frameId), established: frames.findIndex(frame => frame.id === establishedFrameId)
  }));
  return { mode: 'create', title, description, category, tags, court, direction, frames: draftFrames, coverage };
}

const evidenceFile = process.env.PLAYLINES_AGENT_ENGINE_EVIDENCE;
const evidence = [];
function observe(caseId, variantId, checkpointId, expected, actual) {
  evidence.push({ caseId, environmentId: 'S', variantId, checkpointId, status: 'PASS', expected, actual, evidence: ['engine.tap'] });
}
after(() => { if (evidenceFile) writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2) + '\n'); });
const options = (fetcher, more = {}) => ({ environment, fetcher, ...more });
const run = (requestId, input, script, request = {}, runtime = {}) => runTacticAgent({
  sessionId: 'engine-regression', requestId, input, ...request
}, options(script, runtime));

function model(steps) {
  let turn = 0;
  return async (url, request) => {
    assert.equal(new URL(url).pathname, '/responses');
    const payload = JSON.parse(request.body);
    assert.equal(payload.model, 'deepseek-flash');
    assert.ok(payload.tools.every(({ name }) => tacticAgentTools.some((known) => name === known.name)));
    if (typeof payload.tool_choice === 'object') assert.deepEqual(payload.tools.map(({ name }) => name), [payload.tool_choice.name]);
    const step = steps[turn];
    const n = turn++;
    assert.ok(step, 'Unexpected extra model call');
    const items = typeof step === 'function' ? step(payload) : step;
    if (items?.message) return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: items.message }] }] });
    return Response.json({
      status: 'completed',
      output: (Array.isArray(items) ? items : [items]).map(({ name, args }, index) => ({
        type: 'function_call', call_id: `call-${n}-${index}`, name, arguments: JSON.stringify(args)
      }))
    });
  };
}

test('requires actual check_tactic, independently rejects forged quotes and pairs results with provider call IDs', async () => {
  const input = '半场，由 1 号传给 2 号。';
  const result = await run('clear', input, model([
    call('record_intent', intent([quote('clear', '写错的原话', 'court', 'full')])),
    ({ input: history, tool_choice }) => {
      assert.equal(tool_choice.name, 'record_intent');
      assert.equal(history[1].call_id, history[2].call_id);
      assert.equal(history[2].type, 'function_call_output');
      assert.equal(JSON.parse(history[2].output).code, 'UNSUPPORTED_QUOTE');
      observe('TA-T10', 'forged-quote', 'tool-result-binding', 'Tool output bound by call ID and accepts only authentic user quote', {
        pair: history[2].call_id, code: JSON.parse(history[2].output).code
      });
      return call('record_intent', intent([quote('clear', '半场', 'court', 'half')]));
    },
    call('check_tactic', versioned())
  ]));
  assert.equal(result.status, 'ready');
  assert.equal(result.session.stateRevision, 1);
  assert.ok(result.version.id.startsWith('tactic-'));
  assert.equal(result.trace.modelCalls, 3);
  assert.equal(result.trace.repairs, 0);
  assert.deepEqual(result.trace.tools.map(({ name, status }) => [name, status]), [
    ['record_intent', 'rejected'], ['record_intent', 'passed'], ['check_tactic', 'passed']
  ]);
  observe('TA-T10', 'clear', 'first-business-tool', 'Record intent before checking the first draft', result.trace.tools);
  observe('TA-T31', 'ready', 'checked-business-result', 'Ready carries a checked result and advanced revision', {
    status: result.status, revision: result.session.stateRevision, version: result.version.id, tools: result.trace.tools
  });
  const fake = await run('fake', input, model([
    call('record_intent', intent()),
    call('check_tactic', { ...versioned(), requirements: { court: 'full' } }),
    { message: '已经通过检查，应该发布。' }
  ]));
  assert.equal(fake.status, 'failed');
  assert.equal(fake.code, 'MODEL_TOOL_MISSING');
  assert.equal(fake.session.versions.length, 0);
  assert.equal(fake.trace.tools[1].code, 'UNAUTHORIZED_DRAFT_FIELDS');
  observe('TA-T13', 'unverified-model-text', 'no-published-candidate', 'Model prose cannot publish any version', {
    status: fake.status, stage: fake.stage, code: fake.code, versions: fake.session.versions.length
  });
  observe('TA-T13', 'candidate-constraint-override', 'reject-unauthorized-field', 'Model cannot provide its own constraints in a candidate', fake.trace.tools[1]);
});

test('distinguishes all five clear, ambiguous and defaultable intent cases', async (context) => {
  const finish = [{ kind: 'essential', field: 'finish', detail: '还未确定如何终结。', alternatives: ['顺下终结', '持球人终结'] }];
  const scenarios = [
    ['clear', '半场，1 号传给 2 号接球结束。', 'ready', intent()],
    ['conflict', '一份记录是 2 号接球，另一份记录是 3 号接球。', 'awaiting_coach', intent()],
    ['missing-finish', '排一个高位挡拆。', 'awaiting_coach', intent()],
    ['default-spacing', '让 1 号传给 2 号，其他人按五对五站位自行拉开。', 'ready', intent([], [], 'create', ['未指定球员在弱侧拉开。'])],
    ['delegated', '排一套战术，怎样终结你来选。', 'ready', intent([], finish, 'create', ['采用接球后停球作为回合终点。'])]
  ];
  for (const [variantId, input, expected, proposed] of scenarios) await context.test(variantId, async () => {
    const result = await run(`understand-${variantId}`, input, model([
      call('record_intent', proposed),
      ({ input: history }) => {
        const output = lastToolState(history);
        if (expected === 'awaiting_coach') {
          assert.ok(output.blocker?.id);
          return call('ask_coach', { issueId: output.blocker.id, question: '本轮怎样终结？', choices: [] });
        }
        assert.equal(output.blocker, null);
        return call('check_tactic', versioned());
      }
    ]));
    assert.equal(result.status, expected);
    assert.equal(result.trace.tools.filter(({ name }) => name === 'ask_coach').length, expected === 'awaiting_coach' ? 1 : 0);
    if (variantId === 'default-spacing' || variantId === 'delegated') assert.ok(result.version.requirements.assumptions.length);
    observe('TA-T05', variantId, 'ask-only-for-material-ambiguities', expected, {
      status: result.status, field: result.question?.field, assumptions: result.version?.requirements.assumptions,
      tools: result.trace.tools.map(({ name }) => name)
    });
  });
});

test('checks a specified elevator catch-and-shoot through the common draft tool', async () => {
  const input = '画一个电梯门战术，要求 4 号位持球，最终由 1 号位接球投篮。';
  const shot = { kind: 'shot', player: 'o1' };
  const order = [{ kind: 'pass', target: 'o1' }, shot];
  const result = await run('elevator', input, model([
    call('record_intent', intent([
      quote('elevator', '要求 4 号位持球', 'opening_ball', 'o4'),
      quote('elevator', '电梯门战术', 'geometry', '电梯门'),
      quote('elevator', '1 号位接球投篮', 'required_action', shot),
      quote('elevator', '1 号位接球投篮', 'order', order)
    ])),
    ({ input: history, tools }) => {
      const { requirements, blocker } = lastToolState(history);
      assert.equal(blocker, null);
      const schema = tools.find(({ name }) => name === 'check_tactic').parameters;
      assert.ok(schema.properties.frames);
      assert.equal(schema.properties.screeners, undefined);
      assert.equal(requirements.openingBall, 'o4');
      assert.deepEqual(requirements.geometry, ['电梯门']);
      assert.deepEqual(requirements.requiredActions, [shot]);
      assert.deepEqual(requirements.actionOrder, order);
      return call('check_tactic', elevatorDraft());
    }
  ]));
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.version.play.frames.map(({ ball }) => ball), ['o4', 'o4', 'o4', 'o1', null]);
  assert.deepEqual(result.version.play.frames[2].actions.map(({ kind, player }) => [kind, player]), [['screen', 'o3'], ['screen', 'o5']]);
  assert.equal(result.version.play.frames[1].actions[0].points.length, 3);
  assert.ok(result.trace.checks.some(({ rule }) => rule === 'geometry.elevator-gate'));
  assert.deepEqual(result.trace.tools.map(({ name }) => name), ['record_intent', 'check_tactic']);
});

test('elevator aliases preserve the grounded handler, finisher, court and basket', async (context) => {
  for (const [mode, wording, name, opening, shooting, basket, finish] of [
    ['left-three', '请画一个全场 Elevator doors：开场由二号位持球，最后由五号位接球投三分，进攻左篮。',
      'Elevator doors', '开场由二号位持球', '五号位接球投三分', '进攻左篮', 'three'],
    ['left-layup', '安排一套全场电梯掩护，2 号先持球，最终 5 号接球上篮，攻左侧篮筐。',
      '电梯掩护', '2 号先持球', '5 号接球上篮', '攻左侧篮筐', 'layup']
  ]) await context.test(mode, async () => {
    const result = await run(mode, wording, model([
      call('record_intent', intent([
        quote(mode, name, 'geometry', '电梯门'),
        quote(mode, '全场', 'court', 'full'),
        quote(mode, basket, 'direction', 'left'),
        quote(mode, opening, 'opening_ball', 'o2'),
        quote(mode, shooting, 'required_action', { kind: 'shot', player: 'o5', finish })
      ])),
      call('check_tactic', elevatorDraft({ court: 'full', direction: 'left', ball: 'o2', receiver: 'o5',
        screeners: ['o1', 'o4'], defender: 'd5', finish, useMeters: true }))
    ]));
    assert.equal(result.status, 'ready', JSON.stringify(result.issues ?? result.error));
    const { court, direction, frames } = result.version.play;
    assert.deepEqual([court, direction, frames[0].ball], ['full', 'left', 'o2']);
    assert.equal(frames[3].ball, 'o5');
    assert.equal(frames[4].actions[0].finish, finish);
    assert.ok(result.trace.checks.some(({ rule }) => rule === 'geometry.elevator-gate'));
  });
});

test('keeps both screeners and the three on the common repair path', async () => {
  const input = '画一个电梯门战术，4号位持球，3、5号位给1号位挡拆掩护，1号位接球三分';
  const requestId = 'elevator-paired-screeners';
  const screeners = ['o3', 'o5'];
  const finish = 'three';
  const valid = elevatorDraft({ screeners, finish, useMeters: true });
  const earlyScreen = structuredClone(valid);
  earlyScreen.frames[1].actions.push(...earlyScreen.frames[2].actions.splice(0));
  const grounded = (players) => [
    quote(requestId, '电梯门战术', 'geometry', '电梯门'),
    quote(requestId, '4号位持球', 'opening_ball', 'o4'),
    ...players.map(player => quote(requestId, '3、5号位给1号位挡拆掩护', 'required_action', { kind: 'screen', player, target: 'o1' })),
    quote(requestId, '1号位接球三分', 'required_action', { kind: 'shot', player: 'o1', finish })
  ];
  const wrongPoint = structuredClone(valid);
  wrongPoint.frames[0].positions.o1 = { between: ['o3', 'o5'], along: 0.5, offset: 2 };
  const result = await run(requestId, input, model([
    call('record_intent', intent(grounded(['o2', 'o5']))),
    ({ input: history }) => {
      assert.equal(lastToolState(history).code, 'INTENT_SCREEN_ROLES');
      return call('record_intent', intent(grounded(screeners)));
    },
    call('check_tactic', wrongPoint),
    ({ input: history }) => {
      assert.equal(lastToolState(history).code, 'INVALID_DRAFT_FORMAT');
      return call('check_tactic', earlyScreen);
    },
    ({ input: history, tools }) => {
      const checked = lastToolState(history);
      assert.equal(checked.issues[0].rule, 'geometry.elevator-crossing');
      assert.equal(checked.issues[0].frameId, 'f2');
      assert.deepEqual(checked.issues[0].actual.screeners, screeners);
      assert.ok(tools.find(({ name }) => name === 'check_tactic').parameters.properties.frames);
      return call('check_tactic', valid);
    }
  ]));
  assert.equal(result.status, 'ready', JSON.stringify(result.issues ?? result.error));
  assert.equal(result.trace.repairs, 1);
  assert.deepEqual(result.trace.tools.filter(({ name }) => name === 'check_tactic').map(({ attempt }) => attempt), [undefined, 1, 2]);
  assert.deepEqual(result.version.play.frames.map(({ ball }) => ball), ['o4', 'o4', 'o4', 'o1', null]);
  assert.deepEqual(result.version.play.frames[2].actions.map(({ player, target }) => [player, target]), [['o3', 'o1'], ['o5', 'o1']]);
  assert.ok(result.trace.checks.some(({ rule }) => rule === 'geometry.elevator-gate'));
  assert.ok(result.trace.checks.some(({ rule }) => rule === 'geometry.three-point-release'));
});

test('asks for the missing finish, then applies the answer to the previously grounded roles', async () => {
  const original = '让1号从3号和5号中间钻过去再合门，四号控球。';
  const requestId = 'unsettled-gate';
  const requirement = (field, value, excerpt) => quote(requestId, excerpt, field, value);
  const screens = ['o3', 'o5'].map(player => ({ kind: 'screen', player, target: 'o1' }));
  const first = await run(requestId, original, model([
    call('record_intent', intent([
      requirement('geometry', '两人开合的电梯门', '从3号和5号中间钻过去再合门'),
      requirement('opening_ball', 'o4', '四号控球'),
      ...screens.map(screen => requirement('required_action', screen, '从3号和5号中间钻过去再合门'))
    ])),
    ({ input: history, tool_choice }) => {
      assert.equal(tool_choice.name, 'ask_coach');
      const { blocker } = lastToolState(history);
      assert.equal(blocker.field, 'finish');
      return call('ask_coach', { issueId: blocker.id, question: '1 号穿门后怎么终结？', choices: [] });
    }
  ]));
  assert.equal(first.status, 'awaiting_coach');
  assert.equal(first.session.versions.length, 0);
  const answer = '一号接了直接扔三分。';
  const oldSession = structuredClone(first.session);
  delete oldSession.question.mode;
  const result = await run('answered-gate', answer, model([
    call('record_intent', intent([quote('answered-gate', answer, 'required_action', { kind: 'shot', player: 'o1', finish: 'three' })],
      [{ kind: 'selection', field: 'anchor', detail: '模型误判成了续编。', alternatives: [] }], 'replace_suffix')),
    ({ input: history }) => {
      const { requirements, blocker } = lastToolState(history);
      assert.equal(blocker, null);
      assert.equal(requirements.openingBall, 'o4');
      assert.deepEqual(requirements.requiredActions.filter(({ kind }) => kind === 'screen'), screens);
      return call('check_tactic', elevatorDraft({ screeners: ['o3', 'o5'], finish: 'three', useMeters: true }));
    }
  ]), { session: oldSession, questionId: first.question.id });
  assert.equal(result.status, 'ready', JSON.stringify(result.issues ?? result.error));
  assert.equal(result.session.question, null);
  assert.ok(result.trace.checks.some(({ rule }) => rule === 'geometry.elevator-gate'));
});

test('resolves an authored relative waypoint without a tactic name or silently changing the location', async () => {
  const draft = elevatorDraft({ useMeters: true });
  const [first, second] = ['o3', 'o5'];
  const movement = draft.frames[1].actions.find(({ kind }) => kind === 'run');
  movement.via = [{ between: [first, second], along: 0.5, offset: 0 }];
  const result = await run('relative-motion', '画一套无球跑位，4号控球后给1号，1号接球投篮。', model([
    call('record_intent', intent()), call('check_tactic', draft)
  ]));
  assert.equal(result.status, 'ready', JSON.stringify(result.issues ?? result.error));
  const play = result.version.play;
  const [a, b] = [first, second].map(id => play.frames[0].players.find(player => player.id === id));
  const [, waypoint] = play.frames[1].actions.find(({ kind }) => kind === 'run').points;
  assert.ok(Math.abs(waypoint[0] - (a.x + b.x) / 2) < 1e-8);
  assert.ok(Math.abs(waypoint[1] - (a.y + b.y) / 2) < 1e-8);
});

test('includes the measured failure only when retrying the same instruction', async () => {
  const input = '1号传给2号后结束。';
  const pass = { kind: 'pass', player: 'o1', target: 'o2' };
  const requestId = 'draft-fails';
  const first = await run(requestId, input, model([
    call('record_intent', intent([quote(requestId, '1号传给2号', 'required_action', pass)])),
    call('check_tactic', versioned('o3')),
    call('check_tactic', versioned('o3'))
  ]));
  assert.equal(first.code, 'DRAFT_CHECK_FAILED');
  for (const same of [true, false]) {
    const nextId = `draft-retry-${same}`;
    const nextInput = same ? input : '请让1号传给2号。';
    const next = await run(nextId, nextInput, model([
      ({ input: history }) => {
        const { previousDraftIssuesForSameInstruction } = JSON.parse(history[0].content);
        if (same) assert.deepEqual(previousDraftIssuesForSameInstruction, JSON.parse(JSON.stringify(first.issues)));
        else assert.equal(previousDraftIssuesForSameInstruction, undefined);
        return call('record_intent', intent([quote(nextId, '1号传给2号', 'required_action', pass)]));
      },
      call('check_tactic', versioned())
    ]), { session: first.session });
    assert.equal(next.status, 'ready', JSON.stringify({ error: next.error, trace: next.trace, issues: next.issues }));
    assert.equal(next.session.lastDraftCheck, undefined);
  }
});

test('keeps provider continuation items in the live turn without exporting them to the session or trace', async () => {
  const checkpoint = { type: 'reasoning', id: 'routing-checkpoint', content: [{ type: 'reasoning_text', text: 'fixture-marker' }] };
  let calls = 0;
  const fakeProvider = async (_, request) => {
    const payload = JSON.parse(request.body);
    const attempt = calls++;
    if (attempt === 0) {
      assert.equal(payload.reasoning.effort, 'none');
      return Response.json({ status: 'completed', output: [{
        type: 'function_call', call_id: 'plain-intent', name: 'record_intent', arguments: JSON.stringify(intent())
      }] });
    }
    assert.equal(payload.reasoning.effort, 'low');
    if (attempt === 1) {
      assert.equal(payload.input[1].role, 'developer');
      assert.equal(lastToolState(payload.input).mode, 'create');
      return Response.json({ status: 'completed', output: [checkpoint, {
        type: 'function_call', call_id: 'invalid-draft', name: 'check_tactic', arguments: '{}'
      }] });
    }
    assert.deepEqual(payload.input[2], checkpoint);
    assert.equal(payload.input[3].call_id, payload.input[4].call_id);
    return Response.json({ status: 'completed', output: [{ type: 'function_call', call_id: 'draft-with-context',
      name: 'check_tactic', arguments: JSON.stringify(versioned()) }] });
  };
  const result = await run('private-checkpoint', '半场，1号传给2号。', fakeProvider);
  assert.equal(result.status, 'ready');
  assert.equal(calls, 3);
  assert.doesNotMatch(JSON.stringify(result), /fixture-marker/u);
});

test('misclassified records still ask the receiver, then preserve pass actor and hear a short response', async () => {
  const input = '半场，1 号突破后出球。一份记录是 2 号接球，另一份是 3 号接球。';
  const question = await run('ambiguous', input, model([
    call('record_intent', intent([
      quote('ambiguous', '半场', 'court', 'half'),
      quote('ambiguous', '1 号突破后出球', 'required_action', { kind: 'pass', player: 'o1' })
    ], [{ kind: 'selection', field: 'version', detail: '两份打法记录。', alternatives: [] }], 'replace_suffix')),
    ({ input: history, tool_choice }) => {
      assert.equal(tool_choice.name, 'ask_coach');
      const intentOutput = lastToolState(history);
      assert.equal(intentOutput.blocker.field, 'receiver');
      return call('ask_coach', { issueId: intentOutput.blocker.id, question: '这次要按哪一份来编排？', choices: ['2 号', '3 号'] });
    }
  ]));
  assert.equal(question.status, 'awaiting_coach');
  assert.match(question.question.text, /接球|传给/);
  assert.deepEqual(question.question.choices, ['2 号', '3 号']);
  assert.equal(question.session.requirements.court, 'half');
  observe('TA-T10', 'awaiting', 'stop-after-question', 'Record intent then ask one receiver question and stop', question.trace.tools);
  observe('TA-T31', 'awaiting', 'question-only', 'Awaiting status carries question and no version', {
    status: question.status, questionId: question.question.id, choices: question.question.choices
  });
  const answer = await run('answer', '2 号', model([
    call('record_intent', intent()),
    ({ input: history }) => {
      const locked = lastToolState(history).requirements;
      assert.deepEqual(locked.requiredActions, [{ kind: 'pass', player: 'o1', target: 'o2' }]);
      return call('check_tactic', versioned());
    }
  ]), { session: question.session, questionId: question.question.id });
  assert.equal(answer.status, 'ready');
  assert.equal(answer.version.play.frames.at(-1).ball, 'o2');
  assert.equal(answer.session.stateRevision, 2);
  assert.equal(answer.session.question, null);
  observe('TA-T10', 'answer', 'new-intent-with-retained-context', 'Answer re-enters record_intent and retains sender', {
    tools: answer.trace.tools, required: answer.version.requirements.requiredActions
  });
  const stale = await run('stale', '3 号', async () => assert.fail('stale answer called the model'), {
    session: answer.session, questionId: question.question.id
  });
  assert.equal(stale.code, 'STALE_QUESTION');
  assert.deepEqual(stale.session, answer.session);
  observe('TA-T28', 'stale-question', 'no-model-or-state-change', 'Already resolved question is rejected before model', {
    code: stale.code, calls: stale.trace.modelCalls, unchanged: true
  });
});

test('waits once per request and stops after two unresolved answers', async () => {
  const first = await run('missing-finish', '排个挡拆', model([
    call('record_intent', intent()),
    call('ask_coach', { issueId: 'issue-essential-finish', question: '顺下接球还是持球人突破终结？', choices: [] })
  ]));
  assert.equal(first.status, 'awaiting_coach');
  assert.equal(first.trace.modelCalls, 2);
  const unresolved = { kind: 'essential', field: 'finish', detail: '还不知道如何终结。', alternatives: ['顺下终结', '持球人终结'] };
  const second = await run('unclear-1', '再看看', model([
    call('record_intent', intent([], [unresolved])),
    call('ask_coach', { issueId: 'issue-essential-finish', question: '现在选哪一种终结？', choices: [] })
  ]), { session: first.session, questionId: first.question.id });
  assert.equal(second.status, 'awaiting_coach');
  assert.notEqual(second.question.id, first.question.id);
  const third = await run('unclear-2', '没有想好', model([call('record_intent', intent([], [unresolved]))]), {
    session: second.session, questionId: second.question.id
  });
  assert.equal(third.status, 'failed');
  assert.equal(third.code, 'CLARIFICATION_LIMIT');
  assert.equal(third.question, null);
  assert.equal(third.trace.modelCalls, 1);
  observe('TA-T32', 'clarification-limit', 'single-active-question-and-two-replies', 'First request and first unresolved reply have one distinct question each. Second unresolved reply terminates.', {
    firstQuestion: first.question.id, nextQuestion: second.question.id, final: third.code, calls: third.trace.modelCalls
  });
});

test('a cancelled issue remains visible but cannot enter the next prompt or authorize an old quote', async () => {
  const oldMessages = [
    { id: 'cancelled-turn', role: 'user', text: '原来考虑 2 号或 3 号接球。' },
    { id: 'assistant-cancelled-turn', role: 'assistant', text: '请确认由谁接球。' }
  ];
  const session = { stateRevision: 2, messages: oldMessages, question: null, versions: [], requirements: {},
    contextBoundaryId: oldMessages.at(-1).id };
  const outcome = await run('after-cancel', '半场，1 号传给 2 号。', model([
    ({ input }) => {
      assert.deepEqual(JSON.parse(input[0].content).history, []);
      return call('record_intent', intent([
        quote('cancelled-turn', '原来考虑 2 号或 3 号接球', 'required_action', { kind: 'pass', player: 'o1', target: 'o3' })
      ]));
    },
    ({ input }) => {
      assert.equal(JSON.parse(input.at(-1).output).code, 'UNSUPPORTED_QUOTE');
      return call('record_intent', intent([
        quote('after-cancel', '1 号传给 2 号', 'required_action', { kind: 'pass', player: 'o1', target: 'o2' })
      ]));
    },
    call('check_tactic', versioned())
  ]), { session });
  assert.equal(outcome.status, 'ready');
  assert.deepEqual(outcome.session.messages.slice(0, 2), oldMessages);
  assert.equal(outcome.session.question, null);
  assert.equal(outcome.version.play.frames.at(-1).ball, 'o2');
});

test('blocks early or unregistered tools, repairs once with the locked pass requirement', async () => {
  const input = '1 号传给 2 号。';
  const sequence = [
    [
      call('open_url', {}),
      call('check_tactic', versioned()),
      call('record_intent', intent([quote('once', '1 号传给 2 号', 'required_action', { kind: 'pass', player: 'o1', target: 'o2' })]))
    ],
    call('check_tactic', versioned('o3')),
    ({ input: history }) => {
      const result = lastToolState(history);
      assert.equal(result.passed, false);
      assert.equal(result.issues[0].rule, 'constraint.required');
      assert.equal(result.issues[0].expected.target, 'o2');
      assert.equal(result.issues[0].actual.target, 'o3');
      return call('check_tactic', versioned());
    }
  ];
  const result = await run('once', input, model(sequence));
  assert.equal(result.status, 'ready');
  assert.equal(result.trace.repairs, 1);
  assert.equal(result.version.play.frames.at(-1).ball, 'o2');
  assert.deepEqual(result.trace.tools.slice(0, 2).map(({ code }) => code), ['TOOL_NOT_ALLOWED', 'TOOL_PHASE']);
  observe('TA-T33', 'tool-policy', 'unknown-and-early-calls', 'Unknown tool and check before record never execute', result.trace.tools.slice(0, 2));
  observe('TA-T18', 'one-repair', 'checks-and-published-receiver', 'First wrong receiver checked, one repair, only correct version published', {
    calls: result.trace.modelCalls, repairs: result.trace.repairs, checks: result.trace.tools.filter(({ name }) => name === 'check_tactic'),
    result: result.version.play.frames.at(-1).ball
  });

  const failed = await run('broken', input, model([
    call('record_intent', intent([quote('broken', '1 号传给 2 号', 'required_action', { kind: 'pass', player: 'o1', target: 'o2' })])),
    call('check_tactic', versioned('o3')), call('check_tactic', versioned('o3'))
  ]), { session: result.session });
  assert.equal(failed.code, 'DRAFT_CHECK_FAILED');
  assert.equal(failed.trace.repairs, 1);
  assert.equal(failed.session.versions.at(-1).id, result.version.id);
  observe('TA-T19', 'repeat-invalid', 'retain-original', 'One repair maximum and previous result retained', {
    status: failed.status, code: failed.code, stage: failed.stage, repairs: failed.trace.repairs, issues: failed.issues,
    retained: failed.session.versions.at(-1).id
  });
  observe('TA-T31', 'failed', 'diagnosable-business-error', 'Failed status has actual phase and correction issues', {
    status: failed.status, stage: failed.stage, code: failed.code, rules: failed.issues.map(({ rule }) => rule)
  });
});

test('grounds the first draft and one repair in the confirmed left basket and verifies the revised release', async () => {
  const text = '全场向左篮打反击，1 号从后场长传给沿边路前插的 3 号，3 号接球上篮。';
  const release = { kind: 'shot', player: 'o3', finish: 'layup' };
  function leftLayup(x) {
    const candidate = { ...versioned('o3'), court: 'full', direction: 'left' };
    for (const frame of candidate.frames) frame.positions.o1 = { x: 89, y: 48 };
    candidate.frames.at(-1).positions.o3 = { x, y: 50 };
    candidate.frames.push({ ...structuredClone(candidate.frames.at(-1)), id: 'left-release', t: 3, ball: null,
      title: '左篮终结', note: '3 号接球后上篮。', actions: [{ ...release, label: '3 号上篮。' }] });
    return candidate;
  }
  const result = await run('left-rim', text, model([
    ({ instructions }) => {
      assert.doesNotMatch(instructions, /coordinateSpace="attack-meters"/u);
      return call('record_intent', intent([
        quote('left-rim', '全场', 'court', 'full'),
        quote('left-rim', '向左篮', 'direction', 'left'),
        quote('left-rim', '3 号接球上篮', 'required_action', release)
      ]));
    },
    ({ instructions }) => {
      assert.match(instructions, /coordinateSpace="attack-meters"/u);
      assert.match(instructions, /x 朝篮筐增加.*左攻由程序旋转/u);
      assert.match(instructions, /可用 full\/left.*当前目标篮圈坐标 \(26\.425, 7\.5\)/u);
      return call('check_tactic', leftLayup(90));
    },
    ({ instructions, input: history }) => {
      assert.match(instructions, /可用 full\/left.*当前目标篮圈坐标 \(26\.425, 7\.5\)/u);
      const output = lastToolState(history);
      assert.equal(output.repairsRemaining, 1);
      assert.equal(output.issues[0].rule, 'geometry.layup-release');
      assert.equal(output.issues[0].frameId, 'left-release');
      assert.ok(output.issues[0].actual.rimDistance > 24);
      const { instruction, ...hint } = output.repairHint;
      assert.match(instruction, /上一帧的持球人位置/u);
      assert.deepEqual(hint, { court: 'full', direction: 'left', attackRim: [9.37, 50],
        attackRimMeters: { x: 26.425, y: 7.5 }, frameId: 'fixture-2', player: 'o3' });
      return call('check_tactic', leftLayup(10));
    }
  ]));
  assert.equal(result.status, 'ready', JSON.stringify(result.trace));
  assert.equal(result.trace.repairs, 1);
  assert.deepEqual(result.trace.tools.filter(({ name }) => name === 'check_tactic').map(({ status }) => status), ['failed', 'passed']);
  const checked = result.trace.checks.find(({ rule }) => rule === 'geometry.layup-release');
  assert.deepEqual(checked.actual.point, [10, 50]);
  assert.ok(checked.actual.rimDistance < 0.2);
  assert.equal(result.version.play.direction, 'left');
});

test('a pass to the rolling receiver permits same-frame roll, but a separate explicit roll still needs its own frame', async () => {
  const f1 = '排一个半场高位挡拆，5 号给 1 号掩护。1 号往右突破，自己别投，传给顺下的 5 号上篮。';
  const screen = { kind: 'screen', player: 'o5', target: 'o1', defender: 'd1' };
  const drive = { kind: 'dribble', player: 'o1' };
  const pass = { kind: 'pass', player: 'o1', target: 'o5' };
  const roll = { kind: 'roll', player: 'o5' };
  const shot = { kind: 'shot', player: 'o5', finish: 'layup' };
  const ordered = [screen, drive, pass, roll, shot];
  const proposal = versioned('o5');
  const first = proposal.frames[0];
  // Move the fixture's bodies away from the two intended routes, keeping the tested ball/action order.
  first.positions = { ...first.positions, d1:{ x:50,y:56 },o5:{ x:53,y:62 } };
  const moved = { ...first.positions, o1: { x: 51, y: 67 } };
  const atRim = { ...moved, o5: { x: 87, y: 50 } };
  const frame = (id, t, ball, positions, actions) => ({
    id, t, title: '战术动作', note: '按教练约定演示。', ball, positions, actions
  });
  const describe = (action, label) => ({ ...action, label });
  const sameFrame = { ...proposal, frames: [
    first,
    frame('screen', 1, 'o1', first.positions, [describe(screen, '5 号为 1 号掩护。')]),
    frame('drive', 2, 'o1', moved, [describe(drive, '1 号向右突破。')]),
    frame('pass-and-roll', 3, 'o5', atRim, [describe(pass, '1 号传球。'), describe(roll, '5 号顺下接球。')]),
    frame('finish', 4, null, atRim, [describe(shot, '5 号上篮。')])
  ] };
  const ready = await run('adjective-roll', f1, model([
    call('record_intent', intent([quote('adjective-roll', f1, 'order', ordered),
      quote('adjective-roll', '自己别投', 'forbidden_action', { kind: 'shot', player: 'o1' })])),
    ({ input: history }) => {
      const { requirements } = lastToolState(history);
      assert.deepEqual(requirements.actionOrder, [screen, drive, pass, shot]);
      assert.ok(requirements.requiredActions.some(({ kind, player }) => kind === 'roll' && player === 'o5'));
      assert.ok(requirements.evidence.some(({ field, quote: original }) =>
        field === 'required_action' && original === '传给顺下的 5 号'));
      return call('check_tactic', sameFrame);
    }
  ]));
  assert.equal(ready.status, 'ready', JSON.stringify(ready.trace));
  assert.equal(ready.trace.repairs, 0);
  assert.deepEqual(ready.trace.checks.filter(({ rule }) => rule === 'constraint.order').map(({ frameId }) => frameId),
    ['screen', 'drive', 'pass-and-roll', 'finish']);
  const explicit = f1 + '接球后，5 号再顺下一步。';
  const separate = await run('ordered-roll', explicit, model([
    call('record_intent', intent([quote('ordered-roll', explicit, 'order', ordered)])),
    ({ input: history }) => {
      const { requirements } = lastToolState(history);
      assert.deepEqual(requirements.actionOrder, ordered);
      return call('check_tactic', sameFrame);
    },
    ({ input: history }) => {
      const checked = lastToolState(history);
      assert.ok(checked.issues.some(({ rule, expected }) => rule === 'constraint.order' && expected.action.kind === 'roll'));
      const received = { ...moved, o5: { x: 82, y: 52 } };
      return call('check_tactic', { ...sameFrame, frames: [
        ...sameFrame.frames.slice(0, 3),
        frame('receive', 3, 'o5', received, [describe(pass, '1 号传球。')]),
        frame('continued-roll', 4, 'o5', atRim, [describe(roll, '5 号接球后顺下。')]),
        { ...sameFrame.frames.at(-1), t: 5 }
      ] });
    }
  ]));
  assert.equal(separate.status, 'ready', JSON.stringify(separate.trace));
  assert.equal(separate.trace.repairs, 1);
  assert.deepEqual(separate.trace.checks.filter(({ rule }) => rule === 'constraint.order').map(({ frameId }) => frameId),
    ['screen', 'drive', 'receive', 'continued-roll', 'finish']);
});

test('continues past five model calls to a checked result within the turn deadline', async () => {
  const input = '半场，由 1 号传给 2 号。';
  const requestId = 'continued-model-turn';
  const invalid = call('record_intent', intent([quote(requestId, '写错的原话', 'court', 'full')]));
  const result = await run(requestId, input, model([
    ...Array(5).fill(invalid),
    ({ input: history }) => {
      assert.equal(lastToolState(history).code, 'UNSUPPORTED_QUOTE');
      return call('record_intent', intent([quote(requestId, '半场', 'court', 'half')]));
    },
    call('check_tactic', versioned())
  ]));
  assert.equal(result.status, 'ready');
  assert.equal(result.trace.modelCalls, 7);
  assert.equal(result.trace.repairs, 0);
  assert.equal(result.trace.tools[6].name, 'check_tactic');
  observe('TA-T32', 'model-sequence', 'continues-past-five', 'Valid seventh model response reaches checked publication', {
    status: result.status, calls: result.trace.modelCalls, repairs: result.trace.repairs
  });
});

test('stops both a non-cooperative fetcher and immediately recurring rejected tools at the active deadline', async () => {
  const traces = [];
  const t = performance.now();
  const timeout = await run('timeout', '半场。', () => new Promise(() => {}), {}, {
    deadlineMs: 25, onTrace: (event) => traces.push(event)
  });
  assert.equal(timeout.code, 'AGENT_TIMEOUT');
  assert.equal(timeout.trace.modelCalls, 1);
  assert.ok(performance.now() - t < 1025);
  assert.ok(traces.some((trace) => trace.modelCalls === 1));
  assert.deepEqual(Object.keys(timeout.trace.modelRequests[0]).sort(), ['durationMs', 'phase', 'status']);
  assert.equal(timeout.trace.modelRequests[0].phase, 'intent');
  assert.equal(timeout.trace.modelRequests[0].status, 'timed_out');
  assert.ok(timeout.trace.modelRequests[0].durationMs > 0);
  observe('TA-T32', 'hung-fetch', 'active-deadline', 'Hung uncooperative model returns failure within the injected deadline tolerance', {
    code: timeout.code, calls: timeout.trace.modelCalls, deadlineMs: timeout.trace.deadlineMs, durationMs: timeout.trace.durationMs
  });

  let recurringCalls = 0;
  const recurring = await run('recurring-tools', '半场。', async () => Response.json({
    status: 'completed',
    output: [{ type: 'function_call', call_id: `repeated-${++recurringCalls}`, name: 'search_openings', arguments: '{}' }]
  }), {}, { deadlineMs: 50 });
  assert.equal(recurring.code, 'AGENT_TIMEOUT');
  assert.ok(recurringCalls > 0);
  assert.equal(recurring.trace.modelCalls, recurringCalls);
  assert.ok(recurring.trace.durationMs < 1050);
  assert.equal(recurring.session.versions.length, 0);
});

test('the common draft tool checks switch responsibilities and the coach’s declared roles',async()=>{
  const text='半场攻左篮，右侧红 2 给持球红 1 掩护，蓝 1 和蓝 2 换防，红 2 顺下接红 1 传球上篮，另外三人拉开。';
  const roleSelection={handler:'o1',screener:'o2',marker:'d1',partner:'d2',direction:'left',coverage:'switch',outcome:'roll',title:'左侧挡拆换防'};
  const fixture = compileScreenDrill(roleSelection);
  assert.equal(fixture.ok, true);
  const result=await run('guided-role-grounding',text,model([
    call('record_intent',intent([
      quote('guided-role-grounding','红 2 给持球红 1 掩护','required_action',{kind:'screen',player:'o2',target:'d1'}),
      quote('guided-role-grounding','蓝 1 和蓝 2 换防','required_action',{kind:'over',player:'d1',target:'o2'}),
      quote('guided-role-grounding','蓝 1 和蓝 2 换防','required_action',{kind:'defend',player:'d1',target:'o2'}),
      quote('guided-role-grounding','蓝 1 和蓝 2 换防','required_action',{kind:'defend',player:'d2',target:'o1'}),
      ...['o3','o4','o5'].map(player=>quote('guided-role-grounding','另外三人拉开','required_action',{kind:'run',player})),
      quote('guided-role-grounding','红 2 顺下接红 1 传球上篮','required_action',{kind:'shot',player:'o2',finish:'layup'})
    ])),
    ({ tools }) => {
      const schema = tools.find(({ name }) => name === 'check_tactic').parameters;
      assert.ok(schema.properties.frames);
      assert.ok(schema.properties.coverage);
      assert.equal(schema.properties.selection, undefined);
      return call('check_tactic', genericDraftFromDrill(fixture.play));
    }
  ]));
  assert.equal(result.status,'ready',JSON.stringify(result.issues));
  const role=result.version.play.responsibilities[0];
  assert.deepEqual([role.defender,role.attacker,role.partner,role.fromAttacker],['d2','o1','d1','o2']);
  assert.deepEqual(result.version.play.frames.map(frame=>frame.ball).filter((ball,index,list)=>!index||ball!==list[index-1]),['o1','o2',null]);
});

test('a suffix change expressed through ordering replaces prior receiver and finisher, while the picked source stays exact', async () => {
  function withShot(receiver) {
    const proposal = versioned(receiver);
    proposal.frames.push({ ...structuredClone(proposal.frames.at(-1)),
      id: 'finish-' + receiver, t: 3, ball: null, title: '比赛终结', note: '接球人投篮。',
      actions: [{ kind: 'shot', player: receiver, label: '接球后出手' }]
    });
    return proposal;
  }
  const order = (receiver) => [{ kind: 'pass', player: 'o1', target: receiver }, { kind: 'shot', player: receiver }];
  const base = await run('base', '1 号传 2 号后由 2 号投篮。', model([
    call('record_intent', intent([
      quote('base', '1 号传 2 号后由 2 号投篮', 'order', order('o2')),
      quote('base', '1 号传 2 号后由 2 号投篮', 'required_action', order('o2')[0])
    ])),
    call('check_tactic', withShot('o2'))
  ]));
  assert.equal(base.status, 'ready');
  const anchor = base.version.play.frames[1];
  const selection = { versionId: base.version.id, frameId: anchor.id };
  let prior = base;
  for (const receiver of ['o3', 'o4']) {
    const number = receiver.slice(1);
    const id = 'branch-' + receiver;
    const input = `到这帧为止别动，之后 1 号传 ${number} 号，由 ${number} 号投篮。`;
    const replacement = withShot(receiver).frames.slice(2);
    const next = await run(id, input, model([
      call('record_intent', intent([quote(id, input, 'order', order(receiver))], [], 'replace_suffix')),
      call('read_revision', selection),
      call('check_tactic', { mode: 'replace_suffix', sourceVersionId: 'unapproved', frames: replacement }),
      ({ input: history, tools }) => {
        assert.equal(lastToolState(history).code, 'UNAUTHORIZED_DRAFT_FIELDS');
        const schema = tools.find(({ name }) => name === 'check_tactic').parameters;
        assert.deepEqual(Object.keys(schema.properties).sort(), ['coordinateSpace', 'coverage', 'frames', 'mode', 'subactions']);
        assert.deepEqual(schema.properties.mode.enum, ['replace_suffix']);
        assert.deepEqual(schema.properties.coordinateSpace.enum, ['attack-meters']);
        assert.deepEqual(schema.required, ['mode', 'frames']);
        return call('check_tactic', { mode: 'replace_suffix', frames: replacement });
      }
    ]), { session: prior.session, selection });
    assert.equal(next.status, 'ready');
    assert.equal(next.previous.id, base.version.id);
    assert.equal(next.version.sourceVersionId, base.version.id);
    assert.equal(next.trace.repairs, 0);
    assert.deepEqual(next.version.play.frames.slice(0, 2), base.version.play.frames.slice(0, 2));
    assert.deepEqual(next.version.requirements.requiredActions, order(receiver));
    assert.equal(next.version.play.frames[2].ball, receiver);
    prior = next;
  }
  assert.deepEqual(prior.session.versions[0], base.version);
  assert.equal(prior.session.versions[1].play.frames[2].ball, 'o3');
  assert.equal(prior.session.versions[2].play.frames[2].ball, 'o4');
  observe('TA-T21', 'branches-from-original', 'prefix-source-and-role-isolation', 'Two branches read the original and leave it exact', {
    versions: prior.session.versions.map((version) => ({ id: version.id, sourceVersionId: version.sourceVersionId, receiver: version.play.frames[2].ball })),
    originalPreserved: true
  });
  observe('TA-T08', 'selected-anchor', 'uses-the-actual-reference', 'Same anchored wording uses the explicit selection', {
    source: prior.previous.id, frame: prior.version.anchorFrameId, tool: prior.trace.tools.find(({ name }) => name === 'read_revision')
  });
  observe('TA-T23', 'change-source-in-suffix', 'rejected-before-check', 'Extra source field rejected and original remains exact', prior.trace.tools.filter(({ name }) => name === 'check_tactic'));
});

test('anchored intent rejects falsely inferred dribble but accepts it after a requested pass', async () => {
  const base = await run('move-base', '编排底线反切，1 号传给 2 号。', model([
    call('record_intent', intent()),
    ({ tools }) => {
      const schema = tools.find(({ name }) => name === 'check_tactic').parameters;
      assert.deepEqual(schema.properties.mode.enum, ['create']);
      assert.ok(schema.properties.court);
      return call('check_tactic', versioned());
    }
  ]));
  assert.equal(base.status, 'ready');
  const selection = { versionId: base.version.id, frameId: base.version.play.frames[1].id };
  const input = '到这帧为止别动，5 号继续往里走，1 号传给 2 号。';
  const pass = { kind: 'pass', player: 'o1', target: 'o2' };
  const movement = { kind: 'run', player: 'o5' };
  const wrong = { kind: 'dribble', player: 'o5' };
  const [receive] = versioned().frames.slice(2);
  const moved = { ...structuredClone(receive), id: 'off-ball-movement', ball: 'o1',
    actions: [{ ...movement, label: '无球向里移动。' }] };
  moved.positions.o5 = { x: 52, y: 38 };
  const receiveAfterMove = { ...receive, t: 3, positions: moved.positions };
  const revised = await run('move-revision', input, model([
    call('record_intent', intent([quote('move-revision', input, 'order', [wrong, pass])], [], 'replace_suffix')),
    ({ input: history }) => {
      assert.equal(lastToolState(history).code, 'INTENT_BALL_CONTEXT');
      return call('record_intent', intent([quote('move-revision', input, 'order', [movement, pass])], [], 'replace_suffix'));
    },
    call('read_revision', selection),
    call('check_tactic', { mode: 'replace_suffix', frames: [moved, receiveAfterMove] })
  ]), { session: base.session, selection });
  assert.equal(revised.status, 'ready', JSON.stringify(revised.trace));
  assert.equal(revised.trace.repairs, 0);
  assert.deepEqual(revised.version.requirements.actionOrder, [movement, pass]);
  assert.deepEqual(revised.version.play.frames.slice(0, 2), base.version.play.frames.slice(0, 2));
  const dribble = { kind: 'dribble', player: 'o2' };
  const allowed = '到这帧为止别动，1 号传给 2 号，2 号继续往里走并运球。';
  const finish = { ...structuredClone(receive), id: 'receiver-dribbles', t: 3,
    positions: { ...receive.positions, o2: { x: 82, y: 72 } },
    actions: [{ ...dribble, label: '接球后运球向里。' }] };
  const explicit = await run('move-with-ball', allowed, model([
    call('record_intent', intent([quote('move-with-ball', allowed, 'order', [pass, dribble])], [], 'replace_suffix')),
    call('read_revision', selection),
    call('check_tactic', { mode: 'replace_suffix', frames: [receive, finish] })
  ]), { session: base.session, selection });
  assert.equal(explicit.status, 'ready', JSON.stringify(explicit.trace));
  assert.deepEqual(explicit.version.requirements.actionOrder, [pass, dribble]);
});

test('a clear anchored replacement supersedes historical receiver and finisher without hiding a scope blocker', async () => {
  const original = versioned('o5');
  const earlier = { kind: 'baseline', player: 'o2' };
  const previousPass = { kind: 'pass', player: 'o1', target: 'o5' };
  const previousShot = { kind: 'shot', player: 'o5', finish: 'layup' };
  original.frames.at(-1).positions.o5 = { x: 86, y: 50 };
  original.frames.push({ ...structuredClone(original.frames.at(-1)),
    id: 'original-finish', t: 3, ball: null, actions: [{ ...previousShot, label: '5 号接球上篮。' }] });
  const oldText = '2 号沿底线反切，1 号随后传给 5 号上篮。';
  const historical = [
    quote('direct-base', oldText, 'required_action', previousPass),
    quote('direct-base', oldText, 'required_action', previousShot),
    quote('direct-base', oldText, 'order', [earlier, previousPass, previousShot])
  ];
  const base = await run('direct-base', oldText, model([
    call('record_intent', intent(historical)),
    call('check_tactic', original)
  ]));
  assert.equal(base.status, 'ready');
  const selection = { versionId: base.version.id, frameId: base.version.play.frames[1].id };
  const input = '到这帧为止别动，之后 5 号继续往里走，1 号改传底角 3 号投三分。';
  const movement = { kind: 'run', player: 'o5' };
  const pass = { kind: 'pass', player: 'o1', target: 'o3' };
  const shot = { kind: 'shot', player: 'o3', finish: 'three' };
  const offeredConflict = [
    { kind: 'conflict', field: 'receiver', detail: '旧版是 5 号接球。', alternatives: ['5 号', '3 号'] },
    { kind: 'conflict', field: 'finisher', detail: '旧版是 5 号终结。', alternatives: ['5 号上篮', '3 号三分'] }
  ];
  const move = { ...structuredClone(versioned().frames[1]), id: 'move', t: 2, ball: 'o1',
    actions: [{ ...movement, label: '5 号继续往里移动。' }] };
  move.positions.o3 = { x: 90, y: 92 };
  move.positions.o5 = { x: 56, y: 41 };
  const receive = { ...move, id: 'receive', t: 3, ball: 'o3', actions: [{ ...pass, label: '传到底角 3 号。' }] };
  const release = { ...receive, id: 'release', t: 4, ball: null, actions: [{ ...shot, label: '3 号底角出手三分。' }] };
  const patched = await run('direct-change', input, model([
    call('record_intent', intent([
      quote('direct-change', input, 'order', [movement, previousPass, previousShot]),
      quote('direct-change', input, 'forbidden_action', { kind: 'roll', player: 'o5' }),
      quote('direct-change', '5 号继续往里走', 'forbidden_action', movement),
      ...historical
    ], offeredConflict, 'replace_suffix')),
    ({ input: history }) => {
      const { blocker, requirements } = lastToolState(history);
      assert.equal(blocker, null);
      assert.deepEqual(requirements.actionOrder, [earlier, movement, pass, shot]);
      assert.ok(!requirements.requiredActions.some(({ player, target, kind }) =>
        kind === 'pass' && target === 'o5' || kind === 'shot' && player === 'o5'));
      assert.deepEqual(requirements.forbiddenActions, []);
      assert.ok(requirements.evidence.some((item) => item.messageId === 'direct-change' &&
        item.quote === '1 号改传底角 3 号投三分' && item.value?.finish === 'three'));
      return call('read_revision', selection);
    },
    call('check_tactic', { mode: 'replace_suffix', frames: [move, receive, release] })
  ]), { session: base.session, selection });
  assert.equal(patched.status, 'ready', JSON.stringify(patched.trace));
  assert.deepEqual(patched.version.play.frames.slice(0, 2), base.version.play.frames.slice(0, 2));
  assert.ok(patched.trace.checks.some(({ rule, frameId }) => rule === 'geometry.three-point-release' && frameId === 'release'));
  const clearBan = { kind: 'roll', player: 'o5' };
  const banned = '到这帧为止别动，之后 5 号继续往里走，5 号不要顺下，1 号改传底角 3 号投三分。';
  const retainedBan = await run('direct-ban', banned, model([
    call('record_intent', intent([
      quote('direct-ban', '5 号不要顺下', 'forbidden_action', clearBan),
      quote('direct-ban', '5 号继续往里走', 'required_action', movement)
    ], [], 'replace_suffix')),
    ({ input: history }) => {
      assert.deepEqual(lastToolState(history).requirements.forbiddenActions, [clearBan]);
      return call('read_revision', selection);
    },
    call('check_tactic', { mode: 'replace_suffix', frames: [move, receive, release] })
  ]), { session: base.session, selection });
  assert.equal(retainedBan.status, 'ready', JSON.stringify(retainedBan.trace));
  assert.ok(retainedBan.trace.checks.some(({ rule, expected }) => rule === 'constraint.forbidden' && expected.absent.kind === 'roll'));
  const scoped = await run('direct-scope', '把开场换成全场，到这帧为止别动，1 号改传底角 3 号投三分。', model([
    call('record_intent', intent(historical, offeredConflict, 'replace_suffix')),
    ({ input: history }) => call('ask_coach', {
      issueId: lastToolState(history).blocker.id, question: '要调整哪个范围？', choices: []
    })
  ]), { session: base.session, selection });
  assert.equal(scoped.question?.kind, 'locked_scope');
  assert.equal(scoped.question?.targetRequirements.court, 'full');
  const uncertain = await run('direct-options', '到这帧为止别动，1 号改传底角 3 号投三分，或者 5 号接球上篮。', model([
    call('record_intent', intent(historical, offeredConflict, 'replace_suffix')),
    ({ input: history }) => call('ask_coach', {
      issueId: lastToolState(history).blocker.id, question: '谁接球？', choices: []
    })
  ]), { session: base.session, selection });
  assert.equal(uncertain.question?.field, 'receiver');
});

test('scope choices isolate the original branch and keep the pending question context for an answer', async () => {
  const proposal = versioned();
  for (let index = 3; index < 7; index += 1) proposal.frames.push({
    ...structuredClone(proposal.frames.at(-1)), id: 'fixture-' + index, t: index, actions: []
  });
  const earlierPass = { kind: 'pass', player: 'o1', target: 'o2' };
  const base = await run('scope-base', '半场，向右篮进攻，编排底线反切，1 号传给 2 号。', model([
    call('record_intent', intent([quote('scope-base', '半场', 'court', 'half'),
      quote('scope-base', '向右篮进攻', 'direction', 'right'),
      quote('scope-base', '1 号传给 2 号', 'required_action', earlierPass)])),
    call('check_tactic', proposal)
  ]));
  assert.equal(base.status, 'ready');
  const selection = { versionId: base.version.id, frameId: base.version.play.frames[1].id };
  const input = '我想把开场换成全场。到第三帧为止先锁定，传球和终结沿用这版。';
  const invented = ['保持半场', '保留前缀但把后段改为全场', '从开场重排'];
  const proposedIssue = { kind: 'locked_scope', field: 'court', detail: '可以切换后段的场型。', alternatives: invented };
  const repeatedScope = [
    { kind: 'essential', field: 'scope', detail: '之前的改场需求仍需选择范围。', alternatives: invented },
    { kind: 'conflict', field: 'court', detail: '原版是半场，但之前想改为全场。', alternatives: ['半场', '全场'] },
    { kind: 'essential', field: 'direction', detail: '需要重新选择原版的进攻篮筐。', alternatives: ['左篮', '右篮'] }
  ];
  const question = await run('scope-question', input, model([
    call('record_intent', intent([], [proposedIssue, repeatedScope[1]], 'replace_suffix')),
    ({ input: history }) => {
      const { blocker } = lastToolState(history);
      assert.equal(blocker.field, 'scope');
      assert.match(blocker.detail, /整套球场设置/u);
      return call('ask_coach', { issueId: blocker.id, question: '你希望改到哪个范围？', choices: invented });
    }
  ]), { session: base.session, selection });
  assert.equal(question.status, 'awaiting_coach');
  assert.deepEqual(question.question.choices, ['从头重排一版', '保留前缀，只改后段']);
  assert.equal(question.question.requirements.court, 'half');
  assert.equal(question.question.targetRequirements.court, 'full');
  assert.ok(question.question.targetRequirements.evidence.some(({ field, quote: original, value }) =>
    field === 'court' && original === '开场换成全场' && value === 'full'));
  const alternate = await run('scope-alternate', '我想把开场换成全场或半场。', model([
    call('record_intent', intent([quote('scope-alternate', '开场换成全场', 'court', 'full')], [repeatedScope[1]], 'replace_suffix')),
    ({ input: history }) => call('ask_coach', {
      issueId: lastToolState(history).blocker.id, question: '要调整哪个范围？', choices: invented
    })
  ]), { session: base.session, selection });
  assert.equal(alternate.status, 'awaiting_coach');
  assert.equal(alternate.question.targetRequirements.court, 'half');
  const persisted = structuredClone(question.session);
  // Confirmed values survive even if the signed target has compacted its quote evidence.
  persisted.question.targetRequirements.evidence = [];
  const restarted = await run('scope-restart', '从头重排一版', model([
    ({ input: history }) => {
      const context = JSON.parse(history[0].content);
      assert.equal(context.acceptedRequirements.court, 'full');
      assert.equal(context.authorizedCourt, 'full');
      return call('record_intent', intent([
        quote('scope-base', '半场', 'court', 'half'),
        quote('scope-restart', '从头重排一版', 'direction', 'left')
      ], [proposedIssue, ...repeatedScope], 'replace_suffix'));
    },
    ({ input: history }) => {
      const { requirements } = lastToolState(history);
      assert.equal(requirements.court, 'full');
      assert.equal(requirements.direction, 'right');
      return call('check_tactic', versioned());
    },
    ({ input: history }) => {
      const failed = lastToolState(history);
      assert.ok(failed.issues.some(({ rule, expected, actual }) => rule === 'constraint.court' && expected === 'full' && actual === 'half'));
      return call('check_tactic', { ...versioned(), court: 'full' });
    }
  ]), { session: persisted, questionId: question.question.id, selection });
  assert.equal(restarted.status, 'ready', JSON.stringify(restarted.trace));
  assert.equal(restarted.version.play.court, 'full');
  assert.equal(restarted.trace.repairs, 1);
  assert.deepEqual(restarted.previous, base.version);
  const amended = await run('scope-amend', '从头重排一版，改成半场，向左篮进攻。', model([
    call('record_intent', intent()),
    ({ input: history }) => {
      const { requirements } = lastToolState(history);
      assert.equal(requirements.court, 'half');
      assert.equal(requirements.direction, 'left');
      assert.ok(requirements.evidence.some(({ field, quote: original }) => field === 'direction' && original === '向左篮进攻'));
      return call('check_tactic', { ...versioned(), direction: 'left' });
    }
  ]), { session: question.session, questionId: question.question.id, selection });
  assert.equal(amended.status, 'ready');
  assert.equal(amended.version.play.court, 'half');
  assert.equal(amended.version.play.direction, 'left');
  const keepQuestion = await run('scope-question-again', input, model([
    ({ input: history }) => {
      const context = JSON.parse(history[0].content);
      assert.equal(context.current.text, input);
      assert.deepEqual(context.selectedReference, selection);
      assert.deepEqual(context.history, []);
      assert.equal(context.authorizedCourt, 'half');
      assert.equal(context.acceptedRequirements.court, 'half');
      assert.deepEqual(context.acceptedRequirements.requiredActions, [earlierPass]);
      assert.ok(!Object.hasOwn(context.acceptedRequirements, 'evidence'));
      assert.match(context.instruction, /仅登记当前教练消息的新要求/u);
      return call('record_intent', intent([quote('scope-restart', '从头重排一版', 'geometry', '另一个分支')]));
    },
    ({ input: history }) => {
      assert.equal(lastToolState(history).code, 'STALE_QUOTE');
      return call('record_intent', intent([], [proposedIssue], 'replace_suffix'));
    },
    ({ input: history }) => call('ask_coach', {
      issueId: lastToolState(history).blocker.id, question: '你希望改到哪个范围？', choices: invented
    })
  ]), { session: restarted.session, selection });
  assert.equal(keepQuestion.status, 'awaiting_coach');
  assert.deepEqual(keepQuestion.session.messages.slice(0, -2), restarted.session.messages);
  const keepAnswer = '保留前缀，只改后段';
  const kept = await run('scope-keep', keepAnswer, model([
    ({ input: history }) => {
      const context = JSON.parse(history[0].content);
      assert.equal(context.pendingQuestion.kind, 'locked_scope');
      assert.ok(context.history.some(({ id, text }) => id === 'scope-question-again' && text === input));
      return call('record_intent', intent([
        quote('scope-question-again', '开场换成全场', 'court', 'full'),
        quote('scope-base', '向右篮进攻', 'direction', 'right'),
        quote('scope-keep', keepAnswer, 'direction', 'left')
      ], [proposedIssue, ...repeatedScope], 'replace_suffix'));
    },
    ({ input: history }) => {
      const { blocker, requirements } = lastToolState(history);
      assert.equal(blocker, null);
      assert.equal(requirements.court, 'half');
      assert.equal(requirements.direction, 'right');
      return call('read_revision', selection);
    },
    call('check_tactic', { mode: 'replace_suffix', frames: versioned().frames.slice(2) })
  ]), { session: keepQuestion.session, questionId: keepQuestion.question.id, selection });
  assert.equal(kept.status, 'ready');
  assert.equal(kept.version.play.court, 'half');
  assert.deepEqual(kept.version.play.frames.slice(0, 2), base.version.play.frames.slice(0, 2));
  for (const [field, wording] of [['receiver', '谁接球？'], ['finish', '怎样终结？']]) {
    const other = await run('scope-keep-' + field, keepAnswer, model([
      call('record_intent', intent([], [...repeatedScope, {
        kind: 'essential', field, detail: wording, alternatives: []
      }], 'replace_suffix')),
      ({ input: history }) => {
        const { blocker } = lastToolState(history);
        assert.equal(blocker.field, field);
        return call('ask_coach', { issueId: blocker.id, question: wording, choices: [] });
      }
    ]), { session: keepQuestion.session, questionId: keepQuestion.question.id, selection });
    assert.equal(other.status, 'awaiting_coach');
    assert.equal(other.question.field, field);
  }
  const last = { versionId: base.version.id, frameId: base.version.play.frames.at(-1).id };
  const exhausted = await run('scope-last', '从这帧继续编排。', model([
    call('record_intent', intent([], [proposedIssue], 'replace_suffix')),
    ({ input: history }) => call('ask_coach', {
      issueId: lastToolState(history).blocker.id, question: '要改到哪里？', choices: invented
    })
  ]), { session: base.session, selection: last });
  assert.equal(exhausted.status, 'awaiting_coach');
  assert.match(exhausted.question.detail, /第七帧/u);
  assert.deepEqual(exhausted.question.choices, ['改选更早的关键帧', '从头重排一版']);
});

test('requires a concrete frame for anchored text and records only actually invoked opening searches', async () => {
  const unresolved = await run('missing-anchor', '从这里改，1 号改传给 3 号投篮。', model([
    call('record_intent', intent()),
    ({ input: history }) => {
      const record = lastToolState(history);
      assert.equal(record.blocker.field, 'anchor');
      return call('ask_coach', { issueId: record.blocker.id, question: '要从哪个版本和关键帧开始？', choices: [] });
    }
  ]));
  assert.equal(unresolved.status, 'awaiting_coach');
  assert.equal(unresolved.question.field, 'anchor');
  assert.equal(unresolved.trace.tools.some(({ name }) => name === 'read_revision'), false);
  observe('TA-T08', 'unselected-anchor', 'requests-specific-reference', 'No source is fabricated when anchor is missing', {
    status: unresolved.status, field: unresolved.question.field, tools: unresolved.trace.tools.map(({ name }) => name)
  });

  const catalog = await loadCompetition();
  const found = await run('use-opening', '用教学开场参考挡拆，然后传给侧翼。', model([
    call('record_intent', intent()),
    call('search_openings', { family: '挡拆', court: 'half', direction: 'right', roles: { ball: 'o1' } }),
    ({ input: history }) => {
      const query = lastToolState(history);
      assert.ok(query.matches.length >= 1 && query.matches.length <= 3);
      return call('check_tactic', versioned());
    }
  ]), {}, { catalog });
  assert.equal(found.status, 'ready');
  const opening = found.trace.tools.find(({ name }) => name === 'search_openings');
  assert.ok(opening.matches.every(({ id, sourceVersion }) => id && sourceVersion));
  assert.ok(Number.isFinite(opening.durationMs));
  observe('TA-T35', 'actual-opening', 'searched-source-and-timing', 'Trace shows audited source identifiers only after actual search', opening);

  const skipped = await run('skip-opening', '用自编开局，1 号传给 2 号结束。', model([
    call('record_intent', intent()), call('check_tactic', versioned())
  ]), {}, { catalog });
  assert.equal(skipped.status, 'ready');
  assert.equal(skipped.trace.tools.some(({ name }) => name === 'search_openings'), false);
  assert.equal(skipped.trace.repairs, 0);
  observe('TA-T35', 'without-opening', 'no-fictional-search-or-repair', 'No search or repair record when skipped', {
    tools: skipped.trace.tools, repairs: skipped.trace.repairs
  });
});

test('collapses adjacent aliases for one event and retains distinct ordered repeats', async () => {
  const event = { kind: 'baseline', player: 'o2' };
  const pass = { kind: 'pass', player: 'o1', target: 'o2' };
  const finish = { player: 'o2', kind: 'shot' };
  const phrase = '2 号先走底线，接 1 号传球，沿底线再走一步投篮。';
  const proposal = versioned();
  let last = structuredClone(proposal.frames.at(-1));
  last = { ...last, id: 'continue', t: 3, actions: [{ ...event, label: '接球后从底线再走一步。' }] };
  last.positions.o2.x += 4;
  proposal.frames.push(last, { ...structuredClone(last), id: 'finish', t: 4, ball: null,
    actions: [{ ...finish, label: '2 号出手。' }] });
  const result = await run('adjacent-order', phrase, model([
    call('record_intent', intent([
      quote('adjacent-order', phrase, 'required_action', finish),
      quote('adjacent-order', phrase, 'order', [event, pass, event, { kind: 'shot' }, { kind: 'shot', player: 'o2' }])
    ])),
    call('check_tactic', proposal)
  ]));
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.version.requirements.actionOrder, [event, pass, event, finish]);
  assert.deepEqual(result.trace.checks.filter(({ rule }) => rule === 'constraint.order').map(({ frameId }) => frameId),
    ['fixture-1', 'fixture-2', 'continue', 'finish']);
});
