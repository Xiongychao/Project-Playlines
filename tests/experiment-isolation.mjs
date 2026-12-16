// Run against npm run dev:experiment or a deployed experimental build.
// Only fictional records are created, in a new disposable browser context.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchBrowser } from './playwright.mjs';
import { sampleRecords } from './navigation/fixtures.mjs';

const root = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4318/');
const output = process.env.PLAYLINES_QA_OUT || 'test-results/experiment/isolation';
await mkdir(output, { recursive:true });
const browser = await launchBrowser();
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && /Content Security Policy/i.test(msg.text())) errors.push(msg.text());
  });
  page.setDefaultNavigationTimeout(60000);
  page.setDefaultTimeout(10000);
  await page.goto(root.href);
  assert.equal(await page.locator('html').getAttribute('data-storage-prefix'), 'experiment:');
  const build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
  const fixtures = sampleRecords();
  const oldSession = {sessionId:'old',stateRevision:1,messages:[],input:'旧版尚未发送',view:{}};
  const legacy = {
    'playlines-v1': JSON.stringify(fixtures),
    'playlines-creator-v1': JSON.stringify({result:{play:fixtures[0].formal,source:'ai'}}),
    'playlines-tactic-agent-v1': JSON.stringify(oldSession),
    'playlines-tactic-agent-session:old': JSON.stringify(oldSession),
    'playlines-game-review-2026-12-v2': '{"records":{}}',
    'playlines-personal-action-templates-v1':'[]',
    'playlines.player.qa-pnr':'{"step":5}'
  };
  await page.evaluate(data => {
    for (const [key,value] of Object.entries(data)) localStorage.setItem(key,value);
    sessionStorage.setItem('playlines-navigation-v1', 'old');
    sessionStorage.setItem('playlines-reference', 'old');
  }, legacy);
  await page.reload();
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:844});
    await page.locator('.experiment-badge').waitFor();
    assert.equal(await page.locator('[data-menu]').count(), 0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({path:output+'/home-'+width+'.png'});
  }
  await page.setViewportSize({width:1280,height:820});
  await page.locator('[data-route="agent"]').click();
  const act = name => page.locator('[data-agent-action="'+name+'"]');
  await act('history').click();
  assert.equal(await page.locator('[data-agent-history]').count(),0);
  await page.keyboard.press('Escape');
  await page.locator('#tactic-instruction').fill('实验版未发送内容');
  await page.reload();
  assert.equal(await page.locator('#tactic-instruction').inputValue(),'实验版未发送内容');
  await act('delete').click();
  await page.locator('[data-delete-session]').click();
  await page.goto(new URL('core-actions.html',root).href);
  await page.locator('#note').click();
  await page.locator('#remark').fill('实验版复核备注');
  await page.locator('#confirm').click();
  await page.reload();
  await page.locator('#note').click();
  assert.equal(await page.locator('#remark').inputValue(),'实验版复核备注');
  await page.goto(root.href);
  await page.evaluate(row=>localStorage.setItem('experiment:playlines-v1',JSON.stringify([row])),fixtures[0]);
  await page.reload();
  await page.locator('[data-menu="qa-pnr"]').click();
  await page.locator('[data-action="delete"]').click();
  await page.locator('[data-delete]').click();
  await page.reload();
  assert.equal(await page.locator('[data-menu]').count(),0);
  const after = await page.evaluate(()=>({
    local:Object.fromEntries(Object.entries(localStorage).filter(([key])=>key.startsWith('playlines'))),
    nav:sessionStorage.getItem('playlines-navigation-v1'),reference:sessionStorage.getItem('playlines-reference'),
    records:localStorage.getItem('experiment:playlines-v1')
  }));
  assert.deepEqual(after,{local:legacy,nav:'old',reference:'old',records:'[]'});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({build,passed:true,legacyKeys:9,widths:[1440,390,320]}));
} finally {
  await browser.close();
}
