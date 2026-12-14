import assert from 'node:assert/strict';
import { makeAgentHttp } from '../lib/tactic-agent-http.mjs';
import { localApp } from './court-host.mjs';
import { checkTactic } from '../lib/tactic-agent-rules.mjs';
import { pathToFileURL } from 'node:url';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchBrowser, eventually } from './playwright.mjs';
import { plan } from './model-fixture.mjs';
import { assertCourt, courtMeasure } from './court-checks.mjs';

const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const screenshots = process.env.PLAYLINES_SCREENSHOTS;

async function checkCourt(svg, minimumWidth) {
  assertCourt(await courtMeasure(svg), 'half');
  const layout = await svg.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const stage = element.parentElement.getBoundingClientRect();
    const padding = parseFloat(getComputedStyle(element.parentElement).paddingBlockStart) || 0;
    const { x, y, width, height } = element.viewBox.baseVal;
    const transform = element.getScreenCTM();
    const corners = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]]
      .map(([left, top]) => new DOMPoint(left, top).matrixTransform(transform));
    const scaleX = Math.hypot(transform.a, transform.b);
    const scaleY = Math.hypot(transform.c, transform.d);
    const root = element.ownerDocument.documentElement;
    const input = element.ownerDocument.querySelector('.transport input, .agent-transport input');
    return {
      width: width * scaleX,
      height: height * scaleY,
      scaleDifference: Math.abs(scaleX - scaleY) / Math.max(scaleX, scaleY),
      contained: corners.every(({ x: left, y: top }) =>
        left >= box.left - 1 && left <= box.right + 1 && top >= box.top - 1 && top <= box.bottom + 1),
      heightDifference: Math.abs(stage.height - 2*padding - height * scaleY),
      horizontalOverflow: root.scrollWidth - root.clientWidth,
      touchTargets: [input, ...element.ownerDocument.querySelectorAll('.transport button, .agent-transport button')].map((control) => {
        const rect = control.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }),
    };
  });
  assert.ok(layout.width >= minimumWidth, `drawn court is ${layout.width.toFixed(1)} px wide`);
  assert.ok(layout.scaleDifference <= .01, 'court scales equally along both axes');
  assert.ok(layout.contained, 'all four projected viewBox corners fit within the visible SVG');
  assert.ok(layout.heightDifference <= 2, 'court stage height follows the drawn court');
  assert.ok(layout.horizontalOverflow <= 1, 'no horizontal overflow in the replay');
  return layout;
}

function checkTouchTargets(layout) {
  for (const { width, height } of layout.touchTargets) {
    assert.ok(width >= 44 && height >= 44, `touch target is ${width.toFixed(1)} × ${height.toFixed(1)} px`);
  }
}

const prompt = '左侧底线反切，让进攻 2 号在近侧接到 1 号的回传。不做挡拆。';
const seen = [];
const app = await localApp();
const base = app.url;
const temporary = await mkdtemp(join(tmpdir(), 'playlines-generation-'));
let browser;
try {
  await eventually(async () => assert.equal((await fetch(base)).status, 200), 10_000);
  if (screenshots) await mkdir(screenshots, { recursive: true });
  browser = await launchBrowser();
  const context = await browser.newContext({ viewport: desktop, acceptDownloads: true });
  let page = await context.newPage();
  const issues = [];
  page.on('pageerror', (error) => issues.push(error.message));
  assert.equal((await fetch(base+'/api/generate',{method:'POST'})).status,404);
  for (const file of ['generator.js','generator.css']) assert.equal((await fetch(base+'/'+file)).status,404);
  const missing=await makeAgentHttp()(new Request(base+'/api/tactic-agent',{method:'POST',
    headers:{'content-type':'application/json'},body:JSON.stringify({sessionId:'case-missing',requestId:'r-missing',stateRevision:0,input:prompt})
  }),{environment:{},fetcher:assert.fail});
  assert.equal(missing.status,503);
  assert.equal((await missing.json()).stage,'configuration');
  const draft = plan();
  const {play,passed,issues:errors} = checkTactic({ mode:'create', ...draft,
    frames:draft.frames.map((frame,t)=>({...frame,id:'frame-'+t,t})) },{animation:true});
  assert.ok(passed,JSON.stringify(errors));
  await context.route('**/api/tactic-agent',route=>{
    const body = route.request().postDataJSON();
    seen.push(body.input);
    return route.fulfill({json:{ sessionId:body.sessionId,requestId:body.requestId,stateRevision:1,stateToken:'fixture-state',
      messages:[{role:'user',text:body.input}],status:'ready',version:{id:'origin',play} }});
  });
  await page.goto(base);
  await page.getByRole('link', { name:'战术 Agent' }).click();
  await page.locator('[data-agent="input"]').fill(prompt);
  await page.locator('[data-agent="send"]').click();
  const third = page.getByRole('button', {name:'3 · 反切接球'});
  await third.click();
  assert.equal(await third.getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('.agent-board [data-player]').count(),10);
  assert.match(await page.locator('[data-agent="possession"]').innerText(),/2 号持球/);
  const clock = page.locator('[data-agent="time"]');
  assert.equal(await clock.innerText(),'8.0 / 8.0 秒');
  await page.getByRole('button',{name:'后退 0.1 秒'}).click();
  assert.equal(await clock.innerText(),'7.9 / 8.0 秒');
  const board = page.locator('.agent-board svg');
  const desktopPreview = await checkCourt(board, 400);
  if (screenshots) await page.locator('[data-agent="replay"]').screenshot({path:join(screenshots,'ai-preview-1440.png')});
  await page.setViewportSize(phone);
  await board.evaluate(svg=>svg.scrollIntoView({block:'center'}));
  const phonePreview = await checkCourt(board, 330);
  checkTouchTargets(phonePreview);
  await page.getByRole('button',{name:'前进 0.1 秒'}).click();
  assert.equal(await clock.innerText(),'8.0 / 8.0 秒');
  if (screenshots) await page.locator('[data-agent="replay"]').screenshot({path:join(screenshots,'ai-preview-390.png')});
  assert.deepEqual(seen,[prompt]);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 HTML' }).click();
  const archive = await downloaded;
  const portablePath = join(temporary, archive.suggestedFilename());
  await archive.saveAs(portablePath);
  const portableContext = await browser.newContext({ viewport: desktop, offline: true });
  const portable = await portableContext.newPage();
  await portable.goto(pathToFileURL(portablePath).href);
  await portable.getByRole('button', { name: '2 · 沿底线反切' }).click();
  assert.equal(await portable.locator('[data-player]').count(), 10);
  assert.match(await portable.locator('#source').innerText(), /AI 生成/);
  const desktopExport = await checkCourt(portable.locator('#court svg'), 500);
  await portable.getByRole('button', { name: '前进 0.1 秒' }).click();
  assert.match(await portable.locator('#clock').innerText(), /4\.100 \/ 8\.000 s/);
  if (screenshots) await portable.screenshot({ path: join(screenshots, 'ai-export-1440.png'), fullPage: true });
  await portable.setViewportSize(phone);
  const phoneExport = await checkCourt(portable.locator('#court svg'), 330);
  checkTouchTargets(phoneExport);
  await portable.getByRole('button', { name: '后退 0.1 秒' }).click();
  assert.match(await portable.locator('#clock').innerText(), /4\.000 \/ 8\.000 s/);
  if (screenshots) await portable.screenshot({ path: join(screenshots, 'ai-export-390.png'), fullPage: true });
  await portableContext.close();
  await page.getByRole('button', { name: '在画板中编辑' }).click();
  await page.waitForURL('**#editor?*');
  assert.equal(await page.locator('.ed-court [data-player]').count(), 10);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.close();
  await context.setOffline(true);
  page = await context.newPage();
  await page.goto(`${base}/#agent`);
  await page.getByRole('button',{name:'历史会话'}).click();
  await page.locator('[data-agent-history]').filter({hasText:prompt}).click();
  await page.getByRole('button', { name:'3 · 反切接球' }).click();
  await page.getByRole('button', { name:'后退 0.1 秒' }).click();
  assert.equal(await page.locator('[data-agent="time"]').innerText(),'7.9 / 8.0 秒');
  assert.deepEqual(seen,[prompt]);
  assert.deepEqual(issues, []);
  const measured = ({ width, height }) => `${width.toFixed(1)} × ${height.toFixed(1)} px`;
  console.log(`AI preview desktop ${measured(desktopPreview)}, phone ${measured(phonePreview)}. Offline HTML desktop ${measured(desktopExport)}, phone ${measured(phoneExport)}.`);
  console.log('PASS — controlled Agent response, replay, offline HTML, editor import and offline history recovery.');
} finally {
  await browser?.close();
  await app.close();
  await rm(temporary, { recursive: true, force: true });
}
