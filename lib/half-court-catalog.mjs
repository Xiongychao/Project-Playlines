import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export const halfCourtVersion = 'half-court-v1';
export const frozenHalfCourtSha256 = '8f2003f72f7d2e7e079779cdd1ce0d90c4cd7928257893b995ef844852f60483';
const frozenReportSha256 = '542fc4b1f9da1e3ad7310ec90f812550f1fa26cce69853a18d0b9a83162d99ef';

const dataPath = new URL('../docs/fixtures/half-court-v1.json', import.meta.url);
const reportPath = new URL('../docs/Playlines 进攻与防守战术复核.html', import.meta.url);
const defaultManifestPath = new URL('../content/teaching/half-court-manifest.v1.json', import.meta.url);
const sha256 = value => createHash('sha256').update(value).digest('hex');
const caseId = key => 'hc-v1-' + key.toLowerCase();
const assertData = (condition, location, message) => {
  if (!condition) throw new Error(`半场教学清单 ${location}：${message}`);
};

const actionNames = {
  run:'无球跑位', defend:'移动防守', dribble:'持球推进', over:'从持球侧挤过',
  under:'从近篮侧绕后', roll:'向篮筐顺下', pop:'外弹接应', baseline:'沿底线跑位',
  pass:'传球', shot:'投篮', pullup:'急停投篮'
};
const rosterName = id => `${id?.startsWith('o') ? '红' : '蓝'} ${id?.slice(1)} 号`;

const commentary = {
  'O-01': {
    0:{ note:'红 1 弧顶持球，红 3 位于右肘，红 4 位于左底角。双肘与两侧打开传切空间。' },
    1:{ note:'红 3 由右肘横切，带开跟防者，为另一侧红 2 的后门空切清出通道。' }
  },
  'O-05': {
    4:{ note:'红 2 从交会处转身反跑，红 1 同时转向外侧拉开，蓝 2 随后追红 2。红 5 仍在高位持球。',
       teaching:'用慢放观察红 1 外拉与红 2 反跑的重叠时间。' },
    5:{ title:'红 1 外拉到三分线，红 2 继续反跑', note:'红 1 向外与红 2 向内同时延续。蓝 1 随外拉人，蓝 2 追反跑人，红 5 等到传球窗出现再给球。' },
    10:{ note:'红 2 利用与红 1 同时反向跑动形成的传球窗接球，随后从篮筐另一侧完成反扣。' }
  },
  'D-04': {
    3:{ note:'红 1 把球传给背身的红 5。球飞行时蓝 4 保持弱侧防守位，蓝 5 守在红 5 的篮侧。',
       trigger:'红 5 接稳后，蓝 4 才从弱侧向中路收缩。' }
  }
};

function verifiedResponsibilities(number, frames) {
  if (number === 'O-03') {
    const start = frames[7];
    const turn = frames[8];
    return [{
      kind:'switch', frameId:turn.id, establishedFrameId:frames[9].id, defender:'d4',
      attacker:'o2', fromAttacker:'o4', partner:'d2',
      notBeforeMs:1000*(start.t + (turn.t-start.t)*turn.reviewStarts.d4),
      message:'蓝 4 在红 2 起步时就换出了。请让红 2 先切，再由蓝 4 接管，蓝 2 留守红 4。'
    }];
  }
  if (number === 'D-04') {
    return [{
      kind:'trap', frameId:frames[5].id, defender:'d4', attacker:'o5', partner:'d5',
      eventFrameId:frames[3].id, trigger:'catch', notBeforeMs:1000*frames[3].t,
      message:'蓝 4 可先收窄，红 5 接稳球以后才能夹击。'
    }];
  }
  if (number === 'D-05') {
    const start = frames[6];
    const pass = frames[7];
    return [{
      kind:'closeout', frameId:pass.id, defender:'d3', attacker:'o3', eventFrameId:pass.id,
      trigger:'release', notBeforeMs:1000*(start.t+(pass.t-start.t)*pass.ballEvent.release),
      message:'蓝 3 应在跨场传球离开红 2 之后再扑左底角。'
    }];
  }
  return [];
}

function actionsWithMetadata(actions, frameId, prior, group) {
  return actions?.map((action, index) => ({
    ...action,
    id: frameId + ':' + group + ':' + (index + 1),
    fromFrameId: prior?.id ?? frameId,
    toFrameId: frameId,
    team: action.team ?? (action.player.startsWith('o') ? 'offense' : 'defense'),
    label: action.label ?? [rosterName(action.player), actionNames[action.kind] ?? action.kind,
      action.target ? rosterName(action.target) : null].filter(Boolean).join(' '),
    pathMode: action.pathMode ?? (action.points?.length > 2 ? 'explicit' : 'bound')
  }));
}

function frameWithMetadata(frame, index, record) {
  const prior = record.play.frames[index - 1];
  const phase = record.phases.find(({ first, last }) => index > first && index <= last) ?? record.phases[0];
  const edit = commentary[record.id]?.[index] ?? {};
  const actions = actionsWithMetadata(frame.actions, frame.id, prior, 'primary') ?? [];
  const motionActions = actionsWithMetadata(frame.motionActions, frame.id, prior, 'motion');
  const flight = [...actions, ...(motionActions ?? [])].find(({ kind }) => ['pass', 'shot', 'pullup'].includes(kind));
  const inferred = !frame.ballEvent && flight;
  const ballEvent = frame.ballEvent ?? (flight && {
    kind: flight.kind === 'pullup' ? 'shot' : flight.kind, from: flight.player,
    ...(flight.target ? { target: flight.target } : {}),
    inferred:true
  });
  const handoff = record.id === 'O-04' && index === 8;
  return {
    ...frame, ...edit, actions, ...(motionActions ? { motionActions } : {}),
    note: edit.note ?? frame.note ?? frame.title ?? phase.title,
    trigger: edit.trigger ?? frame.trigger ?? (index === 0 ? '初始站位与球权' : phase.title),
    teaching: edit.teaching ?? frame.teaching ?? phase.test,
    ...(ballEvent ? { ballEvent: {
      ...ballEvent, id: frame.id + ':ball', timing:halfCourtVersion,
      release:ballEvent.release ?? (ballEvent.kind === 'shot' ? .55 : .2),
      contact:ballEvent.contact ?? 1,
      ...(inferred && handoff ? { subtype:'handoff' } : {}),
      ...(flight?.kind === 'pullup' ? { subtype:'pullup' } : {})
    }} : {})
  };
}

function checkManifest(manifest, baseline, reservedIds) {
  assertData(manifest?.schemaVersion === 1 && manifest.id === halfCourtVersion && manifest.baselineSha256 === frozenHalfCourtSha256 &&
    Array.isArray(manifest.lessons), 'v1', '版本、冻结来源或 lessons 无效');
  const originals = new Map(baseline.map(lesson => [lesson.id,lesson]));
  const ids = new Set();
  const numbers = new Set();
  const blockedIds = new Set(reservedIds);
  for (const current of manifest.lessons) {
    const { id, number, sourceKey, version, status, side, order, contentSha256, category, family, tags, screenBeneficiaries } = current;
    const original = originals.get(number);
    assertData(!ids.has(id) && !numbers.has(number), id ?? number, '重复课 ID 或显示编号');
    assertData(original && id === caseId(original.origin) && !blockedIds.has(id), id ?? number, '未知课或内部 ID 与来源不匹配');
    assertData(sourceKey === original.origin && version === halfCourtVersion && status === 'approved', id, '来源、版本或放行状态不匹配');
    assertData(contentSha256 === sha256(JSON.stringify(original)), id, '内容指纹不匹配');
    assertData(side === original.side && order === baseline.indexOf(original) + 1,
      id, '分类或顺序与冻结清单不符');
    assertData(typeof category === 'string' && typeof family === 'string' && Array.isArray(tags) &&
      Array.isArray(screenBeneficiaries) && screenBeneficiaries.length === original.play.screens.length &&
      screenBeneficiaries.every(id => /^o[1-5]$/.test(id)), id, '分类、标签或掩护角色缺失');
    ids.add(id);
    numbers.add(number);
  }
  for (const lesson of baseline) assertData(numbers.has(lesson.id), lesson.id, '缺少必需课');
  assertData(manifest.lessons.every((lesson,index) => lesson.order === index + 1),
    manifest.id,'课程没有按冻结顺序排列');
  const byNumber = new Map(manifest.lessons.map(lesson => [lesson.number,lesson]));
  for (const lesson of manifest.lessons) {
    const related = byNumber.get(originals.get(lesson.number).related[0]);
    assertData(related && related.id === lesson.related, lesson.id, '关联课程无效：' + lesson.related);
  }
  const presets = { roll:byNumber.get('O-09').id, defense:byNumber.get('D-03').id };
  for (const [usage,id] of Object.entries(presets)) {
    assertData(manifest.presets?.[usage] === id, usage, '预置课程无效：' + manifest.presets?.[usage]);
  }
}

function compileLesson(record, entry) {
  const { id, sourceKey, number, side, category, family, tags, related, relatedTitle, contentSha256, screenBeneficiaries } = entry;
  const { game, title, read, short, source:league, audit, sources, phases:segments, play, comparison } = record;
  const versionFields = { animationVersion:halfCourtVersion, rulesVersion:halfCourtVersion, templateVersion:halfCourtVersion };
  const basic = league === '基础';
  const frames = play.frames.map((frame,index) => frameWithMetadata(frame, index, record));
  const phases = segments.map((phase,index) => ({
    ...phase, id:id + ':phase:' + String(index + 1).padStart(2,'0'),
    fromFrameId:frames[phase.first].id, toFrameId:frames[phase.last].id
  }));
  const screens = play.screens.map((screen,index) => ({
    ...screen, id:id + ':screen:' + (index + 1), beneficiary:screenBeneficiaries[index],
    length:.86, thickness:.18
  }));
  const alternate = comparison ? {
    ...comparison, id:id + ':comparison', frameId:comparison.frame.id,
    frame:frameWithMetadata(comparison.frame,segments[comparison.phase].last,record)
  } : undefined;
  const source = basic ? '基础示范' : league + ' 案例';
  const provenance = game ? { ...game, aliases:[game.team,game.opponent,...tags], designNotes:game.notes, sources } : undefined;
  const responsibilities = verifiedResponsibilities(number,frames);
  return {
    ...play, ...versionFields, id, sourceKey, displayNumber:number, contentSha256,
    ...(number === 'O-09' ? { tokenScale:.76, screenRoutes:[
      { screenId:screens[0].id, frameId:frames[3].id, actor:'d1', side:'over' }
    ] } : {}),
    title, short, description:read, family, category, tags, keywords:[number,short,sourceKey,...tags], side, source,
    ...(basic ? {} : { league, game:provenance }),
    thumbnailFrame:segments[(audit?.number ?? 2)-1].last,
    referenceUrl:sources[0]?.url, referenceLabel:sources[0]?.label, sources, related, relatedTitle,
    phases, screens, audit, frames, responsibilities,
    ...(alternate ? { comparison:alternate } : {}),
    caseRef:{ id, sourceKey, displayNumber:number, dataVersion:halfCourtVersion, contentSha256,
      ...(provenance ? { game:provenance } : {}), title, source, sources }
  };
}

export async function loadHalfCourtCatalog({ manifestPath = defaultManifestPath, reservedIds = [] } = {}) {
  const [raw,manifestRaw] = await Promise.all([readFile(dataPath),readFile(manifestPath,'utf8')]);
  assertData(sha256(raw) === frozenHalfCourtSha256, 'half-court-v1.json', '冻结源的 SHA-256 不匹配');
  const baseline = JSON.parse(raw);
  const manifest = JSON.parse(manifestRaw);
  checkManifest(manifest,baseline,reservedIds);
  const byNumber = new Map(baseline.map(lesson => [lesson.id,lesson]));
  const plays = manifest.lessons.map(entry => compileLesson(byNumber.get(entry.number),entry));
  const counts = {
    plays:plays.length,
    frames:plays.reduce((sum,play)=>sum+play.frames.length,0),
    phases:plays.reduce((sum,play)=>sum+play.phases.length,0),
    screens:plays.reduce((sum,play)=>sum+play.screens.length,0),
    sides:{ offense:10, defense:5 }
  };
  assertData(plays.every(play => play.court === 'half' && play.direction === 'right' && play.frames.at(-1).t === 8) &&
    Object.entries(counts.sides).every(([side,n])=>plays.filter(play=>play.side===side).length===n) &&
    counts.plays === 15 && counts.frames === 170 && counts.phases === 115 && counts.screens === 14,
  manifest.id,'冻结主题、时间或批次数量不一致');
  return {
    mode:'release', manifestId:manifest.id, dataVersion:halfCourtVersion,
    manifestVersion:sha256(JSON.stringify({ manifest, plays })), counts, plays, presets:manifest.presets
  };
}

export async function readFrozenHalfCourtReport() {
  const html = await readFile(reportPath);
  assertData(sha256(html) === frozenReportSha256, 'Playlines 进攻与防守战术复核.html', '冻结 HTML 的 SHA-256 不匹配');
  return html.toString('utf8');
}

export function teachingOpeningIndex(plays, dataVersion, legacyVersion = dataVersion) {
  return { dataVersion, plays: plays.map(play => ({
    id:play.id, title:play.title, family:play.family, category:play.category, court:play.court, direction:play.direction,
    tags:play.tags, keywords:play.keywords, sourceKey:play.sourceKey, displayNumber:play.displayNumber,
    sourceVersion:play.caseRef?.dataVersion ?? legacyVersion,
    animationVersion:play.animationVersion, templateVersion:play.templateVersion,
    frames:[{ players:play.frames[0].players, ball:play.frames[0].ball }],
    roleActions:[
      ...play.frames.flatMap(frame => [...(frame.actions ?? []), ...(frame.motionActions ?? [])])
        .filter(({ kind }) => ['screen','pass','shot','pullup'].includes(kind))
        .map(({ id, kind, player, target, defender }) => ({ id, kind, player, target, defender })),
      ...(play.screens ?? []).map(({ id, by, beneficiary, against, from, to }) =>
        ({ id, kind:'screen', player:by, target:beneficiary, defender:against, from, to }))
    ]
  })) };
}
