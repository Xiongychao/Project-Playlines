import { createServer, get } from 'node:http';
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const suite = dirname(fileURLToPath(import.meta.url));
const project = process.env.PLAYLINES_PROJECT || process.cwd();
const { courtFixture, fixtureIds } = await import(pathToFileURL(resolve(project,'tests/court-fixtures.mjs')));
const monitor = readFileSync(resolve(suite,'monitor.js'));
const source = process.env.PLAYLINES_UPSTREAM || 'http://127.0.0.1:4317/';
function initialize(id) {
  const formal = courtFixture(id);
  const titles = { 'court-f1-full-left':'全场左攻·F1 双情景演示安全区', 'court-f1-half-right':'半场右攻·F1 双情景演示安全区' };
  formal.title = titles[id] || formal.title;
  const rows = [{ id:formal.id,formal,draft:null,date:1 }];
  const settings = { t:2.4,step:.1,mode:'time',speed:1.5,scenario:'alternate',filter:'defense',showBall:true };
  return `<!doctype html><meta charset=utf-8><title>Playlines iOS fixture</title><script>
  localStorage.setItem('playlines-v1',${JSON.stringify(JSON.stringify(rows))});
  localStorage.setItem('playlines.player.${formal.id}',${JSON.stringify(JSON.stringify(settings))});
  location.replace('/#player?id=${formal.id}');
  </script>`;
}
const fixtureServer = createServer((req,res) => {
  const request = new URL(req.url,'http://localhost');
  if (request.pathname === '/launch') {
    const id = request.searchParams.get('id');
    if (!fixtureIds.includes(id)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type':'text/html; charset=utf-8', 'cache-control':'no-store' });
    res.end(`<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1">
      <style>body{margin:20px;font:17px system-ui}.landscape{display:none}@media (orientation:landscape){.landscape{display:block}}a{display:block;padding:12px}</style>
      <h1>Playlines Safari 测试</h1><p class="landscape">横屏就绪</p>
      <a href="/device-fixture?id=${id}">打开验收战术</a>`);
    return;
  }
  if (request.pathname === '/device-fixture') {
    const id = request.searchParams.get('id');
    if (!fixtureIds.includes(id)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type':'text/html; charset=utf-8','cache-control':'no-store' });
    res.end(initialize(id));
    return;
  }
  if (request.pathname === '/ios-qa-monitor.js') {
    res.writeHead(200,{ 'content-type':'text/javascript; charset=utf-8','cache-control':'no-store' }).end(monitor);
    return;
  }
  if (req.method === 'POST' && request.pathname === '/ios-qa-log') {
    let body='';
    req.on('data',chunk => {if(body.length < 25000) body += chunk.toString();});
    req.on('end',() => {
      try { appendFileSync(resolve(suite,'state.jsonl'),JSON.stringify(JSON.parse(body))+'\n'); } catch {}
      res.writeHead(204).end();
    });
    return;
  }
  get(new URL(req.url,source), upstream => {
    if (upstream.statusCode !== 200 || !['/','/index.html'].includes(request.pathname)) {
      res.writeHead(upstream.statusCode,upstream.headers);
      upstream.pipe(res);
      return;
    }
    let incoming='';
    upstream.setEncoding('utf8');
    upstream.on('data', chunk => { incoming += chunk; });
    upstream.on('end', () => {
      const headers={...upstream.headers};
      delete headers['content-length'];
      res.writeHead(upstream.statusCode,headers);
      res.end(incoming.replace('</head>','<script defer src="./ios-qa-monitor.js"></script></head>'));
    });
  }).on('error',() => res.writeHead(502).end());
});
fixtureServer.listen(4358,'127.0.0.1', () => console.log('Simulator F1 fixture and measurement proxy on :4358'));
