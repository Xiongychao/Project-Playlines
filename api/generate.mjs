import { Readable } from 'node:stream';
import { generationHttp } from '../lib/generation-http.mjs';

export default async function handler(incoming, outgoing, { additionalOrigin,templates } = {}) {
  const headers = new Headers();
  for (const name of ['content-type', 'content-length', 'origin']) {
    const value = incoming.headers[name];
    if (value) headers.set(name, value);
  }
  const url = new URL('/api/generate', `http://${incoming.headers.host || 'localhost'}`);
  const options = { method: incoming.method, headers };
  if (incoming.method === 'POST') {
    const body = incoming.body;
    options.body = body == null ? Readable.toWeb(incoming) :
      typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
    options.duplex = 'half';
  }
  const forwarded = process.env.VERCEL && String(incoming.headers['x-vercel-forwarded-for'] || '').split(',')[0];
  const address = forwarded || incoming.socket?.remoteAddress || 'local';
  const response = await generationHttp(new Request(url, options), { environment: process.env, address, additionalOrigin,templates });
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(await response.text());
}
