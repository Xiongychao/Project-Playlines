// PLAYLINES_URL=http://127.0.0.1:4317/ node tests/tactic-agent/download-ui.mjs
// Control the Agent response and template failures. Exercise the app's own
// export, browser download and offline playback without requesting a model.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { solveEvents } from '../../lib/agent-solver.mjs';
import { checkTactic } from '../../lib/tactic-agent-rules.mjs';
import { eventually, launchBrowser } from '../playwright.mjs';

const root = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4317/');
const out = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/tactic-agent/download-ui');
const views = { desktop:[1440,900], portrait:[390,844], landscape:[844,390] };
const marker = 'private-conversation-fixture';
const literal = '</script><span id="unescaped-note">教练备注</span>&\u2028\u2029$&';

// Generate a real validated 8 s animation and revise it after the drive frame.
// The two versions differ in the receiver and the finishing action.
function makePlay(receiver, source) {
  const ctx = source ? { source, anchor:source.frames[2] } : {};
  const steps = [
    ...(source ? [] : [
      ['hold',{player:'o1'}], ['screen',{by:['o5'],for:'o1',against:'d1'}], ['dribble',{player:'o1'}]
    ]),
    ['roll',{player:'o5'}], ['pass',{from:'o1',to:receiver}],
    ['shot',{player:receiver},receiver==='o3'?'three':'layup']
  ];
  const eventPlan = { court:'half', direction:'right', events:steps.map(([kind,actors,finish],i)=>({
    id:'e'+i, kind, actors, finish, zone:'auto', requires:[], with:[], after:i?['e'+(i-1)]:[]
  })) };
  const solved = solveEvents(eventPlan,ctx);
  assert.ok(solved.ok,JSON.stringify(solved.issues));
  const result = checkTactic(solved.draft,{ ...ctx,animation:true,eventPlan,eventFrames:solved.eventFrames });
  assert.ok(result.passed,JSON.stringify(result.issues));
  const play = JSON.parse(JSON.stringify(result.play));
  play.title = receiver==='o3' ? '外线 / 3 号 <三分>' : '高位 : 5 号 "顺下"';
  play.description = literal;
  return play;
}

const first = makePlay('o5');
const second = makePlay('o3',first);
assert.deepEqual(first.frames.slice(0,3),second.frames.slice(0,3));
const action = (page,key) => page.locator(`[data-agent-action="${key}"]`);
const part = (page,key) => page.locator(`[data-agent="${key}"]`);
const hit = (button,mobile) => mobile ? button.tap() : button.click();
const snap = (page,label) => page.screenshot({path:join(out,label+'.png'),fullPage:true});

async function offline(browser, options, file, play) {
  const ctx = await browser.newContext({ ...options,offline:true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(7_000);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',req=>{ if (/^https?:/.test(req.url())) errors.push(req.url()); });
  try {
    await page.goto(pathToFileURL(join(out,file)).href);
    const data = JSON.parse(await page.locator('#play-data').textContent());
    assert.deepEqual(Object.keys(data).sort(),['play','source']);
    assert.equal(data.source,'ai');
    assert.deepEqual(data.play,play);
    assert.equal(await page.locator('#description').textContent(),literal);
    assert.equal(await page.locator('#unescaped-note').count(),0);
    const players = await page.locator('#court [data-player]').count();
    assert.equal(players,10);
    assert.equal(await page.locator('#speed option').count(),6);
    const time = async () => Number(await page.locator('#time').inputValue());
    assert.equal(await time(),0);
    await hit(page.locator('#next'),options.isMobile);
    const step = await time();
    assert.equal(step,.1);
    await hit(page.locator('#toggle'),options.isMobile);
    await eventually(async()=>assert.ok(await time()>.15));
    await hit(page.locator('#toggle'),options.isMobile);
    const tabs = page.locator('#frames button');
    assert.equal(await tabs.count(),play.frames.length);
    const catchIndex = play.frames.length-2;
    await hit(tabs.nth(catchIndex),options.isMobile);
    const receiver = await page.locator('#court [data-court-holder]').getAttribute('data-player');
    assert.equal(await time(),play.frames[catchIndex].t);
    assert.equal(receiver,play.frames[catchIndex].ball);
    assert.equal(await page.locator('#court [data-player]').count(),10);
    await snap(page,file+'-catch');
    await hit(tabs.last(),options.isMobile);
    assert.equal(await time(),8);
    assert.equal(await page.locator('#court [data-court-holder]').count(),0);
    assert.deepEqual(errors,[]);
    return {file,receiver,players,step,frames:data.play.frames.length,duration:await time()};
  } finally { await ctx.close(); }
}

async function run(browser, name, [width,height]) {
  const mobile = name!=='desktop';
  const options = { viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block' };
  const ctx = await browser.newContext({...options,acceptDownloads:true});
  const page = await ctx.newPage();
  page.setDefaultTimeout(7_000);
  const requests=[], errors=[], files=[], downloads=[];
  const checks = {};
  const templateFaults = [
    {status:503,body:'Template temporarily unavailable'},
    {status:200,contentType:'text/html',body:'<html>Application fallback</html>'}
  ];
  let gate;
  page.on('download',file=>downloads.push(file.suggestedFilename()));
  page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/api/**',async route=>{
    const req = route.request();
    if (new URL(req.url()).pathname!==new URL('api/tactic-agent',root).pathname || req.method()!=='POST') {
      errors.push(req.url());
      return route.abort();
    }
    const body = req.postDataJSON();
    requests.push(body);
    const trace = { tools:[{name:'check_tactic',status:'passed',candidateId:marker}] };
    const previous = body.selection && {id:'initial',play:first,trace};
    const version = { id:previous?'revision':'initial',play:previous?second:first,trace,
      ...(previous && {sourceVersionId:previous.id,anchorFrameId:first.frames[2].id}) };
    const versions = previous ? [version,previous] : [version];
    return route.fulfill({json:{ status:'ready',requestId:body.requestId,sessionId:body.sessionId,
      stateRevision:body.stateRevision+1,stateToken:marker,version,previous,versions,trace }});
  });
  await ctx.route('**/standalone.html*',async route=>{
    if (templateFaults.length) return route.fulfill(templateFaults.shift());
    if (gate) await gate.promise;
    return route.continue();
  });

  const button = action(page,'download');
  const selected = async id => {
    await page.locator(`[data-agent="replay"][data-version-id="${id}"]`).waitFor();
    assert.equal((await button.innerText()).trim(),'下载 HTML');
    assert.ok(await button.isEnabled());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  };
  const submit = async text => {
    await part(page,'input').fill(text);
    await hit(part(page,'send'),mobile);
  };
  async function revise() {
    await hit(action(page,'frame').nth(2),mobile);
    await hit(action(page,'revise'),mobile);
    await submit('保留当前帧，5 号顺下，改传 3 号三分。');
    await selected('revision');
    assert.deepEqual(requests.at(-1).selection,{versionId:'initial',frameId:first.frames[2].id});
  }
  async function makeDraft(version) {
    await hit(action(page,'edit'),mobile);
    await page.waitForURL(url=>url.hash.startsWith('#editor?'));
    const id = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
    assert.ok(await page.evaluate(id=>PL.hasDraft(id),id));
    await hit(page.getByRole('button',{name:'返回战术 Agent',exact:true}),mobile);
    await selected(version);
    return id;
  }
  async function removeSession(trigger,id,label) {
    const stored = () => page.evaluate(id=>JSON.parse(localStorage.getItem('playlines-tactic-agent-session:'+id)),id);
    const before = await stored();
    assert.equal(before.versions.length,2);
    assert.equal(before.messages.length,2);
    const dialog = page.locator('dialog[open]').filter({has:page.locator('[data-delete-session]')});
    await hit(trigger,mobile);
    assert.match(await dialog.innerText(),/对话和全部生成版本/);
    assert.match(await dialog.innerText(),/草稿.*保留/);
    await hit(dialog.getByRole('button',{name:'取消'}),mobile);
    await trigger.waitFor();
    assert.deepEqual(await stored(),before);
    await hit(trigger,mobile);
    await dialog.waitFor();
    await snap(page,name+'-delete-'+label);
    await hit(dialog.locator('[data-delete-session]'),mobile);
    await dialog.waitFor({state:'hidden'});
    assert.deepEqual(await stored(),{closed:true});
    return {messages:before.messages.length,versions:before.versions.length,cancelPreserved:true,deleted:true};
  }
  async function download(label,expected) {
    const before = await part(page,'range').inputValue();
    const [item] = await Promise.all([page.waitForEvent('download'),hit(button,mobile)]);
    assert.doesNotMatch(item.suggestedFilename(),/[\\/:*?"<>|]/u);
    assert.match(item.suggestedFilename(),/\.html$/u);
    assert.match(item.suggestedFilename(),expected===first?/顺下/:/三分/);
    const file = `${name}-${label}.html`;
    await item.saveAs(join(out,file));
    const html = await readFile(join(out,file),'utf8');
    assert.ok(!html.includes(marker) && !html.includes(requests[0].sessionId) && !html.includes(literal));
    assert.equal(await part(page,'range').inputValue(),before);
    assert.equal(new URL(page.url()).hash,'#agent');
    files.push(await offline(browser,options,file,expected));
  }

  try {
    // A browser with an old single-generation result must also start in Agent.
    await ctx.addInitScript(play=>{
      const prompt = '旧版单次生成缓存，不应出现在历史会话中';
      localStorage.setItem('playlines-creator-v1',JSON.stringify({prompt,result:{prompt,play,source:'ai'}}));
    },first);
    await page.goto(root.href);
    const build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
    assert.ok(build);
    const entry = page.getByRole('link',{name:'战术 Agent',exact:true});
    checks.agentLinks = await entry.count();
    checks.oldLinks = await page.locator('a[href="#generate"],[data-route="generate"]').count();
    assert.equal(checks.agentLinks,1);
    assert.equal(checks.oldLinks,0);
    assert.doesNotMatch(await page.locator('body').innerText(),/单次\s*AI\s*生成/);
    await snap(page,name+'-home');
    await hit(entry,mobile);
    await part(page,'input').waitFor();
    assert.equal(new URL(page.url()).hash,'#agent');
    assert.equal(await button.isVisible(),false);
    const bookmark = await ctx.newPage();
    bookmark.setDefaultTimeout(7_000);
    bookmark.on('pageerror',e=>errors.push(e.message));
    await bookmark.goto(new URL('#generate',root).href);
    await bookmark.waitForURL(url=>url.hash==='#agent');
    checks.bookmarkTarget = new URL(bookmark.url()).hash;
    await part(bookmark,'input').waitFor();
    assert.equal(await part(bookmark,'input').inputValue(),'');
    assert.equal(await action(bookmark,'download').isVisible(),false);
    assert.equal(await bookmark.evaluate(()=>typeof window.PL.renderGenerator),'undefined');
    await hit(action(bookmark,'history'),mobile);
    await bookmark.getByRole('dialog').waitFor();
    checks.legacyEntries = await bookmark.locator('[data-agent-history]').count();
    assert.equal(checks.legacyEntries,0);
    await snap(bookmark,name+'-bookmark');
    await bookmark.close();
    assert.equal(requests.length,0);

    await submit(marker+' 初版顺下');
    await selected('initial');
    checks.retry = [];
    for (const {status} of [...templateFaults]) {
      await hit(button,mobile);
      await eventually(async()=>assert.match(await part(page,'download-status').innerText(),/重试/));
      checks.retry.push({status,message:await part(page,'download-status').innerText()});
      await selected('initial');
      assert.equal(downloads.length,0);
    }
    await snap(page,name+'-retry');
    await download('first',first);

    await revise();
    await download('revised',second);
    const previous = action(page,'version').filter({hasText:'上一版本'});
    const current = action(page,'version').filter({hasText:'当前版本'});
    await hit(previous,mobile);
    await selected('initial');
    await page.reload();
    await selected('initial');
    // A slow template must not download a stale play after a version switch.
    gate = Promise.withResolvers();
    const pending = await button.elementHandle();
    try {
      await Promise.all([page.waitForRequest('**/standalone.html*'),hit(button,mobile)]);
      assert.ok(await pending.isDisabled());
      await hit(current,mobile);
      await selected('revision');
    } finally { gate.resolve(); }
    await eventually(async()=>assert.equal(await pending.evaluate(el=>el.disabled),false));
    checks.staleDownloads = downloads.length-2;
    assert.equal(checks.staleDownloads,0);
    await hit(previous,mobile);
    await selected('initial');
    await snap(page,name+'-previous');
    await download('previous-reloaded',first);
    await hit(current,mobile);
    await selected('revision');
    await snap(page,name+'-current');
    await download('current',second);

    // Independently corrupt only the stored shot. A reload must revalidate the
    // current version on export, even though the original trace says it passed.
    await page.addInitScript(id=>{
      const key = 'playlines-tactic-agent-session:'+id;
      const saved = JSON.parse(localStorage.getItem(key));
      if (!saved?.current) return;
      saved.current.play.frames.at(-1).ball = 'o1';
      localStorage.setItem(key,JSON.stringify(saved));
    },requests[0].sessionId);
    await page.reload();
    await selected('revision');
    await hit(button,mobile);
    checks.invalid = await part(page,'download-status').innerText();
    assert.match(checks.invalid,/待修或待确认/);
    await selected('revision');
    await snap(page,name+'-invalid');
    await hit(previous,mobile);
    await selected('initial');
    assert.equal(requests.length,2);
    assert.equal(downloads.length,4);

    // Both sessions contain two versions and a real personal draft. Removing
    // history must leave the active version untouched, even across a refresh.
    const older = requests[0].sessionId;
    const draftA = await makeDraft('initial');
    await hit(action(page,'reset'),mobile);
    assert.equal(await action(page,'delete').isVisible(),false);
    await submit('第二套，挡拆顺下。');
    await selected('initial');
    await revise();
    const newer = requests[2].sessionId;
    assert.notEqual(older,newer);
    const draftB = await makeDraft('revision');
    assert.notEqual(draftA,draftB);
    const personal = () => page.evaluate(()=>localStorage.getItem('playlines-v1'));
    const library = await personal();
    assert.ok(library && library.includes(draftA) && library.includes(draftB));
    const history = page.getByRole('dialog',{name:'历史会话'});
    await hit(action(page,'history'),mobile);
    const removeOld = page.locator(`[data-delete-history="${older}"]`);
    checks.history = await removeSession(removeOld,older,'history');
    await history.waitFor();
    assert.equal(await history.locator('[data-agent-history]').count(),0);
    await hit(history.getByRole('button',{name:'关闭'}),mobile);
    await page.reload();
    await selected('revision');
    assert.equal(await personal(),library);
    checks.current = await removeSession(action(page,'delete'),newer,'current');
    assert.equal(await button.isVisible(),false);
    assert.equal(await part(page,'input').inputValue(),'');
    await page.reload();
    await part(page,'input').waitFor();
    assert.equal(await part(page,'result-panel').isVisible(),false);
    await hit(action(page,'history'),mobile);
    await history.waitFor();
    assert.equal(await history.locator('[data-agent-history]').count(),0);
    await snap(page,name+'-deleted');
    assert.equal(await personal(),library);
    checks.drafts = await page.evaluate(ids=>ids.filter(id=>PL.hasDraft(id)).length,[draftA,draftB]);
    assert.equal(checks.drafts,2);
    checks.afterDelete = await offline(browser,options,name+'-current.html',second);
    assert.equal(requests.length,4);
    assert.equal(downloads.length,4);
    assert.deepEqual(errors,[]);
    return {name,build,viewport:options.viewport,requests:requests.length,checks,downloads,files,passed:true};
  } catch (error) {
    await snap(page,name+'-failed').catch(()=>{});
    return {name,passed:false,error:error.stack,errors,checks,files};
  } finally { await ctx.close(); }
}

await mkdir(out,{recursive:true});
const browser = await launchBrowser();
const results = [];
try {
  for (const [name,dimensions] of Object.entries(views)) {
    const result = await run(browser,name,dimensions);
    results.push(result);
    console.log(result.passed?'PASS':'FAIL',name,result.error || result.build);
  }
} finally {
  await browser.close();
  await writeFile(join(out,'summary.json'),JSON.stringify(results,null,2)+'\n');
}
assert.ok(results.every(r=>r.passed));
assert.equal(new Set(results.map(r=>r.build)).size,1);
