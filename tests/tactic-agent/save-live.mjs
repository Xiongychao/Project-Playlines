// Uses one real model request in an empty browser profile. Store no signed state or API bodies.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchBrowser } from '../playwright.mjs';

const origin = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4317/');
const output = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/tactic-agent/save-live');
const input = process.env.PLAYLINES_ENTRY_INPUT || '半场右攻训练，1号持球，5号上来挡拆后顺下，1号传给5号上篮。';
const result = {passed:false,input,viewport:{width:390,height:844},steps:[],requests:0};
await mkdir(output,{recursive:true});
const browser = await launchBrowser();
try {
  const context = await browser.newContext({viewport:result.viewport,hasTouch:true,isMobile:true});
  assert.deepEqual(await context.storageState(),{cookies:[],origins:[]});
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.setDefaultNavigationTimeout(60000);
  const api = new URL('api/tactic-agent',origin).href;
  const act = name=>page.locator('[data-agent-action="'+name+'"]');
  const capture = async name=>{
    await page.screenshot({path:join(output,name+'.png'),fullPage:true});
    result.steps.push(name);
  };
  page.on('request',r=>{ if (r.method()==='POST' && r.url()===api) result.requests++; });
  await page.goto(new URL('#personal',origin).href);
  result.build = await page.locator('meta[name="playlines-build"]').getAttribute('content');
  assert.ok(result.build);
  if (process.env.PLAYLINES_TA_BUILD) assert.equal(result.build,process.env.PLAYLINES_TA_BUILD);
  await page.locator('[data-route="agent"]').tap();
  assert.equal(await act('save').count(),0);
  await page.locator('[data-agent="input"]').fill(input);
  const response = page.waitForResponse(r=>r.request().method()==='POST' && r.url()===api,{timeout:60000});
  await page.locator('[data-agent="send"]').tap();
  const data = await (await response).json();
  result.tools = data.trace?.tools?.map(({name,status})=>({name,status}));
  result.modelCalls = data.trace?.modelCalls;
  assert.equal(data.status,'ready',data.error || data.question?.text);
  assert.ok(result.modelCalls>0 && result.tools.some(t=>t.name==='check_tactic' && t.status==='passed'));
  await act('step-forward').tap();
  assert.equal(await page.locator('[data-agent="range"]').inputValue(),'0.1');
  assert.equal(await page.locator('[data-agent="board"] [data-player]').count(),10);
  await act('save').evaluate(button=>button.scrollIntoView({block:'center',behavior:'instant'}));
  await capture('agent');
  await page.getByRole('button',{name:'保存到我的战术',exact:true}).tap();
  await page.waitForURL(url=>url.hash==='#personal');
  const id = await page.evaluate(session=>{
    const records = JSON.parse(localStorage.getItem(PL.storageKey('playlines-v1')));
    const row = records.find(record=>record.completedAgentSessionId===session);
    if (!row?.formal || records.length!==1 || row.draft) return null;
    return row.id;
  },data.sessionId);
  assert.ok(id && id!==data.version.play.id);
  const card = page.locator('.card-open[href="#player?id='+id+'"]');
  await card.waitFor();
  await capture('personal');
  await page.reload();
  await card.waitFor();
  const saved = await page.evaluate(id=>PL.getPlay(id),id);
  assert.deepEqual(saved,{...data.version.play,id,side:'personal'});
  result.saved = {title:saved.title,frames:saved.frames.length,side:saved.side};
  await card.tap();
  await page.locator('[data-command="next-step"]').tap();
  assert.equal(await page.locator('[data-ui="range"]').inputValue(),'0.1');
  assert.equal(await page.locator('[data-ui="board"] [data-player]').count(),10);
  await capture('reopened');
  await page.locator('[data-command="edit"]').tap();
  await page.waitForURL(url=>url.hash==='#editor?id='+id);
  await page.locator('[data-ed="save"]').waitFor();
  await capture('editable');
  assert.equal(result.requests,1);
  result.passed=true;
} catch (error) {
  result.error=error.message.slice(0,500);
  throw error;
} finally {
  await browser.close();
  await writeFile(join(output,'result.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result));
}
