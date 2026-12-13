import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchBrowser } from './playwright.mjs';

const base = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4571/');
const output = resolve(process.argv[2] || 'test-results/half-court/transport');
const headless = process.env.PLAYLINES_HC_VISIBLE !== '1';
await mkdir(output, { recursive:true });
const ignoreDefaultArgs = headless ? undefined
  : ['--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling'];
const browser = await launchBrowser({ headless, ignoreDefaultArgs });
const results = { browser:browser.version(),headless,cases:[] };

try {
  const context = await browser.newContext({ viewport:{width:1440,height:900} });
  const page = await context.newPage();
  await page.goto(new URL('#player?id=hc-v1-ar-01',base).href,{ waitUntil:'domcontentloaded' });
  const control = (name,value) => page.locator(`[data-command="${name}"]${value? `[data-value="${value}"]` : ''}`);
  const range = page.locator('[data-ui="range"]');
  await range.waitFor();
  const inspect = async value => {
    await range.evaluate((input,time)=>{
      input.value=time;
      input.dispatchEvent(new Event('input',{bubbles:true}));
    },value);
  };
  const timeNow = () => range.inputValue().then(Number);
  results.build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
  await inspect(1.9);
  await control('speed',.2).click();
  assert.equal(await timeNow(),1.9);
  await control('next-step').click();
  assert.equal(await timeNow(),2);
  await control('speed',1.5).click();
  assert.equal(await timeNow(),2);
  await control('back-step').click();
  assert.equal(await timeNow(),1.9);
  results.cases.push({ caseId:'AZ-27',feature:'step-at-changed-speeds',expected:[1.9,2,2,1.9],status:'PASS' });

  const board = page.locator('[data-ui="board"]');
  await inspect(5.251);
  assert.equal(await board.locator('[data-court-holder]').getAttribute('data-player'),'o1');
  await inspect(5.253);
  assert.equal(await board.locator('[data-court-holder]').count(),0);
  assert.equal(await board.locator('[data-court-ball]').count(),1);
  await inspect(5.99);
  assert.equal(await board.locator('[data-court-holder]').getAttribute('data-player'),'o4');
  await page.screenshot({path:join(output,'changed-speed-catch.png'),fullPage:true});
  results.cases.push({ caseId:'AZ-27',feature:'event-time-with-speed',expected:{before:'o1',flight:true,catch:'o4'},
    actual:{before:5.251,flight:5.253,catch:5.99},status:'PASS',evidence:'changed-speed-catch.png' });

  await inspect(2);
  await control('speed',.2).click();
  const client = await context.newCDPSession(page);
  await client.send('Emulation.setFocusEmulationEnabled',{enabled:false});
  await page.bringToFront();
  await page.waitForFunction(() => document.hasFocus());
  await control('play').evaluate(button => button.click());
  await page.waitForFunction(() => Number(document.querySelector('[data-ui="range"]').value)>2.01);
  const tab = await context.newPage();
  const nextClient = await context.newCDPSession(tab);
  await nextClient.send('Emulation.setFocusEmulationEnabled',{enabled:false});
  await client.send('Emulation.setFocusEmulationEnabled',{enabled:false});
  await tab.bringToFront();
  let background = false;
  try {
    await page.waitForFunction(() => document.hidden || !document.hasFocus(),{},{timeout:4_000});
    background = true;
  } catch {}
  if (!background) {
    results.cases.push({ caseId:'AZ-27',feature:'background-pause',status:'BLOCKED',
      actual:'Chrome did not report the tab as hidden or unfocused in this browser mode' });
  } else {
    const observed = await page.evaluate(() => ({ visibility:document.visibilityState, focused:document.hasFocus() }));
    await page.waitForFunction(() => document.querySelector('[data-command="play"]').dataset.label==='继续');
    const paused = await timeNow();
    await new Promise(resolve=>setTimeout(resolve,300));
    assert.equal(await timeNow(),paused);
    await page.bringToFront();
    await page.waitForFunction(() => !document.hidden && document.hasFocus());
    assert.equal(await timeNow(),paused);
    assert.equal(await control('play').getAttribute('data-label'),'继续');
    await page.screenshot({path:join(output,'background-return.png'),fullPage:true});
    results.cases.push({ caseId:'AZ-27',feature:'background-pause',status:'PASS',actual:{observed,paused,afterReturn:await timeNow()},
      evidence:'background-return.png' });
  }
} catch (error) {
  results.cases.push({caseId:'AZ-27',status:'FAIL',error:error.message});
} finally {
  await browser.close();
  await writeFile(join(output,'transport.json'),JSON.stringify(results,null,2)+'\n');
}
console.log(JSON.stringify(results));
assert.ok(results.cases.length===3 && results.cases.every(item=>item.status==='PASS'));
