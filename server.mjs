import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import generate from './api/generate.mjs';
import { build, builtFiles, output } from './scripts/build.mjs';

await build();
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
const known = new Set(builtFiles);
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4317);
createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/api/generate') return await generate(request, response);
    const filename = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!['GET', 'HEAD'].includes(request.method) || !known.has(filename)) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('页面未找到');
      return;
    }
    const data = await readFile(new URL(filename, output));
    response.writeHead(200, {
      'content-type': `${types[filename.split('.').at(-1)]}; charset=utf-8`,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin'
    }).end(request.method === 'HEAD' ? undefined : data);
  } catch {
    if (!response.headersSent) response.writeHead(500);
    response.end();
  }
}).listen(port, host, () => console.log(`Playlines http://${host}:${port}`));
