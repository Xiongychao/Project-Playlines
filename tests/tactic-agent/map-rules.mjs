import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const checkpointVariants = {
  'TA-T11': {
    approved: ['audited-match', 'worker-opening-projection'],
    no_match: ['no-matching-family'],
    conflicting_holder: ['opening-owner-conflict'],
  },
  'TA-T12': {
    valid: ['authorized-version-and-anchor'],
    missing_frame: ['missing-frame-in-the-selected-version'],
    expired_version: ['stale-selected-version'],
    other_session: ['another-session', 'unauthorized-selection'],
  },
  'TA-T14': {
    missing_player: ['missing-player'],
    duplicate_player: ['duplicate-player', 'extra-roster-key-in-object-form'],
    bounds: ['out-of-range'],
    non_finite: ['nonfinite'],
    duplicate_frame: ['duplicate-frame-id'],
    time_order: ['nonincreasing-time'],
    too_few: ['below-3-frames'],
    too_many: ['above-7-frames'],
    opening_transition: ['action-in-initial-frame'],
    no_motion: ['no-demonstrable-action'],
  },
  'TA-T15': {
    nonholder_pass: ['pass-by-nonholder'],
    cross_team_pass: ['cross-team-pass'],
    wrong_possession: ['wrong-receiving-possession', 'new-ball-owner-without-event'],
    nonholder_shot: ['shot-by-nonholder'],
    two_ball_events: ['two-ball-events'],
    two_paths: ['duplicate-movement'],
    invalid_screen_roles: ['cross-team-screen-beneficiary', 'same-team-screened-defender'],
  },
  'TA-T16': {
    court: ['court-mismatch'],
    direction: ['direction-mismatch'],
    screen_roles: ['screener-mismatch', 'beneficiary-mismatch'],
    receiver: ['receiver-mismatch'],
    finisher: ['finisher-mismatch'],
    forbidden: ['forbidden-shot'],
    order: ['required-order-reversed'],
  },
  'TA-T23': {
    wrong_source: ['candidate-changes-locked-source'],
    wrong_anchor: ['candidate-changes-locked-anchor', 'altered-anchor-snapshot'],
    locked_prefix: ['candidate-changes-locked-prefix', 'candidate-changes-locked-court', 'suffix-reuses-locked-frame-id',
      'valid-suffix-retains-exact-locked-prefix'],
    cross_anchor_possession: ['first-pass-contradicts-anchor-possession', 'first-pass-starts-at-another-position',
      'first-suffix-timestamp-collides-with-anchor'],
    last_frame_limit: ['seven-locked-frames-leave-no-capacity'],
  },
};

const output = resolve(process.argv[2] || 'test-results/tactic-agent/current');
const read = async filename => JSON.parse(await readFile(join(output, filename), 'utf8'));
const [candidate, results] = await Promise.all([read('candidate.json'), read('rules.json')]);
const observed = new Map(results.map(result => [`${result.caseId}/${result.variantId}`, result]));
if (observed.size !== results.length) throw new Error('战术规则证据含重复变体。');

const records = Object.entries(checkpointVariants).flatMap(([caseId, checkpoints]) =>
  Object.entries(checkpoints).map(([checkpointId, variants]) => {
    const entries = variants.map(variant => observed.get(`${caseId}/${variant}`) ?? { variantId: variant, status: 'BLOCKED' });
    const status = entries.some(entry => entry.status === 'FAIL') ? 'FAIL' : entries.every(entry => entry.status === 'PASS') ? 'PASS' : 'BLOCKED';
    return { caseId, environmentId: 'S', variantId: 'default', checkpointId, status,
      expected: entries.map(({ variantId, expected }) => ({ variantId, expected: expected ?? '需要执行该规则变体' })),
      actual: entries.map(({ variantId, actual, status }) => ({ variantId, actual: actual ?? '缺少实测记录', status })),
      evidence: ['rules.json', 'rules.tap'] };
  }));

await mkdir(join(output, 'checks'), { recursive: true });
await writeFile(join(output, 'checks', 'rules.json'), JSON.stringify({ build: candidate.build, commit: candidate.commit, records }, null, 2) + '\n');
console.log(JSON.stringify({ mapped: records.length, passed: records.filter(record => record.status === 'PASS').length }));
