import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { httpHost, localApp, project } from '../court-host.mjs';
import { plan } from '../model-fixture.mjs';
import { launchBrowser } from '../playwright.mjs';

const output = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/tactic-agent/current');
const manifest = JSON.parse(await readFile(join(output, 'candidate.json'), 'utf8'));
const commit = process.env.PLAYLINES_TA_COMMIT || manifest.commit;
const build = process.env.PLAYLINES_TA_BUILD || manifest.build;
const withSearch = '半场向右篮。参考已审核的挡拆教学开场，1 号传给 2 号结束。';
const withoutSearch = '半场向右篮。使用自编开局，1 号传给 2 号结束。';
const labels = { passed:'通过', failed:'失败', rejected:'已拒绝' };
const viewport = { width:1440,height:900 };
const modelRequests = [];
let fixtureFailure;

function candidate(receiver = 'o2') {
  const draft = plan();
  const frames = draft.frames.map((frame,index) => ({ ...frame,id:`basis-${index}`,t:index }));
  frames[2].ball = receiver;
  frames[2].actions[0].target = receiver;
  return { ...draft,mode:'create',frames };
}

const model = await httpHost(async (request,response) => {
  try {
    assert.equal(request.method,'POST');
    assert.equal(request.url,'/responses');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks));
    assert.equal(payload.model,'deepseek-flash');
    const current = JSON.parse(payload.input[0].content).current;
    const searched = current.text === withSearch;
    assert.ok(searched || current.text === withoutSearch);
    const prior = payload.input.filter(item=>item.type === 'function_call_output');
    const compilation = payload.input.find(item=>item.role === 'developer');
    const step = prior.length + Number(Boolean(compilation));
    if (compilation) {
      const { mode, requirements, blocker } = JSON.parse(compilation.content);
      assert.equal(mode,'create');
      assert.equal(blocker,null);
      assert.deepEqual(requirements.requiredActions,[{ kind:'pass',player:'o1',target:'o2' }]);
      assert.ok(!payload.input.some(item=>item.name === 'record_intent'));
    }
    let name;
    let args;
    if (step === 0) {
      name = 'record_intent';
      args = { operation:'create', assumptions:[], unresolved:[], constraints:[
        { field:'court',value:'half',messageId:current.id,quote:'半场' },
        { field:'direction',value:'right',messageId:current.id,quote:'向右篮' },
        { field:'required_action',value:{ kind:'pass',player:'o1',target:'o2' },messageId:current.id,quote:'1 号传给 2 号' },
      ] };
    } else if (searched && step === 1) {
      name = 'search_openings';
      args = { family:'挡拆',court:'half',direction:'right',roles:{ ball:'o1' } };
    } else {
      name = 'check_tactic';
      if (searched && step === 2) {
        const { matches } = JSON.parse(prior.at(-1).output);
        assert.ok(matches.length >= 1 && matches.length <= 3);
        assert.ok(matches.every(match=>match.id && match.sourceVersion));
        args = candidate('o3');
      } else if (searched && step === 3) {
        const result = JSON.parse(prior.at(-1).output);
        assert.equal(result.passed,false);
        assert.ok(result.issues.some(issue=>issue.rule === 'constraint.required' && issue.expected?.target === 'o2' && issue.actual?.target === 'o3'));
        args = candidate();
      } else {
        assert.equal(searched,false);
        assert.equal(step,1);
        args = candidate();
      }
    }
    const allowed = payload.tools.map(tool=>tool.name);
    assert.ok(allowed.includes(name), `Fixture step ${step} expected ${name}; actual allowed tools ${allowed.join(', ')}`);
    modelRequests.push({ variant:searched ? 'with-search-and-repair' : 'without-search-or-repair',step,model:payload.model,tool:name });
    response.writeHead(200,{ 'content-type':'application/json' }).end(JSON.stringify({ status:'completed',output:[{
      type:'function_call',call_id:`basis-${step}`,name,arguments:JSON.stringify(args),
    }] }));
  } catch (error) {
    fixtureFailure = error;
    response.writeHead(500).end();
  }
});

const checkout = await mkdtemp(join(tmpdir(),'playlines-agent-basis-'));
let app;
let browser;
await mkdir(join(output,'browser-basis'),{ recursive:true });
await mkdir(join(output,'checks'),{ recursive:true });
const png = name => `browser-basis/${name}.png`;
const reportPath = 'browser-basis/results.json';
try {
  const archive = execFileSync('git',['archive',commit],{ cwd:project,maxBuffer:32_000_000 });
  execFileSync('tar',['-xf','-','-C',checkout],{ input:archive });
  app = await localApp({ cwd:checkout, model:model.url });
  const worker = await (await fetch(`${app.url}/sw.js`)).text();
  assert.equal(worker.match(/const cacheName = cachePrefix \+ '([^']+)'/)?.[1],build);
  browser = await launchBrowser();
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${app.url}/#generate`);
  await page.getByRole('link',{ name:'战术 Agent',exact:true }).click();
  assert.equal(await page.locator('meta[name="playlines-build"]').getAttribute('content'),build);

  async function run(input, variant, expected, repair) {
    const wait = page.waitForResponse(response=>response.url() === `${app.url}/api/tactic-agent` && response.request().method()==='POST');
    await page.locator('[data-agent="input"]').fill(input);
    await page.getByRole('button',{ name:'发送',exact:true }).click();
    const response = await wait;
    const result = await response.json();
    if (fixtureFailure) throw fixtureFailure;
    assert.equal(response.status(),200);
    assert.equal(result.status,'ready',result.error);
    assert.deepEqual(result.trace.tools.map(({ name,status })=>[name,status]),expected);
    assert.equal(result.trace.repairs,repair);
    assert.equal(result.trace.modelCalls,expected.length);
    assert.equal(result.version.play.frames[2].ball,'o2');
    assert.equal(result.version.play.frames[2].actions[0].target,'o2');
    await page.waitForFunction(id=>document.querySelector('[data-agent="replay"]')?.dataset.versionId===id,result.version.id);
    const details = page.locator('[data-agent="basis"]');
    if (await details.getAttribute('open') === null) await details.locator('summary').click();
    const rows = await details.locator('ol > li').evaluateAll(nodes=>nodes.map(node=>({
      name:node.querySelector(':scope > code').textContent,
      text:node.innerText,
    })));
    assert.deepEqual(rows.map(row=>row.name),expected.map(([name])=>name));
    for (const [index,tool] of result.trace.tools.entries()) {
      assert.ok(Number.isFinite(tool.durationMs) && tool.durationMs >= 0);
      assert.ok(rows[index].text.includes(labels[tool.status]));
      assert.ok(rows[index].text.includes(`${tool.durationMs} 毫秒`));
      if (tool.code === 'DRAFT_CHECK_FAILED') assert.ok(rows[index].text.includes('constraint.required'));
      for (const match of tool.matches || []) {
        assert.ok(rows[index].text.includes(match.title));
        assert.ok(rows[index].text.includes(match.sourceVersion));
      }
    }
    const visible = await details.innerText();
    assert.ok(visible.includes(`用时 ${result.trace.durationMs} 毫秒`));
    assert.ok(result.trace.durationMs >= 0 && result.trace.durationMs <= result.trace.deadlineMs);
    if (repair) assert.match(visible,/修稿 1 次/);
    else assert.doesNotMatch(visible,/修稿|检索教学开场|search_openings/);
    const finalFrame = page.locator('[data-agent-action="frame"]').last();
    await finalFrame.click();
    assert.equal(await page.locator('[data-agent="possession"]').innerText(),'进攻 2 号持球');
    const screenshot = png(variant);
    await page.screenshot({ path:join(output,screenshot),fullPage:true });
    return { input, variant, versionId:result.version.id, status:result.status, trace:result.trace, rows, visible,
      finalHolder:result.version.play.frames[2].ball, screenshot };
  }

  const searched = await run(withSearch,'with-search-and-repair',[
    ['record_intent','passed'],['search_openings','passed'],['check_tactic','failed'],['check_tactic','passed'],
  ],1);
  await page.getByRole('button',{ name:'取消锚点',exact:true }).click();
  const immediate = await run(withoutSearch,'without-search-or-repair',[['record_intent','passed'],['check_tactic','passed']],0);
  assert.notEqual(searched.versionId,immediate.versionId);
  assert.equal(modelRequests.length,6);
  assert.deepEqual(errors,[]);
  const report = { commit,build,environmentId:'D',browser:browser.version(),viewport,modelMode:'controlled Responses fixture (loopback)',
    scopes:['actual candidate HTTP','actual program tools','actual Chrome UI'],modelRequests,searched,immediate };
  await writeFile(join(output,reportPath),`${JSON.stringify(report,null,2)}\n`);
  const checks = [
    ['real_search_repair','真实执行检索，拒绝传给 3 号的初稿，仅修一次后发布 2 号接球版本',searched],
    ['no_search_repair','直接通过的一轮没有检索或修稿步骤',immediate],
    ['summary_matches','两轮生成依据与服务端工具名、顺序、检索来源及修稿次数一致',{ searched:searched.rows,immediate:immediate.rows }],
    ['timing_and_status','两轮各工具和总耗时、通过或失败状态在页面可见并与服务器一致',{ searched:searched.trace,immediate:immediate.trace }],
  ];
  const records = checks.map(([checkpointId,expected,actual])=>({ caseId:'TA-T35',environmentId:'D',variantId:'default',checkpointId,
    status:'PASS',expected,actual,evidence:[reportPath,searched.screenshot,immediate.screenshot] }));
  await writeFile(join(output,'checks/browser-basis.json'),`${JSON.stringify({ commit,build,records },null,2)}\n`);
  console.log(`PASS TA-T35 D ${build} 4/4 checkpoints; six controlled Responses calls`);
} finally {
  await browser?.close();
  await app?.close();
  await model.close();
  await rm(checkout,{ recursive:true,force:true });
}
