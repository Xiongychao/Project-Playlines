import assert from 'node:assert/strict';
import test from 'node:test';
import { AGENT_BODY_LIMIT, AGENT_DEADLINE_MS, makeAgentHttp } from '../lib/tactic-agent-http.mjs';
import { plan } from './model-fixture.mjs';

const endpoint = 'https://playlines.test/api/tactic-agent';
const environment = { PLAYLINES_AI_API_KEY: 'test-model-credential' };
const input = '排一个半场挡拆，1 号上篮。';
const base = { sessionId: 'session-a', stateRevision: 0, requestId: 'request-1', input };
const badModel = async () => new Response(null, { status: 502 });

async function send(handler, body = base, { headers = {}, fetcher = badModel, method = 'POST', signal, address } = {}) {
  const response = await handler(new Request(endpoint, {
    method, headers: { 'content-type': 'application/json', ...headers },
    body: method === 'POST' ? typeof body === 'string' ? body : body === null ? null : JSON.stringify(body) : null,
    signal,
  }), { environment, fetcher, address });
  return { code: response.status, data: await response.json(), headers: response.headers };
}

test('TA-T31: rejects invalid, oversized, and cross-origin request variants before model execution', async (t) => {
  const http = makeAgentHttp();
  const model = async () => assert.fail('invalid input must not call the model');
  const inputs = [
    ['missing body', null, {}, 400],
    ['invalid JSON', '{', {}, 400],
    ['invalid identifier', { ...base, requestId: './../1' }, {}, 400],
    ['invalid reference', { ...base, selection: { versionId: 'version-z', frameId: 'frame-z' } }, {}, 409],
    ['unauthorized control', { ...base, action: 'debug' }, {}, 400],
    ['cross-origin', base, { origin: 'https://elsewhere.test' }, 403],
    ['cross-origin scheme', base, { origin: 'http://playlines.test' }, 403],
    ['cross-origin fetch metadata', base, { 'sec-fetch-site': 'cross-site' }, 403],
    ['oversized stream', ' '.repeat(AGENT_BODY_LIMIT + 1), {}, 413],
    ['excess input text', { ...base, input: '字'.repeat(1401) }, {}, 400],
    ['incorrect media type', base, { 'content-type': 'text/plain' }, 415],
  ];
  for (const [label, body, headers, code] of inputs) await t.test(label, async () => {
    const result = await send(http, body, { headers, fetcher: model });
    assert.equal(result.code, code);
    assert.equal(result.data.status, 'failed');
    assert.equal(typeof result.data.stage, 'string');
    assert.equal(typeof result.data.error, 'string');
    t.diagnostic(JSON.stringify({ variant: label, expected: code, actual: result.code, stage: result.data.stage }));
  });
});

test('TA-T28: concurrent replay, mismatched payload, reused ID, stale question, and cross-session state', async (t) => {
  const http = makeAgentHttp();
  let modelCalls = 0;
  const fetcher = async () => { modelCalls++; return badModel(); };
  const [one, duplicate] = await Promise.all([send(http, base, { fetcher }), send(http, base, { fetcher })]);
  assert.equal(one.code, 200);
  assert.equal(modelCalls, 1);
  assert.deepEqual(one.data, duplicate.data);
  assert.equal(one.data.status, 'failed');
  assert.equal(one.data.versions.length, 0);
  const restored = { ...base, stateToken: one.data.stateToken, stateRevision: one.data.stateRevision };
  const changed = await send(http, { ...base, input: '同一编号的另一条指令' }, { fetcher });
  assert.equal(changed.code, 409);
  const reused = await send(http, restored, { fetcher });
  assert.equal(reused.code, 409);
  const stale = await send(http, { ...restored, requestId: 'request-2', questionId: 'past-question' }, { fetcher });
  assert.equal(stale.code, 409);
  assert.equal(stale.data.stage, 'question');
  const other = await send(http, { ...restored, sessionId: 'session-b', requestId: 'request-3' }, { fetcher });
  assert.equal(other.code, 409);
  assert.equal(other.data.stage, 'session');
  const forged = await send(http, { ...restored, requestId: 'request-4', stateToken: `x${one.data.stateToken}` }, { fetcher });
  assert.equal(forged.code, 409);
  assert.equal(modelCalls, 1);
  t.diagnostic(JSON.stringify({ calls: modelCalls, duplicated: one.data.requestId, statuses: [changed.code,reused.code,stale.code,other.code,forged.code] }));
});

test('TA-T28 and TA-T32: canceled or hung model cannot overwrite a replacement or exceed the turn deadline', async (t) => {
  assert.ok(AGENT_DEADLINE_MS <= 30_000);
  const deadlineMs = 95;
  const http = makeAgentHttp({ deadlineMs });
  const requests = [];
  const hung = (_url, init) => new Promise((resolve) => requests.push({ signal: init.signal, resolve }));
  const start = performance.now();
  const pending = send(http, base, { fetcher: hung });
  const timed = await pending;
  const elapsed = performance.now() - start;
  assert.equal(timed.code, 200);
  assert.equal(timed.data.status, 'failed');
  assert.equal(timed.data.stage, 'deadline');
  assert.equal(timed.data.trace.modelCalls, 1);
  assert.equal(timed.data.trace.deadlineMs, deadlineMs);
  assert.ok(Math.abs(deadlineMs - elapsed) <= 1000, `deadline: ${deadlineMs} ms vs ${elapsed} ms`);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].signal.aborted, true);
  const cancelable = send(http, { ...base, sessionId: 'session-c' }, { fetcher: hung });
  while (requests.length < 2) await new Promise((resolve) => setTimeout(resolve, 1));
  const replacement = await send(http, { ...base, sessionId: 'session-c', requestId: 'request-2', canceledRequestId: 'request-1' });
  assert.equal(replacement.data.requestId, 'request-2');
  assert.equal(replacement.data.status, 'failed');
  const canceled = await cancelable;
  assert.equal(canceled.data.stage, 'canceled');
  requests[1].resolve(new Response(JSON.stringify({ output:[{ type:'message', content:[{ type:'output_text', text:'已经生成' }] }] })));
  const replay = await send(http, { ...base, sessionId: 'session-c', requestId: 'request-2', canceledRequestId: 'request-1' });
  assert.deepEqual(replay.data, replacement.data);
  t.diagnostic(JSON.stringify({ configured: AGENT_DEADLINE_MS, deadlineMs, elapsed, modelCalls: timed.data.trace.modelCalls, lateRequest: canceled.data.requestId, retainedRequest: replacement.data.requestId }));
});

test('a failed answer can be retried with the same question and confirmed requirements', async () => {
  const http = makeAgentHttp();
  const input = '半场，1 号突破后出球。一份记录是 2 号接球，另一份记录是 3 号接球。';
  const record = (constraints = []) => ({ operation:'create', constraints, assumptions:[], unresolved:[] });
  let count = 0;
  const tool = (name, args) => Response.json({ status:'completed', output:[{
    type:'function_call', name, call_id:`retry-call-${++count}`, arguments:JSON.stringify(args)
  }] });
  const { data: waiting } = await send(http, { ...base, input }, { fetcher:async (_url, request) => {
    const { input: history } = JSON.parse(request.body);
    if (history.length === 1) return tool('record_intent', record([
      { field:'required_action', value:{ kind:'pass', player:'o1' }, quote:'1 号突破后出球', messageId:base.requestId }
    ]));
    const { blocker } = JSON.parse(history.at(-1).output);
    return tool('ask_coach', { issueId:blocker.id, question:'这套战术由谁接球？', choices:['2 号','3 号'] });
  } });
  assert.equal(waiting.status,'awaiting_coach');

  const answer = { ...base, input:'2 号', requestId:'answer-attempt', questionId:waiting.question.id,
    stateRevision:waiting.stateRevision, stateToken:waiting.stateToken };
  const { data: failed } = await send(http, answer);
  assert.equal(failed.code,'MODEL_REQUEST_FAILED');
  assert.equal(failed.question.id,waiting.question.id);
  assert.equal(failed.question.stateRevision,failed.stateRevision);
  assert.deepEqual(failed.requirements,waiting.requirements);

  const retry = { ...answer, requestId:'answer-retry', stateRevision:failed.stateRevision, stateToken:failed.stateToken };
  const { data: ready } = await send(http, retry, { fetcher:async (_url, request) => {
    const { input: history } = JSON.parse(request.body);
    if (history.length === 1) {
      const context = JSON.parse(history[0].content);
      assert.equal(context.current.text,answer.input);
      assert.equal(context.pendingQuestion.text,waiting.question.text);
      assert.deepEqual(context.acceptedRequirements,waiting.requirements);
      return tool('record_intent', record());
    }
    const compilation = history.at(-1);
    assert.equal(compilation.role,'developer');
    const { requirements } = JSON.parse(compilation.content);
    assert.deepEqual(requirements.requiredActions, [{ kind:'pass', player:'o1', target:'o2' }]);
    const draft = plan();
    return tool('check_tactic', { ...draft, mode:'create', frames:draft.frames.map((frame, index) => ({
      ...frame, id:`retry-frame-${index}`, t:index
    })) });
  } });
  assert.equal(ready.status,'ready');
  assert.equal(ready.version.play.frames.at(-1).ball,'o2');
  assert.equal(ready.trace.modelCalls,2);
});

test('TA-T33: explicit rate and concurrency thresholds recover', async (t) => {
  let time = 1;
  const http = makeAgentHttp({ rateLimit: 2, concurrentLimit: 1, now: () => time });
  let release;
  const fetcher = () => new Promise((resolve) => { release = () => resolve(new Response(null, { status: 502 })); });
  const first = send(http, base, { fetcher });
  while (!release) await new Promise((resolve) => setTimeout(resolve, 1));
  const concurrent = await send(http, { ...base, sessionId: 'other-session' });
  assert.equal(concurrent.code, 429);
  assert.equal(concurrent.data.stage, 'quota');
  release();
  await first;
  assert.equal((await send(http, { ...base, sessionId: 'other-session' })).code, 200);
  const limited = await send(http, { ...base, sessionId: 'session-three' });
  assert.equal(limited.code, 429);
  assert.equal(limited.headers.get('retry-after'), '60');
  time += 60_001;
  const recovered = await send(http, { ...base, sessionId: 'session-three' });
  assert.equal(recovered.code, 200);
  t.diagnostic(JSON.stringify({ concurrent:concurrent.code, limited:limited.code, recovered:recovered.code }));
});

test('TA-T07: canceling a question retains visible history and closes its model context', async (t) => {
  const http = makeAgentHttp();
  const ambiguous = '半场挡拆，1 号突破后传球。一份记录是 4 号接球上篮，另一份是 5 号接球上篮。';
  let count = 0;
  const answerTool = (name, args) => Response.json({ status:'completed', output:[{
    type:'function_call', name, call_id:`question-call-${count}`, arguments:JSON.stringify(args),
  }] });
  const fetcher = async (_url, request) => {
    const payload = JSON.parse(request.body);
    count++;
    if (count === 1) return answerTool('record_intent', { operation:'create', constraints:[], assumptions:[], unresolved:[] });
    const issueId = JSON.parse(payload.input.at(-1).output).blocker.id;
    return answerTool('ask_coach', { issueId, question:'请选择其中一份？', choices:['4 号','5 号'] });
  };
  const { data: waiting } = await send(http, { ...base, input:ambiguous }, { fetcher });
  assert.equal(waiting.status,'awaiting_coach');
  assert.equal(waiting.question.field,'receiver');
  assert.match(waiting.question.text,/接球|传给/);
  const { data: canceled } = await send(http, { sessionId:base.sessionId, requestId:'cancel-1',
    stateRevision:waiting.stateRevision, stateToken:waiting.stateToken, questionId:waiting.question.id, action:'cancel_question' });
  assert.equal(canceled.status,'canceled');
  assert.deepEqual(canceled.messages, waiting.messages);
  const oldAnswer = await send(http, { ...base, requestId:'old-answer', stateRevision:canceled.stateRevision,
    stateToken:canceled.stateToken, input:'5 号', questionId:waiting.question.id });
  assert.equal(oldAnswer.code,409);
  let modelContext;
  const { data: next } = await send(http, { ...base, requestId:'new-instruction', stateRevision:canceled.stateRevision,
    stateToken:canceled.stateToken }, { fetcher:async (_url, request) => {
      const payload = JSON.parse(request.body);
      modelContext = JSON.parse(payload.input[0].content);
      return badModel();
    } });
  assert.equal(next.status,'failed');
  assert.equal(next.messages.length,waiting.messages.length + 2);
  assert.deepEqual(modelContext.history, []);
  assert.equal(modelContext.pendingQuestion,null);
  assert.equal(modelContext.current.text,input);
  t.diagnostic(JSON.stringify({ oldQuestionStatus:oldAnswer.code, visibleMessages:canceled.messages.length, newModelHistory:0 }));
});
