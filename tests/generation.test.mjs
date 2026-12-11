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
