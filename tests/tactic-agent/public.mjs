import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchBrowser } from '../playwright.mjs';

const output = resolve(process.argv[2] || 'test-results/tactic-agent/current');
const candidate = JSON.parse(await readFile(join(output, 'candidate.json'), 'utf8'));
assert.ok(candidate.production && candidate.release && candidate.commit && candidate.build);
const browser = await launchBrowser();
const records = [];
const evidence = [];
async function navigate(page, url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await page.goto(url,{ waitUntil:'domcontentloaded',timeout:15_000 });
      assert.equal(response.status(),200);
      return response;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
}
const expected = {
  public_home:'公开生产首页、AI 生成及 Agent 无需登录即可打开',
  public_dev:'公开 dev 可在无痕浏览器打开',
  accessible_source:'无登录可读取最终源码提交中的 Agent 文件',
  deployed_build:'生产页面、Service Worker 和 Agent 脚本对应最终构建',
  same_candidate:'远程 dev 的源码、妙搭发布提交和生产构建均对应本候选',
};
const pass = (key, actual, proof) => {
  for (const environmentId of ['P','G']) records.push({ caseId:'TA-T43', environmentId, variantId:'default', checkpointId:key,
    expected:expected[key], actual, status:'PASS', evidence:proof });
};
try {
  const context = await browser.newContext({ viewport:{ width:1440,height:900 } });
  assert.deepEqual(await context.cookies(), []);
  assert.deepEqual((await context.storageState()).origins, []);
  const prod = await context.newPage();
  const response = await navigate(prod,candidate.production);
  const build = await prod.locator('meta[name="playlines-build"]').getAttribute('content');
  assert.equal(build, candidate.build);
  const catalog = await prod.evaluate(() => PL.competition);
  assert.equal(catalog.mode,'release');
  assert.equal(catalog.counts.plays,15);
  assert.equal(catalog.counts.frames,170);
  assert.equal(catalog.counts.phases,115);
  assert.equal(catalog.counts.screens,14);
  const historical=await prod.evaluate(()=>PL.historicalCompetition);
  assert.equal(historical.counts.plays,23);
  assert.equal(historical.counts.frames,259);
  await prod.screenshot({ path:join(output,'public-home.png'), fullPage:true });
  await prod.getByRole('link',{ name:/^(单次 )?AI 生成$/ }).click();
  await prod.getByRole('link',{ name:'战术 Agent',exact:true }).click();
  await prod.getByRole('heading',{ name:'教练战术 Agent',exact:true }).waitFor();
  await prod.screenshot({ path:join(output,'public-agent.png'), fullPage:true });
  pass('public_home',{ url:candidate.production,status:response.status(),anonymous:true,catalog:catalog.counts },['public-home.png','public-agent.png']);

  const source = await context.newPage();
  const github = await navigate(source,candidate.devUrl);
  await source.getByRole('link',{name:'Project-Playlines',exact:true}).first().waitFor();
  const pageState = await github.text();
  const sha = pageState.match(/"refInfo":\{[^{}]*"currentOid":"([\da-f]{40})"/)?.[1] ??
    (await source.locator(`a[href$="/commit/${candidate.commit}"]`).count() ? candidate.commit : null);
  assert.equal(sha,candidate.commit);
  await source.screenshot({ path:join(output,'public-dev.png'), fullPage:false });
  pass('public_dev',{ url:candidate.devUrl,status:github.status(), commit:sha,anonymous:true },['public-dev.png','public-verification.json']);

  const assets = await Promise.all([context.newPage(),context.newPage(),context.newPage()]);
  const [raw, worker, script] = await Promise.all([
    navigate(assets[0],`https://raw.githubusercontent.com/Xiongychao/Project-Playlines/${sha}/web/agent.js`),
    navigate(assets[1],new URL('sw.js',candidate.production).href),
    navigate(assets[2],new URL('agent.js',candidate.production).href),
  ]);
  for (const item of [raw,worker,script]) assert.equal(item.status(),200);
  assert.match(await worker.text(),new RegExp(`const cacheName = cachePrefix \\+ '${candidate.build}'`));
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const rawHash = hash(await raw.body());
  assert.equal(hash(await script.body()),rawHash);
  pass('accessible_source',{ status:raw.status(), commit:sha, path:'web/agent.js',sha256:rawHash },['public-verification.json']);
  pass('deployed_build',{ build, worker:worker.status(), clientSourceSha256:rawHash },['public-verification.json','public-agent.png']);
  assert.equal(candidate.releaseStatus,'finished');
  assert.equal(candidate.adapterCommit,candidate.releaseCommit);
  pass('same_candidate',{ source:sha, build, release:candidate.release, releaseCommit:candidate.releaseCommit },['public-verification.json','release.json']);
  evidence.push({ browser:browser.version(),viewport:{width:1440,height:900},anonymous:true,source:sha,build,release:candidate.release,
    publicOrigin:candidate.production,sourceHash:rawHash,releaseCatalog:{mode:catalog.mode,lessons:catalog.counts.plays,frames:catalog.counts.frames} });
} finally {
  await browser.close();
  await mkdir(join(output,'checks'),{recursive:true});
  await writeFile(join(output,'public-verification.json'),`${JSON.stringify(evidence,null,2)}\n`);
  await writeFile(join(output,'checks','public.json'),`${JSON.stringify({ commit:candidate.commit,build:candidate.build,records },null,2)}\n`);
}
console.log(JSON.stringify(evidence));
