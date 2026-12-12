import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import handler from '../api/generate.mjs';
import { generationHttp } from '../lib/generation-http.mjs';
import { generatePlan, normalizePlan } from '../lib/generation.mjs';
import { mockModel, plan, upstreamResult } from './model-fixture.mjs';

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

test('repairs a same-frame pass and shot once using the original request and bounded validation feedback', async () => {
  const prompt = '画一个电梯门战术，要求 4 号位持球，最终由 1 号位接球投篮。';
  const { invalid, repaired } = elevatorDraft();
  const calls = [];
  const result = await generatePlan(prompt, {
    environment: { PLAYLINES_AI_API_KEY: 'local-test-only' },
    fetcher: async (url, { body, signal }) => {
      calls.push({ url, body: JSON.parse(body), signal });
      return Response.json(upstreamResult(calls.length === 1 ? invalid : repaired));
    }
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.input, prompt);
  assert.equal(calls[0].signal, calls[1].signal);
  assert.equal(calls[1].body.model, 'deepseek-flash');
  const feedback = JSON.parse(calls[1].body.input);
  assert.equal(feedback.request, prompt);
  assert.deepEqual(feedback.previousDraft, invalid);
  assert.equal(feedback.validation.path, 'frames[2].actions');
  assert.match(feedback.validation.requirement, /接球帧.*出手帧/);
  assert.deepEqual(result.frames.map((frame) => frame.ball), ['o4', 'o4', 'o1', null]);
  assert.deepEqual(result.frames[2].actions.map(({ kind, player, target }) => [kind, player, target]), [['pass', 'o4', 'o1']]);
  assert.deepEqual(result.frames[3].actions.map(({ kind, player }) => [kind, player]), [['shot', 'o1']]);
});

test('keeps the legacy HTTP error when the only repair still contains invalid ball events', async () => {
  const { invalid } = elevatorDraft();
  let requests = 0;
  const response = await generationHttp(new Request('http://local.test/api/generate', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: '4 号传给 1 号接球投篮' })
  }), {
    address: 'legacy-repair-failure', environment: { PLAYLINES_AI_API_KEY: 'local-test-only' },
    fetcher: async () => {
      requests++;
      return Response.json(upstreamResult(invalid));
    }
  });
  assert.equal(requests, 2);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: '模型结果缺少完整或一致的五对五战术，请重试。' });
});

test('handles missing key, incomplete response, refusal and model rate limit explicitly', async () => {
  await assert.rejects(generatePlan('测试', { environment: {}, fetcher: assert.fail }), { status: 503 });
  const environment = { PLAYLINES_AI_API_KEY: 'test-only' };
  for (const [upstream, status] of [
    [{ ...upstreamResult(), status: 'incomplete' }, 502],
    [{ output: [{ content: [{ type: 'refusal' }] }] }, 502],
    [null, 429]
  ]) {
    await assert.rejects(generatePlan('测试', {
      environment, fetcher: async () => upstream ? Response.json(upstream) : new Response('', { status: 429 })
    }), { status });
  }
});

test('accepts the configured HTTPS origin behind a proxy and ignores caller destination headers', async () => {
  const additionalOrigin = 'https://workbench.example';
  const options = {
    address: 'proxy-origin-test', additionalOrigin,
    environment: { PLAYLINES_AI_API_KEY: 'local-test-only' },
    fetcher: async () => Response.json(upstreamResult()),
  };
  const request = (origin) => new Request('http://platform-internal/api/generate', {
    method: 'POST', body: JSON.stringify({ prompt: '半场底线反切' }),
    headers: { 'content-type': 'application/json', origin, 'x-forwarded-host': new URL(origin).host },
  });
  assert.equal((await generationHttp(request('https://unrelated.example'), options)).status, 403);
  assert.equal((await generationHttp(request('http://workbench.example'), options)).status, 403);
  const response = await generationHttp(request(additionalOrigin), options);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).source, 'ai');
});

test('HTTP handler sends fresh prompt only to server-side model and returns validated JSON', async (context) => {
  const seen = [];
  const model = await mockModel((request, body) => {
    seen.push({ authorization: request.headers.authorization, path: request.url, body });
  });
  context.after(model.close);
  const saved = {};
  for (const [name, value] of Object.entries({
    PLAYLINES_AI_API_KEY: 'local-test-only', PLAYLINES_AI_BASE_URL: model.url
  })) {
    saved[name] = process.env[name];
    process.env[name] = value;
  }
  context.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (body, headers = {}) => fetch(origin, {
    method: 'POST', body, headers: { 'content-type': 'application/json', ...headers }
  });
  assert.equal((await fetch(origin)).status, 405);
  assert.equal((await post('{')).status, 400);
  assert.equal((await post('{}')).status, 400);
  assert.equal((await post(JSON.stringify({ prompt: '字'.repeat(5000) }))).status, 413);
  assert.equal((await post('{"prompt":"测试"}', { origin: 'https://unrelated.example' })).status, 403);
  assert.equal(seen.length, 0);
  const newPrompt = '左侧底线反切，别从传统挡拆开场';
  const response = await post(JSON.stringify({ prompt: newPrompt }), { origin });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const raw = await response.text();
  assert.doesNotMatch(raw, /local-test-only/);
  assert.equal(JSON.parse(raw).play.title, '底线反切训练');
  assert.equal(JSON.parse(raw).source, 'ai');
  assert.equal(seen[0].path, '/responses');
  assert.equal(seen[0].authorization, 'Bearer local-test-only');
  assert.equal(seen[0].body.input, newPrompt);
  assert.equal(seen[0].body.model, 'deepseek-flash');
  assert.equal(seen[0].body.reasoning.effort, 'none');
  assert.equal(seen[0].body.text.format.type, 'json_schema');
  for (let index = 0; index < 5; index++) {
    assert.equal((await post('{"prompt":"再生成一套"}')).status, 200);
  }
  assert.equal((await post('{"prompt":"频率限制"}')).status, 429);
});
