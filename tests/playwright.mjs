import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export async function launchBrowser({ headless = true, ignoreDefaultArgs } = {}) {
  let playwright;
  try {
    playwright = require('playwright');
  } catch {
    const bundledModules = join(homedir(), '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'node', 'node_modules');
    const candidates = [
      process.env.PLAYWRIGHT_MODULE,
      join(bundledModules, 'playwright'),
      '/Applications/ChatGPT.app/Contents/Resources/cua_node/lib/node_modules/playwright',
    ];
    const modulePath = candidates.find((path) => path && existsSync(path));
    if (!modulePath) throw new Error('Playwright is required. Install it or set PLAYWRIGHT_MODULE to its package path.');
    playwright = require(modulePath);
  }
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM
    || (!existsSync(playwright.chromium.executablePath()) && existsSync(chromePath) ? chromePath : undefined);
  return playwright.chromium.launch({ executablePath, headless, ignoreDefaultArgs });
}

export async function eventually(assertion, timeout = 2500) {
  const until = Date.now() + timeout;
  for (;;) {
    try {
      return await assertion();
    } catch (error) {
      if (Date.now() >= until) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}
