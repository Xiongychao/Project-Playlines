import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { normalizePlan } from '../../lib/generation.mjs';
import { plan } from '../model-fixture.mjs';
import { builtFiles } from '../../scripts/build.mjs';
import { switchableOrigin } from '../court-host.mjs';
import { eventually } from '../playwright.mjs';
import { sampleRecords, seed } from './fixtures.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export async function buildAt(origin) {
  const response = await fetch(new URL('sw.js',origin));
  assert.ok(response.ok,origin);
  const sw = await response.text();
  const id = /const cacheName = cachePrefix \+ '([^']+)'/.exec(sw)?.[1];
  assert.ok(id,origin);
  return {id,sha256:digest(sw)};
}

const route = page => new URL(page.url()).hash;
const waitHash = (page,hash) => eventually(()=>assert.equal(route(page),hash),6000);
const saved = (page,key) => page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);

export async function runCacheUpgrade({ browser, origin, baseline, output }) {
  const [old, candidate] = await Promise.all([buildAt(baseline),buildAt(origin)]);
  assert.equal(old.id,'474d85a7f6e24d94ba');
  assert.notEqual(candidate.id,old.id);
  const evidenceDirectory = join(output,'cache-upgrade');
  await mkdir(evidenceDirectory,{recursive:true});
  const assets = await Promise.all(builtFiles.filter(file=>file!=='sw.js').map(async file=>{
    const response = await fetch(new URL(file,origin));
    assert.ok(response.ok,file);
    return [file,digest(Buffer.from(await response.arrayBuffer()))];
  }));
  const rows = [];
  for (const [environmentId, width, height] of [['D',1440,900],['P',390,844]]) {
    const options = {viewport:{width,height},isMobile:environmentId==='P',hasTouch:environmentId==='P'};
    const clean = await browser.newContext(options);
    const context = await browser.newContext(options);
    const proxy = await switchableOrigin(baseline);
    const collect = async (point, page, actual) => {
      const image = `cache-upgrade/NAV-T18.${point}-${environmentId}.png`;
      await page.screenshot({path:join(output,image)});
      rows.push({caseId:'NAV-T18',checkpointId:`NAV-T18.${point}`,environmentId,buildId:candidate.id,
        actual,evidence:[image],status:'PASS',route:page.url()});
    };
    try {
      let page = await clean.newPage();
      const scriptErrors = [];
      page.on('pageerror',error=>scriptErrors.push(error.message));
      const start = await page.goto(origin);
      assert.equal(start.status(),200);
      await page.getByRole('heading',{name:'我的战术'}).waitFor();
      await page.locator('[data-route="teaching"]').first().click();
      await page.getByRole('heading',{name:'教学库',exact:true}).waitFor();
      const deep = await page.goto(new URL('#player?id=roll',origin).href);
      await page.locator('[data-ui="board"] svg').waitFor();
      assert.deepEqual(scriptErrors,[]);
      await collect(1,page,{homeStatus:start.status(),deepStatus:deep?.status()??200,route:route(page),errors:scriptErrors});

      await seed(context,sampleRecords());
      page = await context.newPage();
      const errors = [];
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(`${proxy.url}/#generate`);
      await page.getByLabel('你的战术需求').fill('旧版已保存的导航升级验证需求');
      // The pinned baseline alone has a single-turn generator. An actual result must survive the upgrade.
      await page.route('**/api/generate',route=>route.fulfill({json:{source:'ai',play:normalizePlan(plan())}}));
      await page.getByRole('button',{name:'生成战术应用'}).click();
      await page.frameLocator('iframe').locator('#ready').waitFor();
      const oldTitle = await page.frameLocator('iframe').locator('#title').innerText();
      const oldGeneration = await saved(page,'playlines-creator-v1');
      const oldRecords = await saved(page,'playlines-v1');
      assert.equal(oldRecords.length,3);
      await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
      await page.waitForFunction(id=>caches.keys().then(keys=>keys.some(k=>k.includes(id))),old.id);
      proxy.switchTo(origin);
      await page.evaluate(async()=>{ const registration = await navigator.serviceWorker.ready; await registration.update(); });
      await eventually(async()=>{
        const state = await page.evaluate(async()=>{
          const registration = await navigator.serviceWorker.ready;
          return {keys:await caches.keys(),controller:!!navigator.serviceWorker.controller,active:registration.active?.state};
        });
        assert.equal(state.keys.length,1);
        assert.ok(state.keys[0].endsWith(candidate.id),JSON.stringify(state));
        assert.equal(state.controller,true);
        assert.equal(state.active,'activated');
      },8000);
      const keys = await page.evaluate(()=>caches.keys());
      const cached = await page.evaluate(async ({key,files})=>{
        const cache = await caches.open(key);
        return Promise.all(files.map(async file=>{
          const response = await cache.match('/'+file);
          const bytes = await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
          return [file,[...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('')];
        }));
      },{key:keys[0],files:assets.map(([file])=>file)});
      assert.deepEqual(cached,assets);
      await page.close();
      await context.setOffline(true);
      page = await context.newPage();
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(`${proxy.url}/#personal`);
      await page.locator('[data-nav-home]:visible').waitFor();
      const home = page.locator('[data-nav-home]:visible');
      await page.locator('nav [href="#teaching"]').click();
      await waitHash(page,'#teaching');
      const activeRoll = await page.evaluate(()=>PL.currentLesson?.('roll')?.id ?? 'roll');
      await page.locator(`.card-open[href="#player?id=${activeRoll}"]`).click();
      await waitHash(page,`#player?id=${activeRoll}`);
      await page.locator('[data-nav-back]').click();
      await waitHash(page,'#teaching');
      if (activeRoll !== 'roll') {
        await page.goto(new URL('#player?id=roll',proxy.url).href);
        await page.locator('[data-ui="board"] svg').waitFor();
        assert.equal(await page.evaluate(()=>PL.getPlay('roll').animationVersion),undefined);
      }
      await home.click();
      await page.locator('.card-open[href="#player?id=qa-pnr"]').click();
      assert.equal(await page.locator('[data-ui="comment-note"]').innerText(),'正式开场说明');
      await page.locator('[data-command="edit"]').click();
      assert.equal(await page.locator('[data-field="note"]').inputValue(),'新草稿说明');
      await page.locator('[data-ed="preview"]').click();
      await page.locator('[data-ui="board"] svg').waitFor();
      await page.locator('[data-nav-back]').click();
      await waitHash(page,'#editor?id=qa-pnr');
      await collect(2,page,{oldBuild:old.id,newBuild:candidate.id,cacheKeys:keys,assetHashes:cached,
        offlineRoutes:['#personal','#teaching',...new Set([`#player?id=${activeRoll}`,'#player?id=roll']),'#player?id=qa-pnr','#editor?id=qa-pnr','草稿预览','#editor?id=qa-pnr']});
      await home.click();
      const upgraded = await saved(page,'playlines-v1');
      const migrated = upgraded.find(row=>row.draft?.title===oldTitle);
      assert.ok(migrated, '旧生成作品迁入个人草稿');
      assert.deepEqual(migrated.draft.frames,oldGeneration.result.play.frames);
      assert.deepEqual(migrated.draft.generation,{source:'ai',prompt:oldGeneration.result.prompt});
      assert.deepEqual(upgraded.filter(row=>row.id!==migrated.id),oldRecords);
      await page.goto(new URL('#editor?id='+migrated.id,proxy.url).href);
      await page.locator('.ed-court svg').waitFor();
      assert.equal(await page.evaluate(id=>PL.getDraft(id).title,migrated.id),oldTitle);
      await page.reload();
      await page.locator('.ed-court svg').waitFor();
      assert.deepEqual(await saved(page,'playlines-v1'),upgraded);
      await page.goto(new URL('#generate',proxy.url).href);
      await waitHash(page,'#agent');
      await page.getByRole('heading',{name:'教练战术 Agent',exact:true}).waitFor();
      assert.deepEqual(errors,[]);
      await collect(3,page,{formalIds:oldRecords.filter(row=>row.formal).map(row=>row.id),
        draftIds:oldRecords.filter(row=>row.draft).map(row=>row.id),oldTitle,migratedId:migrated.id,prompt:migrated.draft.generation.prompt,originalRecordsUnchanged:true,errors});
    } catch (error) {
      const screenshot = `cache-upgrade/NAV-T18-${environmentId}-failure.png`;
      await context.pages().at(-1)?.screenshot({path:join(output,screenshot)}).catch(()=>{});
      rows.push({caseId:'NAV-T18',environmentId,status:'FAIL',actual:error.stack,evidence:[screenshot]});
      console.error(error.stack);
    } finally {
      await clean.close();
      await context.close();
      await proxy.close();
    }
  }
  await writeFile(join(output,'cache-upgrade-results.json'),JSON.stringify(rows,null,2)+'\n');
  return rows;
}
