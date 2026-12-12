import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchBrowser } from '../playwright.mjs';
import { localApp } from '../court-host.mjs';
import { compareBaseline } from './baseline.mjs';
import { buildAt, runCacheUpgrade } from './cache-upgrade.mjs';
import { runEditorNavigation } from './editor.mjs';
import { runModalSupplement } from './modal-supplement.mjs';
import { runRoutes } from './routes.mjs';
import { runVisualNavigation } from './visual.mjs';

const origin = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4317/').href;
const output = resolve(process.env.PLAYLINES_QA_OUT || `test-results/navigation/${new Date().toISOString().replace(/[:.]/g,'-')}`);
const args = process.argv.slice(2);
const selection = args.filter(arg=>/^NAV-T\d{2}$/.test(arg));
assert.equal(args.length,selection.length,'Pass NAV-Txx IDs or omit them for the full browser suite');
assert.ok(!selection.includes('NAV-T17'),'Run NAV-T17 with tests/navigation/ios/run.sh');
const eligible = (...ids) => !selection.length || ids.some(id=>selection.includes(id));
await mkdir(output,{recursive:true});
const build = await buildAt(origin);
const browser = await launchBrowser();
let baselineServer, archive;
const baselineNeeded = eligible('NAV-T18','NAV-T19');
try {
  let baseline = process.env.PLAYLINES_NAV_BASELINE;
  if (!baseline && baselineNeeded) {
    archive = await mkdtemp(join(tmpdir(),'playlines-nav-baseline-'));
    const tar = execFileSync('git',['archive','b0a2077'],{maxBuffer:24_000_000});
    execFileSync('tar',['-xf','-','-C',archive],{input:tar});
    baselineServer = await localApp({cwd:archive});
    baseline = baselineServer.url;
  }
  const options = {origin, output, browser, baseline};
  const routeIds = ['NAV-T01','NAV-T03','NAV-T04','NAV-T06','NAV-T09','NAV-T10','NAV-T11','NAV-T12'];
  const jobs = [];
  if (eligible(...routeIds)) jobs.push(['routes',()=>runRoutes({...options,selection})]);
  if (eligible('NAV-T02')) jobs.push(['layout',()=>runVisualNavigation(options)]);
  if (eligible('NAV-T07','NAV-T08','NAV-T13','NAV-T14')) jobs.push(['editor',()=>runEditorNavigation(options)]);
  if (eligible('NAV-T05','NAV-T15','NAV-T16')) jobs.push(['player-generator',async()=>{
    const child = spawn(process.execPath,['tests/navigation/player-generator.mjs',...selection],{
      env:{...process.env,PLAYLINES_URL:origin,PLAYLINES_QA_OUT:output},stdio:'inherit',
    });
    const [code] = await once(child,'exit');
    assert.equal(code,0,'Playback and AI assertions');
    return JSON.parse(await readFile(join(output,'player-generator-results.json'),'utf8'));
  }]);
  if (eligible('NAV-T16')) jobs.push(['modals',()=>runModalSupplement(options)]);
  if (eligible('NAV-T18')) jobs.push(['cache-upgrade',()=>runCacheUpgrade(options)]);
  if (eligible('NAV-T19')) jobs.push(['baseline-comparison',async()=>{
    assert.equal((await buildAt(baseline)).id,'474d85a7f6e24d94ba','Use the b0a2077 negative control');
    await compareBaseline(options);
    return [];
  }]);

  const results = [];
  for (const [name,run] of jobs) {
    try {
      const rows = await run();
      const passed = rows.filter(row=>row.status==='PASS').length;
      const status = passed === rows.length ? 'PASS' : 'FAIL';
      results.push({name,status,passed,total:rows.length});
      console.log(`${status} ${name} ${rows.length ? `${passed}/${rows.length}` : ''}`);
    } catch (error) {
      results.push({name,status:'FAIL',error:error.stack});
      console.error(`${name}: ${error.stack}`);
    }
  }
  const unchanged = JSON.stringify(await buildAt(origin)) === JSON.stringify(build);
  const result = {origin,baseline,build,browser:browser.version(),selection,unchanged,results};
  await writeFile(join(output,'browser-run.json'),JSON.stringify(result,null,2)+'\n');
  if (!unchanged || results.some(row=>row.status!=='PASS')) process.exitCode = 1;
} finally {
  await browser.close();
  await baselineServer?.close();
  if (archive) await rm(archive,{recursive:true,force:true});
}
