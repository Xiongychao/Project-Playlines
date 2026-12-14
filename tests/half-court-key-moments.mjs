import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchBrowser } from './playwright.mjs';

const base = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4571/');
const output = resolve(process.argv[2] || 'test-results/half-court/key-moments');
await mkdir(output, { recursive:true });
const viewports = {
  desktop:{width:1440,height:900}, portrait:{width:390,height:844}, landscape:{width:844,height:390},
};
const browser = await launchBrowser();
const rows = [];
try {
  for (const [view,viewport] of Object.entries(viewports)) {
    const context = await browser.newContext({viewport,hasTouch:view!=='desktop',isMobile:view!=='desktop'});
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    const board = page.locator('[data-ui="board"] svg');
    const input = page.locator('[data-ui="range"]');
    const control = name=>page.locator(`[data-command="${name}"]`);
    const record = { view,viewport,browser:browser.version(),status:'FAIL',checks:[] };
    const open = async id => {
      await page.goto(new URL('#player?id='+id,base).href,{ waitUntil:'domcontentloaded' });
      await board.waitFor();
      record.build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
    };
    const seek = t => input.evaluate((range,value)=>{
      range.value=value;
      range.dispatchEvent(new Event('input',{ bubbles:true }));
    }, t);
    const aim = player => board.locator(`[data-player="${player}"]`).getAttribute('data-anchor')
      .then(value=>value.split(',').map(Number));
    const holding = async () => board.locator('[data-court-holder]').getAttribute('data-player');
    const capture = async (name, actual) => {
      const evidence = `${view}-${name}.png`;
      await board.screenshot({path:join(output,evidence)});
      record.checks.push({name,actual,evidence});
    };
    const near = (seen,want) => seen.forEach((point,axis)=>assert.ok(Math.abs(point-want[axis])<=.02,`${seen} vs ${want}`));
    const movement = (player, kind='') => board.locator(`[data-action-player="${player}"]${kind ? `[data-action-kind="${kind}"]` : ''}`);
    try {
      await open('hc-v1-nba-nuggets-hammer');
      await seek(4);
      const blue4 = await aim('d4');
      const red2 = await aim('o2');
      near(blue4,[10.850,4.430]);
      near(red2,[7.778,2.409]);
      assert.equal(await movement('d4').count(),0);
      assert.equal(await board.locator('[data-screen-by="o4"][data-screen-against="d2"]').count(),1);
      await capture('o03-4.000', {blue4,red2,wall:'o4/o2/d2',blue4Arrow:false});
      await seek(4.36);
      const after = await aim('d4');
      near(after,[11.080,3.780]);
      assert.ok(await movement('d4').count() > 0);
      await capture('o03-4.360',{blue4:after,blue4Arrow:true});

      await open('hc-v1-cba-ucla-sideline');
      assert.equal(await control('jump').count(),18);
      near(await aim('o1'),[4.25,15.31]);
      assert.equal(await holding(),'o1');
      await capture('o04-inbound',{red1:await aim('o1'),holder:'o1'});
      await seek(.92);
      assert.ok((await aim('o1'))[1] > 15);
      assert.equal(await holding(),'o2');
      await seek(3.54);
      assert.ok((await aim('o1'))[1] < 15);
      assert.equal(await holding(),'o1');
      await capture('o04-handoff',{red1:await aim('o1'),holder:'o1'});
      await open('hc-v1-wnba-baseline-return-corner');
      assert.equal(await holding(),'o1');
      assert.ok(Math.abs((await aim('o1'))[0]-14.32)<.02);
      await seek(5.82);
      assert.equal(await board.locator('[data-court-ball]').count(),1);
      assert.equal(await movement('d4').count(),0);
      await capture('o07-fourth-pass',{blue4:await aim('d4'),flying:true,blue4Arrow:false});
      await seek(6.02);
      assert.ok(await movement('d4').count() > 0);

      await open('hc-v1-wnba-hedge-low-help');
      const before = await page.evaluate(() => JSON.stringify(PL.getPlay('hc-v1-wnba-hedge-low-help').frames));
      const comparisonControl = control('compare-phase');
      await comparisonControl.click();
      await seek(2.8);
      assert.equal(await comparisonControl.getAttribute('aria-pressed'),'true');
      assert.ok(await movement('d1','under').count() > 0);
      await capture('d03-under',{blue1:await aim('d1'),route:'under'});
      await comparisonControl.click();
      await seek(2.8);
      assert.equal(await comparisonControl.getAttribute('aria-pressed'),'false');
      assert.ok(await movement('d1','over').count() > 0);
      await capture('d03-over',{blue1:await aim('d1'),route:'over'});
      assert.equal(await page.evaluate(() => JSON.stringify(PL.getPlay('hc-v1-wnba-hedge-low-help').frames)),before);

      await page.evaluate(() => PL.preview(PL.getPlay('hc-v1-nba-nuggets-hammer'),{
        time:3.8, speed:.2, actors:['o2','d4','d2','o4'],
      }));
      await page.waitForURL(url=>url.hash.includes('preview=1'));
      assert.equal(await input.inputValue(),'3.8');
      assert.equal(await page.locator('[data-command="speed"][data-value="0.2"]').getAttribute('aria-pressed'),'true');
      assert.equal(await control('play').getAttribute('data-label'),'继续');
      assert.equal(await board.locator('[data-player="d3"]').getAttribute('opacity'),'.38');
      assert.equal(await board.locator('[data-player="d4"]').getAttribute('opacity'),null);
      await capture('diagnostic-preview',{time:3.8,speed:.2,focused:['o2','d4','d2','o4'],paused:true});
      record.status = 'PASS';
    } catch (error) {
      record.error = error.message;
      await capture('failure',{ error:record.error }).catch(()=>{});
    } finally {
      rows.push(record);
      await context.close();
    }
  }
} finally {
  await browser.close();
  await writeFile(join(output,'results.json'),JSON.stringify(rows,null,2)+'\n');
}
console.log(JSON.stringify(rows.map(({ view,build,status,error })=>({ view,build,status,error }))));
assert.ok(rows.length===3 && rows.every(row=>row.status==='PASS'));
