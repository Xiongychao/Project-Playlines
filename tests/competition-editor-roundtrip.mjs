import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { eventually, launchBrowser } from './playwright.mjs';

const control = (page, name, value) => page.locator(`[data-${name}="${value}"]`);
const edit = (page, name) => control(page, 'ed', name);
const field = (page, name) => control(page, 'field', name);
const actionIndex = (frame, kind) => frame.actions.findIndex((action) => action.kind === kind);
const action = (frame, kind) => frame.actions[actionIndex(frame, kind)];

async function record(page, id) {
  return page.evaluate((id) => JSON.parse(localStorage.getItem('playlines-v1')).find((row) => row.id === id), id);
}

async function copyCase(page, base, lessonId) {
  await page.goto(`${base}/#player?id=${lessonId}`);
  const source = await page.evaluate((id) => structuredClone(PL.getPlay(id)), lessonId);
  await control(page, 'command', 'copy').click();
  await page.waitForURL('**#editor?*');
  const id = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
  return { id, source };
}

async function save(page, title) {
  await edit(page, 'save').click();
  await page.locator('[name="title"]').fill(title);
  await page.getByRole('button', { name: '保存战术', exact: true }).click();
}

async function formal(page, id, title) {
  return eventually(async () => {
    const entry = await record(page,id);
    assert.equal(entry?.formal?.title, title);
    return entry.formal;
  });
}

async function verifyRepair(page, base) {
  const { id, source } = await copyCase(page, base, 'fiba-serbia-box-one-reversal');
  await save(page, '原始接球与出手版本');
  const first = await formal(page, id, '原始接球与出手版本');
  const firstPass = action(first.frames[7],'pass');
  assert.deepEqual(firstPass.points[0], [60,48]);
  await page.goto(`${base}/#editor?id=${id}`);

  await edit(page, 'frame:7').click();
  await edit(page, `edit-action:${actionIndex(first.frames[7],'pass')}`).click();
  await field(page, 'action-target').selectOption('o3');
  await edit(page, 'confirm-action').click();
  await save(page, '更改回传接球人后的修订版本');
  assert.match(await page.getByRole('dialog').innerText(), /第 8 帧需要核对/);
  assert.deepEqual((await record(page,id)).formal, first);
  await page.reload();
  assert.equal((await record(page,id)).draft.frames[7].ball, 'o3');
  for (let i=7;i<=10;i++) {
    await edit(page, `frame:${i}`).click();
    await field(page, 'note').fill(i===7?'5 号从原点回传，由 3 号接管。':'3 号延续球权，观察防守阵型。');
    if (await edit(page, 'review-done').count()) await edit(page, 'review-done').click();
  }
  await edit(page, 'frame:11').click();
  assert.ok(await edit(page, 'review-done').isDisabled());
  await edit(page, `edit-action:${actionIndex(first.frames[11],'shot')}`).click();
  await field(page, 'action-player').selectOption('o3');
  await edit(page, 'confirm-action').click();
  await field(page, 'note').fill('3 号接续持球并完成出手。');
  await edit(page, 'review-done').click();
  await save(page, '完成关联修复的回传版本');
  const repaired = await formal(page,id,'完成关联修复的回传版本');
  await page.reload();
  assert.deepEqual((await record(page,id)).formal, repaired);
  assert.deepEqual(action(repaired.frames[7],'pass').points[0], firstPass.points[0]);
  assert.deepEqual(repaired.frames[7].ballEvent,{kind:'pass',from:'o5',target:'o3'});
  assert.ok(repaired.frames.slice(7,11).every(({ ball }) => ball==='o3'));
  assert.deepEqual(repaired.frames[11].ballEvent,{kind:'shot',from:'o3'});
  assert.equal(repaired.frames[11].ball,null);
  assert.deepEqual(repaired.caseRef,first.caseRef);
  assert.deepEqual(await page.evaluate((id) => PL.getPlay(id), source.id),source);
}

async function verifyHoops(page,base) {
  const full = await copyCase(page,base,'wnba-inbound-lane-jump');
  const explicit = action(full.source.frames[10],'shot');
  assert.equal(explicit.goal,'right');
  await edit(page,'frame:10').click();
  await edit(page,'add').first().click();
  await edit(page,'tool:ball').click();
  await field(page,'set-ball').selectOption('d5');
  await edit(page,'add').first().click();
  await edit(page,'tool:pass').click();
  await field(page,'action-kind').selectOption('shot');
  await field(page,'action-player').selectOption('d5');
  await edit(page,'confirm-action').click();
  const draft = (await record(page,full.id)).draft;
  const defaultShot = action(draft.frames[12],'shot');
  assert.equal(defaultShot.goal,'default');
  assert.ok(defaultShot.points.at(-1)[0]>90);
  await field(page,'direction').selectOption('left');
  await save(page,'明确右篮与默认左篮');
  await formal(page,full.id,'明确右篮与默认左篮');
  await page.reload();
  const switched=(await record(page,full.id)).formal;
  assert.deepEqual(action(switched.frames[10],'shot'),explicit);
  assert.ok(action(switched.frames[12],'shot').points.at(-1)[0]<10);
  assert.deepEqual(switched.frames[6].ballEvent,full.source.frames[6].ballEvent);

  const block = await copyCase(page,base,'fiba-france-hedge-recover-block');
  const event = block.source.frames[11].ballEvent;
  await edit(page,'frame:11').click();
  await edit(page,'court:full').click();
  await field(page,'direction').selectOption('left');
  await save(page,'全场左篮设置下的封盖');
  await formal(page,block.id,'全场左篮设置下的封盖');
  await page.reload();
  const end=(await record(page,block.id)).formal.frames[11];
  assert.deepEqual(end.ballEvent,event);
  assert.deepEqual(end.ballEvent.points.at(-1),[81,56]);
  assert.equal(end.ball,null);
}

async function verifyLegacyPullup(page,base) {
  for (const lesson of ['nba-nuggets-dho-pullup','nba-lakers-scram-switch']) {
    const { id,source }=await copyCase(page,base,lesson);
    const end=source.frames[10];
    assert.equal(end.ballEvent.kind,'shot');
    assert.ok(action(end,'pullup'));
    await edit(page,'frame:10').click();
    await edit(page,`edit-action:${actionIndex(end,'pullup')}`).click();
    await edit(page,'confirm-action').click();
    await save(page,'旧急停事件的个人副本');
    const saved=await formal(page,id,'旧急停事件的个人副本');
    assert.deepEqual(saved.frames[10].actions,end.actions);
    assert.deepEqual(saved.frames[10].ballEvent,end.ballEvent);
  }
}

export async function exerciseCompetitionRoundtrip(page, base) {
  await verifyRepair(page,base);
  await verifyHoops(page,base);
  await verifyLegacyPullup(page,base);
  console.log('COMPETITION EDITOR ROUNDTRIP PASS — repaired possession, independent hoop/deflection anchors and legacy pullup copy/save');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const browser=await launchBrowser();
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    await exerciseCompetitionRoundtrip(page,(process.env.PLAYLINES_URL || 'http://127.0.0.1:4317').replace(/\/$/,''));
  } finally {
    await browser.close();
  }
}
