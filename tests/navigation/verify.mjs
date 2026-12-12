import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { buildAt } from './cache-upgrade.mjs';

assert.ok(process.env.PLAYLINES_QA_OUT,'Set PLAYLINES_QA_OUT to the final evidence directory');
const output = resolve(process.env.PLAYLINES_QA_OUT);
const read = path => readFile(join(output,path),'utf8');
const json = async path => JSON.parse(await read(path));
const specPath = new URL('../../docs/Playlines 返回与首页导航测试用例 v1.0.md',import.meta.url);
const spec = await readFile(specPath,'utf8');
const descriptions = new Map();
const scenarios = new Map();
for (const line of spec.split('\n').filter(line=>line.startsWith('| NAV-T'))) {
  scenarios.set(line.match(/^\| (NAV-T\d{2})/)[1],line.split(' | ')[1]);
  for (const match of line.matchAll(/\*\*(NAV-T\d{2}\.\d+)\*\* (.*?)(?=\*\*NAV-T| \|$)/g)) {
    descriptions.set(match[1],match[2].trim());
  }
}
assert.equal(descriptions.size,65);
const coverage = {
  'NAV-T02.1':'DPLS','NAV-T02.2':'PLS','NAV-T02.3':'DP','NAV-T04.4':'D',
  'NAV-T04':'DP','NAV-T14':'D','NAV-T17':'I','NAV-T18':'DP','NAV-T19':'R',
};
const key = row => `${row.checkpointId}/${row.environmentId}`;
const planned = new Map();
for (const point of descriptions.keys()) {
  for (const environmentId of coverage[point] || coverage[point.split('.')[0]] || 'DPL') {
    planned.set(key({checkpointId:point,environmentId}),descriptions.get(point));
  }
}

const browser = await json('browser-run.json');
const candidate = await buildAt(browser.origin);
assert.deepEqual(candidate,browser.build);
assert.equal(browser.unchanged,true);
assert.deepEqual(browser.selection,[],'Run the full browser suite for acceptance');
assert.ok(browser.results.every(row=>row.status==='PASS'),browser.results);

const sources = ['routes','editor','visual','player-generator','cache-upgrade','ios'];
const rows = new Map();
for (const name of sources) {
  const records = await json(`${name}-results.json`);
  for (const row of Array.isArray(records) ? records : records.results) {
    assert.equal(row.status,'PASS',row);
    assert.ok(!row.buildId || row.buildId === candidate.id,row);
    assert.ok(!row.candidate?.build || row.candidate.build === candidate.id,row);
    assert.ok(planned.has(key(row)),row);
    assert.ok(!rows.has(key(row)),['duplicate',key(row)]);
    rows.set(key(row),row);
  }
}

const supplements = await json('modal-supplement-results.json');
assert.equal(supplements.length,3);
for (const proof of supplements) {
  assert.equal(proof.status,'PASS',proof);
  assert.equal(proof.buildId,candidate.id);
  const primary = rows.get(key(proof));
  primary.actual = {player:primary.actual,editorLegendAndPersonal:proof.actual};
  primary.evidence = [...new Set([...primary.evidence,...proof.evidence])];
}

const prd = await read('prd-final.log');
const manual = await read('prd-a48/report.md');
assert.match(prd,/TOTAL 51 \| PASS 50 \| PARTIAL 1 \| FAIL 0/);
assert.match(prd,/^PARTIAL A48 /m);
assert.ok(manual.includes(candidate.id));
assert.match(manual,/PASS|通过/);
const regressionDir = 'regressions-final';
const status = Object.fromEntries((await read(`${regressionDir}/status.tsv`)).trim().split('\n').map(line=>line.split('\t')));
const commands = ['build','build:worker','test','test:generate','test:competition','test:court'];
for (const command of commands) assert.equal(status[command],'0',command);
for (const command of ['build','build:worker']) assert.ok((await read(`${regressionDir}/${command}.log`)).includes(candidate.id));
const newResults = await json('tactics-regression/new-results.json');
const playResults = await json('tactics-regression/play-results.json');
const legacy = await json('tactics-regression/legacy-n04/results.json');
const newSummary = await json('tactics-regression/new-summary.json');
const playSummary = await json('tactics-regression/play-summary.json');
assert.equal(newSummary.build,candidate.id);
assert.equal(playSummary.build,candidate.id);
assert.equal(legacy.buildId,candidate.id);
assert.equal(legacy.status,'PASS');
assert.equal(newResults.length,37);
assert.equal(playResults.length,87);
assert.ok([...newResults,...playResults].every(row=>row.status==='PASS'));
const negative = await json('baseline/observations.json');
const [old,current] = negative.filter(row=>typeof row === 'object');
assert.equal(old.sourceAfterCopy,'#personal');
assert.equal(old.afterBrand,'#personal');
assert.equal(current.sourceAfterCopy,'#player?id=roll');
assert.equal(current.guard,'草稿未保存');

const regression = (point,actual,evidence) => {
  const row = {caseId:'NAV-T19',checkpointId:`NAV-T19.${point}`,environmentId:'R',buildId:candidate.id,status:'PASS',actual,evidence};
  rows.set(key(row),row);
};
regression(1,{automated:51,manual:'A48',outcome:'自动断言、逐帧人工与边注及纯图导出通过'},['prd-final.log','prd-a48/report.md']);
regression(2,{commands:status,newChecks:newResults.length,playChecks:playResults.length,originalN04:legacy.status},[
  ...commands.map(command=>`${regressionDir}/${command}.log`),
  'tactics-regression/new-results.json','tactics-regression/play-results.json','tactics-regression/legacy-n04/results.json',
]);
regression(3,{old,current},['baseline/observations.json',...negative.filter(row=>typeof row==='string')]);

assert.equal(rows.size,planned.size,`Missing ${[...planned.keys()].filter(id=>!rows.has(id)).join(', ')}`);
const evidence = new Set();
const environments = {
  D:{browser:browser.browser,viewport:[1440,900],input:'桌面鼠标和键盘'},
  P:{browser:browser.browser,viewport:[390,844],input:'手机竖屏触控'},
  L:{browser:browser.browser,viewport:[844,390],input:'手机横屏触控'},
  S:{browser:browser.browser,viewport:[320,568],input:'手机窄屏触控'},
  I:{input:'原生 iOS Safari 触控、系统旋转和浏览器后退，实测详见取证'},
  R:{input:'原回归矩阵，环境和样本见各日志'},
};
for (const [id,expected] of planned) {
  const row = rows.get(id);
  assert.ok(row,`Missing ${id}`);
  row.expected = expected;
  row.scenario = scenarios.get(row.caseId);
  row.buildId = candidate.id;
  row.environment = environments[row.environmentId];
  assert.ok(row.actual!=null && row.evidence?.length,id);
  for (const file of row.evidence) {
    const path = isAbsolute(file) ? file : resolve(output,file);
    const name = relative(output,path);
    assert.ok(name && !name.startsWith('..') && !isAbsolute(name),[id,file]);
    const info = await stat(path);
    assert.ok(info.isFile() && info.size,[id,file]);
    evidence.add(name);
  }
}

const release = {status:'PASS',cases:19,uniqueCheckpoints:65,expanded:rows.size,evidenceFiles:evidence.size,
  commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),candidate,
  specification:{file:specPath.pathname,sha256:createHash('sha256').update(spec).digest('hex')},
  results:[...planned.keys()].map(id=>rows.get(id))};
await writeFile(join(output,'results.json'),JSON.stringify(release,null,2)+'\n');
await writeFile(join(output,'summary.json'),JSON.stringify({...release,results:undefined},null,2)+'\n');
console.log(`${release.status} ${release.cases} cases, ${release.uniqueCheckpoints} checkpoints, ${release.expanded} measured rows, ${release.evidenceFiles} proof files, build ${candidate.id}`);
