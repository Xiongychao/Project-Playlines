// PLAYLINES_URL=http://127.0.0.1:4317/ node tests/tactic-agent/save-ui.mjs
// The network response is controlled. Editing, saving and playback use the app.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pickAndRoll } from './replay-fixture.mjs';
import { normalizePlan } from '../../lib/generation.mjs';
import { plan } from '../model-fixture.mjs';
import { seed } from '../navigation/fixtures.mjs';
import { eventually, launchBrowser } from '../playwright.mjs';

const root = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4317/');
const out = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/tactic-agent/save-ui');
const views = {desktop:[1440,900],portrait:[390,844],landscape:[844,390]};
const traceMarker = 'controlled-trace-only';
const note = '这条教练备注只属于独立画板草稿';

function makePlay(source) {
  const play = pickAndRoll(source);
  play.title = source ? '续编 · 3 号接投三分' : '初版 · 5 号顺下上篮';
  return play;
}
const first = {id:'initial',play:makePlay()};
const updated = {id:'updated',play:makePlay(first.play),sourceVersionId:first.id,anchorFrameId:first.play.frames[2].id};
assert.deepEqual(first.play.frames.slice(0,3),updated.play.frames.slice(0,3));

async function run(browser,view,choice) {
  const [width,height] = views[view];
  const mobile = view!=='desktop';
  const ctx = await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  await seed(ctx);
  const page = await ctx.newPage();
  const result = {view,width,height,choice:choice.id,passed:false,errors:[],screenshots:[]};
  const capture = async label=>{
    const file = [view,choice.id,label].join('-')+'.png';
    await page.screenshot({path:join(out,file),fullPage:true});
    result.screenshots.push(file);
  };
  const press = el=>mobile ? el.tap() : el.click();
  const action = key=>page.locator('[data-agent-action="'+key+'"]');
  const part = key=>page.locator('[data-agent="'+key+'"]');
  const save = action('save');
  const records = ()=>page.evaluate(()=>JSON.parse(localStorage.getItem('playlines-v1')));
  const stored = id=>page.evaluate(id=>JSON.parse(localStorage.getItem('playlines-tactic-agent-session:'+id)),id);
  const selected = async id=>{
    await page.locator('[data-agent="replay"][data-version-id="'+id+'"]').waitFor();
    assert.equal((await save.innerText()).trim(),'保存到我的战术');
    assert.ok(await save.isEnabled());
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  };
  const send = async input=>{
    await part('input').fill(input);
    await press(part('send'));
  };
  page.setDefaultTimeout(8_000);
  page.on('pageerror',e=>result.errors.push(e.message));
  ctx.on('response',response=>{
    if (response.status()>=400) result.errors.push([response.status(),new URL(response.url()).pathname]);
  });
  const requests = [];
  const gate = Promise.withResolvers();
  await ctx.route('**/api/**',async route=>{
    const request = route.request();
    if (request.method()!=='POST' || request.url()!==new URL('api/tactic-agent',root).href) {
      result.errors.push('Unexpected API request');
      return route.abort();
    }
    const body = request.postDataJSON();
    requests.push(body);
    const revise = Boolean(body.selection);
    if (revise) await gate.promise;
    return route.fulfill({json:{
      status:'ready',sessionId:body.sessionId,requestId:body.requestId,stateRevision:body.stateRevision+1,
      stateToken:traceMarker,trace:{tools:[{name:'check_tactic',status:'passed',candidateId:traceMarker}]},
      version:revise?updated:first,previous:revise?first:null,versions:revise?[updated,first]:[first]
    }});
  });

  try {
    await page.goto(new URL('#agent',root).href);
    result.build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
    assert.ok(result.build);
    assert.equal(await save.isVisible(),false);
    await send('半场挡拆，1 号传 5 号顺下上篮。');
    await selected(first.id);
    await press(action('frame').nth(2));
    await press(action('revise'));
    try {
      await send('从此处改传底角 3 号投三分。');
      await eventually(async()=>assert.equal(requests.length,2));
      assert.deepEqual(requests[1].selection,{versionId:first.id,frameId:updated.anchorFrameId});
      result.disabledDuringRevision = await save.isDisabled();
      assert.ok(result.disabledDuringRevision);
      await capture('pending');
    } finally { gate.resolve(); }
    await selected(updated.id);
    if (choice===first) await press(action('version').filter({hasText:'上一版本'}));
    await selected(choice.id);
    const session = requests[0].sessionId;

    // An independently changed draft of this same version may not be promoted
    // or overwritten by saving the Agent's original animation.
    await press(action('edit'));
    await page.waitForURL(url=>url.hash.startsWith('#editor?'));
    const draftId = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
    await page.locator('[data-field="note"]').fill(note);
    await press(page.locator('[data-nav-back]'));
    await selected(choice.id);
    await page.reload();
    await selected(choice.id);
    const before = await records();
    const draft = before.find(row=>row.id===draftId);
    assert.ok(draft?.draft.frames.some(frame=>frame.note===note));
    assert.equal(draft.formal,null);
    await press(action('step-forward'));
    const time = await part('range').inputValue();
    await capture('selected');
    if (choice===first) {
      // Simulate the browser rejecting exactly the next personal library write.
      await page.evaluate(()=>{
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key,value) {
          if (key==='playlines-v1') {
            Storage.prototype.setItem = write;
            throw new DOMException('Controlled quota failure','QuotaExceededError');
          }
          return write.call(this,key,value);
        };
      });
      await press(save);
      await selected(choice.id);
      result.retry = await part('save-status').innerText();
      assert.match(result.retry,/保存.*重试/);
      assert.equal(new URL(page.url()).hash,'#agent');
      assert.equal(await part('range').inputValue(),time);
      assert.equal((await stored(session)).versions.length,2);
      assert.deepEqual(await records(),before);
      await capture('retry');
    }

    // Keep a second tab on the same version to catch stale duplicate actions.
    const peer = await ctx.newPage();
    peer.setDefaultTimeout(8_000);
    peer.on('pageerror',e=>result.errors.push(e.message));
    // Simulate a suspended tab missing the notification of a successful save.
    if (choice===updated) await peer.addInitScript(()=>{
      window.addEventListener('storage',event=>event.stopImmediatePropagation());
    });
    await peer.goto(new URL('#agent',root).href);
    await press(peer.locator('[data-agent-action="history"]'));
    await press(peer.locator('[data-agent-history="'+session+'"]'));
    const peerSave = peer.locator('[data-agent-action="save"]');
    await peerSave.waitFor();
    await page.bringToFront();
    await press(save);
    await page.waitForURL(url=>url.hash==='#personal');
    if (choice===updated) {
      const once = await records();
      await press(peerSave);
      result.duplicate = await peer.locator('[data-agent="save-status"]').innerText();
      assert.match(result.duplicate,/已更新|已保存|结束会话/);
      assert.deepEqual(await records(),once);
    } else {
      await peerSave.waitFor({state:'hidden'});
      result.peerClosed = true;
    }
    await peer.close();
    assert.deepEqual(await stored(session),{closed:true});
    await page.reload();
    await page.locator('main.view-personal').waitFor();
    const after = await records();
    assert.deepEqual(after.filter(row=>before.some(old=>row.id===old.id)),before);
    const added = after.filter(row=>!before.some(old=>row.id===old.id));
    assert.equal(added.length,1);
    const [{id,formal,draft:pendingDraft}] = added;
    assert.equal(pendingDraft,null);
    assert.equal(formal.side,'personal');
    assert.equal(formal.title,choice.play.title);
    assert.deepEqual(formal.frames,choice.play.frames);
    assert.ok(!JSON.stringify(formal).includes(traceMarker));
    result.saved = {title:formal.title,frames:formal.frames.length,added:added.length,preserved:before.length};
    await capture('saved');
    await press(page.locator('.card-open[href="#player?id='+id+'"]'));
    const range = page.locator('[data-ui="range"]');
    await range.waitFor();
    const board = page.locator('[data-ui="board"]');
    assert.equal(await board.locator('[data-player]').count(),10);
    const play = page.locator('[data-command="play"]');
    await press(play);
    await eventually(async()=>assert.ok(Number(await range.inputValue())>.15));
    await press(play);
    const reception = choice.play.frames.at(-2);
    await range.fill(String(reception.t));
    result.receiver = await board.locator('[data-court-holder]').getAttribute('data-player');
    assert.equal(result.receiver,reception.ball);
    await capture('reopened');
    await press(page.locator('[data-nav-back]'));
    await press(page.locator('[data-route="agent"]'));
    await press(action('history'));
    await page.getByRole('dialog',{name:'历史会话'}).waitFor();
    assert.equal(await page.locator('[data-agent-history="'+session+'"]').count(),0);
    assert.equal(await save.isVisible(),false);
    assert.deepEqual(await records(),after);
    assert.equal(requests.length,2);
    assert.deepEqual(result.errors,[]);
    result.passed = true;
  } catch (error) {
    result.error = error.message;
    await capture('failure').catch(()=>{});
  } finally {
    gate.resolve();
    await ctx.close();
  }
  return result;
}

// Recover a stored session in a separate browser context. Legacy plays must
// keep their original timing. A broken shot must remain editable, never saved.
async function restored(browser,legacy) {
  const page = await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
  page.setDefaultTimeout(8_000);
  const choice = legacy?'legacy':'invalid-shot';
  const row = {view:'desktop',choice,passed:false,screenshots:['desktop-'+choice+'.png']};
  const play = legacy ? normalizePlan(plan()) : structuredClone(first.play);
  if (!legacy) play.frames.at(-1).ball = 'o1';
  try {
    await page.route('**/api/**',route=>route.abort());
    await page.addInitScript(play=>{
      const current = {id:'fixture',play};
      localStorage.setItem('playlines-tactic-agent-session:fixture',JSON.stringify({sessionId:'fixture',
        stateRevision:1,messages:[],current,versions:[current],view:{versionId:current.id,t:0}}));
    },play);
    await page.goto(new URL('#agent',root).href);
    row.build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
    await page.locator('[data-agent-action="history"]').click();
    await page.locator('[data-agent-history="fixture"]').click();
    await page.locator('[data-agent-action="save"]').click();
    if (legacy) {
      await page.waitForURL(url=>url.hash==='#personal');
      const saved = await page.evaluate(()=>JSON.parse(localStorage.getItem('playlines-v1'))[0].formal);
      assert.equal(saved.animationVersion,undefined);
      assert.deepEqual(saved.frames,play.frames);
      row.times = saved.frames.map(frame=>frame.t);
    } else {
      row.message = await page.locator('[data-agent="save-status"]').innerText();
      assert.match(row.message,/未能保存/);
      assert.equal(new URL(page.url()).hash,'#agent');
      assert.equal(await page.evaluate(()=>localStorage.getItem('playlines-v1')),null);
    }
    await page.screenshot({path:join(out,row.screenshots[0]),fullPage:true});
    if (!legacy) {
      await page.locator('[data-agent-action="edit"]').click();
      await page.waitForURL(url=>url.hash.startsWith('#editor?'));
      await page.locator('[data-field="note"]').waitFor();
      row.editable = true;
    }
    row.passed = true;
  } catch (error) { row.error = error.message; }
  finally { await page.close(); }
  return row;
}

await mkdir(out,{recursive:true});
const browser = await launchBrowser();
const results = [];
try {
  for (const legacy of [false,true]) {
    const row = await restored(browser,legacy);
    results.push(row);
    console.log(row.passed?'PASS':'FAIL',row.choice,row.error || row.build);
  }
  for (const view of Object.keys(views)) {
    for (const version of [first,updated]) {
      const row = await run(browser,view,version);
      results.push(row);
      console.log(row.passed?'PASS':'FAIL',view,version.id,row.error?.slice(0,500) || row.build);
    }
  }
} finally {
  await browser.close();
  await writeFile(join(out,'summary.json'),JSON.stringify(results,null,2)+'\n');
}
assert.ok(results.every(row=>row.passed));
assert.equal(new Set(results.map(row=>row.build)).size,1);
if (process.env.PLAYLINES_TA_BUILD) assert.equal(results[0].build,process.env.PLAYLINES_TA_BUILD);
