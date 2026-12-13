import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { eventually, launchBrowser } from './playwright.mjs';

const origin = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4463/');
const output = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/half-court/live');
const evidenceMode = /^(localhost|127\.0\.0\.1)$/.test(origin.hostname)?'loopback-real-model':'authorized-anonymous-real-model';
await mkdir(output,{recursive:true});
const scenarios=[
  { entry:'direct',path:'generate',coverage:'hedge',direction:'right',
    input:'面向右篮，1、2、3 在右侧执行。2 给 1 持球掩护，守 2 大延误，守 1 先追上，随后守 2 回位。攻 2 外弹接球投，4、5 在弱侧接应。自动节奏。' },
  { entry:'agent',path:'tactic-agent',coverage:'switch',direction:'left',
    input:'半场攻左篮，右侧红 2 给持球红 1 掩护，蓝 1 和蓝 2 换防，红 2 顺下接红 1 传球上篮，另外三人拉开。' },
];
const browser=await launchBrowser();

async function run(scenario) {
  const record={caseId:'HC-17',build:null,source:evidenceMode,viewport:{width:1440,height:900},browser:browser.version(),base:origin.href,
    ...scenario,status:'FAIL',evidence:[]};
  const context=await browser.newContext({ viewport:record.viewport });
  const screenshot=async(page,name)=>{
    const file=`${scenario.entry}-${name}.png`;
    await page.screenshot({path:join(output,file),fullPage:true});
    record.evidence.push(file);
  };
  const page=await context.newPage();
  try {
    assert.deepEqual(await context.storageState(),{cookies:[],origins:[]});
    await page.goto(new URL(scenario.entry==='direct'?'#generate':'#agent',origin).href,{waitUntil:'domcontentloaded'});
    record.build=await page.locator('meta[name="playlines-build"]').getAttribute('content');
    assert.ok(record.build);
    const input=scenario.entry==='direct'?page.locator('#idea'):page.locator('[data-agent="input"]');
    await input.fill(scenario.input);
    const pending=page.waitForResponse(response=>response.request().method()==='POST' &&
      new URL(response.url()).pathname.endsWith('/api/'+scenario.path),{timeout:56_000});
    const submit=scenario.entry==='direct'?page.locator('[data-generate]'):page.locator('[data-agent="send"]');
    await submit.click();
    const response=await pending;
    const { stateToken,...safe }=await response.json();
    record.http=response.status();
    record.response=safe;
    assert.equal(record.http,200,safe.error);
    assert.equal(scenario.entry==='direct'?safe.source:safe.status,scenario.entry==='direct'?'ai':'ready',safe.error || safe.question?.text);
    const play=safe.play || safe.version.play;
    assert.equal(play.animationVersion,'half-court-v1');
    assert.equal(play.direction,scenario.direction);
    assert.equal(play.frames.at(-1).t,8);
    assert.equal(play.responsibilities[0].kind,scenario.coverage);
    assert.deepEqual([play.responsibilities[0].defender,play.responsibilities[0].attacker],['d2','o1']);
    assert.deepEqual(play.frames.map(frame=>frame.ball).filter((ball,index,array)=>index===0 || ball!==array[index-1]),['o1','o2',null]);
    const lastShot=play.frames.at(-1).actions.find(action=>action.kind==='shot');
    assert.equal(lastShot.player,'o2');
    if (scenario.entry==='agent') assert.equal(lastShot.finish,'layup');
    if (scenario.entry==='direct') {
      const frame=page.frameLocator('iframe[title="战术应用预览"]');
      await frame.locator('#ready').waitFor();
      const next=frame.locator('#next');
      await next.scrollIntoViewIfNeeded();
      await next.click();
      await eventually(async()=>{
        assert.equal(Number(await frame.locator('#time').inputValue()),.1);
        assert.ok((await frame.locator('#clock').innerText()).startsWith('0.1'));
      });
    } else {
      await page.locator('[data-agent="board"] svg').waitFor();
      await page.locator('[data-agent-action="step-forward"]').click();
      assert.match(await page.locator('[data-agent="time"]').innerText(),/^0\.1 /);
    }
    await screenshot(page,'preview');
    await page.reload({waitUntil:'domcontentloaded'});
    if (scenario.entry==='direct') {
      await page.frameLocator('iframe[title="战术应用预览"]').locator('#ready').waitFor();
      assert.equal(await input.inputValue(),scenario.input);
    } else {
      await page.getByText(scenario.input,{exact:true}).waitFor();
      assert.match(await page.locator('[data-agent="time"]').innerText(),/^0\.1 /);
    }
    const edit=page.getByRole('button',{name:'在画板中编辑',exact:true});
    await edit.click();
    await page.waitForURL(url=>url.hash.startsWith('#editor'));
    const id=new URLSearchParams(page.url().split('?')[1]).get('id');
    const draft=await page.evaluate(id=>PL.getDraft(id),id);
    assert.deepEqual(draft.frames,play.frames);
    const title=`本机复测 · ${scenario.coverage==='hedge'?'延误外弹':'换防顺下'}`;
    await page.locator('[data-ed="save"]').click();
    await page.locator('input[name="title"]').fill(title);
    await page.getByRole('button',{name:'保存战术',exact:true}).click();
    await page.waitForURL(url=>url.hash.startsWith('#personal'),{timeout:10_000});
    await page.locator(`a.card-open[href="#player?id=${id}"]`).click();
    await page.waitForURL(url=>url.hash.startsWith('#player'));
    const reopened=await page.evaluate(id=>PL.getPlay(id),id);
    assert.equal(reopened.title,title);
    assert.deepEqual(reopened.frames.map(frame=>[frame.id,frame.players,frame.ball]),play.frames.map(frame=>[frame.id,frame.players,frame.ball]));
    await screenshot(page,'saved');
    record.actual={duration:8,roles:play.responsibilities,ball:['o1','o2',null],stepPointOne:true,refresh:true,storedTitle:title,reopened:true};
    record.status='PASS';
  } catch (error) {
    record.error=error.message;
    await screenshot(page,'failure').catch(()=>{});
  } finally {
    await context.close();
    await writeFile(join(output,`${scenario.entry}.json`),JSON.stringify(record,null,2)+'\n');
  }
  return record;
}

try {
  const results=await Promise.all(scenarios.filter(scenario=>!process.env.PLAYLINES_HC_LIVE || scenario.entry===process.env.PLAYLINES_HC_LIVE).map(run));
  console.log(JSON.stringify(results.map(({entry,build,status,error})=>({entry,build,status,error}))));
  assert.ok(results.length && results.every(record=>record.status==='PASS'));
} finally { await browser.close(); }
