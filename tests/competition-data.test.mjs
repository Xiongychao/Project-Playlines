import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { competitionSourceSha256, loadCompetition } from '../lib/competition.mjs';

const sourceDirectory = new URL('../content/competition/', import.meta.url);
const firstBatchIds = ['cba-post-double', 'cba-two-three-zone'];
const priorityIds = ['nba-spurs-horns-backdoor', 'nba-spurs-transition-give-back-three',
  'fiba-serbia-box-one-reversal', 'fiba-belgium-corner-reversal'];
const ballEventIds = ['wnba-inbound-lane-jump', 'cba-full-court-press', 'fiba-france-hedge-recover-block'];
const reviewedIds = [
  'nba-warriors-drive-kick-extra-pass', 'nba-warriors-high-post-split', 'nba-spurs-roll-skip-corner',
  'nba-suns-spain-roll', 'nba-nuggets-dho-pullup', 'wnba-baseline-return-corner',
  'wnba-decoy-stagger-back-screen', 'cba-baseline-lob', 'cba-ucla-sideline', 'fiba-serbia-gortat-screen',
  'nba-raptors-box-and-one', 'nba-lakers-scram-switch', 'wnba-matchup-zone-elbow', 'wnba-hedge-low-help'
];
const releaseIds = [...firstBatchIds, ...priorityIds, ...ballEventIds, ...reviewedIds];

async function temporaryJson(context, name) {
  const directory = await mkdtemp(join(tmpdir(), 'playlines-competition-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const target = join(directory, name);
  return async (data) => {
    await writeFile(target, JSON.stringify(data));
    return target;
  };
}

function locate(plays, id) {
  const frame = plays.flatMap(play => play.frames).find(candidate => candidate.id === id);
  assert.ok(frame, id);
  return frame;
}

test('full acceptance build is reproducible and retains each source ID, frame order and reviewed league count', async () => {
  const source = JSON.parse(await readFile(new URL('playlines-competition-cases.json', sourceDirectory)));
  const acceptance = await loadCompetition({ mode: 'acceptance' });
  const again = await loadCompetition({ mode: 'acceptance' });
  assert.deepEqual(acceptance, again);
  assert.equal(acceptance.sourceSha256, competitionSourceSha256);
  assert.equal(acceptance.counts.plays, 24);
  assert.equal(acceptance.counts.frames, 271);
  assert.deepEqual(acceptance.counts.leagues, source.counts);
  assert.deepEqual(acceptance.counts.sides, { offense: 14, defense: 10 });
  assert.deepEqual(acceptance.plays.map(play => [play.id, play.frames.map(frame => frame.id)]),
    source.plays.map(play => [play.id, play.frames.map(frame => frame.id)]));
  assert.ok(acceptance.changes.some(change => change.location === 'cba-ucla-sideline-06.actions[0].points' &&
    change.before[0][1] === 94 && change.after[0][1] === 98));
  assert.equal(locate(source.plays, 'fiba-france-hedge-recover-block-12').ballEvent.kind, 'blocked-shot');
  assert.deepEqual(locate(source.plays, 'wnba-inbound-lane-jump-07').ballAction.points, [[46, 94], [50, 77]]);
});

test('release, retained first batch and rollback use their own versioned approved lesson lists', async () => {
  const release = await loadCompetition();
  const firstBatch = await loadCompetition({ manifestPath: new URL('import-manifest.first-batch.json', sourceDirectory) });
  const priority = await loadCompetition({ manifestPath: new URL('import-manifest.priority-b.json', sourceDirectory) });
  const rollback = await loadCompetition({ mode: 'rollback' });
  assert.deepEqual(release.plays.map(play => play.id), releaseIds);
  assert.equal(release.counts.frames, 259);
  assert.deepEqual(firstBatch.plays.map(play => play.id), firstBatchIds);
  assert.equal(firstBatch.counts.frames, 22);
  assert.deepEqual(priority.plays.map(play => play.id), [...firstBatchIds, ...priorityIds]);
  assert.equal(priority.counts.frames, 67);
  assert.deepEqual(rollback.plays, []);
  assert.equal(rollback.counts.frames, 0);
  assert.equal(release.dataVersion, rollback.dataVersion);
  assert.notEqual(release.manifestVersion, rollback.manifestVersion);
  assert.equal(rollback.manifestId, 'competition-v0-baseline');
  for (const play of release.plays) {
    const review = release.caseReviews[play.id];
    assert.equal(review.status, 'approved');
    assert.match(review.contentSha256, /^[a-f0-9]{64}$/);
    assert.ok(review.evidence.length >= 2);
    assert.equal(play.caseRef.dataVersion, release.dataVersion);
    assert.deepEqual(play.caseRef.game, play.game);
    assert.notEqual(play.caseRef.game, play.game);
  }
  for (const id of [...firstBatchIds, 'cba-full-court-press', 'wnba-matchup-zone-elbow']) {
    assert.equal(release.plays.find(play => play.id === id).game.reconstruction, '源于实战的教学编排');
  }
  for (const id of ['nba-raptors-box-and-one', 'cba-ucla-sideline']) {
    assert.equal(release.plays.find(play => play.id === id).game.reconstruction, '多个实战回合合成');
  }
  for (const id of [...priorityIds, 'wnba-inbound-lane-jump', 'fiba-france-hedge-recover-block']) {
    assert.equal(release.plays.find(play => play.id === id).game.reconstruction, '单回合教学复原');
  }
  assert.deepEqual(Object.entries(release.caseReviews).filter(([, review]) => review.status === 'pending').map(([id]) => id),
    ['fiba-spain-italy-blitz-rotate']);
  const all = await loadCompetition({ mode: 'acceptance' });
  assert.ok(all.plays.find(play => play.id === 'nba-spurs-horns-backdoor').game.aliases.includes('San Antonio Spurs'));
  assert.ok(all.plays.find(play => play.id === 'wnba-inbound-lane-jump').game.aliases.includes('Minnesota Lynx'));
  assert.ok(all.plays.find(play => play.id === 'fiba-france-hedge-recover-block').game.aliases.includes('Slovenia'));
});

test('rejects unknown, duplicate, uncertified and historical IDs and stale per-case acceptance', async context => {
  const save = await temporaryJson(context, 'manifest.json');
  for (const [caseIds, message] of [
    [['unknown-tactic'], /unknown-tactic.*未知战术/],
    [[releaseIds[0], releaseIds[0]], /cba-post-double.*重复战术/],
    [['fiba-spain-italy-blitz-rotate'], /fiba-spain-italy-blitz-rotate.*尚未放行.*fiba-spain-italy-blitz-rotate-06/]
  ]) {
    const manifestPath = await save({ schemaVersion: 1, id: 'competition-test-invalid', caseIds });
    await assert.rejects(loadCompetition({ manifestPath }), message);
  }
  await assert.rejects(loadCompetition({ mode: 'acceptance', reservedIds: ['nba-spurs-horns-backdoor'] }),
    /nba-spurs-horns-backdoor.*历史示例冲突/);
  const reviews = JSON.parse(await readFile(new URL('case-review.json', sourceDirectory)));
  reviews.cases[releaseIds[0]].contentSha256 = '0'.repeat(64);
  const reviewPath = await save(reviews);
  await assert.rejects(loadCompetition({ reviewPath }), /cba-post-double.*内容已变更/);
});

test('invalid original data fails with the frame identifier and exact review fingerprint rejects rewritten source', async context => {
  const file = new URL('playlines-competition-cases.json', sourceDirectory);
  const source = JSON.parse(await readFile(file));
  const save = await temporaryJson(context, 'bad-source.json');
  const noEvent = structuredClone(source);
  locate(noEvent.plays, 'cba-two-three-zone-11').ball = 'o1';
  await assert.rejects(loadCompetition({ sourcePath: await save(noEvent) }), /cba-two-three-zone-11.*球权改变缺少事件/);
  const duplicate = structuredClone(source);
  duplicate.plays[0].frames[1].id = duplicate.plays[0].frames[0].id;
  await assert.rejects(loadCompetition({ sourcePath: await save(duplicate) }), /nba-spurs-horns-backdoor-01.*帧 ID.*重复/);
  const displaced = structuredClone(source);
  locate(displaced.plays, 'cba-post-double-04').actions[0].points[0][0] = 101;
  await assert.rejects(loadCompetition({ sourcePath: await save(displaced) }), /cba-post-double-04.*动作坐标/);
  await assert.rejects(loadCompetition({ sourcePath: await save(source) }), /SHA-256.*评审库存不符/);
});

test('calibrated anchors, event contact and explicit basket retain source geometry', async () => {
  const { plays } = await loadCompetition({ mode: 'acceptance' });
  for (const [id, point] of [
    ['nba-spurs-horns-backdoor-05', [22, 51]],
    ['nba-warriors-drive-kick-extra-pass-03', [46, 64]],
    ['nba-warriors-drive-kick-extra-pass-07', [69, 64]],
    ['nba-spurs-transition-give-back-three-03', [27, 52]],
    ['nba-spurs-transition-give-back-three-06', [61, 37]],
    ['fiba-serbia-box-one-reversal-08', [60, 48]],
    ['fiba-belgium-corner-reversal-03', [28, 45]],
    ['nba-raptors-box-and-one-03', [26, 45]]
  ]) {
    const pass = locate(plays, id).actions.find(action => action.kind === 'pass');
    assert.deepEqual([pass.anchors.start, pass.points[0]], ['fixed', point], id);
  }
  for (const [id, player, point, before] of [
    ['wnba-baseline-return-corner', 'o1', [98.4, 28], '03'],
    ['wnba-decoy-stagger-back-screen', 'o2', [49, 98], '03'],
    ['cba-baseline-lob', 'o4', [1.6, 68], '08'],
    ['cba-ucla-sideline', 'o1', [22, 98], '03'],
    ['cba-full-court-press', 'o4', [1.6, 49], '04']
  ]) {
    const frame = locate(plays, id + '-' + before);
    assert.ok(frame.players.find(item => item.id === player).inbound);
    assert.deepEqual(frame.actions.find(action => action.kind === 'pass').points[0], point, frame.id);
  }
  for (const [id, kind, target, points, result, ball] of [
    ['wnba-inbound-lane-jump-07', 'interception', 'd5', [[46, 98], [50, 77]], 'possession', 'd5'],
    ['cba-full-court-press-10', 'interception', 'd2', [[34, 12], [34, 30]], 'possession', 'd2'],
    ['fiba-france-hedge-recover-block-12', 'block', 'd2', [[78, 59], [81, 56]], 'dead', null]
  ]) {
    const frame = locate(plays, id);
    assert.equal(frame.ball, ball);
    assert.equal(frame.ballAction, undefined);
    assert.ok(!frame.actions.some(action => ['pass', 'shot'].includes(action.kind)));
    assert.deepEqual([frame.ballEvent.kind, frame.ballEvent.target, frame.ballEvent.points, frame.ballEvent.result], [kind, target, points, result]);
    assert.ok(frame.ballEvent.release < frame.ballEvent.contact);
  }
  for (const id of ['cba-baseline-lob-10', 'wnba-inbound-lane-jump-11']) {
    const shot = locate(plays, id).actions.find(action => action.kind === 'shot');
    assert.equal(shot.goal, 'right');
    assert.deepEqual(shot.points.at(-1), [90.67, 50]);
  }
  const established = locate(plays, 'wnba-hedge-low-help-03').actions.find(action => action.kind === 'screen');
  for (const id of ['wnba-hedge-low-help-04', 'wnba-hedge-low-help-05']) {
    const frame = locate(plays, id);
    const { continuationOf, label, ...wall } = frame.actions.find(action => action.kind === 'screen');
    assert.deepEqual({ ...wall, label: established.label }, established, id);
    assert.equal(continuationOf, 'wnba-hedge-low-help-03');
    assert.match(frame.teaching, /同一掩护站位/);
  }
  assert.ok(!locate(plays, 'wnba-hedge-low-help-06').actions.some(action => action.kind === 'screen'));
  assert.equal(plays.flatMap(play => play.frames).flatMap(frame => frame.actions)
    .filter(action => action.kind === 'screen' && !action.continuationOf).length, 22);
});
