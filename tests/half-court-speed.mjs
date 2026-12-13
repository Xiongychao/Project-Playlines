import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchBrowser } from './playwright.mjs';

const base = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4571/');
const output = resolve(process.argv[2] || 'test-results/half-court/speed');
await mkdir(output, { recursive:true });
const browser = await launchBrowser();
const view = process.env.PLAYLINES_HC_SPEED_VIEW || 'desktop';
const views = {
  desktop:{ width:1440,height:900 }, portrait:{ width:390,height:844 }, landscape:{ width:844,height:390 },
};
const viewport = views[view];
assert.ok(viewport);
const mobile = view !== 'desktop';
const allRates = [0.2, 0.5, 1, 1.2, 1.5, 2];
const rates = mobile ? [0.2,1,2] : allRates;
const rows = [];
const mode = process.env.PLAYLINES_HC_SPEED_SOURCE || 'equal-weight';

async function measure(rate) {
  const expected = 8/rate;
  const tolerance = Math.max(.25,expected*.03);
  const context = await browser.newContext({ viewport,hasTouch:mobile,isMobile:mobile });
  try {
    const page = await context.newPage();
    await page.goto(new URL('#player?id=hc-v1-ar-01',base).href,{ waitUntil:'domcontentloaded' });
    await page.locator('[data-ui="board"] svg').waitFor();
    let timing;
    if (mode === 'equal-weight') {
      timing = await page.evaluate(() => {
        const source = PL.getPlay('hc-v1-ar-01');
        const opening = source.frames[0];
        const frames = Array.from({length:5}, (_, index) => ({
          id:`speed-${index}`,title:`速度复验第 ${index+1} 帧`, players:opening.players,
          ball:opening.ball, actions:[], weight:1,
        }));
        const play = {
          id:'hc-speed-equal',title:'等权自动节奏实验',description:'五帧、四个等权过渡。',
          side:'personal',court:'half',direction:'right',timeMode:'auto',animationVersion:'half-court-v1',frames,
        };
        PL.preview(play);
        return PL.makeTimeline(play).times;
      });
      await page.waitForURL(url => url.hash.includes('hc-speed-equal'));
      await page.getByRole('heading',{ name:'等权自动节奏实验',exact:true }).waitFor();
      assert.deepEqual(timing,[0,2,4,6,8]);
    }
    const build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
    const available = await page.locator('[data-command="speed"]').evaluateAll(items=>items.map(item=>Number(item.dataset.value)));
    assert.deepEqual(available,allRates);
    const paused = page.locator('[data-command="play"]');
    const recorded = [];
    for (let trial=0; trial<3; trial+=1) {
      const measurement = await page.evaluate(rate => new Promise((resolve, reject) => {
        if (document.hidden) return reject(Error('Playback page is in background'));
        const range = document.querySelector('[data-ui="range"]');
        const button = document.querySelector('[data-command="play"]');
        range.value = 0;
        range.dispatchEvent(new Event('input',{ bubbles:true }));
        document.querySelector(`[data-command="speed"][data-value="${rate}"]`).click();
        const start = performance.now();
        const watchdog = setTimeout(() => {
          observer.disconnect();
          reject(Error('Playback did not reach the endpoint'));
        }, 10000 + 8000/rate);
        const observer = new MutationObserver(() => {
          if (button.dataset.label !== '重播') return;
          observer.disconnect();
          clearTimeout(watchdog);
          resolve({ elapsed:(performance.now()-start)/1000, endedAt:Number(range.value),
            visible:document.visibilityState==='visible' });
        });
        observer.observe(button,{ attributes:true,attributeFilter:['data-label'] });
        button.click();
      }),rate);
      assert.equal(await paused.isDisabled(),false);
      assert.ok(measurement.visible);
      assert.equal(measurement.endedAt,8,JSON.stringify(measurement));
      recorded.push(measurement);
    }
    const median = recorded.map(item=>item.elapsed).sort((a,b)=>a-b)[1];
    return { build, rate, expected, tolerance, recorded, median, timing, status:Math.abs(median-expected)<=tolerance?'PASS':'FAIL' };
  } finally {
    await context.close();
  }
}

try {
  await Promise.all(rates.map(async rate => {
    try {
      rows.push(await measure(rate));
    } catch (error) {
      rows.push({ rate,status:'FAIL',error:error.message });
    }
  }));
} finally {
  await browser.close();
  rows.sort((a,b)=>a.rate-b.rate);
  await writeFile(join(output,'speed.json'),JSON.stringify({ mode,view,viewport,browser:browser.version(),entry:base.href,rows },null,2)+'\n');
}
console.log(JSON.stringify(rows.map(({rate,expected,median,status,error})=>({ rate,expected,median,status,error }))));
assert.ok(rows.length===rates.length && rows.every(row=>row.status==='PASS'));
