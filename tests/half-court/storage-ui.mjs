import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchBrowser } from '../playwright.mjs';

const base = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4511/');
const output = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/half-court/storage');
const layout = process.env.PLAYLINES_VIEWPORT || 'desktop';
const viewport = { desktop:{width:1440,height:900},portrait:{width:390,height:844},landscape:{width:844,height:390} }[layout];
assert.ok(viewport);
const mobile = layout !== 'desktop';
await mkdir(output,{recursive:true});
const browser = await launchBrowser();
const context = await browser.newContext({viewport,hasTouch:mobile,isMobile:mobile});
const [first,second] = await Promise.all([context.newPage(),context.newPage()]);
const report = {caseId:'HC-15',status:'FAIL',layout,viewport,source:base.href,evidence:[]};

try {
  await Promise.all([first,second].map(page=>page.goto(base.href,{waitUntil:'domcontentloaded'})));
  report.build = await first.locator('meta[name="playlines-build"]').getAttribute('content');
  const {id,initial} = await first.evaluate(()=>{
    const id=PL.newId();
    const play={...PL.clone(PL.currentLesson('roll')),id,side:'personal'};
    PL.saveFormal(play,{expectedRevision:null});
    return {id,initial:PL.draftVersion(id)};
  });
  const other = await second.evaluate(id=>{
    const formal=PL.getPlay(id);
    const old=PL.draftVersion(id);
    formal.title='另一标签页的新稿';
    PL.saveDraft(formal,{expectedRevision:old,agentSessionId:'half-court-storage-fixture'});
    return PL.draftVersion(id);
  },id);
  assert.ok(other>initial);
  const conflict = await first.evaluate(({id,initial})=>{
    const stale=PL.getPlay(id);
    try {
      PL.saveDraft(stale,{expectedRevision:initial});
      return null;
    } catch (error) {
      return {code:error.code,draft:PL.getDraft(id).title,formal:PL.getPlay(id).title};
    }
  },{id,initial});
  assert.equal(conflict.code,'PLAYLINES_STORAGE_CONFLICT');
  assert.equal(conflict.draft,'另一标签页的新稿');
  assert.notEqual(conflict.formal,conflict.draft);
  report.revisionConflict = conflict;

  const browserStorage = await first.evaluate(id=>{
    const stored=()=>JSON.parse(localStorage.getItem('playlines-v1')).find(row=>row.id===id);
    const before=stored();
    const validation=PL.clone(before.draft);
    validation.frames[1].ball='o3';
    const errors={};
    try { PL.saveFormal(validation,{expectedRevision:before.date}); }
    catch(error) { errors.validation={code:error.code,issues:error.validation?.issues.map(issue=>issue.code)}; }
    const original=Storage.prototype.setItem;
    const quota=function(key,value) {
      if (key==='playlines-v1') throw new DOMException('Injected quota','QuotaExceededError');
      return original.call(this,key,value);
    };
    Storage.prototype.setItem=quota;
    try {
      try { PL.saveDraft({...before.draft,title:'受阻草稿'},{expectedRevision:before.date}); }
      catch(error) { errors.draftQuota=error.name; }
      try { PL.saveFormal(before.draft,{expectedRevision:before.date}); }
      catch(error) { errors.formalQuota=error.name; }
    } finally { Storage.prototype.setItem=original; }
    const remained=stored();
    const resumable=!PL.hasFormalAgentSession(before.agentSessionId);
    const cleanup=PL.completeAgentSession;
    PL.completeAgentSession=()=>{throw new Error('Injected post-save cleanup error');};
    try { PL.saveFormal(before.draft,{expectedRevision:before.date}); }
    finally { PL.completeAgentSession=cleanup; }
    const after=stored();
    return { errors, remained:JSON.stringify(remained)===JSON.stringify(before), resumable,
      completed:PL.hasFormalAgentSession(before.agentSessionId), savedTitle:after.formal.title, clearedDraft:after.draft===null };
  },id);
  assert.equal(browserStorage.errors.validation.code,'PLAYLINES_VALIDATION');
  assert.ok(browserStorage.errors.validation.issues.length);
  assert.equal(browserStorage.errors.draftQuota,'QuotaExceededError');
  assert.equal(browserStorage.errors.formalQuota,'QuotaExceededError');
  assert.equal(browserStorage.remained,true);
  assert.equal(browserStorage.resumable,true);
  assert.equal(browserStorage.completed,true);
  assert.equal(browserStorage.clearedDraft,true);
  assert.equal(browserStorage.savedTitle,'另一标签页的新稿');
  report.writeFailures = browserStorage;

  const unknown=await first.evaluate(()=>{
    const copied={...PL.clone(PL.currentLesson('roll')),id:'qa-future-storage',side:'personal',animationVersion:'future-version'};
    const records=JSON.parse(localStorage.getItem('playlines-v1'));
    records.push({id:copied.id,date:42,formal:copied,draft:null});
    localStorage.setItem('playlines-v1',JSON.stringify(records));
    return copied;
  });
  for (const route of ['player','editor']) {
    await first.goto(new URL(`#${route}?id=${unknown.id}`,base).href,{waitUntil:'domcontentloaded'});
    await first.getByRole('heading',{name:'战术版本暂不可读取'}).waitFor();
    const file=`${layout}-unknown-${route}.png`;
    await first.screenshot({path:join(output,file)});
    report.evidence.push(file);
  }
  assert.deepEqual(await first.evaluate(id=>PL.getPlay(id),unknown.id),unknown);
  report.status='PASS';
} catch (error) {
  report.error=error.message;
  throw error;
} finally {
  await writeFile(join(output,`${layout}-storage.json`),JSON.stringify(report,null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({status:report.status,layout,build:report.build}));
