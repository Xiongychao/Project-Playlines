import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { loadHalfCourtCatalog, readFrozenHalfCourtReport, teachingOpeningIndex } from '../lib/half-court-catalog.mjs';
import { searchOpenings } from '../lib/tactic-agent-rules.mjs';

const data = new URL('../docs/fixtures/half-court-v1.json',import.meta.url);
const manifest = new URL('../content/teaching/half-court-manifest.v1.json',import.meta.url);
const transitions = frame => [...frame.actions, ...(frame.motionActions ?? [])];
const movement = ({ kind, player, points, control, anchors }) => ({ kind, player, points, control, anchors });
const rawScreen = ({by,against,from,to,center,tangent}) => ({by,against,from,to,center,tangent});
const digest = value => createHash('sha256').update(value).digest('hex');
const execute = promisify(execFile);

test('frozen report and candidate catalog preserve all activity, actions, ball owners, and timing', async () => {
  const [raw,html,catalog] = await Promise.all([readFile(data,'utf8'),readFrozenHalfCourtReport(),loadHalfCourtCatalog()]);
  assert.equal(digest(html),'542fc4b1f9da1e3ad7310ec90f812550f1fa26cce69853a18d0b9a83162d99ef');
  assert.equal(html.match(/<script[^>]*id=["']payload["'][^>]*>(.*?)<\/script>/s)?.[1],raw);
  assert.deepEqual(catalog.counts,{plays:15,frames:170,phases:115,screens:14,sides:{offense:10,defense:5}});
  const byNumber = new Map(catalog.plays.map(play=>[play.displayNumber,play]));
  for (const source of JSON.parse(raw)) {
    const active = byNumber.get(source.id);
    assert.equal(active.sourceKey,source.origin,source.id);
    assert.equal(active.contentSha256,digest(JSON.stringify(source)),source.id);
    assert.equal(active.related,byNumber.get(source.related[0]).id,source.id);
    assert.equal(active.phases.length,source.phases.length,source.id);
    for (const [index,phase] of active.phases.entries()) {
      const original = source.phases[index];
      for (const key of ['first','last','roles','title','test']) assert.deepEqual(phase[key],original[key],phase.id);
      assert.equal(phase.fromFrameId,active.frames[phase.first].id,phase.id);
      assert.equal(phase.toFrameId,active.frames[phase.last].id,phase.id);
    }
    assert.deepEqual(active.screens.map(rawScreen),source.play.screens,source.id);
    for (const [index,frame] of active.frames.entries()) {
      const original = source.play.frames[index];
      for (const key of ['players','t','duration','ball','reviewStarts']) assert.deepEqual(frame[key],original[key],frame.id);
      assert.ok(frame.note && frame.trigger && frame.teaching,frame.id);
      assert.deepEqual(transitions(frame).map(movement),transitions(original).map(movement),frame.id);
      for (const action of transitions(frame)) assert.ok(action.id && action.team && action.label,frame.id);
      if (original.ballEvent) assert.ok(!frame.ballEvent.inferred);
    }
    if (source.comparison) {
      assert.equal(active.comparison.phase,source.comparison.phase);
      assert.deepEqual(transitions(active.comparison.frame).map(movement),transitions(source.comparison.frame).map(movement));
    }
  }
  const frames = catalog.plays.flatMap(play=>play.frames);
  assert.equal(frames.flatMap(transitions).filter(action=>action.kind==='pass').length,26);
  assert.equal(frames.flatMap(transitions).filter(action=>['shot','pullup'].includes(action.kind)).length,13);
  assert.equal(frames.filter(frame=>!!frame.ballEvent).length,39);
  assert.equal(frames.filter(frame=>!!frame.reviewStarts).length,49);
  assert.equal(frames.flatMap(frame=>Object.keys(frame.reviewStarts ?? {})).length,79);
  assert.equal(catalog.plays.filter(play=>!!play.game).length,12);
  assert.equal(byNumber.get('O-09').id,catalog.presets.roll);
  assert.deepEqual(byNumber.get('O-09').frames.map(frame=>frame.ball),['o1','o1','o1','o1','o1','o4',null]);
  assert.equal(byNumber.get('O-03').sourceKey,'nba-nuggets-hammer');
  assert.equal(byNumber.get('O-04').frames.length,18);
  const lowPost = byNumber.get('D-04').frames[3];
  assert.match(lowPost.note,/球飞行时蓝 4 保持弱侧防守位/);
  assert.match(lowPost.trigger,/红 5 接稳后，蓝 4 才/);
});

test('half-court manifest rejects duplicate ids, missing lessons, dangling links and unreleased metadata', async t => {
  const folder = await mkdtemp(join(tmpdir(),'playlines-half-court-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const original = JSON.parse(await readFile(manifest,'utf8'));
  const manifestPath = join(folder,'manifest.json');
  for (const [edit,expected] of [
    [value=>{ value.lessons.push(value.lessons[0]); },/hc-v1-nba-spurs-horns-backdoor.*重复/],
    [value=>{ value.lessons.splice(8,1); },/O-09.*缺少/],
    [value=>{ value.lessons[0].related='bad-course'; },/hc-v1-nba-spurs-horns-backdoor.*bad-course/],
    [value=>{ value.lessons[0].status='pending'; },/hc-v1-nba-spurs-horns-backdoor.*放行/],
  ]) {
    const candidate = structuredClone(original);
    edit(candidate);
    await writeFile(manifestPath,JSON.stringify(candidate));
    await assert.rejects(loadHalfCourtCatalog({manifestPath}),expected);
    await assert.rejects(execute(process.execPath,['scripts/build.mjs'],{
      cwd:new URL('..',import.meta.url),
      env:{...process.env,PLAYLINES_TEACHING_VERSION:'current',PLAYLINES_COMPETITION_MODE:'release',
        PLAYLINES_HALF_COURT_MANIFEST:manifestPath}
    }),expected);
  }
});

test('the same catalog supplies current presets, both screen roles in Hammer, and no retired openings', async () => {
  const {dataVersion,plays} = await loadHalfCourtCatalog();
  const catalog = teachingOpeningIndex(plays,dataVersion);
  assert.deepEqual(catalog.plays.map(play=>play.id),plays.map(play=>play.id));
  const correct = {family:'锤子战术',court:'half',direction:'right',roles:{ball:'o1',screener:'o4',beneficiary:'o2',defender:'d2'}};
  assert.deepEqual(searchOpenings(correct,{catalog}).matches.map(match=>match.id),['hc-v1-nba-nuggets-hammer']);
  assert.deepEqual(searchOpenings({...correct,roles:{...correct.roles,defender:'d5'}},{catalog}).matches,[]);
  assert.deepEqual(searchOpenings({...correct,family:'电梯门',roles:{}},{catalog}).matches,[]);
  assert.equal(catalog.plays.flatMap(play=>play.roleActions).filter(action=>action.kind==='screen').length,14);
});
