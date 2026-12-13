import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchBrowser } from './playwright.mjs';

const root = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4477/');
const folder = process.env.PLAYLINES_QA_OUT || 'test-results/half-court/editor';
const viewports = { desktop:{width:1440,height:900}, portrait:{width:390,height:844}, landscape:{width:844,height:390} };
const view = process.env.PLAYLINES_HC_VIEW || 'desktop';
const fixture = JSON.parse(await readFile(new URL('../docs/fixtures/half-court-v1.json',import.meta.url),'utf8'));
const baseline = fixture.find(({id})=>id==='O-09');
const intro = 'O-09 训练复存，按确认回合保留动作。';
await mkdir(folder,{recursive:true});
const browser = await launchBrowser();
const context = await browser.newContext({viewport:viewports[view],hasTouch:view!=='desktop',isMobile:view!=='desktop',acceptDownloads:true});
const page = await context.newPage();
const board = page.locator('[data-ui="board"]');
const checks = [];
const failures = [];
page.on('pageerror', error=>failures.push(error.message));
const screenshot = async name => {
  const file = `${view}-${name}.png`;
  await page.screenshot({path:join(folder,file),fullPage:true});
  return file;
};
const range = (page,selector,time) => page.locator(selector).evaluate((node,value)=>{
  node.value=String(value);
  node.dispatchEvent(new Event('input',{bubbles:true}));
},time);
const geometry = play => play.frames.map(({players,ball})=>({players,ball}));
const playId = 'hc-v1-ar-01';
const result = {view,viewport:viewports[view],browser:browser.version(),checks};
try {
  await page.goto(new URL(`#player?id=${playId}&restart=1`,root).href,{waitUntil:'domcontentloaded'});
  await board.locator('[data-player]').first().waitFor();
  result.build=await page.locator('meta[name="playlines-build"]').getAttribute('content');
  const live = await page.evaluate(id=>PL.getPlay(id),playId);
  assert.equal(live.animationVersion,'half-court-v1');
  assert.deepEqual(geometry(live),geometry(baseline.play));
  assert.equal(live.frames.length,7);
  assert.equal(live.phases.length,6);
  assert.equal(live.screens.length,1);
  assert.ok(Math.abs(Number(await page.locator('[data-ui="range"]').getAttribute('max'))-8)<1e-9);
  const expected = [[1.199,0],[1.200,1],[1.550,1],[1.551,0]];
  const observed = [];
  for (const [time,wanted] of expected) {
    await range(page,'[data-ui="range"]',time);
    const actual=await board.locator('[data-review-screen]').count();
    observed.push([time,actual]);
    assert.equal(actual,wanted);
  }
  await range(page,'[data-ui="range"]',1.2);
  checks.push({id:'G2-O09-screen',status:'PASS',expected,observed,evidence:await screenshot('screen-at-1200')});
  const control = page.locator('[data-command="copy"]');
  const input = (locator)=>view==='desktop'?locator.click():locator.tap();
  await input(control);
  await page.waitForURL('**/#editor?**');
  const draftId = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
  const draft = await page.evaluate(id=>PL.getDraft(id),draftId);
  assert.deepEqual(geometry(draft),geometry(live));
  assert.deepEqual(draft.screens,live.screens);
  assert.equal(draft.caseRef.id,live.caseRef.id);
  await input(page.locator('[data-ed="frame:4"]'));
  const note = page.locator('textarea[data-field="note"]');
  await note.fill(intro);
  assert.equal((await page.evaluate(id=>PL.getDraft(id),draftId)).frames[4].note,intro);
  await input(page.locator('[data-ed="undo"]'));
  assert.equal(await note.inputValue(),draft.frames[4].note);
  await input(page.locator('[data-ed="redo"]'));
  assert.equal(await note.inputValue(),intro);
  await input(page.locator('[data-ed="save"]'));
  await input(page.getByRole('button',{name:'保存战术',exact:true}));
  await page.waitForURL('**/#personal').catch(async error=>{
    throw new Error(`${error.message}\n${await page.locator('main').innerText()}`);
  });
  const formal=await page.evaluate(id=>PL.getPlay(id),draftId);
  assert.equal(formal.frames[4].note,intro);
  assert.deepEqual(geometry(formal),geometry(live));
  assert.deepEqual(formal.screens,live.screens);
  assert.ok(formal.frames.every(({t},index)=>Math.abs(t-baseline.play.frames[index].t)<1e-9));
  assert.equal((await page.evaluate(id=>PL.getPlay(id),playId)).frames[4].note,live.frames[4].note);
  await input(page.locator(`.card-open[href="#player?id=${draftId}"]`));
  await board.locator('[data-player]').first().waitFor();
  checks.push({id:'G2-O09-editor',status:'PASS',expected:'七帧与屏无损复制，讲解编辑、撤销、重做、正式保存与重开',
    observed:{draftId,frames:formal.frames.length,screens:formal.screens.length,note:formal.frames[4].note,times:formal.frames.map(({t})=>t)},
    evidence:await screenshot('continued-formal')});
  const pending = page.waitForEvent('download');
  await input(page.locator('[data-command="export-html"]'));
  const downloaded = await pending;
  const filename = join(folder,`${view}-O09-saved.html`);
  await downloaded.saveAs(filename);
  await context.setOffline(true);
  const portable = await context.newPage();
  await portable.goto(pathToFileURL(filename).href,{waitUntil:'domcontentloaded'});
  const saved = await portable.locator('#play-data').textContent().then(JSON.parse);
  assert.deepEqual(geometry(saved.play),geometry(formal));
  assert.equal(saved.play.frames[4].note,intro);
  assert.deepEqual(saved.play.screens,formal.screens);
  for (const [time,wanted] of expected) {
    await range(portable,'#time',time);
    assert.equal(await portable.locator('#court [data-review-screen]').count(),wanted);
  }
  await range(portable,'#time',1.2);
  const file = `${view}-portable-at-1200.png`;
  await portable.screenshot({path:join(folder,file),fullPage:true});
  checks.push({id:'G2-O09-offline',status:'PASS',expected:'断网文件保留编辑、球权、屏显隐',observed:{filename,screenBoundaries:observed},evidence:file});
  assert.deepEqual(failures,[]);
} catch (error) {
  checks.push({id:'G2-O09',status:'FAIL',error:error.message,evidence:await screenshot('failure').catch(()=>null)});
  result.pageErrors=failures;
  throw error;
} finally {
  await writeFile(join(folder,`${view}-result.json`),JSON.stringify(result,null,2)+'\n');
  await browser.close();
}
