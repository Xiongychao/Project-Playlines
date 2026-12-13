import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchBrowser, eventually } from '../playwright.mjs';

const base = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4509/');
const output = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/half-court/o09-pilot');
const layout = process.env.PLAYLINES_VIEWPORT || 'desktop';
const viewport = { desktop:{width:1440,height:900},portrait:{width:390,height:844},landscape:{width:844,height:390} }[layout];
assert.ok(viewport);
const mobile = layout !== 'desktop';
await mkdir(output,{recursive:true});
const evidence = [];
const report = { status:'FAIL', caseId:'O-09', environment:{layout,viewport,mobile,origin:base.href}, evidence };
const browser = await launchBrowser();
const context = await browser.newContext({viewport,hasTouch:mobile,isMobile:mobile,acceptDownloads:true});
const page = await context.newPage();
page.setDefaultTimeout(8_000);
const tap = locator => mobile ? locator.tap() : locator.click();
const save = async name => {
  const file = `${layout}-${name}.png`;
  await page.screenshot({path:join(output,file),fullPage:false});
  evidence.push(file);
};
const person = (name,id) => name.locator(`[data-player="${id}"]`);
const board = page.locator('[data-ui="board"]');
const command = (page, name) => page.locator(`[data-command="${name}"]`);

try {
  await page.goto(new URL('#teaching',base).href,{waitUntil:'domcontentloaded'});
  report.build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
  await tap(page.getByRole('link',{name:/播放挡拆顺下/}));
  await page.waitForURL('**/#player?id=hc-v1-ar-01');
  await board.waitFor();
  const play = await page.evaluate(()=>PL.getPlay('hc-v1-ar-01'));
  assert.equal(play.frames.length,7);
  assert.equal(play.phases.length,6);
  assert.deepEqual(play.frames.map(frame=>frame.ball),['o1','o1','o1','o1','o1','o4',null]);
  report.times = play.frames.map(frame=>frame.t);
  report.owners = play.frames.map(frame=>frame.ball);
  report.screen = play.screens[0];
  assert.deepEqual([report.screen.by,report.screen.beneficiary,report.screen.against],['o4','o1','d1']);
  assert.equal(await board.locator('[data-player]').count(),10);
  await save('opening');

  report.screenWindows = [];
  for (const [time, count] of [[1.199,0],[1.200,1],[1.550,1],[1.551,0]]) {
    await page.goto(new URL('#player?id=hc-v1-ar-01&at='+time,base).href,{waitUntil:'domcontentloaded'});
    await eventually(async ()=>assert.equal(Number(await page.locator('[data-ui="range"]').inputValue()),time));
    assert.equal(await board.locator('[data-review-screen]').count(),count);
    report.screenWindows.push({time,expectedScreenCount:count,screenCount:await board.locator('[data-review-screen]').count()});
    await save('screen-'+time.toFixed(3));
  }
  const geometry = await page.evaluate(()=>{
    const play=PL.getPlay('hc-v1-ar-01'), timeline=PL.makeTimeline(play);
    return [3.644,5.068,5.99,8].map(time=>{
      const {frame}=timeline.at(time);
      return {time,owner:frame.ball,actions:frame.actions.map(({kind,player})=>[kind,player])};
    });
  });
  assert.deepEqual(geometry.map(r=>r.owner),['o1','o1','o4',null]);
  assert.ok(geometry[0].actions.some(([kind,player])=>kind==='over'&&player==='d1'));
  assert.ok(geometry[1].actions.some(([kind,player])=>kind==='roll'&&player==='o4'));
  assert.ok(geometry[3].actions.some(([kind,player])=>kind==='shot'&&player==='o4'));
  report.possession = geometry;

  await tap(command(page,'copy'));
  await page.waitForURL('**/#editor?id=play-*');
  const id = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
  const draft = await page.evaluate(id=>PL.getDraft(id),id);
  assert.deepEqual(draft.frames,play.frames);
  assert.deepEqual(draft.screens,play.screens);
  assert.equal(draft.templateVersion,play.templateVersion);
  const annotation = '本队核对：红 4 到位前，红 1 保持球权。';
  await page.locator('[data-field="note"]').fill(annotation);
  await page.locator('[data-field="note"]').blur();
  await save('editor');
  await tap(page.locator('[data-ed="save"]'));
  await page.locator('[data-edform="save"] [name="title"]').fill('O-09 挡拆顺下验收副本');
  await tap(page.getByRole('button',{name:'保存战术',exact:true}));
  await page.waitForURL('**/#personal');
  await tap(page.locator(`.card-open[href="#player?id=${id}"]`));
  await page.waitForURL(`**/#player?id=${id}`);
  await board.waitFor();
  assert.equal(await person(board,'o4').count(),1);
  const formal = await page.evaluate(id=>PL.getPlay(id),id);
  assert.equal(formal.title,'O-09 挡拆顺下验收副本');
  assert.equal(formal.frames.length,7);
  assert.equal(formal.frames[0].note,annotation);
  assert.deepEqual(formal.screens,draft.screens);
  await page.reload({waitUntil:'domcontentloaded'});
  await board.waitFor();
  const reopened = await page.evaluate(id=>PL.getPlay(id),id);
  assert.deepEqual(reopened,formal);
  await save('reopened');
  report.saveReopen = {title:reopened.title,frames:reopened.frames.length,screens:reopened.screens.length,sourceKey:reopened.caseRef.sourceKey};

  const event = page.waitForEvent('download');
  await tap(command(page,'export-html'));
  const download = await event;
  const file = `${layout}-o09-offline.html`;
  await download.saveAs(join(output,file));
  evidence.push(file);
  const isolated = await browser.newContext({viewport,hasTouch:mobile,isMobile:mobile,offline:true});
  try {
    const offline = await isolated.newPage();
    await offline.goto(pathToFileURL(join(output,file)).href,{waitUntil:'domcontentloaded'});
    const title = await offline.locator('#title').innerText();
    assert.equal(title,formal.title);
    assert.ok(Math.abs(Number(await offline.locator('#time').getAttribute('max'))-8) <= .001);
    assert.equal(await offline.locator('#frame-note').innerText(),annotation);
    await tap(offline.getByRole('button',{name:/红 4 近筐出手|近筐终结/}));
    assert.equal(await offline.locator('#possession').innerText(),'无持球');
    report.offline = { title, duration:8, owner:'无持球' };
  } finally { await isolated.close(); }
  report.status = 'PASS';
} catch (error) {
  report.error = error.message;
  await save('failure').catch(()=>{});
  throw error;
} finally {
  await writeFile(join(output,`${layout}-o09.json`),JSON.stringify(report,null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({status:report.status,build:report.build,layout,evidence}));
