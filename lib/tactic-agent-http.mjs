import { modelKey } from './generation.mjs';
import { runTacticAgent, TACTIC_AGENT_DEADLINE_MS } from './tactic-agent.mjs';

export const AGENT_DEADLINE_MS = TACTIC_AGENT_DEADLINE_MS;
export const AGENT_BODY_LIMIT = 256 * 1024;
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
const ledgerLifetime = 30 * 60 * 1000;
const rateWindow = 60_000;
const fields = new Set(['sessionId', 'stateRevision', 'requestId', 'input', 'questionId', 'selection', 'stateToken', 'action', 'canceledRequestId']);
const identifier = /^[A-Za-z0-9_-]{1,96}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const validId = (value) => typeof value === 'string' && identifier.test(value);
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function agentJson(body, status = 200, extra) {
  return Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra },
  });
}

function encode(bytes) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 4096) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 4096));
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decode(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (character) => character.charCodeAt(0));
}

function signingKey(secret) {
  return crypto.subtle.importKey('raw', encoder.encode(`playlines-agent-session-v1\n${secret}`),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

// Leave space for a new input (including escaped characters), selection and protocol fields.
// Compact only historical diagnostics. Never drop a source diagram or change its revision.
function sessionEnvelope(sessionId,state) {
  const envelope={sessionId,expires:Date.now()+sessionLifetime,state};
  const budget=AGENT_BODY_LIMIT-12*1024;
  const measure=()=>Math.ceil(encoder.encode(JSON.stringify(envelope)).length*4/3)+48;
  if(measure()<=budget)return envelope;
  const copy=envelope.state=structuredClone(state);
  for(const version of copy.versions.slice(0,-1)){
    if(version.id===copy.selected?.versionId)continue;
    if(version.trace){
      const {modelCalls,repairs,durationMs,harness}=version.trace;
      version.trace={modelCalls,repairs,durationMs,harness,archived:true};
    }
    if(measure()<=budget)return envelope;
  }
  return null;
}

async function sealSession(sessionId, state, key) {
  const envelope=sessionEnvelope(sessionId,state);
  if(!envelope)return null;
  const contents = encode(encoder.encode(JSON.stringify(envelope)));
  return `${contents}.${encode(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(contents))))}`;
}

async function openSession(body, key) {
  if (!body.stateToken && body.stateRevision === 0) {
    return { stateRevision: 0, messages: [], question: null, versions: [], requirements: null };
  }
  try {
    const [contents, signature] = body.stateToken.split('.');
    if (!await crypto.subtle.verify('HMAC', key, decode(signature), encoder.encode(contents))) return null;
    const saved = JSON.parse(decoder.decode(decode(contents)));
    if (saved.sessionId === body.sessionId && saved.expires > Date.now() && saved.state.stateRevision === body.stateRevision) {
      return saved.state;
    }
  } catch {
    // Treat malformed and expired signatures as an invalid session reference.
  }
  return null;
}

async function readAgentBody(request) {
  if (!request.body) throw new Error('缺少请求内容。');
  const reader = request.body.getReader();
  let size = 0;
  let json = '';
  const streaming = new TextDecoder('utf-8', { fatal: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(json + streaming.decode());
      size += value.byteLength;
      if (size > AGENT_BODY_LIMIT) {
        void reader.cancel().catch(() => {});
        throw new RangeError('请求内容过大，请开启新会话后再试。');
      }
      json += streaming.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function validAgentBody(body) {
  if (!isRecord(body) || Object.keys(body).some((field) => !fields.has(field))) return false;
  const action = body.action ?? 'turn';
  if (!['turn', 'cancel_question', 'cancel_request'].includes(action) || !validId(body.sessionId) || !validId(body.requestId) ||
      !Number.isSafeInteger(body.stateRevision) || body.stateRevision < 0) return false;
  if (body.stateToken !== undefined && (typeof body.stateToken !== 'string' || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.stateToken))) return false;
  if (body.questionId !== undefined && !validId(body.questionId)) return false;
  if (body.input !== undefined && (typeof body.input !== 'string' || body.input.length > 1400)) return false;
  if (body.canceledRequestId !== undefined && (!validId(body.canceledRequestId) || body.canceledRequestId === body.requestId)) return false;
  if (body.selection !== undefined && body.selection !== null &&
      (!isRecord(body.selection) || Object.keys(body.selection).length !== 2 || !validId(body.selection.versionId) || !validId(body.selection.frameId))) return false;
  if (action === 'cancel_question') return validId(body.questionId);
  if (action === 'cancel_request') return validId(body.canceledRequestId);
  return typeof body.input === 'string' && body.input.length <= 1400 && Boolean(body.input.trim());
}

function publicAgentResult(result, body, stateToken) {
  const state = result.session;
  const status = { succeeded: 'ready', needs_input: 'awaiting_coach' }[result.status] ?? result.status;
  const response = {
    status, sessionId: body.sessionId, requestId: body.requestId, stateRevision: state.stateRevision, stateToken,
    requirements: state.requirements, versions: state.versions, messages: state.messages,
    ...(state.selected ? { selected: state.selected } : {}),
    ...(result.trace ? { trace: result.trace } : {}),
  };
  if (status === 'ready') Object.assign(response, { version: result.version, previous: result.previous ?? null });
  if (status === 'awaiting_coach') response.question = result.question;
  if (status === 'failed') Object.assign(response, { stage: result.stage, code: result.code, error: result.error,
    issues: result.issues, question: state.question ?? null });
  return response;
}

export function makeAgentHttp({ deadlineMs = AGENT_DEADLINE_MS, rateLimit = 18, concurrentLimit = 6, now = Date.now } = {}) {
  const ledger = new Map();
  const rates = new Map();
  let active = 0;
  let resetAt = 0;

  return async function tacticAgentHttp(request, { environment, address = 'local', additionalOrigin, fetcher = fetch, catalog } = {}) {
    const fail = (error, stage, status, extra, headers) => agentJson({ status: 'failed', error, stage, ...extra }, status, headers);
    if (request.method !== 'POST') return fail('请使用 POST 请求。', 'request', 405, null, { allow: 'POST' });
    const origin = request.headers.get('origin');
    if (request.headers.get('sec-fetch-site') === 'cross-site' ||
        (origin && origin !== new URL(request.url).origin && origin !== additionalOrigin)) {
      return fail('请从 Playlines 页面提交。', 'request', 403);
    }
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) {
      return fail('请求需要使用 JSON。', 'request', 415);
    }
    if (Number(request.headers.get('content-length') || 0) > AGENT_BODY_LIMIT) {
      return fail('请求内容过大，请开启新会话后再试。', 'request', 413);
    }

    let body;
    try {
      body = await readAgentBody(request);
    } catch (error) {
      return error instanceof RangeError ? fail(error.message, 'request', 413) : fail('无法读取请求，请重新提交。', 'request', 400);
    }
    if (!validAgentBody(body)) return fail('会话、战术指令或版本引用无效。请检查后重试。', 'request', 400);
    const identity = { sessionId: body.sessionId, requestId: body.requestId, stateRevision: body.stateRevision };
    const key = modelKey(environment || {});
    if (!key) return fail('服务端尚未配置在线模型。请稍后重试。', 'configuration', 503, identity);
    const signer = await signingKey(environment.PLAYLINES_AGENT_STATE_SECRET || key);
    const session = await openSession(body, signer);
    if (!session) return fail('会话状态已过期或无效。请开启新会话。', 'session', 409, identity);

    const time = now();
    for (const [id, entry] of ledger) {
      if (!entry.pending && time - entry.started > ledgerLifetime) ledger.delete(id);
    }
    const old = ledger.get(body.sessionId);
    const fingerprint = JSON.stringify([body.action ?? 'turn', body.input?.trim?.(), body.questionId, body.selection, body.canceledRequestId]);
    if (old?.id === body.requestId && old.base === body.stateRevision) {
      if (old.fingerprint !== fingerprint) return fail('此请求编号已经用于另一条指令。请重新发送。', 'session', 409, identity);
      const replay = await old.result;
      return agentJson(replay);
    }
    if (old && body.canceledRequestId === old.id && old.base === body.stateRevision) {
      old.abort.abort('canceled');
      ledger.delete(body.sessionId);
    } else if (old && (old.pending || body.stateRevision < old.revision)) {
      return fail('会话已经更新或有一轮正在处理。请继续当前会话或开启新会话。', 'session', 409, identity);
    }
    if (old?.seen.includes(body.requestId)) {
      return fail('此请求编号已经使用。请重新发送。', 'session', 409, identity);
    }
    if (body.action === 'cancel_request') return agentJson({ status: 'canceled', ...identity });
    if (body.questionId !== undefined && session.question?.id !== body.questionId) {
      return fail('这道问题已失效，请继续当前问题或开启新会话。', 'question', 409, identity);
    }
    if (session.question && body.questionId !== session.question.id) {
      return fail('请先回答或取消当前问题。', 'question', 409, identity);
    }
    if (body.selection && !session.versions?.some(({ id, play }) => id === body.selection.versionId && play.frames.some(({ id: frameId }) => frameId === body.selection.frameId))) {
      return fail('选择的版本或关键帧已经失效。请重新选择。', 'revision', 409, identity);
    }
    if (body.action !== 'cancel_question') {
      if (time >= resetAt) {
        resetAt = time + rateWindow;
        rates.clear();
      }
      const used = rates.get(address) || 0;
      if (used >= rateLimit || active >= concurrentLimit || rates.size >= 1024 || (!old && ledger.size >= 512)) {
        return fail('战术 Agent 请求过多。请稍后重试，现有回放仍可使用。', 'quota', 429, identity,
          { 'retry-after': String(Math.max(1, Math.ceil((resetAt - time) / 1000))) });
      }
      rates.set(address, used + 1);
    }

    const entry = { id: body.requestId, base: body.stateRevision, revision: body.stateRevision, started: time,
      pending: true, abort: new AbortController(), fingerprint, seen: [...(old?.seen ?? []), body.requestId].slice(-32) };
    ledger.set(body.sessionId, entry);
    const stop = () => entry.abort.abort('canceled');
    request.signal.addEventListener('abort', stop, { once: true });
    entry.result = (async () => {
      let result;
      if (body.action === 'cancel_question') {
        result = { status: 'canceled', session: { ...session, stateRevision: session.stateRevision + 1, question: null,
          contextBoundaryId: session.messages.at(-1)?.id, requirements: session.versions.at(-1)?.requirements ?? null } };
      } else {
        active++;
        const executionStarted = performance.now();
        let modelCalls = 0;
        let observedTrace;
        const deadline = setTimeout(() => entry.abort.abort('deadline'), deadlineMs);
        try {
          const expired = new Promise((resolve) => {
            entry.abort.signal.addEventListener('abort', () => resolve({
              status: 'failed', session, stage: entry.abort.signal.reason === 'deadline' ? 'deadline' : 'canceled',
              error: entry.abort.signal.reason === 'deadline' ? '本轮处理超时。可以用原指令重试。' : '本轮已取消，可以继续原有回放。',
              trace: { tools: [], repairs: 0, ...observedTrace, modelCalls, deadlineMs,
                durationMs: Math.round(performance.now() - executionStarted) },
            }), { once: true });
          });
          if (request.signal.aborted) stop();
          result = await Promise.race([expired, runTacticAgent({ sessionId: body.sessionId, session,
            input: body.input.trim(), requestId: body.requestId, questionId: body.questionId, selection: body.selection ?? undefined,
          }, { environment, catalog, signal: entry.abort.signal, deadlineMs,
            fetcher: (...args) => { modelCalls++; return fetcher(...args); },
            onTrace: (trace) => { observedTrace = structuredClone(trace); },
          })]);
        } catch {
          result = { status: 'failed', session, stage: 'agent', error: '战术 Agent 暂时无法处理。请重试，现有回放仍可使用。' };
        } finally {
          active--;
          clearTimeout(deadline);
        }
      }
      const signed=await sealSession(body.sessionId,result.session,signer);
      if (!signed) {
        entry.revision=session.stateRevision;
        return publicAgentResult({status:'failed',session,stage:'session',code:'SESSION_TOO_LARGE',
          error:'会话内容过大。已保留原回放，请先保存或导出，再开启新会话。',trace:result.trace},body,body.stateToken);
      }
      entry.revision = result.session.stateRevision;
      return publicAgentResult(result, body, signed);
    })().finally(() => {
      entry.pending = false;
      request.signal.removeEventListener('abort', stop);
    });
    return agentJson(await entry.result);
  };
}

export const tacticAgentHttp = makeAgentHttp();
