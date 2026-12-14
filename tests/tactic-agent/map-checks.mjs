import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const output = resolve(process.argv[2] || 'test-results/tactic-agent/current');
const read = async (file) => JSON.parse(await readFile(join(output, file), 'utf8'));
const candidate = await read('candidate.json');
const sources = new Map();
const sourceLocations = {
  engine: 'engine.json', desktop: 'browser-live/browser-D.json',
  controlled: 'browser-controlled-corrected/browser-controlled-desktop.json',
  public: 'browser-public/browser-P.json',
};
for (const [name, file] of Object.entries(sourceLocations)) {
  let rows;
  try { rows = await read(file); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
  for (const row of rows) {
    if (row.buildId && row.buildId !== candidate.build) throw new Error(`浏览器结果来自其他构建：${file}`);
    const id = `${name}/${row.caseId}/${row.variantId}/${row.checkpointId}`;
    if (sources.has(id)) throw new Error(`原始证据重复：${id}`);
    sources.set(id, { ...row, evidence: [file, ...(row.evidence ?? []).map((proof) => join(dirname(file), proof))] });
  }
}
const records = [];
const add = (caseId, environmentId, checkpointIds, sourceIds) => {
  const rows = sourceIds.map((id) => sources.get(id));
  if (rows.some((item) => !item)) return;
  const status = rows.some((item) => item.status === 'FAIL') ? 'FAIL' : rows.every((item) => item.status === 'PASS') ? 'PASS' : 'BLOCKED';
  const evidence = [...new Set(rows.flatMap((row) => row.evidence))];
  for (const checkpointId of checkpointIds) records.push({ caseId, environmentId, variantId:'default', checkpointId, status,
    expected: rows.map((row) => row.expected), actual: rows.map((row) => ({ variant:row.variantId, observations:row.actual })), evidence });
};
const engine = (number, variant, checkpoint) => `engine/TA-T${number}/${variant}/${checkpoint}`;
const desktop = (number, variant, checkpoint) => `desktop/TA-T${number}/${variant}/${checkpoint}`;
const controlled = (number, variant, checkpoint) => `controlled/TA-T${number}/${variant}/${checkpoint}`;

const solitary = (number, environment, table, makeKey) => {
  for (const [variant, checkpoint, ...targets] of table) add(`TA-T${number}`, environment, targets, [makeKey(number, variant, checkpoint)]);
};
solitary('05','S', [
  ['clear','ask-only-for-material-ambiguities','clear'], ['conflict','ask-only-for-material-ambiguities','conflict'],
  ['missing-finish','ask-only-for-material-ambiguities','missing_finish'], ['default-spacing','ask-only-for-material-ambiguities','off_ball_default'],
  ['delegated','ask-only-for-material-ambiguities','delegated_default'],
],engine);
solitary('08','S',[['selected-anchor','uses-the-actual-reference','selected_anchor'], ['unselected-anchor','requests-specific-reference','missing_anchor']],engine);
solitary('10','S', [
  ['clear','first-business-tool','clear_sequence'],['awaiting','stop-after-question','blocked_sequence'],
  ['answer','new-intent-with-retained-context','answer_sequence'],['forged-quote','tool-result-binding','fabricated_quote'],
],engine);
solitary('13','S', [
  ['unverified-model-text','no-published-candidate','no_check'],['candidate-constraint-override','reject-unauthorized-field','attempted_override'],
],engine);
add('TA-T13','S',['checked_candidate_only'],[engine('10','clear','first-business-tool'), engine('31','ready','checked-business-result')]);
solitary('18','S',[['one-repair','checks-and-published-receiver','first_issue','same_constraints','two_checks','correct_version']],engine);
solitary('19','S',[['repeat-invalid','retain-original','one_repair','preserve_old']],engine);
add('TA-T19','S',['visible_failure'],[engine('31','failed','diagnosable-business-error')]);
solitary('21','S',[['branches-from-original','prefix-source-and-role-isolation','first_branch','second_branch','immutable_source','source_requirements']],engine);
solitary('31','S', [
  ['ready','checked-business-result','ready'],['awaiting','question-only','awaiting_coach'],['failed','diagnosable-business-error','failed'],
],engine);
solitary('32','S', [
  ['model-sequence','continues-past-five','no_call_count_limit'],['clarification-limit','single-active-question-and-two-replies','one_question'],
],engine);
add('TA-T32','S',['one_repair'],[engine('19','repeat-invalid','retain-original')]);
solitary('33','S',[['tool-policy','unknown-and-early-calls','undeclared_tool','out_of_phase']],engine);
add('TA-T33','S',['invalid_arguments'],[engine('13','candidate-constraint-override','reject-unauthorized-field')]);
add('TA-T33','S',['unauthorized_read'],[engine('08','unselected-anchor','requests-specific-reference'),engine('23','change-source-in-suffix','rejected-before-check')]);
add('TA-T35','S',['real_search_repair'],[engine('35','actual-opening','searched-source-and-timing'),engine('18','one-repair','checks-and-published-receiver')]);
add('TA-T35','S',['no_search_repair'],[engine('35','without-opening','no-fictional-search-or-repair')]);
add('TA-T35','S',['summary_matches','timing_and_status'],[engine('35','actual-opening','searched-source-and-timing'),engine('35','without-opening','no-fictional-search-or-repair')]);

try {
  const log = await readFile(join(output, 'http.tap'), 'utf8');
  const observations = log.split('\n').map((line) => line.match(/^\s*# (\{.+\})$/)?.[1]).filter(Boolean).map(JSON.parse);
  function http(number, checkpoints, test, filter, expected) {
    const line = log.split('\n').find((entry) => entry.startsWith('ok ') && entry.includes(test));
    if (!line) return;
    for (const checkpointId of checkpoints) records.push({ caseId:`TA-T${number}`, environmentId:'S', variantId:'default', checkpointId,
      expected, actual:{ assertion:line, diagnostics:observations.filter(filter) }, status:'PASS', evidence:['http.tap'] });
  }
  http('28',['same_request','stale_question','cross_session'],'concurrent replay, mismatched payload', row => 'duplicated' in row,
    '相同请求只调用模型一次，跨会话或旧问题引用返回 409');
  http('28',['late_response'],'canceled or hung model cannot overwrite', row => 'lateRequest' in row, '迟到响应不覆盖后来的请求');
  for (const [checkpoint, variants] of Object.entries({
    missing_body:['missing body'],invalid_body:['invalid JSON','invalid identifier','unauthorized control','incorrect media type'],
    invalid_reference:['invalid reference'],cross_origin:['cross-origin','cross-origin scheme','cross-origin fetch metadata'],
    oversized:['oversized stream','excess input text'],
  })) http('31',[checkpoint],'rejects invalid, oversized, and cross-origin', row => variants.includes(row.variant), '输入错误在模型运行前返回对应 HTTP 状态');
  http('32',['deadline_injected'],'canceled or hung model cannot overwrite', row => 'deadlineMs' in row, '挂起模型在注入时限 ±1 秒内停止');
  http('33',['rate_or_concurrency','quota_recovery'],'explicit rate and concurrency thresholds recover',row => 'limited' in row,
    '并发或频率达到门槛返回 429，窗口过后恢复 200');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const entry = desktop('01','entry','original-route-and-return');
const creation = desktop('03','F1','machine-and-replay');
const clarifies = desktop('04','F2','question-and-choice');
const compared = desktop('20','F4','prefix-and-comparison');
const desktopTransport = desktop('25','F4','transport');
const late = controlled('28','controlled-late','ignored');
const restoredQuestion = controlled('26','controlled-question','reload');
const controlledTransport = controlled('25','controlled-comparison','common-anchor');
add('TA-T01','D',['entry','input_send','return','single_agent_entry'],[entry]);
add('TA-T01','D',['status_pending','status_history'],[controlled('01','controlled-workspace','entry-states')]);
add('TA-T01','D',['status_question'],[clarifies]);
add('TA-T01','D',['status_result'],[creation]);
solitary('02','D',[['controlled-empty','empty','empty'],['controlled-whitespace','whitespace','whitespace']],controlled);
add('TA-T02','D',['duplicate_click','pending_keeps_old_result'],[late]);
add('TA-T03','D',['direct','frame_count','screen','pass_and_shot','no_o1_shot'],[creation]);
add('TA-T04','D',['one_question','choices_and_free_text','inherit_court_and_roles','receiver_o5'],[clarifies]);
solitary('06','D',[['F2-free-text','explicit-receiver','free_reply_o4'],['correction','latest-role','explicit_correction_o5']],desktop);
solitary('07','D',[['two-answers','clarification-limit','two_unresolved'],['cancel','new-turn','cancel_question','new_instruction']],desktop);
solitary('08','D',[['selection','question-then-anchor','missing_anchor','selected_anchor']],desktop);
solitary('09','D',[['unsupported-branches','single-turn-scope','scope_question','no_unapproved_simplification']],desktop);
solitary('17','D',[['F3','left-basket','full_left','catch_shot','basis_matches']],desktop);
solitary('19','D',[['controlled-validation','retain','one_repair','visible_failure','preserve_old']],controlled);
add('TA-T20','D',['prefix_equality','anchor_possession','same_anchor_comparison'],[compared]);
const restart = desktop('22','restart','locked-scope');
const keep = desktop('22','keep','locked-scope');
add('TA-T22','D',['preflight_conflict'],[restart,keep]);
add('TA-T22','D',['restart_keeps_old'],[restart]);
add('TA-T22','D',['keep_prefix_scope'],[keep]);
solitary('24','D',[['F4','save-both','save_old','save_new','library_reopen_old','library_reopen_new']],desktop);
add('TA-T25','D',['play','pause'],[desktopTransport]);
add('TA-T25','D',['return_anchor','step_point_one','keyframe','compare_same_anchor'],[compared,desktopTransport]);
add('TA-T25','D',['control_size','horizontal_overflow'],[controlledTransport]);
add('TA-T26','D',['question_identity','options_and_requirements','answer_after_refresh','one_version'],[clarifies,restoredQuestion]);
solitary('27','D',[['F4','reload-and-reopen','refresh','close_reopen','restore_instruction','restore_both_and_anchor','restore_trace_and_replay']],desktop);
add('TA-T28','D',['late_response'],[late]);
solitary('28','D',[['controlled-foreign-session','retains-local','cross_session']],controlled);
solitary('28','D',[['protocol','repeat-and-expired','same_request','stale_question']],desktop);
add('TA-T29','D',['cancel'],[late]);
solitary('29','D',[['controlled-refresh','manual-retry','refresh_pending','no_auto_resend','manual_retry']],controlled);
solitary('30','D', [
  ['controlled-网络','failure-retains-play','network_model','old_replay'],['controlled-用量','failure-retains-play','rate_limit'],
  ['controlled-storage','unsaved','storage_failure'],
],controlled);
solitary('36','D',[['controlled-offline-and-failed-online','distinct-source','retired_route_redirect','model_error_visible','no_fixture_fallback']],controlled);
add('TA-T42','G',['agent_entry','return_to_home','browser_back','session_retained'],[entry,desktop('42','history','back-from-original-entry')]);
add('TA-T37','P',['public_no_login','fresh_f6','clarification','answer','real_tool_chain','shots_and_possession','replay',
  'step_point_one','suffix_revision','compare','refresh','save_reopen'],['public/TA-T37/F6/public-flow']);

await mkdir(join(output, 'checks'), { recursive:true });
await writeFile(join(output, 'checks', 'agent-evidence.json'), `${JSON.stringify({ build:candidate.build, commit:candidate.commit, records },null,2)}\n`);
console.log(JSON.stringify({ records:records.length, statuses:Object.fromEntries(['PASS','FAIL','BLOCKED'].map((status) => [status,records.filter((record) => record.status===status).length])) }));
