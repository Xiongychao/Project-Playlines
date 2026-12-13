// Reviewed concepts only. Cards have no line-up, coordinates, timing or action plan.
const knowledgeCards = [
  ['offball-gap', ['电梯门', '电梯掩护', '电梯双掩护', 'elevator doors', 'elevator door', 'elevator screen'],
    '无球队员先从两名队友之间穿出，两人待他离开后再合拢，阻挡追防者。穿门人可以继续传球。',
    ['off_ball', 'cross_between', 'close_after_clear'], ['从两人外侧绕行', '穿越前已经合门', '两人只是并排站立'],
    '电梯门坏例复核记录 · FIBA Europe 篮球术语手册第 45 页'],
  ['pick-and-roll', ['挡拆顺下', '挡拆', 'pick and roll', 'p&r', 'pnr'],
    '队友为持球人设置掩护，借过后拆开。明确要求顺下时，掩护人向篮筐移动。', ['on_ball_screen', 'separate'],
    ['只从掩护人身边经过，防守路线没有受到影响'], '半场攻防复核 O-09'],
  ['pick-and-pop', ['挡拆外弹', '外弹', 'pick and pop'],
    '掩护完成后，掩护人向外拉开接球空间。', ['on_ball_screen', 'pop'], ['掩护人向篮下顺下'], '半场攻防复核 O-10'],
  ['horns', ['牛角', '牛角战术', 'horns'], '两名内线分居两侧肘区，持球人在弧顶，其余队员拉开。',
    ['both_elbows', 'top_handler', 'spacing'], ['两名内线同时站在同一侧'], '半场攻防复核 O-01、O-08'],
  ['hammer', ['锤子', '锤子战术', 'hammer'], '底线突破与弱侧背掩护配合，为弱侧底角的队友创造机会。',
    ['baseline_drive', 'weak_side_back_screen', 'corner'], ['只有同侧的持球挡拆'], '半场攻防复核 O-03'],
  ['spain', ['西班牙挡拆', '西班牙式挡拆', 'spain pnr', 'spain pick and roll'],
    '持球挡拆中，另一名队友给顺下人的防守者做背掩护。', ['on_ball_screen', 'roll', 'back_screen'],
    ['两人同时掩护持球人'], '半场攻防复核 O-02']
].map(([id, aliases, meaning, requires, excludes, source]) => ({
  id: 'term-' + id, term: aliases[0], aliases, meaning, requires, excludes, source, review: 'approved', version: 1
}));

const normalizeTerm = word => word.normalize('NFKC').toLowerCase().replace(/[\s_-]+/gu, '');

export function searchKnowledge({term, context = ''} = {}) {
  if (typeof term !== 'string' || !term.trim() || term.length > 80 || typeof context !== 'string' || context.length > 250)
    return {ok: false, code: 'INVALID_TERM', message: '请传入术语和可选的原话上下文。'};
  const query = normalizeTerm(term);
  const scope = normalizeTerm(context);
  const ranked = [];
  for (const card of knowledgeCards) {
    if (card.review !== 'approved' || card.version !== 1) continue;
    const aliases = card.aliases.map(normalizeTerm);
    const exact = aliases.includes(query);
    const phrase = Math.max(0, ...aliases.map(name => query.includes(name) ? name.length : 0));
    const related = card.requires.map(normalizeTerm).includes(query);
    if (!exact && !phrase && !related) continue;
    const score = (exact ? 1000 : phrase ? 100 + phrase : 1) + (aliases.some(name => scope.includes(name)) ? 0.5 : 0);
    ranked.push({score, card});
  }
  ranked.sort((a, b) => b.score - a.score);
  return {ok: true, matches: ranked.slice(0, 3).map(({card}) => structuredClone(card))};
}
