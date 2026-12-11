import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eventually } from './playwright.mjs';

export const project = fileURLToPath(new URL('../', import.meta.url));
const host = '127.0.0.1';

export async function legacyCheckout() {
  const directory = await mkdtemp(join(tmpdir(), 'playlines-court-legacy-'));
  const archive = execFileSync('git', ['archive', 'bffe119'], { cwd: project, maxBuffer: 20_000_000 });
  execFileSync('tar', ['-xf', '-', '-C', directory], { input: archive });
  return { directory, close: () => rm(directory, { recursive: true, force: true }) };
}

export async function httpHost(handler) {
  const server = createServer(handler).listen(0, host);
  await once(server, 'listening');
  return {
    url: `http://${host}:${server.address().port}`,
    close: () => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    }),
  };
}

export async function localApp({ cwd = project, mode = 'release', model } = {}) {
  const reserved = await httpHost();
  const url = reserved.url;
  await reserved.close();
  const runner = spawn(process.execPath, ['server.mjs'], {
    cwd, stdio: ['ignore','ignore','pipe'],
    env: {
      ...process.env, PORT: new URL(url).port, HOST: host, PLAYLINES_COMPETITION_MODE: mode,
      ...(model ? { PLAYLINES_AI_BASE_URL: model, PLAYLINES_AI_API_KEY: 'court-test-key' } : {}),
    },
  });
  let stderr = '';
  runner.stderr.on('data', (chunk) => { stderr += chunk; });
  const close = async () => {
    if (runner.exitCode !== null || runner.signalCode !== null) return;
    const exit = once(runner, 'exit');
    runner.kill();
    await exit;
  };
  try {
    await eventually(async () => {
      if ((await fetch(url)).status !== 200) throw new Error('App not ready');
    }, 10_000);
  } catch (error) {
    await close();
    throw new Error(stderr || error.message);
  }
  return { url, close };
}

export async function switchableOrigin(initial) {
  let target = initial;
  const web = await httpHost((req, res) => {
    const outgoing = request(new URL(req.url, target), { method: req.method, headers: req.headers }, (incoming) => {
      res.writeHead(incoming.statusCode, incoming.headers);
      incoming.pipe(res);
    });
    outgoing.on('error', () => res.writeHead(502).end());
    req.pipe(outgoing);
  });
  return { ...web, switchTo: (origin) => { target = origin; } };
}
