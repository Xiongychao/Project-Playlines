import { createServer, get } from 'node:http';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sampleRecords } from '../fixtures.mjs';

const upstream = process.env.PLAYLINES_URL ?? 'http://127.0.0.1:4392/';
const evidence = resolve(process.env.PLAYLINES_IOS_OUT ?? 'test-results/navigation/local/ios');
const monitor = readFileSync(new URL('monitor.js', import.meta.url));
const latest = new Map();
const fixtures = sampleRecords();
const key = 'playlines-v1';
const js = value => JSON.stringify(value).replaceAll('<','\\u003c');
const sessions = new Set(['portrait','landscape']);
const states = JSON.stringify(fixtures);
const html = (run) => `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>导航验收准备</title>
<style>body{font:18px system-ui;margin:24px}a{display:inline-block;padding:18px;background:#f3efe2}
.landscape{display:none}@media(orientation:landscape){.portrait{display:none}.landscape{display:block}}</style>
<h1>导航验收准备</h1><p class="portrait">竖屏启动准备</p><p class="landscape">横屏启动准备</p>
<a href="/#personal" id="open">打开导航验收</a>
<script>
document.getElementById('open').addEventListener('click',async event=>{
  event.preventDefault();
  const target=event.currentTarget.href;
  const registrations=await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map(registration=>registration.unregister()));
  await Promise.all((await caches.keys()).map(cache=>caches.delete(cache)));
  localStorage.setItem(${js(key)},${js(states)});
  localStorage.removeItem('playlines.player.roll');
  localStorage.removeItem('playlines.player.defense');
  localStorage.removeItem('playlines.player.hc-v1-wnba-hedge-low-help');
  localStorage.removeItem('playlines.player.qa-pnr');
  sessionStorage.setItem('nav-ios-run',${js(run)});
  location.assign(target);
});
</script></html>`;

createServer((request,response) => {
  const url = new URL(request.url,'http://127.0.0.1:45629');
  const session = url.searchParams.get('session');
  if (url.pathname === '/nav-ios-launch' && sessions.has(session)) {
    response.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}).end(html(session));
    return;
  }
  if (url.pathname === '/nav-ios-state' && sessions.has(session)) {
    response.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(latest.get(session) ?? {}));
    return;
  }
  if (url.pathname === '/nav-ios-monitor.js') {
    response.writeHead(200,{'content-type':'text/javascript; charset=utf-8','cache-control':'no-store'}).end(monitor);
    return;
  }
  if (url.pathname === '/nav-ios-events' && request.method === 'POST') {
    let payload = '';
    request.on('data', chunk => { if (payload.length < 40000) payload += chunk; });
    request.on('end', () => {
      try {
        const state = JSON.parse(payload);
        if (sessions.has(state.session)) {
          latest.set(state.session, state);
          appendFileSync(resolve(evidence,'state.jsonl'),JSON.stringify(state)+'\n');
        }
        response.writeHead(204).end();
      } catch {
        response.writeHead(400).end();
      }
    });
    return;
  }
  get(new URL(request.url,upstream), result => {
    if (result.statusCode !== 200 || !['/','/index.html'].includes(url.pathname)) {
      response.writeHead(result.statusCode,result.headers);
      result.pipe(response);
      return;
    }
    let content = '';
    result.setEncoding('utf8');
    result.on('data',chunk => { content += chunk; });
    result.on('end',() => {
      const headers = {...result.headers};
      delete headers['content-length'];
      response.writeHead(200,headers).end(content.replace('</head>','<script defer src="/nav-ios-monitor.js"></script></head>'));
    });
  }).on('error', () => response.writeHead(502).end());
}).listen(45629,'127.0.0.1',() => console.log('Navigation iOS test proxy on 45629'));
