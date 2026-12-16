// PLAYLINES_URL=http://127.0.0.1:4317/ node tests/navigation/teaching-links.mjs
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { eventually, launchBrowser } from '../playwright.mjs';

const root = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4317/');
const out = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/navigation/teaching-links');
const views = { desktop:[1440,900], portrait:[390,844], landscape:[844,390] };
const pages = [
  { key:'core', file:'core-actions.html', label:'核心动作教学库', items:['O-01','O-02'], deepLink:'O-07' },
  { key:'calibration', file:'action-calibration.html', label:'动作校准示意', items:['CT-02','CT-03'], deepLink:'CT-04' },
];
const filters = { category:'低位夹击', source:'CBA 案例', tag:'协防', q:'低位接球' };
const expected = { side:'defense', ...filters, cards:['#player?id=hc-v1-cba-post-double'] };
const snapshot = page=>page.evaluate(()=>({
  side:document.querySelector('[data-tab][aria-pressed="true"]').dataset.tab,
  ...Object.fromEntries([...document.querySelectorAll('#library-controls [data-field]')].map(node=>[node.dataset.field,node.value])),
  cards:[...document.querySelectorAll('.card-open')].map(node=>node.getAttribute('href')),
}));
const visit = page=>page.evaluate(()=>history.state?.[PL.storageKey('playlinesNavigation')]?.key);
const revision = page=>page.locator('meta[name="playlines-build"]').getAttribute('content');

async function run(browser, view, config, direct) {
  const [width,height] = views[view];
  const mobile = view!=='desktop';
  const ctx = await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  const page = await ctx.newPage();
  page.setDefaultTimeout(8_000);
  const key = [view,config.key,direct?'direct':'from-library'].join('-');
  const result = {key,width,height,passed:false,errors:[],screenshots:[]};
  const capture = async label=>{
    const file = key+'-'+label+'.png';
    await page.screenshot({path:join(out,file)});
    result.screenshots.push(file);
  };
  const press = locator=>mobile ? locator.tap() : locator.click();
  const link = page.getByRole('link',{name:config.label,exact:true});
  const entry = page.locator('#entry');
  const back = page.locator('[data-nav-back]');
  const home = page.locator('[data-nav-home]');
  page.on('pageerror',error=>result.errors.push(error.message));
  page.on('console',message=>{
    if (message.type()==='error' && /Content Security Policy/i.test(message.text())) result.errors.push(message.text());
  });
  const target = new URL(config.file,root);
  const open = async () => {
    if (direct) await page.goto(target.href+'#'+config.deepLink);
    else await press(link);
    await page.waitForURL(url=>url.pathname===target.pathname);
    await entry.waitFor({state:'attached'});
    if (direct) await eventually(async()=>assert.equal(await entry.inputValue(),config.deepLink));
    assert.match(await back.innerText(),/返回教学库/);
    assert.equal(await home.innerText(),'首页');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  };
  try {
    if (!direct) {
      await page.goto(new URL('#teaching',root).href);
      result.build = await revision(page);
      await press(page.getByRole('button',{name:'防守教学',exact:true}));
      for (const [field,value] of Object.entries(filters)) {
        const control = page.locator('[data-field="'+field+'"]');
        if (field==='q') await control.fill(value);
        else await control.selectOption(value);
      }
      result.before = await snapshot(page);
      assert.deepEqual(result.before,expected);
      result.visit = await visit(page);
      assert.ok(result.visit);
    }
    await open();
    result.initial = await entry.inputValue();
    result.entries = [];
    // The calibration page pushes hash history. Back must skip both changes.
    for (const value of config.items) {
      if (await entry.isVisible()) await entry.selectOption(value);
      else await press(page.locator(`button[data-id="${value}"]`));
      await page.waitForURL(url=>url.hash==='#'+value);
      assert.equal(await entry.inputValue(),value);
      result.entries.push(new URL(page.url()).hash);
    }
    await page.reload();
    await entry.waitFor({state:'attached'});
    assert.equal(await page.title(),config.label+' · Playlines'+(process.env.PLAYLINES_EDITION==='experiment'?' 实验版':''));
    assert.equal(await entry.inputValue(),config.items.at(-1));
    await back.scrollIntoViewIfNeeded();
    result.nav = await Promise.all([back.boundingBox(),home.boundingBox()]);
    for (const rect of result.nav) {
      assert.ok(rect && rect.width>=44 && rect.height>=44);
      assert.ok(rect.x>=0 && rect.x+rect.width<=width && rect.y>=0 && rect.y+rect.height<=height);
    }
    await capture('changed');
    await press(back);
    await page.waitForURL(url=>url.hash==='#teaching');
    await page.locator('main.view-teaching').waitFor();
    result.back = new URL(page.url()).hash;
    if (!direct) {
      await eventually(async()=>{
        result.after = await snapshot(page);
        assert.deepEqual(result.after,result.before);
      });
      assert.equal(await visit(page),result.visit);
    } else result.after = await snapshot(page);
    result.build ??= await revision(page);
    assert.ok(result.build);
    assert.equal(await revision(page),result.build);
    await capture('back');
    await open();
    await press(home);
    await page.waitForURL(url=>url.hash==='#personal');
    await page.locator('main.view-personal').getByRole('heading',{name:'我的战术',exact:true}).waitFor();
    result.home = new URL(page.url()).hash;
    assert.equal(await revision(page),result.build);
    await capture('home');
    assert.deepEqual(result.errors,[]);
    result.passed = true;
  } catch (error) {
    result.error = error.stack;
    result.url = page.url();
    await capture('failure').catch(()=>{});
  } finally {
    await ctx.close();
  }
  return result;
}

await mkdir(out,{recursive:true});
const browser = await launchBrowser();
const results = [];
try {
  for (const view of Object.keys(views)) {
    for (const page of pages) {
      for (const direct of [false,true]) {
        const result = await run(browser,view,page,direct);
        results.push(result);
        console.log(result.passed?'PASS':'FAIL',result.key,result.error || result.build);
      }
    }
  }
} finally {
  await browser.close();
  await writeFile(join(out,'summary.json'),JSON.stringify(results,null,2)+'\n');
}
assert.ok(results.every(row=>row.passed));
assert.equal(new Set(results.map(row=>row.build)).size,1);
