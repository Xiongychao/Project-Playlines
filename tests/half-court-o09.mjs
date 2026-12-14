import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchBrowser } from './playwright.mjs';

const root = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4567/');
const output = resolve(process.argv[2] || 'test-results/half-court/o09');
await mkdir(output, { recursive:true });
const browser = await launchBrowser();
const original = 'hc-v1-ar-01';
const viewports = [
  ['desktop', { width:1440,height:900 }],
  ['portrait', { width:390,height:844 }],
  ['landscape', { width:844,height:390 }],
];
const outputRows = [];
const command = (page, name) => page.locator(`[data-command="${name}"]`);
const range = page => page.locator('[data-ui="range"]');
const board = page => page.locator('[data-ui="board"] svg');
const frameTitle = '红 4 到位 · G2 可编辑副本';
const title = '挡拆顺下 · G2 重新保存';
const see = async (page,time) => {
  await range(page).evaluate((input,value)=>{
    input.value = value;
    input.dispatchEvent(new Event('input',{ bubbles:true }));
  },time);
  assert.ok(Math.abs(Number(await range(page).inputValue())-time) < .0006);
};

try {
  for (const [viewportName, viewport] of viewports) {
    const mobile = viewportName !== 'desktop';
    const context = await browser.newContext({ viewport, hasTouch:mobile, isMobile:mobile });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const row = { viewport:viewportName, dimensions:viewport, browser:browser.version(), status:'FAIL',
      caseId:'HC-02/03 G2', source:original, evidence:[] };
    const shot = async name => {
      const file = `${viewportName}-${name}.png`;
      await page.screenshot({ path:join(output,file),fullPage:true });
      row.evidence.push(file);
    };
    try {
      await page.goto(new URL(`#player?id=${original}`,root).href,{ waitUntil:'domcontentloaded' });
      await board(page).waitFor();
      row.build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
      row.lesson = await page.evaluate(id => PL.getPlay(id), original);
      assert.equal(row.lesson.animationVersion,'half-court-v1');
      assert.equal(row.lesson.frames.length,7);
      assert.equal(row.lesson.phases.length,6);
      assert.deepEqual(row.lesson.frames.map(frame=>frame.ball),['o1','o1','o1','o1','o1','o4',null]);
      assert.equal(await board(page).locator('[data-court-holder]').getAttribute('data-player'),'o1');
      assert.equal(await board(page).locator('[data-action-kind]').count(),0);
      await shot('opening');

      row.screens = [];
      for (const [time, expected] of [[1.199,0],[1.200,1],[1.550,1],[1.551,0]]) {
        await see(page,time);
        const marker = board(page).locator('[data-review-screen]');
        assert.equal(await marker.count(),expected);
        const actual = expected ? await marker.evaluate(rect => ({
          by:rect.dataset.screenBy, defender:rect.dataset.screenAgainst, beneficiary:rect.dataset.screenBeneficiary,
          center:rect.dataset.screenCenter.split(',').map(Number),
          tangent:rect.dataset.screenTangent.split(',').map(Number),
          length:Number(rect.getAttribute('width')), thickness:Number(rect.getAttribute('height')),
        })) : null;
        if (actual) {
          assert.deepEqual([actual.by,actual.defender,actual.beneficiary,actual.length,actual.thickness],['o4','d1','o1',.86,.18]);
          assert.deepEqual(actual.center,row.lesson.screens[0].center);
          assert.deepEqual(actual.tangent,row.lesson.screens[0].tangent);
          await shot(`wall-${time.toFixed(3)}`);
        }
        row.screens.push({ time, expected, actual });
      }
      await see(page,1.200);
      await command(page,'routes').click();
      assert.equal(await board(page).locator('[data-action-kind]').count(),0);
      assert.equal(await board(page).locator('[data-review-screen]').count(),1);
      await command(page,'routes').click();

      const phase = command(page,'phase');
      assert.equal(await phase.count(),6);
      await phase.nth(0).click();
      assert.match(await page.locator('[data-ui="phase-test"]').innerText(),/开场持球/);
      assert.equal(await range(page).isDisabled(),true);
      await phase.nth(3).click();
      assert.equal(await phase.nth(3).getAttribute('aria-pressed'),'true');
      await command(page,'play').click();
      assert.ok(Math.abs(Number(await range(page).getAttribute('min'))-3.644) < .0005);
      await phase.nth(0).click();
      await command(page,'whole-play').click();
      await command(page,'play').click();
      await see(page,5.4);
      assert.equal(await board(page).locator('[data-court-holder]').count(),0);
      assert.equal(await board(page).locator('[data-court-ball]').count(),1);
      await shot('flight');
      await see(page,5.99);
      assert.equal(await board(page).locator('[data-court-holder]').getAttribute('data-player'),'o4');
      await shot('catch');
      await page.getByRole('tab',{name:'图片',exact:true}).click();
      assert.equal(await page.locator('.pl-phase-gallery [data-command="phase-still"]').count(),6);
      await page.locator('.pl-phase-gallery [data-command="phase-still"]').nth(2).click();
      const middle = (1.55+3.644)/2;
      assert.ok(Math.abs(Number(await range(page).inputValue())-middle)<.001);
      const representativeReady = page.waitForEvent('download');
      await command(page,'export-selected-phase').click();
      const representative = await representativeReady;
      await representative.saveAs(join(output,`${viewportName}-phase03.png`));
      row.evidence.push(`${viewportName}-phase03.png`);

      await command(page,'copy').click();
      await page.waitForURL(url=>url.hash.startsWith('#editor'));
      const id = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
      const draft = await page.evaluate(key=>PL.getDraft(key),id);
      assert.deepEqual(draft.frames,row.lesson.frames);
      assert.deepEqual(draft.screens,row.lesson.screens);
      assert.deepEqual(draft.phases,row.lesson.phases);
      await page.locator('[data-ed="frame:1"]').click();
      const titleInput = page.locator('[data-field="title"]');
      await titleInput.fill(frameTitle);
      await titleInput.blur();
      await page.locator('[data-ed="save"]').click();
      await page.locator('input[name="title"]').fill(title);
      await page.getByRole('button',{ name:'保存战术',exact:true }).click();
      await page.waitForURL(url=>url.hash.startsWith('#personal'));
      const formal = await page.evaluate(key=>PL.getPlay(key),id);
      assert.equal(formal.title,title);
      assert.equal(formal.frames[1].title,frameTitle);
      assert.deepEqual(formal.screens,row.lesson.screens);
      assert.deepEqual(formal.frames.map(frame=>frame.ball),row.lesson.frames.map(frame=>frame.ball));
      row.saved = { frameTitle:formal.frames[1].title, time:formal.frames.at(-1).t, frames:formal.frames.length };

      await page.locator(`a.card-open[href="#player?id=${id}"]`).click();
      await board(page).waitFor();
      await see(page,1.2);
      assert.equal(await board(page).locator('[data-review-screen]').count(),1);
      await page.reload({ waitUntil:'domcontentloaded' });
      assert.equal(await page.getByRole('heading',{ name:title,exact:true }).count(),1);
      await see(page,1.2);
      await shot('reopen');

      const ready = page.waitForEvent('download');
      await command(page,'export-html').click();
      const download = await ready;
      const file = join(output,`${viewportName}-saved.html`);
      await download.saveAs(file);
      row.evidence.push(`${viewportName}-saved.html`);

      const offline = await browser.newContext({ viewport, offline:true });
      try {
        const portable = await offline.newPage();
        const errors = [];
        portable.on('pageerror',error=>errors.push(error.message));
        await portable.goto(pathToFileURL(file).href);
        await portable.locator('#court svg').waitFor();
        assert.equal(await portable.locator('#speed').inputValue(),'1');
        await portable.locator('#frames button').nth(1).click();
        assert.match(await portable.locator('#frame-title').innerText(),/G2 可编辑副本/);
        assert.equal(await portable.locator('#court [data-review-screen]').count(),1);
        await portable.locator('#frames button').nth(5).click();
        assert.match(await portable.locator('#possession').innerText(),/进攻 4 号/);
        await portable.locator('#frames button').nth(6).click();
        assert.equal(await portable.locator('#court [data-court-holder]').count(),0);
        assert.deepEqual(errors,[]);
        row.portable = { startAtOne:true, changedTitle:true, screen:true, catch:'o4', finalBall:null };
      } finally {
        await offline.close();
      }
      row.status = 'PASS';
    } catch (error) {
      row.error = error.message;
      await shot('failure').catch(()=>{});
    } finally {
      delete row.lesson;
      outputRows.push(row);
      await context.close();
    }
  }
} finally {
  await browser.close();
  await writeFile(join(output,'results.json'),JSON.stringify(outputRows,null,2)+'\n');
}
console.log(JSON.stringify(outputRows.map(({ viewport,status,error,build })=>({ viewport,status,error,build })),null,2));
assert.ok(outputRows.every(row=>row.status==='PASS'));
