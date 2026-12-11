const roster = ['o1', 'o2', 'o3', 'o4', 'o5', 'd1', 'd2', 'd3', 'd4', 'd5'];
const movement = ['run', 'dribble', 'defend', 'over', 'under', 'roll', 'pop', 'stepback', 'baseline'];
const actionKinds = [...movement, 'screen', 'pass', 'shot', 'pullup', 'boxout', 'rebound'];
const categories = ['挡拆', '半场进攻', '个人攻防', '边线球与底线球', '人盯人防守', '区域防守', '其他'];
const participant = { type: 'string', enum: roster };
const maybeParticipant = { anyOf: [participant, { type: 'null' }] };
const string = { type: 'string' };
const number = { type: 'number' };
const array = (items) => ({ type: 'array', items });
const object = (properties) => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false
});
const coordinate = object({ x: number, y: number });
const schema = object({
  title: string,
  description: string,
  category: { type: 'string', enum: categories },
  tags: array(string),
  court: { type: 'string', enum: ['half', 'full'] },
  direction: { type: 'string', enum: ['left', 'right'] },
  frames: array(object({
    title: string, note: string, ball: maybeParticipant,
    positions: object(Object.fromEntries(roster.map((id) => [id, coordinate]))),
    actions: array(object({
      kind: { type: 'string', enum: actionKinds }, player: participant,
      target: maybeParticipant, defender: maybeParticipant, via: array(coordinate), label: string
    }))
  }))
});

const instructions = `你是一名篮球教练。把用户的篮球描述变成可回放的五对五关键帧。只填写战术结构，禁止输出代码、链接、媒资和个人数据。对非篮球输入给出一个明确注明适用假设的基础训练回合。用用户的语言写简短指令。赛况无资料时不要编造真实比赛或球员。
安排 3–6 帧，首帧用 actions:[] 表示开场；每帧 positions 必须包含 o1–o5、d1–d5 十个不同球员的实际站位。坐标从画面左上算，x,y 都是 0–100，场内大致 x 5–95、y 6–94；半场默认向右，篮筐在 [86,50]。尽量给每个标记留出距离，用稳定的对位、弱侧宽度及合理协防表现攻防。每次移动发生在到达的那一帧，一人每段至多一条移动线。via 填有意义的中间拐点，普通直线留空。
每帧说明保持简洁，描述角色、动作或防守阅读。传球的 player 必须是该段开始的持球人，target 是接球队友且该帧 ball 为 target。投篮/干拔结束帧的 ball 为 null，抢到篮板则 ball 为收球人。挡拆提供 target（借掩护的队友）和 defender（被影响的对手）并在防守者身侧站定。无需 target/defender 的动作填 null。一段至多一次球权事件（pass、shot、pullup、rebound）。确保至少有一个确实可演示的跑动或动作；无关人员仍保持有意义的站位。用户首选的场地、跑动、传球与结束方式优先。`;

export class GenerationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function assertData(valid) {
  if (!valid) throw new GenerationError(502, '模型结果缺少完整或一致的五对五战术，请重试。');
}

function shortText(value, limit) {
  assertData(typeof value === 'string' && value.trim());
  return value.trim().slice(0, limit);
}

function point(value) {
  assertData([value?.x, value?.y].every((axis) => Number.isFinite(axis) && axis >= 0 && axis <= 100));
  return [value.x, value.y];
}

function playerOrNull(id) {
  assertData(id === null || roster.includes(id));
  return id;
}

function basket(court, direction) {
  const right = court === 'full' ? 90.67 : 85.56;
  return [direction === 'left' ? 100 - right : right, 50];
}

function convertAction(raw, current, previous, play) {
  assertData(raw && actionKinds.includes(raw.kind) && roster.includes(raw.player));
  assertData(Array.isArray(raw.via) && raw.via.length <= 6);
  const { kind, player } = raw;
  const target = playerOrNull(raw.target);
  const defender = playerOrNull(raw.defender);
  const start = previous.positions[player];
  const end = current.positions[player];
  const hoop = basket(play.court, play.direction);
  const team = player[0] === 'o' ? 'offense' : 'defense';
  const action = { kind, player, team, label: shortText(raw.label, 85), confirmed: true };
  if (kind === 'screen') {
    assertData(target && target !== player && target[0] === player[0] && defender && defender[0] !== player[0]);
    const [x, y] = current.positions[defender];
    return { ...action, points: [end], target, defender, angle: Math.atan2((y - end[1]) * 560 / 900, x - end[0]) * 180 / Math.PI };
  }
  if (kind === 'pass') {
    assertData(target && target !== player && target[0] === player[0] && previous.ball === player && current.ball === target);
    return { ...action, target, points: [start, current.positions[target]] };
  }
  if (kind === 'shot' || kind === 'pullup') {
    assertData(previous.ball === player && current.ball === null);
    return { ...action, goal: 'default', points: [end, hoop] };
  }
  if (kind === 'rebound') {
    assertData(current.ball === player);
    return { ...action, goal: 'default', target: player, points: [hoop, end] };
  }
  if (kind === 'boxout') return { ...action, points: [end] };
  return { ...action, points: [start, ...raw.via.map(point), end] };
}

export function normalizePlan(raw) {
  assertData(raw && ['half', 'full'].includes(raw.court) && ['left', 'right'].includes(raw.direction));
  assertData(Array.isArray(raw.frames) && raw.frames.length >= 3 && raw.frames.length <= 7);
  assertData(Array.isArray(raw.tags) && categories.includes(raw.category));
  const play = {
    title: shortText(raw.title, 75), description: shortText(raw.description, 240),
    category: raw.category, tags: [...new Set(raw.tags.slice(0, 6).map((tag) => shortText(tag, 20)))],
    court: raw.court, direction: raw.direction, side: 'personal', timeMode: 'auto'
  };
  let previous;
  let motion = false;
  play.frames = raw.frames.map((frame, index) => {
    assertData(frame && Array.isArray(frame.actions) && frame.actions.length <= 8);
    const positions = Object.fromEntries(roster.map((id) => [id, point(frame.positions?.[id])]));
    const ball = playerOrNull(frame.ball);
    const current = { positions, ball };
    const players = roster.map((id) => ({ id, x: positions[id][0], y: positions[id][1] }));
    let actions = [];
    if (previous) {
      actions = frame.actions.map((action) => convertAction(action, current, previous, play));
      const movers = actions.filter((action) => movement.includes(action.kind));
      assertData(new Set(movers.map((action) => action.player)).size === movers.length);
      assertData(actions.filter((action) => ['pass', 'shot', 'pullup', 'rebound'].includes(action.kind)).length <= 1);
      motion ||= actions.length > 0 || ball !== previous.ball || roster.some((id) => {
        const [x, y] = positions[id];
        const [beforeX, beforeY] = previous.positions[id];
        return Math.hypot(x - beforeX, y - beforeY) > .05;
      });
    } else {
      assertData(frame.actions.length === 0);
    }
    previous = current;
    return { id: `ai-frame-${index + 1}`, t: index, title: shortText(frame.title, 75), note: shortText(frame.note, 240), players, ball, actions };
  });
  assertData(motion);
  return play;
}

export function modelKey(environment) {
  return environment.PLAYLINES_AI_API_KEY || environment.DEEPSEEK_API_KEY;
}

export async function generatePlan(prompt, { environment = process.env, fetcher = fetch } = {}) {
  const key = modelKey(environment);
  if (!key) throw new GenerationError(503, '服务端尚未配置在线模型。你可以打开明确标注的离线示例。');
  const baseUrl = (environment.PLAYLINES_AI_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '');
  let response;
  try {
    response = await fetcher(`${baseUrl}/responses`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(45_000),
      redirect: 'error',
      body: JSON.stringify({
        model: 'deepseek-flash',
        instructions, input: prompt, reasoning: { effort: 'none' }, max_output_tokens: 3900,
        text: { format: { type: 'json_schema', name: 'playlines_tactic', schema } }
      })
    });
  } catch {
    throw new GenerationError(502, '暂时无法连接在线模型，请稍后重试。');
  }
  if (!response.ok) {
    if (response.status === 429) throw new GenerationError(429, '模型服务暂时繁忙或已到配额，请稍后重试。');
    throw new GenerationError(502, '在线模型调用失败，请稍后重试或检查服务端配置。');
  }
  try {
    const result = await response.json();
    const content = (result.output || []).flatMap((item) => item.content || []);
    if (result.status === 'incomplete' || content.some((item) => item.type === 'refusal')) {
      throw new GenerationError(502, '模型未完成这个战术，请缩短需求或调整描述再试。');
    }
    const structured = content.filter((item) => item.type === 'output_text').map((item) => item.text).join('');
    return normalizePlan(JSON.parse(structured));
  } catch (error) {
    if (error instanceof GenerationError) throw error;
    throw new GenerationError(502, '模型没有返回可读取的战术，请重试。');
  }
}
