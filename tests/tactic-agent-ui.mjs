import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { normalizePlan } from '../lib/generation.mjs';
import { eventually, launchBrowser } from './playwright.mjs';
import { plan } from './model-fixture.mjs';

const origin = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4317/');
const mode = process.env.PLAYLINES_TA_MODE || 'controlled';
const view = process.env.PLAYLINES_TA_VIEWPORT || 'desktop';
const viewports = { desktop:{ width:1440,height:900 }, portrait:{ width:390,height:844 }, landscape:{ width:844,height:390 } };
const viewport = viewports[view];
assert.ok(viewport,'Select desktop, portrait or landscape');
const mobile = view !== 'desktop';
const hit = locator => mobile ? locator.tap() : locator.click();
const environment = process.env.PLAYLINES_TA_ENV || (mode === 'live' ? 'D' : `local-chromium-${view}`);
const output = process.env.PLAYLINES_QA_OUT || 'test-results/tactic-agent/browser';
const suffix = mode === 'live' ? environment : `controlled-${view}`;
const selectedCases = new Set((process.env.PLAYLINES_TA_CASES || '').split(',').map(value=>value.trim()).filter(Boolean));
if (['TA-T20','TA-T24','TA-T25','TA-T27'].some(caseId=>selectedCases.has(caseId))) {
  selectedCases.add('TA-T03');
  selectedCases.add('TA-T20');
}
const selected = caseId => mode !== 'live' || !selectedCases.size || selectedCases.has(caseId);
const rows = [];
const storage = 'playlines-tactic-agent-session:';
let browserVersion;
const observations = new WeakMap();
const f1 = '排一个半场高位挡拆，5 号给 1 号掩护。1 号往右突破，自己别投，传给顺下的 5 号上篮。';
const f2 = '半场挡拆，5 号给 1 号掩护，1 号突破后出球。一份记录是 4 号接球上篮，另一份是 5 号接球上篮。';
const f3 = '全场向左篮打反击，1 号从后场长传给沿边路前插的 3 号，3 号接球上篮。';
const f4 = '到这帧为止别动，之后 5 号继续往里走，1 号改传底角 3 号投三分。';
const part = (page, name) => page.locator(`[data-agent="${name}"]`);
const action = (page, name) => page.locator(`[data-agent-action="${name}"]`);
const saved = (page) => page.evaluate(prefix => {
  const session = document.querySelector('[data-agent-session]')?.dataset.agentSession;
  return JSON.parse(localStorage.getItem(session ? prefix + session : 'playlines-tactic-agent-v1'));
}, storage);
const navHash = (page, hash) => page.waitForURL(url => url.hash.startsWith(hash));

function evidenceVersion(version) {
  return version ? { id:version.id, play:version.play, anchorFrameId:version.anchorFrameId, sourceVersionId:version.sourceVersionId,
    trace:evidenceTrace(version.trace) } : null;
}

function evidenceTrace(trace) {
  if (!trace) return null;
  const { durationMs, deadlineMs, modelCalls, repairs } = trace;
  return { durationMs,deadlineMs,modelCalls,repairs,modelRequests:trace.modelRequests || [],tools:(trace.tools || []).map(({ name,phase,status,durationMs,candidateId,questionId,frameId,attempt,code,rules,matches }) =>
    ({ name,phase,status,durationMs,candidateId,questionId,frameId,attempt,code,rules,matches })) };
}

async function record(page, caseId, variantId, checkpointId, expected, check) {
  if (!selected(caseId)) return { status:'SKIPPED' };
  const name = `${suffix}-${caseId}-${variantId}-${checkpointId}`;
  const row = { caseId, variantId, checkpointId, environmentId:environment, expected, mode, viewport, browser:browserVersion, evidence:[] };
  const observed = observations.get(page);
  const since = observed?.turns.length || 0;
  try {
    const artifact = async label => {
      const file = `${name}-${label}.png`;
      await page.screenshot({ path:join(output,file),fullPage:true });
      row.evidence.push(file);
      return file;
    };
    row.actual = await check(artifact);
    row.status = 'PASS';
  } catch (error) {
    row.actual = { error:error.message, url:page.url(), agent:await pageDiagnostic(page) };
    row.status = 'FAIL';
  }
  const turns = observed?.turns.slice(since) || [];
  if (turns.length) {
    await Promise.race([Promise.allSettled(turns.map(turn=>turn.read)),new Promise(resolve=>setTimeout(resolve,500))]);
    row.responses = turns.map(({ observation }) => observation);
  }
  const file = `${name}.png`;
  try { await page.screenshot({ path:join(output,file), fullPage:true }); row.evidence.push(file); } catch {}
  rows.push(row);
  console.log(`${row.status} ${environment} ${caseId} ${variantId} ${checkpointId}`);
  return row;
}

async function pageDiagnostic(page) {
  try {
    const data = await saved(page);
    if (!data) return null;
    return { revision:data.stateRevision, pending:Boolean(data.pending), pendingAction:data.pending?.action || null,
      question:data.question ? { id:data.question.id,kind:data.question.kind,field:data.question.field } : null,
      version:data.current ? { id:data.current.id,frameCount:data.current.play.frames.length,anchor:data.current.anchorFrameId || null } : null,
      selectedFrame:data.view?.frameId, time:data.view?.t, noticeTone:data.notice?.tone, trace:evidenceTrace(data.trace) };
  } catch { return null; }
}

function observeRequests(page) {
  const turns = [];
  const requests = new WeakMap();
  observations.set(page,{ turns });
  page.on('request',request => {
    if (request.method() !== 'POST' || new URL(request.url()).pathname !== new URL('api/tactic-agent',origin).pathname) return;
    const requestData = request.postDataJSON();
    const turn = { started:performance.now(), requestId:requestData.requestId, sessionId:requestData.sessionId,
      observation:{ action:requestData.action ?? 'turn',revisionSent:requestData.stateRevision,
        hasQuestion:Boolean(requestData.questionId), selection:requestData.selection || null } };
    turns.push(turn);
    requests.set(request,turn);
  });
  page.on('requestfailed',request => {
    const turn = requests.get(request);
    if (turn) Object.assign(turn.observation,{ transport:request.failure()?.errorText, elapsedMs:Math.round(performance.now() - turn.started) });
  });
  page.on('response',response => {
    const turn = requests.get(response.request());
    if (!turn) return;
    Object.assign(turn.observation,{ httpStatus:response.status(), elapsedMs:Math.round(performance.now() - turn.started) });
    turn.read = response.json().then(data => {
      const identity = { requestMatches:data.requestId === turn.requestId,sessionMatches:data.sessionId === turn.sessionId };
      Object.assign(turn.observation,{ status:data.status, code:data.code, stage:data.stage, revisionReceived:data.stateRevision, ...identity });
      if (identity.requestMatches && identity.sessionMatches) {
        turn.observation.trace = evidenceTrace(data.trace);
        turn.observation.issues = (data.issues || []).slice(0,8).map(({ rule,frameId }) => ({ rule,frameId }));
      }
    }).catch(() => { turn.observation.bodyUnavailable = true; });
  });
}

function blocked(caseId, variantId, checkpointId, expected, reason) {
  if (!selected(caseId)) return;
  rows.push({ caseId, variantId, checkpointId, environmentId:environment, expected, mode, actual:{ reason }, status:'BLOCKED', evidence:[] });
}

async function enter(page) {
  await page.goto(new URL('#personal', origin).href);
  await hit(page.getByRole('link',{ name:'战术 Agent',exact:true }));
  await navHash(page,'#agent');
  await page.getByRole('heading',{ name:'教练战术 Agent', exact:true }).waitFor();
}

async function send(page, text) {
  await part(page,'input').fill(text);
  await hit(part(page,'send'));
}

async function outcome(page, status, { previousId } = {}) {
  await eventually(async () => {
    const data = await saved(page);
    assert.equal(data.pending,null);
  }, 38_000);
  const data = await saved(page);
  const observed = data.notice?.message || data.question?.text || '服务未返回状态';
  if (status === 'awaiting_coach') assert.ok(data.question?.id, observed);
  else if (status === 'ready') assert.ok(data.current?.id && data.current.id !== previousId && !data.question, observed);
  else assert.equal(data.notice?.tone,'error',observed);
  return data;
}

function verifyRoles(play, receiver, { court = 'half', direction, screen = true } = {}) {
  assert.ok(play.frames.length >= 3 && play.frames.length <= 7);
  assert.equal(play.court,court);
  if (direction) assert.equal(play.direction,direction);
  const actions = play.frames.flatMap((frame,index) => frame.actions.map(action => ({ ...action,index })));
  if (screen) assert.ok(actions.some(action => action.kind === 'screen' && action.player === 'o5' && action.target === 'o1'));
  const pass = actions.find(action => action.kind === 'pass' && action.player === 'o1' && action.target === receiver);
  assert.ok(pass, `1 号应传给 ${receiver}`);
  assert.equal(play.frames[pass.index].ball,receiver);
  const shots = actions.filter(action => ['shot','pullup'].includes(action.kind));
  assert.ok(shots.some(action => action.player === receiver && action.index > pass.index));
  assert.ok(!shots.some(action => action.player === 'o1'));
  return { court:play.court,direction:play.direction,receiver,pass,shots };
}

async function chooseAnchor(page, version, fixedIndex) {
  const index = version.play.frames.findIndex((frame,index) => index > 0 && frame.ball === 'o1' &&
    frame.actions.some(({ kind,player }) => kind === 'dribble' && player === 'o1'));
  const anchor = fixedIndex ?? (index > 0 ? index : version.play.frames.findLastIndex((frame,index) => index > 0 && frame.ball === 'o1'));
  assert.ok(anchor > 0 && anchor < version.play.frames.length - 1, '能续编的持球突破帧');
  const frame = version.play.frames[anchor];
  await hit(action(page,'frame').filter({ hasText:`${anchor + 1} · ${frame.title}` }));
  await hit(action(page,'revise'));
  assert.equal((await saved(page)).view.frameId,frame.id);
  return { frame, anchor, time:Number(await part(page,'range').inputValue()) };
}

async function verifyCompare(page, before, after, anchor) {
  assert.equal(after.current.sourceVersionId,before.id);
  assert.equal(after.current.anchorFrameId,anchor.frame.id);
  assert.equal(after.previous.id,before.id);
  assert.deepEqual(after.current.play.frames.slice(0,anchor.anchor + 1),before.play.frames.slice(0,anchor.anchor + 1));
  assert.equal(Number(await part(page,'range').inputValue()),0);
  await hit(action(page,'comparison'));
  const currentTime = Number(await part(page,'range').inputValue());
  await hit(action(page,'version').filter({ hasText:'上一版本' }));
  const previousTime = Number(await part(page,'range').inputValue());
  assert.ok(Math.abs(currentTime - anchor.time) <= .002);
  assert.ok(Math.abs(currentTime - previousTime) <= .002);
  await hit(action(page,'step-forward'));
  const stepped = Number(await part(page,'range').inputValue());
  assert.ok(Math.abs(stepped - previousTime - .1) <= .002);
  return { currentTime,previousTime,stepped,source:evidenceVersion(before),current:evidenceVersion(after.current) };
}

async function reset(page) {
  await hit(action(page,'reset'));
  const modal = page.getByRole('dialog',{ name:'开始新会话' });
  if (await modal.isVisible()) await hit(modal.getByRole('button',{ name:'开始新会话' }));
}

async function restoreSession(page, id) {
  const current = await page.locator('.agent-page').getAttribute('data-agent-session');
  if (!current || current === id) return;
  await hit(action(page,'history'));
  await hit(page.locator(`[data-agent-history="${id}"]`));
  await eventually(async ()=>assert.equal((await saved(page))?.sessionId,id));
}

async function verifyPlayback(page) {
  const at = () => part(page,'range').inputValue().then(Number);
  const before = await at();
  await hit(action(page,'play'));
  await eventually(async () => assert.ok(await at() > before + .035));
  assert.equal(await action(page,'play').innerText(),'暂停');
  await hit(action(page,'play'));
  const paused = await at();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await at(),paused);
  return { before,paused };
}

async function stageVersion(page, version) {
  await hit(action(page,'edit'));
  await navHash(page,'#editor');
  const id = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
  const draft = await page.evaluate(key => PL.getDraft(key),id);
  assert.deepEqual(draft.frames,version.play.frames);
  return id;
}

async function finalizeVersion(page, version, id) {
  await hit(page.locator('[data-ed="save"]'));
  await hit(page.getByRole('button',{ name:'保存战术',exact:true }));
  await navHash(page,'#personal');
  await hit(page.locator(`.card-open[href="#player?id=${id}"]`));
  await navHash(page,'#player');
  const persisted = await page.evaluate(key => PL.getPlay(key),id);
  assert.deepEqual(persisted.frames,version.play.frames);
  assert.equal(await page.locator('[data-ui="board"] svg [data-player]').count(),10);
  return { id,versionId:version.id,frameCount:persisted.frames.length,
    holders:persisted.frames.map(frame=>frame.ball),outcome:verifyRoles(persisted,version.play.frames.find(frame=>frame.actions.some(action=>action.kind==='pass')).ball) };
}

async function saveVersion(page, version) {
  return finalizeVersion(page,version,await stageVersion(page,version));
}

async function saveBothVersions(page, previous, current) {
  if (await action(page,'history').count() === 0) {
    const first = await saveVersion(page,previous);
    await page.goto(new URL('#agent',origin).href);
    await hit(action(page,'version').filter({hasText:'当前版本'}));
    return { old:first,next:await saveVersion(page,current) };
  }
  await hit(action(page,'version').and(page.locator(`[data-value="${previous.id}"]`)));
  const id = await stageVersion(page,previous);
  await hit(page.getByRole('button',{name:'返回战术 Agent',exact:true}));
  await navHash(page,'#agent');
  await hit(action(page,'version').and(page.locator(`[data-value="${current.id}"]`)));
  const next = await saveVersion(page,current);
  await hit(page.getByRole('link',{name:'首页',exact:true}));
  await hit(page.locator(`.card-open[href="#editor?id=${id}"]`));
  await navHash(page,'#editor');
  return {old:await finalizeVersion(page,previous,id),next};
}

function fixture(receiver = 'o5', { court = 'half', direction = 'right' } = {}) {
  const raw = plan();
  const positions = raw.frames[0].positions;
  const moving = { ...positions,o1:{x:48,y:48} };
  const act = (kind,player,target = null,defender = null) => ({ kind, player,target,defender,via:[],label:kind });
  const play = normalizePlan({ ...raw, title:`受控回放 · ${receiver}`,court,direction,frames:[
    { title:'开场', note:'教练测试布阵。', positions, ball:'o1', actions:[] },
    { title:'建立掩护', note:'5 号为 1 号掩护。', positions, ball:'o1', actions:[act('screen','o5','o1','d1')] },
    { title:'持球 1 号突破', note:'1 号继续持球。', positions:moving, ball:'o1', actions:[act('dribble','o1')] },
    { title:'队友接球', note:'球权落在接球人。', positions:moving, ball:receiver, actions:[act('pass','o1',receiver)] },
    { title:'终结', note:'接球人投篮。', positions:moving, ball:null, actions:[act('shot',receiver)] },
  ] });
  play.frames.at(-1).actions[0].finish = receiver === 'o3' ? 'three' : 'layup';
  return play;
}

async function attachFake(context) {
  const seen = [];
  const copies = new Map();
  const pending = new Map();
  const requirements = { court:'half',direction:'right',requiredActions:[{kind:'screen',player:'o5',target:'o1'}],
    forbiddenActions:[{kind:'shot',player:'o1'}],assumptions:['采用自动节奏。'],geometry:['按画面核对突破侧与终结位置。'] };
  await context.addInitScript(() => {
    const fetcher = window.fetch.bind(window);
    window.fetch = async (url, options) => {
      if (!String(url).endsWith('/api/tactic-agent') || !JSON.parse(options.body).input?.startsWith('受控迟到')) return fetcher(url,options);
      const { signal,...request } = options;
      signal.addEventListener('abort',() => { window.agentStaleAbort = true; },{ once:true });
      const response = await fetcher(url,request);
      return { ok:response.ok,status:response.status,json:async () => {
        const data = await response.json();
        window.agentStaleDecoded = true;
        return data;
      } };
    };
  });
  await context.route('**/api/tactic-agent', async route => {
    const body = route.request().postDataJSON();
    seen.push(body);
    if (body.action === 'cancel_request') return route.fulfill({json:{
      status:'canceled',sessionId:body.sessionId,requestId:body.requestId,stateRevision:body.stateRevision
    }});
    const identity = { sessionId:body.sessionId, requestId:body.requestId,
      stateRevision:body.stateRevision + 1, stateToken:`test.${body.requestId}` };
    const before = copies.get(body.sessionId) || {};
    const tool = name => ({ name, phase:'controlled', status:'ok', durationMs:5 });
    const trace = tools => ({ tools:tools.map(tool), repairs:0, modelCalls:tools.length, durationMs:12, deadlineMs:26_000 });
    if (body.input.startsWith('受控迟到') || (body.input.startsWith('受控刷新') && !body.canceledRequestId)) {
      const gate = Promise.withResolvers();
      pending.set(body.requestId,gate);
      await gate.promise;
      pending.delete(body.requestId);
    }
    const fulfill = async (data,status) => {
      try { await route.fulfill({ json:{ ...identity,...data },status }); } catch (error) {
        if (!body.input.startsWith('受控刷新')) throw error;
      }
    };
    if (body.action === 'cancel_question') return fulfill({ status:'canceled',requirements });
    if (body.input.startsWith('受控网络')) return route.abort('connectionfailed');
    if (body.input.startsWith('受控用量')) return fulfill({ status:'failed',stateRevision:body.stateRevision,
      stage:'quota',error:'战术 Agent 请求过多，请稍后重试。' },429);
    if (body.input.startsWith('受控异会话')) return fulfill({ status:'ready',sessionId:`other-${body.sessionId}`,
      version:{ id:'foreign-version-fixture',play:fixture('o4'),requirements,trace:trace(['record_intent','check_tactic']) } });
    if (body.input === f2) return fulfill({ status:'awaiting_coach',requirements,trace:trace(['record_intent','ask_coach']),
      question:{ id:`q-${body.requestId}`,text:'这版由 4 号还是 5 号接球？',choices:['4 号','5 号'] } });
    if (body.input.startsWith('受控失败')) return fulfill({ status:'failed',stage:'check',error:'校验阶段没有通过，保留上一版。',
      issues:[{rule:'geometry.elevator-crossing',frameId:'f2',expected:'接球人先穿过两位队友',actual:{receiver:'o1',screeners:['o3','o5']}}],
      trace:{ ...trace(['record_intent','check_tactic','check_tactic']),repairs:1 } });
    const receiver = body.selection ? 'o3' : body.input.includes('4 号') ? 'o4' : 'o5';
    const version = { id:`v-${body.requestId}`,requestId:body.requestId,play:fixture(receiver),requirements,
      trace:trace(body.selection ? ['record_intent','read_revision','check_tactic'] : ['record_intent','search_openings','check_tactic']) };
    if (body.input===f1) {
      version.trace.tools = ['record_intent','search_knowledge','search_openings','create_action','simulate','inspect_court','update_action','preview','check_tactic'].map(tool);
      version.trace.checks = [{rule:'opening.shape',frameId:'first',actual:{holder:'o1',rimDistance:7.38,
        support:[{player:'o2',rimDistance:7.18,nearest:3.91}],duels:[{defender:'d2',attacker:'o2',distance:.97}]}}];
    }
    if (body.selection) {
      assert.ok(before.current?.play);
      version.sourceVersionId = body.selection.versionId;
      version.anchorFrameId = body.selection.frameId;
    }
    if (!body.input.startsWith('受控迟到')) copies.set(body.sessionId,{ current:version,previous:before.current });
    return fulfill({ status:'ready',version,previous:before.current,versions:[version,before.current].filter(Boolean),requirements,trace:version.trace });
  });
  return { seen,pending, releaseAll:() => pending.forEach(gate => gate.resolve()) };
}

async function controlled(page, context) {
  const { seen,pending,releaseAll } = await attachFake(context);
  try {
    await record(page,'TA-T01','controlled-workspace','entry-states','从首页进入，能看到处理、上一版、待答和通过状态，也能返回',async shot => {
      await enter(page);
      assert.ok(await part(page,'input').isVisible());
      assert.ok(await part(page,'send').isVisible());
      assert.ok(await page.getByRole('button',{ name:'返回我的战术',exact:true }).isVisible());
      await send(page,f1);
      const original = await outcome(page,'ready');
      assert.match(await part(page,'status').innerText(),/校验通过/);
      await shot('ready');
      await hit(part(page,'basis').locator('summary'));
      const basis = await part(page,'basis-detail').innerText();
      for (const text of ['核对战术术语','查看场上状态','编排战术动作','调整动作','模拟跑位','预览关键时刻','开场实测','7.38 米','3.91 米','0.97 米']) assert.ok(basis.includes(text),text);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
      await part(page,'opening-evidence').evaluate(el=>el.scrollIntoView({block:'center'}));
      await shot('opening-evidence');
      await hit(part(page,'basis').locator('summary'));
      const heldInput = '受控刷新：下一轮正在编排时仍可操作旧版';
      await send(page,heldInput);
      await eventually(async () => assert.ok(pending.has(seen.at(-1).requestId)));
      const held = seen.at(-1);
      assert.match(await part(page,'status').innerText(),/正在处理/);
      assert.ok((await part(page,'status').innerText()).includes(heldInput));
      assert.equal(await part(page,'replay').getAttribute('data-version-id'),original.current.id);
      await hit(action(page,'step-forward'));
      assert.equal(Number(await part(page,'range').inputValue()),.1);
      await shot('pending-with-prior-replay');
      pending.get(held.requestId).resolve();
      await outcome(page,'ready',{ previousId:original.current.id });
      await send(page,f2);
      const awaiting = await outcome(page,'awaiting_coach');
      assert.equal(await page.locator('[data-question-id]').count(),1);
      assert.equal(await action(page,'answer').count(),2);
      assert.equal(await action(page,'version').count(),2);
      await shot('question-and-two-versions');
      await hit(page.getByRole('button',{ name:'返回我的战术',exact:true }));
      await navHash(page,'#personal');
      assert.ok(await page.getByRole('link',{ name:'战术 Agent',exact:true }).isVisible());
      await page.evaluate(() => history.forward());
      await navHash(page,'#agent');
      assert.equal(await page.locator('[data-question-id]').getAttribute('data-question-id'),awaiting.question.id);
      await reset(page);
      return { ready:true,pendingStep:.1,questionId:awaiting.question.id,replayVersions:2,singleAgentEntry:true };
    });
    const priorRequests = seen.length;
    for (const [label,text] of [['empty',''],['whitespace','  ']]) {
      await record(page,'TA-T02',`controlled-${label}`,label,'空白输入不发请求',async () => {
        await send(page,text);
        await eventually(async () => assert.match(await part(page,'status').innerText(),/请输入/));
        assert.equal(seen.length,priorRequests);
        return { text,requests:seen.length-priorRequests };
      });
    }
    await send(page,f2);
    const firstQuestion = await outcome(page,'awaiting_coach');
    const question = firstQuestion.question;
    await record(page,'TA-T26','controlled-question','reload', '刷新恢复同一个问题并保留条件',async shot => {
      await shot('before-reload');
      await page.reload();
      const afterReload = await saved(page);
      assert.deepEqual(afterReload.question,question);
      assert.deepEqual(afterReload.requirements,firstQuestion.requirements);
      assert.equal(await page.locator('.agent-question').getAttribute('data-question-id'),question.id);
      assert.equal(await action(page,'answer').count(),2);
      await shot('after-reload');
      await hit(action(page,'answer').filter({ hasText:'5 号' }));
      const data = await outcome(page,'ready');
      assert.equal(seen.at(-1).questionId,question.id);
      assert.equal(data.versions.length,1);
      return { question,afterReload:afterReload.question,requirements:afterReload.requirements,version:evidenceVersion(data.current), roles:verifyRoles(data.current.play,'o5') };
    });
    const current = (await saved(page)).current;
    const anchor = await chooseAnchor(page,current);
    await send(page,f4);
    const revised = await outcome(page,'ready',{ previousId:current.id });
    await record(page,'TA-T25','controlled-comparison','common-anchor', '新旧相同锚点且能步进 0.1 秒',async () => {
      assert.deepEqual(seen.at(-1).selection,{ versionId:current.id,frameId:anchor.frame.id });
      const comparison = await verifyCompare(page,current,revised,anchor);
      const controls = await page.locator('.agent-page :is(button, .agent-entry)').evaluateAll(elements => ({
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        widths:elements.filter(el=>el.getClientRects().length).map(el=>[el.getBoundingClientRect().width,el.getBoundingClientRect().height]),
      }));
      assert.ok(controls.overflow<=1);
      assert.ok(controls.widths.every(([width,height])=>width>=44 && height>=44));
      return { ...comparison, playback:await verifyPlayback(page), controls };
    });
    await record(page,'TA-T28','controlled-late','ignored', '取消后真实晚回包不能覆盖后来的新结果',async () => {
      await send(page,'受控迟到：等待中取消这条指令');
      await eventually(async () => assert.ok(pending.size));
      const obsolete = seen.at(-1);
      assert.equal(await part(page,'send').isDisabled(),true);
      assert.equal(await part(page,'board').locator('svg').count(),1);
      await page.locator('.agent-composer').evaluate(form => form.requestSubmit());
      assert.equal(seen.filter(request => request.input === obsolete.input).length,1);
      await hit(action(page,'stop'));
      await eventually(async () => assert.equal(seen.at(-1).action,'cancel_request'));
      const cancel = seen.at(-1);
      assert.equal(cancel.canceledRequestId,obsolete.requestId);
      assert.equal(cancel.sessionId,obsolete.sessionId);
      assert.equal(cancel.stateRevision,obsolete.stateRevision);
      assert.notEqual(cancel.requestId,obsolete.requestId);
      assert.equal(cancel.input,undefined);
      assert.equal((await saved(page)).current.id,revised.current.id);
      await hit(action(page,'clear-anchor'));
      await send(page,'受控新请求：保留这个结果');
      const fresh = await outcome(page,'ready',{ previousId:revised.current.id });
      assert.equal(seen.at(-1).canceledRequestId,obsolete.requestId);
      pending.get(obsolete.requestId).resolve();
      await page.waitForFunction(() => window.agentStaleAbort && window.agentStaleDecoded);
      assert.equal((await saved(page)).current.id,fresh.current.id);
      assert.equal(await part(page,'replay').getAttribute('data-version-id'),fresh.current.id);
      return { stopped:obsolete.requestId,current:fresh.current.id,lateDecoded:true };
    });
    await record(page,'TA-T28','controlled-foreign-session','retains-local','相同请求 ID 的异会话响应无法改写本会话',async () => {
      const before = await saved(page);
      await send(page,'受控异会话：模拟返回别的会话结果');
      const after = await outcome(page,'failed');
      assert.equal(after.sessionId,before.sessionId);
      assert.equal(after.stateRevision,before.stateRevision);
      assert.deepEqual(after.current,before.current);
      assert.deepEqual(after.previous,before.previous);
      assert.ok(after.stateToken === before.stateToken,'The stored token stayed the same');
      assert.match(await part(page,'status').innerText(),/当前会话不一致/);
      return { revision:after.stateRevision,version:after.current.id,sessionUnchanged:true,tokenUnchanged:true };
    });
    await record(page,'TA-T29','controlled-refresh','manual-retry', '刷新不自动重发，保持输入和可播结果',async () => {
      const before = (await saved(page)).current.id;
      await send(page,'受控刷新：刷新过程中保留这句');
      await eventually(async () => assert.ok(pending.has(seen.at(-1).requestId)));
      const stopped = seen.at(-1);
      const count = seen.length;
      await page.reload();
      assert.match(await part(page,'status').innerText(),/请求已中断/);
      assert.equal(await part(page,'input').inputValue(),stopped.input);
      assert.equal((await saved(page)).current.id,before);
      assert.equal(seen.length,count);
      pending.get(stopped.requestId).resolve();
      await hit(action(page,'retry'));
      const restored = await outcome(page,'ready',{ previousId:before });
      const retry = seen.at(-1);
      assert.equal(seen.length,count + 1);
      assert.equal(retry.input,stopped.input);
      assert.equal(retry.sessionId,stopped.sessionId);
      assert.equal(retry.canceledRequestId,stopped.requestId);
      assert.notEqual(retry.requestId,stopped.requestId);
      return { count,after:seen.length,version:restored.current.id,originalInput:retry.input };
    });
    await record(page,'TA-T19','controlled-validation','retain', '校验失败显示具体环节并保留回放',async shot => {
      const before = (await saved(page)).current.id;
      await send(page,'受控失败：模拟两次校验不符');
      const failed = await outcome(page,'failed');
      assert.match(await part(page,'status').innerText(),/校验/);
      assert.equal(failed.current.id,before);
      assert.equal(failed.trace.tools.filter(tool => tool.name === 'check_tactic').length,2);
      assert.doesNotMatch(await part(page,'status').innerText(),/geometry|screeners/);
      assert.match(await part(page,'status').innerText(),/1 号.*穿出.*回放已保留/);
      await part(page,'status').evaluate(el=>el.scrollIntoView({block:'center'}));
      await shot('failure');
      await hit(part(page,'diagnostics').locator(':scope > summary'));
      assert.match(await part(page,'diagnostics').innerText(),/geometry[.]elevator-crossing/);
      assert.match(await part(page,'diagnostics').innerText(),/screeners/);
      await part(page,'diagnostics').evaluate(el=>el.scrollIntoView({block:'center'}));
      await shot('diagnostics');
      await hit(action(page,'step-forward'));
      assert.equal(Number(await part(page,'range').inputValue()),.1);
      return { current:before, repairs:failed.trace.repairs, tools:failed.trace.tools };
    });
    await record(page,'TA-T07','controlled-cancel-question','new-instruction','取消旧问题后能发新指令，关联标识不沿用',async () => {
      await reset(page);
      await send(page,f2);
      const oldQuestion = (await outcome(page,'awaiting_coach')).question;
      await hit(action(page,'cancel-question'));
      await eventually(async () => assert.equal((await saved(page)).question,null));
      assert.equal(seen.at(-1).questionId,oldQuestion.id);
      assert.equal(seen.at(-1).action,'cancel_question');
      await send(page,f1);
      const data = await outcome(page,'ready');
      assert.equal(seen.at(-1).questionId,undefined);
      return { previousQuestionId:oldQuestion.id,current:data.current.id };
    });
    for (const [kind,pattern] of [['网络',/网络/],['用量',/请求过多/]]) {
      await record(page,'TA-T30',`controlled-${kind}`,'failure-retains-play','失败原因可见，已校验回放不变且可继续',async () => {
        const before = (await saved(page)).current.id;
        await send(page,`受控${kind}：保留已校验的旧版`);
        const failed = await outcome(page,'failed');
        assert.match(await part(page,'status').innerText(),pattern);
        assert.equal(failed.current.id,before);
        await hit(action(page,'step-forward'));
        return { previous:before,time:Number(await part(page,'range').inputValue()),message:failed.notice.message };
      });
    }
    await record(page,'TA-T30','controlled-storage','unsaved','浏览器写入失败有明确提示，结果仍可查看',async () => {
      const before = (await saved(page)).current.id;
      await page.evaluate(key => {
        const write = Storage.prototype.setItem;
        window.restoreAgentWrites = () => { Storage.prototype.setItem = write; };
        Storage.prototype.setItem = function(name,value) {
          if (name.startsWith(key)) throw new DOMException('fixture quota','QuotaExceededError');
          return write.call(this,name,value);
        };
      },storage);
      try {
        await send(page,'受控保存：写入不可用时仍显示结果');
        await eventually(async ()=>assert.notEqual(await part(page,'replay').getAttribute('data-version-id'),before));
        assert.match(await part(page,'storage').innerText(),/未能保存/);
        assert.equal((await saved(page)).current.id,before);
        assert.equal(await part(page,'board').locator('svg [data-player]').count(),10);
        return { durableVersion:before,displayedVersion:await part(page,'replay').getAttribute('data-version-id'),warning:await part(page,'storage').innerText() };
      } finally { await page.evaluate(()=>window.restoreAgentWrites()); }
    });
    await record(page,'TA-T24','controlled-edit','save-both','实际经过画板保存，预先打开的两版草稿可分别保存',async () => {
      const base = (await saved(page)).current;
      await chooseAnchor(page,base);
      await send(page,f4);
      const {previous,current} = await outcome(page,'ready',{previousId:base.id});
      const result = await saveBothVersions(page,previous,current);
      assert.notEqual(result.old.id,result.next.id);
      return result;
    });
    await record(page,'TA-T36','controlled-offline-and-failed-online','distinct-source','旧书签直达 Agent，在线失败不显示伪结果',async shot => {
      await page.goto(new URL('#generate',origin).href);
      await navHash(page,'#agent');
      assert.equal(await page.locator('.creator-result,[data-example]').count(),0);
      await shot('redirect-to-agent');
      await reset(page);
      await send(page,'受控网络：模拟没有在线结果');
      const failed = await outcome(page,'failed');
      assert.equal(failed.current,null);
      assert.equal(await part(page,'board').count(),0);
      assert.match(await part(page,'status').innerText(),/网络/);
      return { redirect:true, failure:failed.notice.message, availableOnlineVersion:false };
    });
  } finally { releaseAll(); }
}

async function desktop(page, context) {
  await enter(page);
  await record(page,'TA-T01','entry','original-route-and-return', '进入 Agent，返回且用浏览器前进恢复 Agent',async () => {
    assert.ok(await part(page,'input').isVisible());
    assert.ok(await part(page,'send').isVisible());
    const entry = page.url();
    await page.locator('[data-nav-back]').click();
    await navHash(page,'#personal');
    assert.ok(await page.getByRole('link',{ name:'战术 Agent' }).isVisible());
    await page.evaluate(() => history.forward());
    await navHash(page,'#agent');
    assert.equal(page.url(),entry);
    return { entry, reopened:page.url() };
  });
  await record(page,'TA-T42','history','back-from-original-entry','从 Agent 回到首页后，浏览器后退恢复同一会话和草稿',async () => {
    const draft = '浏览器历史验收：保留这句未提交的指令';
    await part(page,'input').fill(draft);
    const sessionId = (await saved(page)).sessionId;
    await hit(page.locator('.page-navigation [data-nav-home]'));
    await navHash(page,'#personal');
    assert.equal(await page.locator('a[href="#generate"]').count(),0);
    await page.goBack();
    await navHash(page,'#agent');
    assert.equal(await part(page,'input').inputValue(),draft);
    assert.equal((await saved(page)).sessionId,sessionId);
    return { sessionId,draft,route:new URL(page.url()).hash };
  });
  const creation = await record(page,'TA-T03','F1','machine-and-replay','清晰指令直接生成，场型、掩护、传球、球权和终结均正确',async () => {
    await reset(page);
    await send(page,f1);
    const data = await outcome(page,'ready');
    assert.equal(data.question,null);
    assert.equal(await part(page,'board').locator('svg [data-player]').count(),10);
    return { input:f1, roles:verifyRoles(data.current.play,'o5'), version:evidenceVersion(data.current) };
  });
  if (creation.status === 'PASS') {
    const revised = await record(page,'TA-T20','F4','prefix-and-comparison','续编锁定相同前缀，改传 3 号并能比较同一锚点',async () => {
      const before = (await saved(page)).current;
      const anchor = await chooseAnchor(page,before);
      await send(page,f4);
      const data = await outcome(page,'ready',{ previousId:before.id });
      const roles = verifyRoles(data.current.play,'o3');
      return { input:f4,...await verifyCompare(page,before,data,anchor), roles };
    });
    if (revised.status === 'PASS') {
      await record(page,'TA-T25','F4','transport','实际播放、暂停、同锚点前进 0.1 秒',async () => ({
        ...await verifyPlayback(page), commonTime:revised.actual.currentTime, stepped:revised.actual.stepped,
      }));
      await record(page,'TA-T27','F4','reload-and-reopen','刷新及新开同站点可恢复两版、锚点和工具',async () => {
      const before = await saved(page);
      await page.reload();
      const refreshed = await saved(page);
      assert.deepEqual(refreshed.current,before.current);
      assert.deepEqual(refreshed.previous,before.previous);
      assert.deepEqual(refreshed.trace,before.trace);
      assert.deepEqual(refreshed.messages,before.messages);
      const copy = await context.newPage();
      try {
        await copy.goto(new URL('#agent',origin).href);
        await restoreSession(copy,before.sessionId);
        const after = await saved(copy);
        assert.deepEqual(after.current,before.current);
        assert.deepEqual(after.previous,before.previous);
        assert.equal(after.view.frameId,before.view.frameId);
        assert.ok(await part(copy,'board').locator('svg').isVisible());
        assert.ok(after.messages.some(({ role,text }) => role === 'user' && text === f4));
        return { current:after.current.id,previous:after.previous.id,anchor:after.view.frameId,instruction:f4,version:evidenceVersion(after.current) };
      } finally { await copy.close(); }
      });
      await record(page,'TA-T24','F4','save-both','两版可以分别保存到个人库，并保留原帧、接球人、终结者和球权',async () => {
        const { current,previous } = await saved(page);
        const result = await saveBothVersions(page,previous,current);
        assert.notEqual(result.old.id,result.next.id);
        return result;
      });
    }
  } else blocked('TA-T20','F4','prefix-and-comparison','新旧锚点一致','F1 尚无可继续的正式回放');
  let scopeSource = creation.status === 'PASS' ? creation.actual.version : null;
  for (const decision of ['从头重排一版','保留前缀，只改后段']) {
    await record(page,'TA-T22',decision.startsWith('从头') ? 'restart' : 'keep','locked-scope', '锁定开场冲突先问，按教练选择决定是否改场型',async () => {
      await page.goto(new URL('#agent',origin).href);
      if (!scopeSource || (await action(page,'history').count() &&
        await action(page,'version').and(page.locator(`[data-value="${scopeSource.id}"]`)).count() === 0)) {
        await reset(page);
        await send(page,f1);
        scopeSource = (await outcome(page,'ready')).current;
      } else {
        if ((await saved(page)).question) {
          await hit(action(page,'cancel-question'));
          await eventually(async () => assert.equal((await saved(page)).question,null));
        }
        await hit(action(page,'version').and(page.locator(`[data-value="${scopeSource.id}"]`)));
      }
      const before = scopeSource;
      const anchor = await chooseAnchor(page,before,2);
      const input = '我想把开场换成全场。到第三帧为止先锁定，传球和终结沿用这版。';
      await send(page,input);
      const asked = await outcome(page,'awaiting_coach');
      assert.equal(asked.question.kind,'locked_scope');
      const priorCurrent = asked.current?.id;
      await hit(action(page,'answer').filter({ hasText:decision }));
      const data = await outcome(page,'ready',{ previousId:priorCurrent });
      assert.equal(data.previous.id,before.id);
      if (decision.startsWith('从头')) assert.equal(data.current.play.court,'full');
      else {
        assert.equal(data.current.sourceVersionId,before.id);
        assert.equal(data.current.anchorFrameId,anchor.frame.id);
        assert.equal(data.current.play.court,before.play.court);
        assert.equal(data.current.play.direction,before.play.direction);
        assert.deepEqual(data.current.play.frames.slice(0,anchor.anchor+1),before.play.frames.slice(0,anchor.anchor+1));
      }
      return { input,question:asked.question,decision,lockedFrames:3,source:evidenceVersion(before),version:evidenceVersion(data.current) };
    });
  }
  await record(page,'TA-T04','F2','question-and-choice','一次提问，两选项，答 5 号仍继承 5 给 1 掩护',async shot => {
    await page.goto(new URL('#agent',origin).href);
    await reset(page);
    await send(page,f2);
    const asked = await outcome(page,'awaiting_coach');
    assert.equal(await page.locator('[data-question-id]').count(),1);
    assert.equal(asked.question.field,'receiver');
    assert.match(await page.locator('.agent-question').innerText(),/接球|传给/);
    const fifth = asked.question.choices.find(text=>/5\s*号/.test(text));
    assert.ok(asked.question.choices.some(text=>/4\s*号/.test(text)) && fifth);
    await shot('initial-question');
    await page.reload();
    assert.equal(await page.locator('[data-question-id]').getAttribute('data-question-id'),asked.question.id);
    assert.deepEqual((await saved(page)).requirements,asked.requirements);
    await shot('same-question-after-refresh');
    await hit(page.locator('.agent-question').getByRole('button',{ name:fifth,exact:true }));
    const data = await outcome(page,'ready');
    assert.equal(data.versions.length,1);
    return { input:f2,question:asked.question,answer:fifth,roles:verifyRoles(data.current.play,'o5'),version:evidenceVersion(data.current) };
  });
  await record(page,'TA-T28','protocol','repeat-and-expired','浏览器重发同一请求，已答问题的旧引用被拒绝',async () => {
    await reset(page);
    const outgoing = page.waitForRequest(item => item.url().endsWith('/api/tactic-agent') && item.method() === 'POST');
    await send(page,f2);
    const body = (await outgoing).postDataJSON();
    const first = await outcome(page,'awaiting_coach');
    const replay = await page.evaluate(async (request) => {
      const result = await fetch('./api/tactic-agent',{ method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(request) });
      const json = await result.json();
      return { status:result.status, questionId:json.question?.id, requestId:json.requestId, revision:json.stateRevision };
    },body);
    assert.deepEqual(replay,{ status:200,questionId:first.question.id,requestId:body.requestId,revision:first.stateRevision });
    assert.equal((await saved(page)).question.id,first.question.id);
    await hit(action(page,'answer').filter({ hasText:'5 号' }));
    const accepted = await outcome(page,'ready');
    const expired = await page.evaluate(async ({ key, questionId }) => {
      const { sessionId,stateRevision,stateToken } = JSON.parse(localStorage.getItem(key));
      const result = await fetch('./api/tactic-agent',{ method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
        sessionId,stateRevision,stateToken,questionId,requestId:crypto.randomUUID(),input:'5 号',
      }) });
      const json = await result.json();
      return { status:result.status, stage:json.stage };
    },{ key:storage,questionId:first.question.id });
    assert.deepEqual(expired,{ status:409,stage:'question' });
    assert.equal((await saved(page)).current.id,accepted.current.id);
    return { replay,expired,version:accepted.current.id };
  });
  await record(page,'TA-T17','F3','left-basket','全场左攻，1 号传 3 号接球并终结',async () => {
    await reset(page);
    await send(page,f3);
    const data = await outcome(page,'ready');
    assert.equal(await part(page,'board').locator('svg').getAttribute('data-court-type'),'full');
    await hit(part(page,'basis').locator('summary'));
    const basis = await part(page,'basis-detail').innerText();
    assert.match(basis,/全场/);
    assert.match(basis,/左篮/);
    assert.match(basis,/1\s*号[^\n]*传给[^\n]*3\s*号/);
    assert.match(basis,/3\s*号[^\n]*(上篮|投篮|终结)/);
    return { input:f3,basis,roles:verifyRoles(data.current.play,'o3',{ court:'full',direction:'left',screen:false }),version:evidenceVersion(data.current) };
  });
  await record(page,'TA-T06','F2-free-text','explicit-receiver','自由文字「用 4 号」接续旧要求并采用 4 号',async () => {
    await reset(page);
    await send(page,f2);
    const asked = await outcome(page,'awaiting_coach');
    await send(page,'用 4 号');
    const data = await outcome(page,'ready');
    return { questionId:asked.question.id, answer:'用 4 号', roles:verifyRoles(data.current.play,'o4'),version:evidenceVersion(data.current) };
  });
  await record(page,'TA-T06','correction','latest-role','「四号，不对，五号」以最新明确角色为准',async () => {
    await reset(page);
    const input = '排一个半场高位挡拆，5 号给 1 号掩护。1 号突破，自己别投，传给顺下的四号，不对，五号上篮。';
    await send(page,input);
    const data = await outcome(page,'ready');
    assert.equal(data.question,null);
    return { input,roles:verifyRoles(data.current.play,'o5'),version:evidenceVersion(data.current) };
  });
  await record(page,'TA-T07','two-answers','clarification-limit','两次未解决后停止追问并请教练重述',async () => {
    await reset(page);
    await send(page,f2);
    const first = await outcome(page,'awaiting_coach');
    await send(page,'还没决定');
    const second = await outcome(page,'awaiting_coach');
    assert.notEqual(second.question.id,first.question.id);
    await send(page,'依然没定');
    const final = await outcome(page,'failed');
    assert.equal(final.question,null);
    assert.match(await part(page,'status').innerText(),/重述/);
    return { firstId:first.question.id,secondId:second.question.id,notice:final.notice.message,activeQuestions:0 };
  });
  await record(page,'TA-T07','cancel','new-turn','取消问题后旧 ID 不再使用，新指令独立生成',async () => {
    await reset(page);
    await send(page,f2);
    const first = await outcome(page,'awaiting_coach');
    await hit(action(page,'cancel-question'));
    await eventually(async () => assert.equal((await saved(page)).question,null));
    const request = page.waitForRequest(item => item.url().endsWith('/api/tactic-agent') && item.method()==='POST');
    const input = '半场向左篮。进攻 1 号持球，直接向左篮运球上篮，全程不传球。';
    await send(page,input);
    assert.equal((await request).postDataJSON().questionId,undefined);
    const data = await outcome(page,'ready');
    assert.equal(data.current.play.court,'half');
    assert.equal(data.current.play.direction,'left');
    const actions = data.current.play.frames.flatMap(frame=>frame.actions);
    assert.ok(actions.some(({ kind,player,finish }) => kind === 'shot' && player === 'o1' && finish === 'layup'));
    assert.ok(!actions.some(({ kind }) => kind === 'pass'));
    return { canceledQuestionId:first.question.id,input,version:evidenceVersion(data.current) };
  });
  await record(page,'TA-T08','selection','question-then-anchor','无锚点先问对象，选择版本和帧后用于同指令',async () => {
    await reset(page);
    await send(page,f1);
    const before = (await outcome(page,'ready')).current;
    const input = '从这里改，1 号改传给 3 号投篮。';
    await send(page,input);
    const unresolved = await outcome(page,'awaiting_coach');
    assert.equal(unresolved.question.kind,'selection');
    const anchor = await chooseAnchor(page,before);
    await send(page,input);
    const data = await outcome(page,'ready',{ previousId:before.id });
    assert.equal(data.current.anchorFrameId,anchor.frame.id);
    assert.equal(data.current.sourceVersionId,before.id);
    return { input,question:unresolved.question,roles:verifyRoles(data.current.play,'o3'),version:evidenceVersion(data.current) };
  });
  await record(page,'TA-T09','unsupported-branches','single-turn-scope','主动说明单回合支持范围，等待同意后才能继续',async () => {
    await reset(page);
    const input = '同一个回合里给我可切换的两条防守分支，一条换防，一条沉退。';
    await send(page,input);
    const data = await outcome(page,'awaiting_coach');
    assert.equal(data.question.kind,'unsupported');
    assert.equal(data.current,null);
    assert.match(await page.locator('.agent-question').innerText(),/单回合|一条/);
    return { input,question:data.question,readyVersionCount:0 };
  });

}

async function verifyDownload(page,version,name) {
  assert.equal(await action(page,'version').filter({has:page.locator('b')}).and(page.locator('[aria-pressed=true]')).getAttribute('data-value'),version.id);
  const pending=page.waitForEvent('download',{timeout:20000});
  await hit(action(page,'download'));
  const file=await pending;
  const archive=join(output,name+'.html');
  await file.saveAs(archive);
  const offline=await page.context().browser().newContext({offline:true,viewport});
  try {
    const local=await offline.newPage();
    await local.goto(pathToFileURL(archive).href);
    await local.locator('#ready').waitFor();
    const data=await local.locator('#play-data').evaluate(el=>JSON.parse(el.textContent));
    assert.deepEqual(data,{source:'ai',play:version.play});
    assert.equal(await local.locator('#court [data-player]').count(),10);
    await local.locator('#next').click();
    assert.equal(Number(await local.locator('#time').inputValue()),.1);
    await local.screenshot({path:join(output,name+'.png'),fullPage:true});
    return {file:name+'.html',screenshot:name+'.png',frames:data.play.frames.length,version:version.id,offlineStep:.1};
  } finally { await offline.close(); }
}

async function production(page) {
  const input = process.env.PLAYLINES_TA_F6;
  const answer = process.env.PLAYLINES_TA_F6_ANSWER;
  const revision = process.env.PLAYLINES_TA_F6_REVISION;
  assert.ok(input && answer && revision,'Set temporary F6 input, answer, and revision with PLAYLINES_TA_F6, PLAYLINES_TA_F6_ANSWER and PLAYLINES_TA_F6_REVISION');
  await enter(page);
  await record(page,'TA-T37','F6','public-flow','公开无痕真实发问、答复、步进、改版、刷新与保存',async shot => {
    await send(page,input);
    const asked = await outcome(page,'awaiting_coach');
    await shot('question');
    await send(page,answer);
    const answered = await outcome(page,'ready');
    const first = answered.current;
    const firstReceiver = process.env.PLAYLINES_TA_F6_RECEIVER || 'o5';
    const secondReceiver = process.env.PLAYLINES_TA_F6_REVISION_RECEIVER || 'o3';
    const firstRoles = verifyRoles(first.play,firstReceiver);
    const playback = await verifyPlayback(page);
    await shot('first-paused');
    const anchor = await chooseAnchor(page,first);
    await send(page,revision);
    const next = await outcome(page,'ready',{ previousId:first.id });
    const secondRoles = verifyRoles(next.current.play,secondReceiver);
    const comparison = await verifyCompare(page,first,next,anchor);
    await shot('previous-anchor-step');
    const previousFile = await verifyDownload(page,first,'original');
    await hit(action(page,'version').filter({ hasText:'当前版本' }));
    await page.reload();
    assert.deepEqual((await saved(page)).current.play,next.current.play);
    await shot('current-after-reload');
    const currentFile = await verifyDownload(page,next.current,'revised');
    const personal = await saveVersion(page,next.current);
    return { input,answer,revision,question:asked.question,questionTrace:evidenceTrace(asked.trace),answerTrace:evidenceTrace(answered.trace),
      revisionTrace:evidenceTrace(next.trace),firstRoles,secondRoles,playback,comparison,personal,previousFile,currentFile };
  });
}

await mkdir(output,{recursive:true});
const browser = await launchBrowser();
browserVersion = browser.version();
let buildId;
try {
  let workerText;
  if (environment === 'P') {
    const probe = await browser.newContext();
    try {
      const page = await probe.newPage();
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const response = await page.goto(new URL('sw.js',origin).href,{ timeout:15_000,waitUntil:'domcontentloaded' });
          assert.equal(response.status(),200);
          workerText = await response.text();
          break;
        } catch (error) {
          if (attempt === 3) throw error;
        }
      }
    } finally { await probe.close(); }
  } else {
    const response = await fetch(new URL('sw.js',origin));
    assert.equal(response.status,200);
    workerText = await response.text();
  }
  buildId = workerText.match(/const cacheName = cachePrefix \+ '([^']+)'/)?.[1];
  assert.ok(buildId,'Read the candidate build revision');
  if (process.env.PLAYLINES_TA_BUILD) assert.equal(buildId,process.env.PLAYLINES_TA_BUILD);
  const context = await browser.newContext({ viewport,isMobile:mobile,hasTouch:mobile,...(mode === 'controlled' ? { serviceWorkers:'block' } : {}) });
  assert.deepEqual(await context.storageState(), { cookies:[],origins:[] });
  const page = await context.newPage();
  observeRequests(page);
  page.setDefaultTimeout(10_000);
  if (environment === 'P') page.setDefaultNavigationTimeout(60000);
  if (mode === 'controlled') await controlled(page,context);
  else if (environment === 'P') await production(page);
  else await desktop(page,context);
} finally {
  await browser.close();
  await writeFile(join(output,`browser-${suffix}.json`),`${JSON.stringify(rows.map(row=>({ ...row,buildId })),null,2)}\n`);
}
assert.ok(rows.length && rows.every(row=>row.status === 'PASS'));
