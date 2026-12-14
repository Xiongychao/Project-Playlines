import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const output = resolve(process.argv[2] || 'test-results/tactic-agent/current');
const read = async (file) => readFile(join(output, file), 'utf8');
const candidate = JSON.parse(await read('candidate.json'));
const records = [];
const [header, ...lines] = (await read('regression/commands.tsv')).trim().split('\n');
if (header !== 'id\texit\tcommand\tlog') throw new Error('无法识别回归命令记录。');
const commands = new Map(lines.map((line) => {
  const [id, code, command, log] = line.split('\t');
  return [id, { code:Number(code), command, log }];
}));
function add(caseId, checkpointId, expected, actual, status, evidence) {
  records.push({ caseId, environmentId:'G', variantId:'default', checkpointId, expected, actual, status, evidence });
}
function command(caseId, checkpointId, id, expected) {
  const run = commands.get(id);
  if (!run) return;
  add(caseId, checkpointId, expected, { command:run.command, exit:run.code }, run.code === 0 ? 'PASS' : 'FAIL', [run.log]);
}
command('TA-T39','build','build','Node 静态资源构建成功');
command('TA-T39','worker','worker','Worker 构建成功');
command('TA-T39','node_tests','old-unit','现有生成单测通过');
const gen = commands.get('gen');
if (gen) {
  const output = await read(gen.log);
  for (const [checkpoint, expected] of Object.entries({
    retired_endpoint:'旧生成接口和页面资产已下线', source_label:'下载文件注明来源并且可断网播放', missing_model:'无模型时正确提示',
    preview:'桌面和手机均能在 Agent 中预览', html_download:'独立 HTML 下载后仍可播放', local_records:'需求和新战术可从本机恢复',
  })) add('TA-T39', checkpoint, expected, { command:gen.command, exit:gen.code, log:output.trim() }, gen.code === 0 ? 'PASS' : 'FAIL', [gen.log]);
}
const prd = commands.get('prd');
if (prd) {
  const log = await read(prd.log);
  const old = [...log.matchAll(/^(PASS|PARTIAL|FAIL) (A\d{2}) (.*)$/gm)].map(([,status,id,detail]) => ({ id,status,detail }));
  if (old.length !== 51 || new Set(old.map(({ id }) => id)).size !== 51) throw new Error('原需求回归日志缺项或重复。');
  let a48;
  try { a48 = JSON.parse(await read('a48/record.json')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (a48) {
    if (a48.actual?.build && a48.actual.build !== candidate.build) throw new Error('A48 人工记录来自其他构建。');
    records.push(a48);
  }
  for (const item of old) if (item.id === 'A48' && item.status === 'PARTIAL' && a48?.status === 'PASS') {
    item.automated = 'PASS'; item.manual = 'PASS'; item.status = 'PASS'; item.manualEvidence = a48.evidence;
  }
  const status = old.some(({ status }) => status === 'FAIL') ? 'FAIL' : old.every(({ status }) => status === 'PASS') ? 'PASS' : 'BLOCKED';
  await writeFile(join(output, 'regression', 'a01-a51.json'), `${JSON.stringify({ build:candidate.build, commit:candidate.commit, records:old }, null, 2)}\n`);
  add('TA-T40','a01_a51','A01–A51 全部通过，A48 有实际回放人工判读',
    { checks:old.length, passed:old.filter(({ status }) => status === 'PASS').length, exit:prd.code }, status,
    [prd.log,'regression/a01-a51.json', ...(a48 ? ['a48/report.md'] : [])]);
}
command('TA-T41','competition','competition','正式教学库与隔离验收、旧数据和真实事件回归通过');
command('TA-T41','court','court','场线、半场、全场与竖横屏回归通过');
if (commands.has('court') && commands.has('competition')) {
  const verified = [commands.get('court'), commands.get('competition')];
  add('TA-T41','player_shared','既有回放和共用的球场、播放入口仍可用',
    verified.map(({ command, code }) => ({ command, exit:code })), verified.every(({ code }) => code === 0) ? 'PASS' : 'FAIL',
    verified.map(({ log }) => log));
}
command('TA-T42','navigation_regression','nav','原导航回归通过');
await mkdir(join(output, 'checks'), { recursive:true });
await writeFile(join(output, 'checks', 'regression.json'), `${JSON.stringify({ build:candidate.build, commit:candidate.commit, records }, null, 2)}\n`);
console.log(JSON.stringify({ regressionChecks:records.length }));
