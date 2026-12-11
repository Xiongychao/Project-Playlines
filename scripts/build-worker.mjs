import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build, builtFiles, output } from './build.mjs';

const revision = await build();
const assetText = await Promise.all(builtFiles.map(async (file) => [file, await readFile(new URL(file, output), 'utf8')]));
const modules = await Promise.all(['generation.mjs', 'generation-http.mjs'].map((file) =>
  readFile(new URL(`../lib/${file}`, import.meta.url), 'utf8')));
const server = new URL('server/', output);
await mkdir(server, { recursive: true });
const program = `${modules[0]}
${modules[1].replace(/^import .*\n/, '')}
const assets = ${JSON.stringify(Object.fromEntries(assetText))};
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };

export default {
  async fetch(request, environment) {
    const path = new URL(request.url).pathname;
    if (path === '/api/generate') {
      return generationHttp(request, {
        environment,
        address: request.headers.get('cf-connecting-ip') || 'anonymous'
      });
    }
    const file = path === '/' ? 'index.html' : path.slice(1);
    if (!['GET', 'HEAD'].includes(request.method) || !Object.hasOwn(assets, file)) {
      return new Response('页面未找到', { status: 404 });
    }
    return new Response(request.method === 'HEAD' ? null : assets[file], {
      headers: {
        'content-type': types[file.split('.').at(-1)] + '; charset=utf-8',
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin'
      }
    });
  }
};
`;
await writeFile(new URL('index.js', server), program);
try {
  const manifest = await readFile(new URL('../.openai/hosting.json', import.meta.url));
  await mkdir(new URL('.openai/', output), { recursive: true });
  await writeFile(new URL('.openai/hosting.json', output), manifest);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
console.log(`Playlines worker build ${revision}`);
