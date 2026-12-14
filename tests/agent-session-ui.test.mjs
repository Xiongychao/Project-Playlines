import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizePlan } from '../lib/generation.mjs';
import { localApp } from './court-host.mjs';
import { plan } from './model-fixture.mjs';
import { eventually, launchBrowser } from './playwright.mjs';

const part = (page, name) => page.locator(`[data-agent="${name}"]`);
const action = (page, name) => page.locator(`[data-agent-action="${name}"]`);
const activeId = page => page.locator('.agent-page').getAttribute('data-agent-session');
const stored = (page, id) => page.evaluate(key=>JSON.parse(localStorage.getItem('playlines-tactic-agent-session:'+key)), id);
const play = normalizePlan(plan());

async function openAgent(page, origin) {
  await page.goto(origin);
  const entry = page.getByRole('link',{name:'战术 Agent',exact:true});
  await entry.locator('span').waitFor({state:'visible'});
  await entry.click();
  await page.waitForURL('**/#agent');
  await part(page,'input').waitFor();
}

async function showHistory(page) {
  await action(page,'history').click();
  const dialog = page.getByRole('dialog',{name:'历史会话'});
  await dialog.waitFor();
  return dialog;
}

async function resume(page,id) {
  const history = await showHistory(page);
  await history.locator(`[data-agent-history="${id}"]`).click();
  await eventually(async () => assert.equal(await activeId(page),id));
}

async function requestTurn(page, text) {
  await part(page,'input').fill(text);
  await part(page,'send').click();
}

test('generation waiting state and direct Agent entry are readable at desktop and phone widths', async () => {
  const app = await localApp();
  const browser = await launchBrowser();
  try {
    for (const viewport of [{width:1440,height:900},{width:390,height:844},{width:320,height:690}]) {
      const context = await browser.newContext({viewport, serviceWorkers:'block'});
      const gate = Promise.withResolvers();
      try {
        const page = await context.newPage();
        await openAgent(page,app.url);
        assert.equal(await part(page,'conversation-title').innerText(),'新会话');
        assert.equal(await page.locator('.agent-composer textarea').count(),1);
        assert.equal(await part(page,'result-panel').isVisible(),false);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        assert.equal(await page.locator('a[data-route="agent"]').count(),1);
        await page.getByRole('button',{name:'返回我的战术',exact:true}).click();
        assert.equal(await page.locator('a[href="#generate"]').count(),0);
        await page.getByRole('link',{name:'战术 Agent',exact:true}).click();
        await context.route('**/api/tactic-agent',async route=>{
          const body = route.request().postDataJSON();
          await gate.promise;
          await route.fulfill({json:{sessionId:body.sessionId,requestId:body.requestId,stateRevision:1,
            stateToken:'fixture-state',messages:[{role:'user',text:body.input}],status:'ready',version:{id:'first',play}}});
        });
        await part(page,'input').fill('底线反切接球');
        const submit = part(page,'send');
        await submit.click();
        assert.equal(await submit.innerText(),'处理中…');
        assert.equal(await submit.isDisabled(),true);
        await submit.hover();
        await eventually(async () => assert.ok(await submit.evaluate(button => {
          const css = getComputedStyle(button);
          const luminance = rgb => rgb.match(/\d+/g).slice(0,3).map(Number)
            .map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4)
            .reduce((total,value,index)=>total+value*[.2126,.7152,.0722][index],0);
          const [dark,light] = [luminance(css.color),luminance(css.backgroundColor)].sort((a,b)=>a-b);
          return Number(css.opacity) === 1 && (light+.05)/(dark+.05)>=4.5;
        })));
        gate.resolve();
        await eventually(async () => {
          assert.equal(await submit.isDisabled(),false);
          assert.equal(await submit.innerText(),'发送');
          assert.ok((await part(page,'replay').innerText()).includes(play.title));
        });
      } finally {
        gate.resolve();
        await context.close();
      }
    }
  } finally {
    await browser.close();
    await app.close();
  }
});

test('unfinished Agent sessions restore explicitly and only a durable formal save closes a session', async () => {
  const app = await localApp();
  const browser = await launchBrowser();
  const context = await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  const incoming = [];
  const delayed = Promise.withResolvers();
  try {
    await context.route('**/api/tactic-agent', async route=>{
      const body = route.request().postDataJSON();
      incoming.push(body);
      if (body.action === 'cancel_request') return route.fulfill({json:{
        sessionId:body.sessionId,requestId:body.requestId,stateRevision:body.stateRevision,status:'canceled'
      }});
      const question = body.input.startsWith('先问');
      const held = body.input === '延迟请求';
      if (held) await delayed.promise;
      const result = route.fulfill({json:{
        sessionId:body.sessionId,requestId:body.requestId,stateRevision:body.stateRevision+1,stateToken:'fixture-state',
        messages:[{role:'user',text:body.input}],
        ...(question ? {status:'awaiting_coach',question:{id:'test-question',text:'谁接球？',choices:['2 号','3 号']}}
          : {status:'ready',version:{id:'version-'+body.requestId,play}})
      }});
      return held ? result.catch(()=>{}) : result;
    });
    const page = await context.newPage();
    await openAgent(page,app.url);
    let history = await showHistory(page);
    assert.match(await history.innerText(),/暂无可继续/);
    await page.keyboard.press('Escape');
    await history.waitFor({state:'hidden'});
    assert.ok(await action(page,'history').evaluate(button=>document.activeElement === button));

    const a = await activeId(page);
    await part(page,'input').fill('甲会话：还没发出的文字');
    await action(page,'reset').click();
    const b = await activeId(page);
    assert.notEqual(a,b);
    assert.equal(await part(page,'input').inputValue(),'');
    await requestTurn(page,'先问：乙会话');
    await page.locator('[data-question-id="test-question"]').waitFor();
    await action(page,'reset').click();
    await resume(page,b);
    await page.locator('[data-question-id="test-question"]').waitFor();
    await requestTurn(page,'2 号');
    await part(page,'board').waitFor();
    assert.equal(incoming.at(-1).questionId,'test-question');
    await action(page,'step-forward').click();
    const progress = await part(page,'range').inputValue();

    await page.getByRole('link',{name:'首页',exact:true}).click();
    await page.getByRole('link',{name:'战术 Agent',exact:true}).click();
    assert.notEqual(await activeId(page),b);
    assert.equal(await part(page,'replay').getAttribute('data-version-id'),null);
    await resume(page,a);
    assert.equal(await part(page,'input').inputValue(),'甲会话：还没发出的文字');
    await page.reload();
    assert.equal(await activeId(page),a);
    assert.equal(await part(page,'input').inputValue(),'甲会话：还没发出的文字');
    await resume(page,b);
    assert.equal(await part(page,'range').inputValue(),progress);
    const priorVersion = (await stored(page,b)).current.id;
    await requestTurn(page,'延迟请求');
    await eventually(()=>assert.equal(incoming.at(-1)?.input,'延迟请求'));
    const stoppedRequest = incoming.at(-1);
    await resume(page,a);
    await eventually(()=>assert.equal(incoming.at(-1)?.action,'cancel_request'));
    assert.equal(incoming.at(-1).sessionId,b);
    assert.equal(incoming.at(-1).canceledRequestId,stoppedRequest.requestId);
    assert.equal(incoming.at(-1).input,undefined);
    delayed.resolve();
    assert.equal(await part(page,'input').inputValue(),'甲会话：还没发出的文字');
    await resume(page,b);
    assert.equal((await stored(page,b)).current.id,priorVersion);
    assert.equal((await stored(page,b)).pending,null);
    assert.equal((await stored(page,b)).canceledRequestId,stoppedRequest.requestId);

    await action(page,'edit').click();
    await page.waitForURL('**/#editor?*');
    const draftId = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
    assert.ok(await page.evaluate(id=>PL.hasDraft(id),draftId));
    await page.getByRole('button',{name:'返回战术 Agent',exact:true}).click();
    assert.equal(await activeId(page),b);
    const other = await context.newPage();
    await openAgent(other,app.url);
    await resume(other,b);
    assert.equal(await activeId(other),b);
    const listPage = await context.newPage();
    await openAgent(listPage,app.url);
    const liveList = await showHistory(listPage);
    const activeRow = liveList.locator(`[data-agent-history="${b}"]`);
    assert.equal(await activeRow.count(),1);

    await action(page,'edit').click();
    await page.waitForURL('**/#editor?*');
    await page.evaluate(id=>{
      const write=Storage.prototype.setItem;
      Storage.prototype.setItem=function (key,value) {
        if (key==='playlines-v1' && JSON.parse(value).some(row=>row.id===id && row.formal)) throw new Error('fixture blocked formal save');
        return write.call(this,key,value);
      };
      window.restoreWrites=()=>{ Storage.prototype.setItem=write; };
    },draftId);
    await page.locator('[data-ed="save"]').click();
    await page.getByRole('button',{name:'保存战术',exact:true}).click();
    await page.getByText('保存暂未完成。草稿和之前的正式版本仍可访问。').waitFor();
    assert.ok((await stored(page,b)).current);
    await page.evaluate(()=>window.restoreWrites());
    await page.getByRole('button',{name:'重试保存',exact:true}).click();
    await page.waitForURL('**/#personal');
    assert.deepEqual(await stored(page,b),{closed:true});
    assert.equal(await page.evaluate(id=>PL.getPlay(id).title,draftId),play.title);
    await eventually(async()=>assert.notEqual(await activeId(other),b));
    await activeRow.waitFor({state:'detached'});
    history = await showHistory(other);
    assert.equal(await history.locator(`[data-agent-history="${b}"]`).count(),0);
    assert.equal(await history.locator(`[data-agent-history="${a}"]`).count(),1);

    await page.goBack();
    await page.waitForURL('**/#editor?*');
    await page.goBack();
    await page.waitForURL('**/#agent');
    assert.notEqual(await activeId(page),b);
    assert.equal(await part(page,'result-panel').isVisible(),false);
  } finally {
    delayed.resolve();
    await browser.close();
    await app.close();
  }
});

test('legacy local session migrates into History without becoming the default conversation', async () => {
  const app = await localApp();
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.goto(app.url);
    await page.evaluate(()=>{
      localStorage.setItem('playlines-tactic-agent-v1',JSON.stringify({
        sessionId:'legacy-question',stateRevision:2,stateToken:'legacy-token',
        messages:[{role:'user',text:'此前的会话'}],question:{id:'previous-question',text:'请确认接球人',choices:['2 号']},
        input:'还没发出的补充',view:{versionId:null,frameId:null,t:0},draftIds:{}
      }));
    });
    await page.getByRole('link',{name:'战术 Agent',exact:true}).click();
    assert.notEqual(await activeId(page),'legacy-question');
    await resume(page,'legacy-question');
    assert.equal(await part(page,'input').inputValue(),'还没发出的补充');
    assert.equal(await page.locator('[data-question-id]').getAttribute('data-question-id'),'previous-question');
    assert.equal(await page.evaluate(()=>localStorage.getItem('playlines-tactic-agent-v1')),null);
  } finally {
    await browser.close();
    await app.close();
  }
});
