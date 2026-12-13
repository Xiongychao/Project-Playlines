import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { loadHalfCourtCatalog } from '../../lib/half-court-catalog.mjs';
import { launchBrowser } from '../playwright.mjs';

const origin = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4509/');
const output = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/half-court/catalog');
const layout = process.env.PLAYLINES_VIEWPORT || 'desktop';
const viewport = { desktop:{width:1440,height:900},portrait:{width:390,height:844},landscape:{width:844,height:390} }[layout];
assert.ok(viewport);
const mobile = layout !== 'desktop';
const expected = await loadHalfCourtCatalog();
const index = JSON.parse(await readFile(new URL('../../dist/server/agent-catalog.json',import.meta.url),'utf8'));
const evidence = [];
const report = {caseId:'HC-01',status:'FAIL',origin:origin.href,layout,viewport,checks:[],evidence};
await mkdir(output,{recursive:true});
const browser = await launchBrowser();
const context = await browser.newContext({viewport,hasTouch:mobile,isMobile:mobile});
const page = await context.newPage();
page.setDefaultTimeout(9_000);
const tap = locator => mobile ? locator.tap() : locator.click();
const screenshot = async name => {
  const file = `${layout}-${name}.png`;
  await page.screenshot({path:join(output,file),fullPage:false});
  evidence.push(file);
};
const board = page.locator('[data-ui="board"]');
const cards = page.locator('[data-case-id]');
const ids = () => cards.evaluateAll(items=>items.map(item=>item.dataset.caseId));
const library = page.getByRole('link',{name:'教学库',exact:true});
const navBack = page.locator('[data-nav-back]');
const search = page.getByRole('searchbox',{name:'搜索'});
const view = name => page.getByRole('button',{name,exact:true});
const was = (name,expected,actual) => report.checks.push({name,expected,actual,status:'PASS'});

try {
  await page.goto(origin.href,{waitUntil:'domcontentloaded'});
  assert.equal(await page.getByRole('heading',{name:'我的战术',exact:true}).count(),1);
  report.build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
  await tap(library);
  const current = await page.evaluate(()=>({
    detail:PL.teachingCatalog, actions:PL.actionTemplates.length, archive:PL.historicalCompetition.counts,
    lessons:PL.teaching.map(({id,sourceKey,court,side,displayNumber})=>({id,sourceKey,court,side,displayNumber}))
  }));
  assert.deepEqual(current.detail.counts,expected.counts);
  assert.equal(current.detail.manifestVersion,expected.manifestVersion);
  assert.equal(current.archive.plays,23);
  assert.equal(current.archive.frames,259);
  assert.equal(current.actions,21);
  assert.deepEqual(current.lessons.map(({id})=>id),index.plays.map(({id})=>id));
  assert.equal(index.manifestVersion,current.detail.manifestVersion);
  was('formal catalog, history, action templates and Agent index',expected.counts,{...current.detail.counts,actionTemplates:21,oldHistory:current.archive});
  const calibrationLink=await page.getByRole('link',{name:'动作校准示意',exact:true}).getAttribute('href');
  const calibration=await context.newPage();
  try {
    await calibration.goto(new URL(calibrationLink,origin).href,{waitUntil:'domcontentloaded'});
    await calibration.locator('#court svg').waitFor();
    const choices=await calibration.locator('#entry option').evaluateAll(options=>options.map(option=>option.value));
    assert.equal(choices.length,21);
    assert.deepEqual(choices.slice().sort(),index.templates.map(({id})=>id).sort());
    await calibration.locator('#entry').selectOption('CT-11');
    assert.match(await calibration.locator('#heading').innerText(),/外弹/);
    await tap(calibration.locator('#next'));
    assert.ok(Number(await calibration.locator('#seek').inputValue())>0);
    const file=`${layout}-calibration.png`;
    await calibration.screenshot({path:join(output,file),fullPage:false});
    evidence.push(file);
    was('action calibration navigation and playback','21 indexed actions; CT-11 can step',{actions:choices.length,targets:choices,step:.1});
  } finally { await calibration.close(); }

  for (const [side,text] of [['offense','进攻教学'],['defense','防守教学']]) {
    await tap(view(text));
    const visible=await ids();
    const subset=expected.plays.filter(play=>play.side===side).map(({id})=>id);
    assert.deepEqual(visible,subset);
    assert.equal(await page.locator('.library-tabs button').count(),2);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await screenshot(side);
    was(`${side} listing`,subset,visible);
  }

  await tap(view('进攻教学'));
  await search.fill('O-03');
  assert.deepEqual(await ids(),['hc-v1-nba-nuggets-hammer']);
  await tap(cards.locator('.card-open'));
  await board.waitFor();
  assert.match(await page.locator('.pl-head h1').innerText(),/掘金.*锤子战术/);
  const related = page.locator('[data-command="related"]');
  await tap(related);
  await page.waitForURL('**/#player?id=hc-v1-wnba-baseline-return-corner&restart=1');
  assert.match(await page.locator('.pl-head h1').innerText(),/神秘人/);
  await tap(navBack);
  await page.waitForURL('**/#player?id=hc-v1-nba-nuggets-hammer');
  await tap(navBack);
  await page.waitForURL('**/#teaching');
  assert.equal(await search.inputValue(),'O-03');
  await page.reload({waitUntil:'domcontentloaded'});
  assert.deepEqual(await ids(),['hc-v1-nba-nuggets-hammer']);
  await search.fill('电梯门');
  assert.deepEqual(await ids(),[]);
  await tap(page.locator('[data-empty-clear]'));
  assert.equal((await ids()).length,10);
  was('search, related destination, source return, refresh and retired search',
    ['O-03 掘金','O-07 神秘人','返回恢复 O-03','电梯门 0','清除后 10'],
    ['O-03 掘金','O-07 神秘人','返回恢复 O-03','电梯门 0','清除后 10']);

  const preserved = await page.evaluate(()=>({
    old:PL.getPlay('nba-spurs-horns-backdoor'), historicalRoll:PL.getPlay('roll'),
    currentRoll:PL.currentLesson('roll'), limited:PL.getPlay('fiba-spain-italy-blitz-rotate')
  }));
  assert.equal(preserved.old.animationVersion,undefined);
  assert.equal(preserved.historicalRoll.animationVersion,undefined);
  assert.equal(preserved.currentRoll.id,'hc-v1-ar-01');
  assert.equal(preserved.limited,undefined);
  await page.goto(new URL('#player?id=roll',origin).href,{waitUntil:'domcontentloaded'});
  await board.waitFor();
  assert.equal(await page.locator('.pl-head h1').innerText(),'挡拆顺下');
  assert.equal(await page.locator('.pl-page').getAttribute('data-animation-version'),null);
  await screenshot('historical-roll');
  was('previous URL and isolation','历史 roll 原版可播放，未放行 24 无记录','历史 roll 原版可播放，未放行 24 无记录');
  report.status='PASS';
} catch (error) {
  report.error=error.message;
  await screenshot('failure').catch(()=>{});
  throw error;
} finally {
  await writeFile(join(output,`${layout}-catalog.json`),JSON.stringify(report,null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({status:report.status,build:report.build,layout,checks:report.checks.length,evidence}));
