export const viewports = {
  D: { width: 1440, height: 900 }, P: { width: 390, height: 844 },
  L: { width: 844, height: 390 }, Pmin: { width: 320, height: 568 }, Pwide: { width: 430, height: 932 },
};

export const fixtureIds = ['half-left', 'half-right', 'full-left', 'full-right'].map(id => `court-f1-${id}`);

const lineup = [
  ['o1',20,35], ['o2',79,22], ['o3',40,20], ['o4',56,60], ['o5',50,50],
  ['d1',31,40], ['d2',69,28], ['d3',40,40], ['d4',72,65], ['d5',39,71],
];
const action = (kind, player, points, extra = {}) => ({
  kind, player, points, label: `${player} ${kind}`, confirmed: true,
  team: player.startsWith('o') ? 'offense' : 'defense', ...extra,
});

export function legacyRim(court, direction) {
  const right = court === 'full' ? 816 : 770;
  return [100 * (direction === 'left' ? 900 - right : right) / 900, 50];
}

export function courtFixture(id) {
  const [, , court, direction] = id.split('-');
  const rim = legacyRim(court, direction);
  const opposite = legacyRim(court, direction === 'left' ? 'right' : 'left');
  const inbound = {
    'half-left': [0,43,'baseline'], 'half-right': [100,44,'baseline'],
    'full-left': [52,0,'sideline'], 'full-right': [49,100,'sideline'],
  }[`${court}-${direction}`];
  const players = (adjusted = {}) => lineup.map(([id, x, y]) => {
    if (id === 'o2' && !adjusted.o2) return { id, x: inbound[0], y: inbound[1], inbound: inbound[2] };
    [x, y] = adjusted[id] ?? [x, y];
    return { id, x, y };
  });
  const frame = (step, title, ball, lineup, actions, extra = {}) => ({
    id: `${id}-${step}`, title, note: `球场验收 ${title}`, ball, players: lineup,
    t: (step - 1) * 3, duration: 3, actions, ...extra,
  });
  const frames = [
    frame(1, '实战布阵', 'o1', players(), []),
    frame(2, '折线跑位和掩护', 'o1', players({ o1:[40,40], o2:[78,25] }), [
      action('dribble','o1',[[20,35],[32,35],[40,35],[40,40]]),
      action('run','o2',[inbound.slice(0,2),[78,25]]),
      action('screen','o4',[[56,60]],{ target:'o1', defender:'d4', angle:30 }),
      action('boxout','d3',[[40,40]],{ angle:30, target:'o3' }),
    ]),
    frame(3, '出手', null, players({ o1:[40,40], o2:[78,25] }), [
      action('shot','o1',[[40,40],rim],{ control:[56,24] }),
    ]),
    frame(4, '抢到篮板', 'd4', players({ o1:[40,40], o2:[78,25] }), [
      action('rebound','d4',[court === 'full' ? opposite : rim,[72,65]], {
        target:'d4', ...(court === 'full' ? { goal: direction === 'left' ? 'right' : 'left' } : {}),
      }),
    ]),
    frame(5, '争夺落定', 'o3', players({ o1:[40,40], o2:[78,25] }), [], {
      ballEvent: {
        kind:'interception', from:'d4', target:'o3', receiver:'o3', result:'possession', release:.2, contact:.7,
        points:[[72,65],[40,20]], control:[59,33],
      },
    }),
  ];
  const alternate = structuredClone(frames);
  alternate[1].title = '分支折线跑位和掩护';
  alternate[2].title = '分支出手';
  return {
    id, title: `球场验收 ${court} ${direction}`, description:'新旧球场坐标契约夹具',
    category: '半场进攻', tags:['球场验收'], side:'personal', timeMode:'duration',
    court, direction, frames,
    scenarios: [{ id:'main', name:'夹具主情景', frames }, { id:'alternate', name:'夹具第二情景', frames:alternate }],
  };
}

export async function saveCourtFixtures(page) {
  await page.evaluate((fixtures) => fixtures.forEach(play => PL.saveFormal(play)), fixtureIds.map(courtFixture));
}
