export const ids = ['o1', 'o2', 'o3', 'o4', 'o5', 'd1', 'd2', 'd3', 'd4', 'd5'];
const opening = [[30, 45], [70, 82], [49, 17], [44, 65], [80, 28], [36, 45], [69, 76], [52, 21], [50, 61], [76, 32]];
export const makeAction = (kind, player, points, label, extra = {}) => ({
  kind, player, points, label, team: player.startsWith('d') ? 'defense' : 'offense', ...extra,
});
export function makeFrame(id, title, ball, actions = [], replacements = {}, note = '') {
  return {
    id, title, note, ball, actions, duration: null, clock: null,
    players: ids.map((playerId, index) => {
      const [x, y] = replacements[playerId] || opening[index];
      return { id: playerId, x, y };
    }),
  };
}
const wall = makeAction('screen', 'o4', [[38, 50]], '进攻 4 号为进攻 1 号掩护，影响防守 1 号', { target: 'o1', defender: 'd1' });
const roll = makeAction('roll', 'o4', [[38, 50], [52, 70], [76, 50]], '进攻 4 号顺下到禁区');
const pop = makeAction('pop', 'o4', [[38, 50], [58, 65], [67, 88]], '进攻 4 号外弹到外线');
const pass = makeAction('pass', 'o1', [[56, 55], [76, 50]], '进攻 1 号传给进攻 4 号', { target: 'o4' });
const shot = makeAction('shot', 'o1', [[56, 55], [85, 50]], '进攻 1 号投篮');
const common = [
  makeFrame('open', '开场阵型', 'o1', [], {}, '正式开场说明'),
  makeFrame('wall', '建立掩护', 'o1', [wall], { o4: [38, 50], d4: [46, 56] }, '正式掩护说明'),
];
export function branchFrames(under = false) {
  const defender = under ? [48, 38] : [49, 62];
  const approach = makeAction(under ? 'under' : 'over', 'd1', [[36, 45], under ? [44, 40] : [37, 60], defender], under ? '防守 1 号绕后' : '防守 1 号挤过');
  const dribble = makeAction('dribble', 'o1', [[30, 45], [39, 58], [56, 55]], '进攻 1 号借掩护推进');
  const moving = { o1: [56, 55], o4: [38, 50], d1: defender };
  const finish = { ...moving, o4: under ? [67, 88] : [76, 50] };
  return [
    ...common,
    makeFrame('cross', under ? '绕后' : '挤过', 'o1', [approach, dribble], moving, '观察守法与持球方向'),
    makeFrame('roll', under ? '4 号外弹' : '4 号顺下', 'o1', [under ? pop : roll], finish),
    { ...makeFrame('end', under ? '1 号自己出手' : '4 号顺下接球', under ? null : 'o4', [under ? shot : pass], finish), ballAction: under ? shot : pass },
  ];
}
export function sampleRecords() {
  const play = {
    id: 'qa-pnr', title: '验收挡拆', category: '挡拆', tags: ['验收标签'], side: 'personal',
    court: 'half', direction: 'right', timeMode: 'auto',
    frames: branchFrames(),
    scenarios: [
      { id: 'qa-over', name: '挤过', frames: branchFrames() },
      { id: 'qa-under', name: '绕后', frames: branchFrames(true) },
    ],
  };
  const draft = structuredClone(play);
  draft.scenarios[0].frames[0].note = '新草稿说明';
  const simple = { ...structuredClone(play), id: 'qa-second', title: '验收空切', category: '半场进攻', tags: ['切入'], scenarios: undefined };
  const draftOnly = { ...structuredClone(simple), id: 'qa-draft', title: '验收未完成草稿', category: '其他', tags: [] };
  return [
    { id: play.id, formal: play, draft, date: 3 },
    { id: simple.id, formal: simple, draft: null, date: 2 },
    { id: draftOnly.id, formal: null, draft: draftOnly, date: 1 },
  ];
}


export async function seed(context, records = sampleRecords()) {
  await context.addInitScript((fixtures) => {
    if (window !== window.top) return;
    const key = 'playlines-v1';
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(fixtures));
  }, records);
}
