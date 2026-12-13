import { generatePlan, GenerationError, modelKey } from './generation.mjs';

const maximumBody = 9000;
const minute = 60_000;
let windowOpened = 0;
let requests = new Map();
let active = 0;

function generationJson(body, status, extra = {}) {
  return Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra }
  });
}

async function readPayload(request) {
  const decoder = new TextDecoder();
  let length = 0;
  let text = '';
  if (!request.body) throw new GenerationError(400, '请求需要包含战术需求。');
  const reader = request.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      length += value.length;
      if (length > maximumBody) throw new GenerationError(413, '需求过长。');
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function consumeQuota(address) {
  const now = Date.now();
  if (now - windowOpened >= minute) {
    windowOpened = now;
    requests = new Map();
  }
  const used = requests.get(address) || 0;
  if (used >= 6 || requests.size > 1000 || active >= 4) {
    throw new GenerationError(429, '生成请求过多，请等一分钟后重试。');
  }
  requests.set(address, used + 1);
}

export async function generationHttp(request, { environment, address = 'local', fetcher = fetch, additionalOrigin, templates }) {
  const fail = (status, error) => generationJson({ error }, status);
  if (request.method !== 'POST') return generationJson({ error: '请使用 POST 请求。' }, 405, { allow: 'POST' });
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) {
    return fail(415, '请求需要使用 JSON。');
  }
  if (Number(request.headers.get('content-length') || 0) > maximumBody) return fail(413, '需求过长。');

  try {
    const origin = request.headers.get('origin');
    if (origin && origin !== additionalOrigin && new URL(origin).host !== new URL(request.url).host) {
      return fail(403, '请从 Playlines 页面提交生成。');
    }
    const body = await readPayload(request);
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 1400) return fail(400, '请输入 1–1400 字的战术需求。');
    if (!modelKey(environment)) {
      return fail(503, '服务端尚未配置在线模型。你可以打开明确标注的离线示例。');
    }
    consumeQuota(address);
    active++;
    try {
      const { generationReceipt:receipt,...play } = await generatePlan(prompt, { environment, fetcher,templates });
      return generationJson({ play, source: 'ai', receipt }, 200);
    } finally {
      active--;
    }
  } catch (error) {
    if (error instanceof GenerationError) {
      return error.issue?.rule ? generationJson({ error:error.message, issues:[error.issue] },error.status)
        : fail(error.status,error.message);
    }
    return fail(400, '无法读取请求，请重新提交。');
  }
}
