(() => {
  const PL = window.PL;
  const referenceUrl = 'https://www.nba.com/news/2023-nba-finals-film-study-game-1';
  const setup = [[29,52],[42,81],[72,87],[42,47],[78,69],[34,51],[47,75],[73,81],[47,49],[76,64]];
  const screened = [[30,52],[42,81],[72,87],[35,48],[78,69],[34,51],[47,75],[73,81],[47,49],[76,64]];
  const drive = [[57,30],[42,81],[72,87],[39,39],[78,69],[43,35],[47,75],[73,81],[60,34],[76,64]];
  const shoot = [[57,30],[42,81],[72,87],[38,36],[78,69],[50,32],[47,75],[73,81],[57,36],[76,64]];
  const actor = (number) => `${number < 5 ? 'o' : 'd'}${number % 5 + 1}`;
  const line = (kind, player, points, label, extra = {}) => ({
    kind, player, points, label, team: player[0] === 'o' ? 'offense' : 'defense', ...extra
  });
  const screen = line('screen', 'o4', [screened[3]], '约基奇定位掩护，穆雷朝空角一侧推进。', { target: 'o1', defender: 'd1', angle: 12 });
  const offense = [
    [],
    [screen],
    [line('dribble','o1',[screened[0],[39,38],drive[0]],'穆雷借掩护朝空角推进，吸引阿德巴约。'),
     line('pop','o4',[screened[3],drive[3]],'约基奇脱离掩护后在外线接应。')],
    [line('pass','o1',[drive[0],shoot[3]],'穆雷回传约基奇。',{target:'o4'})],
    [line('shot','o4',[shoot[3],PL.hoop('half','right')],'约基奇接球命中三分。')]
  ];
  const defense = [
    [],
    [],
    [line('defend','d4',[screened[8],drive[8]],'阿德巴约退守，在突破路径上接球。'),
     line('defend','d1',[screened[5],[39,42],drive[5]],'外线防守人从掩护后回追。')],
    [line('defend','d4',[drive[8],shoot[8]],'协防仍靠近突破点，回传形成外线空位。'),
     line('defend','d1',[drive[5],shoot[5]],'外线防守人继续向持球侧恢复。')],
    []
  ];
  const description = '2023 年 NBA 总决赛 G1，掘金对热火。第三节中段的空侧挡拆，按 NBA 官方复盘自绘。站位与非持球路线为教学近似。';
  const openingNote = '掘金进攻 1 号为穆雷，4 号为约基奇。热火防守 4 号为阿德巴约，其余号码用于区分场上角色。';
  const stages = [
    [setup, 'o1', '空侧站位', openingNote, openingNote],
    [screened, 'o1', '侧翼挡拆', '约基奇移到持球人侧面掩护。', '观察掩护与退守球员的相对位置。'],
    [drive, 'o1', '运球攻击退守', '穆雷沿空侧运球，约基奇留在外线形成接应。', '阿德巴约退守保护篮下，穆雷继续推进牵制他。'],
    [shoot, 'o4', '回传到外线', '穆雷把球回传给外线的约基奇。', '退守的防守者仍深，回传点出现出手机会。'],
    [shoot, null, '接球出手', '约基奇接球命中三分。', '回传后未能及时收回外线空间，约基奇命中三分。']
  ];
  for (const side of ['offense','defense']) {
    const isOffense = side === 'offense';
    const frames = stages.map(([positions,ball,title,attackNote,defenseNote], index) => ({
      id: `nba-g1-${index}`, t: index, title, ball,
      note: isOffense ? attackNote : defenseNote,
      players: positions.map(([x,y], number) => ({ id: actor(number), x, y })),
      actions: isOffense ? offense[index] : defense[index].concat(index === 1 || index === 2 ? [screen] : []),
      motionActions: isOffense ? defense[index] : offense[index]
    }));
    PL.teaching.push({
      id: `nba-den-mia-${side}`, related: `nba-den-mia-${isOffense ? 'defense' : 'offense'}`,
      title: isOffense ? '掘金对热火 · 空侧挡拆回传' : '热火对掘金 · 空侧挡拆退守',
      description, source: 'NBA 案例', family: '挡拆', tags: ['空侧', '总决赛'], category: isOffense ? '半场进攻' : '人盯人防守',
      keywords: ['NBA', 'Denver Nuggets', 'Miami Heat', 'Murray', 'Jokic', 'Pick and Roll', '约基奇', '穆雷', '掘金', '热火'],
      displayName: '2023 总决赛 G1 · 第三节', referenceUrl, court: 'half', direction: 'right',
      side, timeMode: 'auto', thumbnailFrame: 2, frames
    });
  }
})();
