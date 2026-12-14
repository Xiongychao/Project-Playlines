import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = resolve(process.argv[2] || 'test-results/tactic-agent/current');
const prdFile = 'docs/Playlines 教练战术 Agent 产品需求规格 v1.0.md';
const specFile = 'docs/Playlines 教练战术 Agent 研发执行 Spec v1.0.md';
const designFile = 'docs/Playlines 教练战术 Agent 产品与技术设计 v1.0.md';
const [prd, spec, design] = await Promise.all([prdFile, specFile, designFile].map((file) => readFile(join(root, file), 'utf8')));
const environmentNames = { S:'服务端', D:'桌面 Chrome', I:'iPhone Safari 实机', A:'Android Chrome 实机', P:'公开 Chrome 无痕', G:'构建与回归' };
const checks = {
  '01':['entry','input_send','return','status_pending','status_history','status_question','status_result','single_agent_entry'],
  '02':['empty','whitespace','duplicate_click','pending_keeps_old_result'],
  '03':['direct','frame_count','screen','right_drive_manual','pass_and_shot','no_o1_shot'],
  '04':['one_question','choices_and_free_text','inherit_court_and_roles','receiver_o5'],
  '05':['clear','conflict','missing_finish','off_ball_default','delegated_default'],
  '06':['free_reply_o4','explicit_correction_o5'],
  '07':['two_unresolved','cancel_question','new_instruction'],
  '08':['missing_anchor','selected_anchor'],
  '09':['scope_question','no_unapproved_simplification'],
  '10':['clear_sequence','blocked_sequence','answer_sequence','fabricated_quote'],
  '11':['approved','no_match','conflicting_holder'],
  '12':['valid','missing_frame','expired_version','other_session'],
  '13':['no_check','attempted_override','checked_candidate_only'],
  '14':['missing_player','duplicate_player','bounds','non_finite','duplicate_frame','time_order','too_few','too_many','opening_transition','no_motion'],
  '15':['nonholder_pass','cross_team_pass','wrong_possession','nonholder_shot','two_ball_events','two_paths','invalid_screen_roles'],
  '16':['court','direction','screen_roles','receiver','finisher','forbidden','order'],
  '17':['full_left','long_pass','catch_shot','basis_matches'],
  '18':['first_issue','same_constraints','two_checks','correct_version'],
  '19':['one_repair','visible_failure','preserve_old'],
  '20':['prefix_equality','anchor_possession','corner_three_manual','same_anchor_comparison'],
  '21':['first_branch','second_branch','immutable_source','source_requirements'],
  '22':['preflight_conflict','restart_keeps_old','keep_prefix_scope'],
  '23':['wrong_source','wrong_anchor','locked_prefix','cross_anchor_possession','last_frame_limit'],
  '24':['save_old','save_new','library_reopen_old','library_reopen_new'],
  '25':['play','pause','keyframe','step_point_one','return_anchor','compare_same_anchor','control_size','horizontal_overflow'],
  '26':['question_identity','options_and_requirements','answer_after_refresh','one_version'],
  '27':['refresh','close_reopen','restore_instruction','restore_both_and_anchor','restore_trace_and_replay'],
  '28':['same_request','stale_question','late_response','cross_session'],
  '29':['cancel','refresh_pending','no_auto_resend','manual_retry'],
  '30':['network_model','rate_limit','storage_failure','old_replay'],
  '31':['ready','awaiting_coach','failed','missing_body','invalid_body','invalid_reference','cross_origin','oversized'],
  '32':['no_call_count_limit','one_repair','one_question','deadline_injected'],
  '33':['undeclared_tool','invalid_arguments','out_of_phase','unauthorized_read','rate_or_concurrency','quota_recovery'],
  '34':['deadline_config','hosting_hard_timeout','server_env_only','scan_build_source_evidence'],
  '35':['real_search_repair','no_search_repair','summary_matches','timing_and_status'],
  '36':['retired_route_redirect','model_error_visible','no_fixture_fallback'],
  '37':['public_no_login','fresh_f6','clarification','answer','real_tool_chain','shots_and_possession','replay','step_point_one','suffix_revision','compare','refresh','save_reopen'],
  '38':['touch_input','answer','play','suffix_revision','refresh','same_session_rotation','control_size','horizontal_overflow'],
  '39':['build','worker','node_tests','retired_endpoint','source_label','missing_model','preview','html_download','local_records'],
  '40':['a01_a51','a48_manual'],
  '41':['competition','court','player_shared'],
  '42':['navigation_regression','agent_entry','return_to_home','browser_back','session_retained'],
  '43':['public_home','public_dev','accessible_source','deployed_build','same_candidate'],
  '44':['coverage','unique_records','evidence_openable','source_to_build_to_release'],
};

const matrix = prd.split('\n').filter((line) => /^\| TA-T\d\d \|/.test(line)).map((line) => {
  const [caseId, requirements, env, description] = line.split('|').slice(1).map((field) => field.trim());
  return { caseId, requirements: requirements.split(', '), environments: env.split('/'), description };
});
if (matrix.length !== 44 || matrix.reduce((count, row) => count + row.environments.length, 0) !== 62) throw new Error('产品需求矩阵应包含 44 个用例、62 个环境组合。');
const dev = spec.split('\n').filter((line) => /^\| DEV-\d\d /.test(line)).map((line) => {
  const [id, expected, mapping] = line.split('|').slice(1).map((field) => field.trim());
  return { id: id.slice(0, 6), name: id.slice(7), expected, mapping };
});
const hash = (text) => createHash('sha256').update(text).digest('hex');
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const candidate = await readJson(join(output, 'candidate.json'));
const evidenceDirectory = join(output, 'checks');
await mkdir(evidenceDirectory, { recursive:true });
const evidence = (await Promise.all((await readdir(evidenceDirectory)).filter((name) => name.endsWith('.json'))
  .map(async (name) => ({ name, data:await readJson(join(evidenceDirectory, name)) })))).flatMap(({ name, data }) => {
    if (data.build !== candidate.build || data.commit !== candidate.commit || !Array.isArray(data.records)) throw new Error(`证据属于其他候选或结构无效：${name}`);
    return data.records;
  });
const key = ({ caseId, environmentId, variantId, checkpointId }) => [caseId, environmentId, variantId, checkpointId].join('/');
const observed = new Map();
for (const item of evidence) {
  if (observed.has(key(item))) throw new Error(`重复检查：${key(item)}`);
  if (!['PASS','FAIL','BLOCKED'].includes(item.status)) throw new Error(`无效结果：${key(item)}`);
  for (const proof of item.evidence ?? []) await readFile(resolve(output, proof));
  if (item.status === 'PASS' && (!item.evidence?.length || item.expected === undefined || item.actual === undefined)) throw new Error(`缺少通过证据：${key(item)}`);
  observed.set(key(item), item);
}
const combinations = [];
for (const item of matrix) for (const environmentId of item.environments) {
  const mobile = ['I','A'].includes(environmentId);
  const variants = mobile ? ['portrait','landscape'] : ['default'];
  const checkpoints = checks[item.caseId.slice(-2)];
  const fallback = candidate.blockers?.[environmentId] ?? '本候选缺少此检查的实测证据。';
  const blockerEvidence = candidate.blockerEvidence?.[environmentId] ?? [];
  for (const proof of blockerEvidence) await readFile(resolve(output, proof));
  const records = variants.flatMap((variant) => checkpoints.map((checkpointId) => {
    const descriptor = { caseId:item.caseId, environmentId, variantId:variant, checkpointId };
    const id = key(descriptor);
    const actual = observed.get(id);
    observed.delete(id);
    return { ...descriptor, requirements:item.requirements, expected:item.description,
      actual:fallback, status:'BLOCKED', evidence:blockerEvidence, ...actual };
  }));
  const status = records.some((record) => record.status === 'FAIL') ? 'FAIL' :
    records.every((record) => record.status === 'PASS') ? 'PASS' : 'BLOCKED';
  combinations.push({ ...item, environmentId, status, records });
}
if (observed.size) throw new Error(`证据使用了未登记的检查：${[...observed.keys()].join(', ')}`);
const statuses = ['PASS','FAIL','BLOCKED'];
const count = (items) => Object.fromEntries(statuses.map((status) => [status, items.filter((item) => item.status === status).length]));
const cases = matrix.map((item) => {
  const conditions = combinations.filter(({ caseId }) => caseId === item.caseId);
  return { caseId:item.caseId, status:conditions.some((row) => row.status === 'FAIL') ? 'FAIL' : conditions.every((row) => row.status === 'PASS') ? 'PASS' : 'BLOCKED' };
});
const devObserved = candidate.dev ?? {};
const development = dev.map((item) => ({ ...item, status:'BLOCKED', actual:'存在未核销用例或证据。', evidence:[], ...devObserved[item.id] }));
for (const item of development) for (const proof of item.evidence) await readFile(resolve(output, proof));
const totals = { dev:count(development), cases:count(cases), combinations:count(combinations), checkpoints:count(combinations.flatMap(({ records }) => records)) };
const complete = [totals.dev, totals.cases, totals.combinations, totals.checkpoints].every((value) => !value.FAIL && !value.BLOCKED);
const documentHashes = Object.fromEntries([[prdFile,prd],[specFile,spec],[designFile,design]].map(([name,text]) => [name,hash(text)]));
const results = { candidate, documentHashes, totals, complete, development, cases, combinations };
await writeFile(join(output, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
const escape = (value) => String(value ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ');
const rows = combinations.map((item) => `| ${item.caseId} | ${environmentNames[item.environmentId]} | ${item.status} | ${JSON.stringify(count(item.records))} |`);
const devRows = development.map((item) => `| ${item.id} | ${item.status} | ${escape(item.actual)} | ${item.evidence.map((path) => `[证据](${encodeURI(path)})`).join(' · ')} |`);
const summarize = (type, name) => `- ${name}通过 ${totals[type].PASS}、失败 ${totals[type].FAIL}、阻塞 ${totals[type].BLOCKED}`;
const heading = [
  '# 教练战术 Agent 验收', '', `本轮状态 **${complete ? '验收完成' : '未完成'}**。`, '',
  `- 最终源码 \`${candidate.commit}\``, `- 构建 \`${candidate.build}\``,
  `- 部署 ${candidate.release || '尚未部署该候选'}`, `- [公开 dev](${candidate.devUrl})`,
  ...(candidate.production ? [`- [生产地址](${candidate.production})`] : []),
  summarize('dev','研发检查'), summarize('cases','产品用例'), summarize('combinations','环境组合'), summarize('checkpoints','子检查'),
  '', '## 研发检查', '', '| 编号 | 状态 | 实测 | 证据 |', '| --- | --- | --- | --- |', ...devRows,
  '', '## 环境组合', '', '| 用例 | 环境 | 状态 | 子检查汇总 |', '| --- | --- | --- | --- |', ...rows,
  '', '## 逐项证据', '', '详细期望、实测及证据路径见 [results.json](results.json)。', '',
  ...Object.entries(documentHashes).map(([name,digest]) => `- ${name} \`${digest}\``), '',
];
await writeFile(join(output, 'report.md'), heading.join('\n'));
console.log(JSON.stringify({ complete, totals, report:join(output, 'report.md') }));
if (!complete) process.exitCode = 1;
