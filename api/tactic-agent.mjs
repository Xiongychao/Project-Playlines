import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { tacticAgentHttp } from '../lib/tactic-agent-http.mjs';

let releaseCatalog;

export default async function handler(incoming, outgoing, { additionalOrigin, catalog } = {}) {
  if (!catalog) {
    releaseCatalog ??= readFile(new URL('../dist/server/agent-catalog.json', import.meta.url), 'utf8')
      .then(JSON.parse).catch((error) => { releaseCatalog = undefined; throw error; });
    catalog = await releaseCatalog;
  }
  const headers = new Headers();
  for (const name of ['content-type', 'content-length', 'origin', 'sec-fetch-site']) {
    const value = incoming.headers[name];
    if (value) headers.set(name, value);
  }
  const publicHost = process.env.VERCEL && incoming.headers['x-forwarded-proto'] === 'https';
  const protocol = publicHost || incoming.socket?.encrypted ? 'https' : 'http';
  const url = new URL('/api/tactic-agent', `${protocol}://${incoming.headers.host || 'localhost'}`);
  const stop = new AbortController();
  const disconnect = () => stop.abort();
  outgoing.once('close', disconnect);
  try {
    const options = { method: incoming.method, headers, signal: stop.signal };
    if (incoming.method === 'POST') {
      const body = incoming.body;
      options.body = body == null ? Readable.toWeb(incoming) :
        typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
      options.duplex = 'half';
    }
    const forwarded = process.env.VERCEL && String(incoming.headers['x-vercel-forwarded-for'] || '').split(',')[0];
    const address = forwarded || incoming.socket?.remoteAddress || 'local';
    const response = await tacticAgentHttp(new Request(url, options), { environment: {PLAYLINES_AGENT_HARNESS:'v3',...process.env}, address, additionalOrigin, catalog });
    if (outgoing.destroyed) return;
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(await response.text());
  } finally {
    outgoing.removeListener('close', disconnect);
  }
}
