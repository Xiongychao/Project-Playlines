import assert from 'node:assert/strict';
import { eventually } from './playwright.mjs';

const edit = (page, name) => page.locator(`[data-ed="${name}"]`);
const field = (page, name) => page.locator(`[data-field="${name}"]`);
const playButton = (page, name) => page.locator(`[data-command="${name}"]`);
const pass = (frame) => frame.actions.find((action) => action.kind === 'pass');
const sourceId = (frameId) => frameId.slice(0, -3);
const framesToCheck = {
  'nba-spurs-horns-backdoor-05': [22,51],
  'nba-warriors-drive-kick-extra-pass-03': [46,64],
  'nba-warriors-drive-kick-extra-pass-07': [69,64],
  'nba-spurs-transition-give-back-three-03': [27,52],
  'nba-spurs-transition-give-back-three-06': [61,37],
  'fiba-serbia-box-one-reversal-08': [60,48],
  'fiba-belgium-corner-reversal-03': [28,45],
  'nba-raptors-box-and-one-03': [26,45],
};

async function record(page, id) {
  return page.evaluate((id) => JSON.parse(localStorage.getItem('playlines-v1')).find((row) => row.id === id), id);
}

async function copy(page, base, id) {
  await page.goto(`${base}/#player?id=${id}`);
  await playButton(page, 'copy').click();
  await page.waitForURL('**#editor?*');
  return new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
}

async function save(page, title) {
  await edit(page, 'save').click();
  await page.locator('input[name="title"]').fill(title);
  await page.getByRole('button', { name: '保存战术', exact: true }).click();
}

async function dragBystander(page, id, x, y) {
  const board = page.locator('.ed-court svg.pl-court');
  await board.scrollIntoViewIfNeeded();
  const actor = await board.locator(`[data-player="${id}"]`).boundingBox();
  assert.ok(actor);
  const destination = await board.evaluate((svg, { x, y }) => {
    const view = svg.viewBox.baseVal;
    const point = new DOMPoint(view.width * x / 100, view.height * y / 100).matrixTransform(svg.getScreenCTM());
    return [point.x, point.y];
  }, { x, y });
  await edit(page, 'tool:move').click();
  await page.mouse.move(actor.x + actor.width / 2, actor.y + actor.height / 2);
  await page.mouse.down();
  await page.mouse.move(...destination, { steps: 5 });
  await page.mouse.up();
}

async function verifyPassing(page, base, catalog) {
  for (const [frameId, start] of Object.entries(framesToCheck)) {
    const lesson = catalog.find(({ id }) => id === sourceId(frameId));
    const index = lesson.frames.findIndex(({ id }) => id === frameId);
    const frame = lesson.frames[index];
    const original = pass(frame);
    const copyId = await copy(page, base, lesson.id);
    await edit(page, `frame:${index}`).click();
    await edit(page, `edit-action:${frame.actions.indexOf(original)}`).click();
    await edit(page, 'confirm-action').click();
    assert.deepEqual(pass((await record(page, copyId)).draft.frames[index]), original, `${frameId}: unchanged confirmation`);
    const used = new Set(lesson.frames.slice(index, index + 2).flatMap(({ actions }) =>
      actions.flatMap(({ player, target, defender }) => [player, target, defender])));
    const bystander = frame.players.find(({ id, x, y }) => !used.has(id) && x >= 10 && x <= 90 && y >= 10 && y <= 90);
    assert.ok(bystander, frameId);
    await dragBystander(page, bystander.id, bystander.x + 6, bystander.y - 5);
    const draftFrame = (await record(page, copyId)).draft.frames[index];
    assert.notDeepEqual(draftFrame.players.find(({ id }) => id === bystander.id), bystander);
    assert.deepEqual(pass(draftFrame), original, `${frameId}: bystander should not rewrite the pass`);
    assert.deepEqual(pass(draftFrame).points[0], start);
    await save(page, `保真验收 ${frameId}`);
    await eventually(async () => assert.ok((await record(page, copyId)).formal, `${frameId}: formal save`));
    await page.goto(`${base}/#editor?id=${copyId}`);
    await page.reload();
    assert.deepEqual(pass((await record(page, copyId)).formal.frames[index]), original, `${frameId}: reload`);

    if (frameId !== 'fiba-serbia-box-one-reversal-08') continue;
    await edit(page, `frame:${index}`).click();
    await edit(page, `edit-action:${frame.actions.indexOf(original)}`).click();
    await field(page, 'action-target').selectOption('o3');
    await edit(page, 'confirm-action').click();
    let updated = (await record(page, copyId)).draft.frames[index];
    assert.equal(updated.ball, 'o3');
    assert.equal(updated.ballEvent.target, 'o3');
    assert.equal(pass(updated).target, 'o3');
    assert.deepEqual(pass(updated).points[0], start);
    const receiver = updated.players.find(({ id }) => id === 'o3');
    assert.deepEqual(pass(updated).points.at(-1), [receiver.x, receiver.y]);
    assert.match(pass(updated).label, /3\s*号/);
    assert.equal(updated.note, frame.note, 'authored note is retained for review');
    assert.equal(updated.reviewNote, true);
    await edit(page, 'undo').click();
    assert.deepEqual(pass((await record(page, copyId)).draft.frames[index]), original);
    await edit(page, 'redo').click();
    assert.equal((await record(page, copyId)).draft.frames[index].ballEvent.target, 'o3');
    await save(page, '存在关联待核对的塞尔维亚副本');
    assert.match(await page.getByRole('dialog').innerText(), /第\s*\d+\s*帧需要核对/);
    await page.reload();
    const preserved = await record(page, copyId);
    assert.equal(preserved.draft.frames[index].ball, 'o3');
    assert.deepEqual(pass(preserved.formal.frames[index]), original, 'failed new edit preserves old formal version');
  }
  console.log('T04 PASS — eight independent pass anchors, unrelated move, save/reload; 13-08 role change, undo/redo, draft and formal separation');
}

async function verifyScreens(page, base, catalog) {
  for (const [id, index] of [['nba-suns-spain-roll', 5], ['cba-ucla-sideline', 3], ['fiba-serbia-gortat-screen', 8]]) {
    const lesson = catalog.find((play) => play.id === id);
    const frame = lesson.frames[index];
    const wall = frame.actions.find(({ kind }) => kind === 'screen');
    const copyId = await copy(page, base, lesson.id);
    await edit(page, `frame:${index}`).click();
    await edit(page, `edit-action:${frame.actions.indexOf(wall)}`).click();
    await edit(page, 'confirm-screen').click();
    const walls = (await record(page, copyId)).draft.frames[index].actions.filter(({ kind }) => kind === 'screen');
    assert.deepEqual(walls, frame.actions.filter(({ kind }) => kind === 'screen'), `${id}: confirmation retains the recorded short wall`);
    await edit(page, 'add').first().click();
    assert.deepEqual((await record(page, copyId)).draft.frames[index + 1].actions, []);
    await edit(page, 'tool:off-ball-screen').click();
    await edit(page, `candidate:${wall.player}`).click();
    await field(page, 'screen-handler').selectOption(wall.target);
    await field(page, 'screen-defender').selectOption(wall.defender);
    await edit(page, 'confirm-screen').click();
    const added = (await record(page, copyId)).draft.frames[index + 1].actions.filter(({ kind }) => kind === 'screen');
    assert.deepEqual(added.map(({ player, target, defender }) => [player, target, defender]), [[wall.player, wall.target, wall.defender]]);
    await edit(page, 'edit-action:0').click();
    const defender = wall.defender === 'd1' ? 'd2' : 'd1';
    await field(page, 'screen-defender').selectOption(defender);
    await edit(page, 'confirm-screen').click();
    assert.deepEqual((await record(page, copyId)).draft.frames[index + 1].actions
      .filter(({ kind }) => kind === 'screen').map((action) => action.defender), [defender]);
  }
  console.log('T05 PASS — three explicit off-ball screens preserve existing roles and can be created on a blank frame');
}

async function verifyEditableEvents(page, base, catalog) {
  for (const [lessonId, index] of [
    ['wnba-inbound-lane-jump', 6], ['cba-full-court-press', 9], ['fiba-france-hedge-recover-block', 11],
  ]) {
    const lesson = catalog.find(({ id }) => id === lessonId);
    const original = lesson.frames[index].ballEvent;
    const copyId = await copy(page, base, lessonId);
    await edit(page, `frame:${index}`).click();
    if (lessonId === 'wnba-inbound-lane-jump') {
      await edit(page, 'add').first().click();
      const inserted = (await record(page, copyId)).draft.frames[index + 1];
      assert.equal(inserted.ball, original.target);
      assert.deepEqual(inserted.actions, []);
      assert.equal(inserted.ballEvent, undefined);
      assert.equal(inserted.ballAction, undefined);
      await edit(page, 'undo').click();
      await edit(page, `frame:${index}`).click();
      await edit(page, 'frame-menu').click();
      await edit(page, 'duplicate').click();
      assert.deepEqual((await record(page, copyId)).draft.frames[index + 1].ballEvent, original);
      await save(page, '抢断重复帧保留待复核');
      assert.match(await page.getByRole('dialog').innerText(), /第\s*\d+\s*帧需要核对/);
      await page.keyboard.press('Escape');
      await edit(page, 'undo').click();
      await edit(page, `frame:${index}`).click();
    }
    await edit(page, 'edit-event').click();
    await edit(page, 'confirm-event').click();
    assert.deepEqual((await record(page, copyId)).draft.frames[index].ballEvent, original);
    await edit(page, 'edit-event').click();
    await edit(page, 'remove-event').click();
    const frame = (await record(page, copyId)).draft.frames[index];
    assert.equal(frame.ballEvent, undefined, `${lessonId}: remove event`);
    assert.equal(frame.ballAction, undefined);
    assert.ok(!frame.actions.some(({ kind }) => ['pass','shot','pullup','rebound','interception','block'].includes(kind)));
    await edit(page, 'undo').click();
    assert.deepEqual((await record(page, copyId)).draft.frames[index].ballEvent, original);
    await edit(page, 'redo').click();
    assert.equal((await record(page, copyId)).draft.frames[index].ballEvent, undefined);
    await edit(page, 'tool:event').click();
    await field(page, 'event-kind').selectOption(original.kind);
    await field(page, 'event-from').selectOption(original.from);
    const actor = original.target === 'd1' ? 'd2' : 'd1';
    await field(page, 'event-target').selectOption(actor);
    await field(page, 'event-origin').fill(original.points[0].join(','));
    const contact = original.points.at(-1).map((value) => value - 1);
    await field(page, 'event-impact').fill(contact.join(','));
    await field(page, 'event-release').fill('20');
    await field(page, 'event-contact').fill('80');
    await field(page, 'event-result').selectOption(original.result);
    await edit(page, 'event-preview:contact').click();
    await edit(page, 'confirm-event').click();
    const now = (await record(page, copyId)).draft.frames[index];
    assert.equal(now.ballEvent.target, actor);
    assert.deepEqual(now.ballEvent.points.at(-1), contact);
    assert.equal(now.ball, original.result === 'possession' ? actor : null);
  }
  console.log('T06 EDITOR PASS — three events can be confirmed, removed, restored, and re-recorded with a new actor and contact point');
}

export async function exerciseCompetitionEditor(page, base, catalog) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await verifyPassing(page, base, catalog);
  await verifyScreens(page, base, catalog);
  await verifyEditableEvents(page, base, catalog);
}
