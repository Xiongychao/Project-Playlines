const phase = (title, first, last, roles, test) => ({title, first, last, roles:roles.split(' '), test});

const pair = 'o1 o2 d1 d2';
const four = 'o1 o4 d1 d4';
const ballScreenOpening = phase('初始站位与盯人',0,0,pair,'红 1 持球，蓝 1 在红 1 的靠篮一侧。红 2 与蓝 2 是第二组对位。');
const ballScreenSet = phase('掩护到位',0,1,pair,'红 2 上提前没有掩护图标。红 2 到位站定时，蓝 1 与红 2 之间出现实心屏。');

export const focused = [
  {id:'AR-01',title:'4 号持球掩护 → 顺下接球终结',category:'挡拆进攻',source:['screen','roll'], focus:1,
    phases:[
      phase('初始站位与盯人',0,0,four,'只核对红 1、红 4 和对应蓝 1、蓝 4。红 1 开场持球，蓝 1 在靠篮一侧，画面没有掩护图标。'),
      phase('4 号到位 → 实心屏出现',0,2,four,'0–1.199 秒红 4 上提，画面没有掩护图标。1.200 秒红 4 到位，蓝 1 与红 4 正中间出现有厚度的实心屏，保持到 1.55 秒。'),
      phase('1 号贴肩借过',2,3,four,'红 1 从红 4 外侧借过，亮环继续标在红 1 身上。蓝 1 的跟防路线要能看出与红 1 的前后关系。'),
      phase('4 号向篮下顺下',3,4,four,'红 4 等红 1 借过后再离开掩护点，向禁区顺下。此段红 1 仍持球。'),
      phase('1 号传给 4 号',4,5,'o1 o4 d4','球从红 1 飞往红 4 已到达的位置。接球时金环转给红 4。'),
      phase('4 号近筐出手',5,6,'o4 d4','红 4 持球向篮筐再走一步，球从其出手点飞向篮筐，持球环消失。'),
    ]},
  {id:'AR-02',ref:'CT-06',title:'持球掩护 → 挤过再追防',category:'挡拆防守',phases:[
    ballScreenOpening,ballScreenSet,
    phase('蓝 1 从持球侧挤过',1,2,pair,'对照红 1、蓝 1 的路线。蓝 1 从与持球人相同的一侧过掩护，在红 1 身后。'),
    phase('蓝 1 恢复原对位',2,3,pair,'蓝 1 追到红 1 的篮侧，蓝 2 仍守红 2，两人职责保持。'),
  ]},
  {id:'AR-03',ref:'CT-07',title:'持球掩护 → 绕后再追防',category:'挡拆防守',phases:[
    ballScreenOpening,ballScreenSet,
    phase('蓝 1 从靠篮侧绕后',1,2,pair,'蓝 1 的中途路线在掩护人靠篮的一侧，与红 1 借过的路线分开。'),
    phase('蓝 1 恢复原对位',2,3,pair,'蓝 1 回到红 1 篮侧，蓝 2 仍站在红 2 附近。'),
  ]},
  {id:'AR-04',ref:'CT-05',title:'持球掩护 → 两名防守人换防',category:'挡拆防守',phases:[
    ballScreenOpening,ballScreenSet,
    phase('蓝 2 上前接管持球人',1,2,pair,'红 1 已从掩护旁借过，蓝 2 由原本跟红 2 的位置移到红 1 前方。'),
    phase('蓝 1 接走顺下人',2,3,pair,'最终蓝 2 守红 1，蓝 1 守红 2。两个新对位均有实际站位支持。'),
  ]},
  {id:'AR-05',ref:'CT-08',title:'持球掩护 → 大延误后各自回位',category:'挡拆防守',phases:[
    ballScreenOpening,ballScreenSet,
    phase('蓝 2 延误，红 1 被迫走宽',1,2,pair,'蓝 2 从红 2 身边提到持球人准备通过的位置，红 1 改走外侧。'),
    phase('蓝 1 先追回持球人',2,3,pair,'蓝 1 已站回红 1 篮侧，蓝 2 此时仍在延误区。'),
    phase('蓝 2 后回到顺下人身边',3,4,pair,'红 2 顺下后，蓝 2 才离开延误区并跟回红 2。'),
  ]},
  {id:'AR-06',ref:'CT-11',title:'持球掩护 → 外弹接球出手',category:'挡拆进攻',phases:[
    ballScreenOpening,ballScreenSet,
    phase('红 1 运球借过',1,2,pair,'红 1 贴掩护肩借过，红 2 保持站定，红 1 继续持球。'),
    phase('红 2 外弹到三分线外',2,3,pair,'红 2 离开掩护点去外线，落点在三分线外，有可见的接球空间。'),
    phase('红 2 先接球',3,4,'o1 o2 d2','球从红 1 到红 2，接球后金环转给红 2，蓝 2 启动扑防。'),
    phase('红 2 再投篮',4,5,'o2 d2','红 2 已完成接球，下一段才看到球离手。'),
  ]},
  {id:'AR-07',ref:'CT-14',title:'拒接 → 后门空切接球',category:'无球配合',phases:[
    phase('蓝 2 压住接球侧',0,0,'o1 o2 d2','红 1 持球，蓝 2 压在红 2 的传球线上，给红 2 留出篮侧身后空间。'),
    phase('红 2 从篮侧背切',0,1,'o1 o2 d2','红 2 从防守人的身后向篮筐切入，蓝 2 转身追，红 1 仍持球。'),
    phase('红 1 传到切入点',1,2,'o1 o2 d2','球到红 2 的近筐落点才转手。'),
  ]},
  {id:'AR-08',ref:'CT-15',title:'传球 → 空切 → 回传',category:'无球配合',phases:[
    phase('开场准备传切',0,0,'o1 o2 d1 d2','红 1 持球，红 2 在翼侧接应，蓝 1 在红 1 的篮侧。'),
    phase('红 1 先传给红 2',0,1,'o1 o2 d2','红 2 在翼侧接到球后亮环才转移。'),
    phase('红 1 无球切篮',1,2,'o1 o2 d1','红 1 绕蓝 1 的侧肩进篮下，蓝 1 转身追防，红 2 继续持球。'),
    phase('红 2 回传给红 1',2,3,'o1 o2 d1','红 1 在篮下收球。此段完成两次交接，前后持球人是红 1。'),
  ]},
  {id:'AR-09',ref:'CT-19',title:'无球背掩护 → 空切接球',category:'无球配合',phases:[
    phase('开场只看切入者与对位',0,0,'o1 o2 o3 d3','红 1 持球，红 3 在翼侧等切入，蓝 3 在其篮侧。'),
    phase('红 2 到蓝 3 背后站定',0,1,'o2 o3 d2 d3','红 2 设掩护前没有实心屏，站定后实心屏出现在红 2 与蓝 3 之间。'),
    phase('红 3 借背掩护切入',1,2,'o1 o2 o3 d3','红 3 绕过红 2 的外肩后切筐，蓝 3 走外侧追，红 2 在通过时保持站定。'),
    phase('红 1 传给切入人',2,3,'o1 o3 d3','红 3 在近筐接球，球路从红 1 开始。'),
  ]},
  {id:'AR-10',ref:'CT-17',title:'电梯门 → 穿门、合门与接投',category:'无球配合',phases:[
    phase('双人留门，红 3 在门后',0,0,'o1 o2 o3 o4 d3','红 2、红 4 留有通道，红 3 和追防的蓝 3 在入口侧。红 1 保有球权。'),
    phase('红 3 先穿门',0,1,'o2 o3 o4 d3','红 3 路线穿过两名队友之间，出口处红 3 已通过，蓝 3 还在入口侧。'),
    phase('红 2、红 4 合门并站定',1,2,'o2 o3 o4 d3','红 3 过门后两人才缩小间距。两人到位后显示实心屏，蓝 3 仍在入口侧并能留出绕行。'),
    phase('红 3 门外接球',2,3,'o1 o2 o3 o4 d3','蓝 3 从门外绕追，红 3 在门外等球到达。'),
    phase('红 3 接球后出手',3,4,'o3 d3','红 3 先接球再投篮，球从门外红 3 身上飞向篮筐。'),
  ]},
];

export function rollForReview(PL) {
  const seed = PL.teaching.find(play=>play.id === 'roll');
  const [open, arrived, used, caught, shot] = seed.frames;
  const noScreen = actions => actions.filter(action=>action.kind!=='screen');
  const all = frame => noScreen([...frame.actions,...(frame.motionActions || [])]);
  const placed = [
    {...open, actions:[], motionActions:[], note:'红 1 持球。观察红 1、红 4 和两名对应防守人。'},
    {...arrived, actions:all(arrived), motionActions:[], note:'红 4 此刻到位并站定，在蓝 1 与红 4 之间显示实心掩护屏。'},
    {...arrived, id:'ar01-set-hold', duration:.35, actions:[], motionActions:[], title:'4 号保持站定',note:'掩护已经建立，实心屏保持在设立点。'},
    {...used, duration:1.25, actions:all(used), motionActions:[], note:'红 1 持球借过，蓝 1 从侧后方追。实心屏在借过段开始后收起。'},
    {...caught, id:'ar01-roll', duration:.85, ball:'o1', actions:all(caught).filter(action=>!PL.isBallRouteAction(action)),
      motionActions:[], title:'4 号顺下到接球位置', note:'红 4 到禁区后等待传球，红 1 仍然持球。'},
    {...caught, duration:.55, actions:all(caught).filter(PL.isBallRouteAction), motionActions:[], note:'红 4 接到红 1 传球。'},
    {...shot, actions:all(shot), motionActions:[], note:'红 4 近筐出手。'},
  ];
  return {...seed, side:'personal', frames:placed};
}

export function reviewScreens(PL, play, planned) {
  const {times} = PL.makeTimeline(play);
  return planned.flatMap(({start,end,pairs}) => pairs.map(([by,against]) => {
    const players = play.frames[start].players;
    const [a,b] = [by,against].map(id=>{
      const {x,y} = players.find(player=>player.id===id);
      return PL.projectCourtPoint([x,y],play.court);
    });
    const [dx,dy] = [b[0]-a[0],b[1]-a[1]];
    const magnitude = Math.hypot(dx,dy);
    if (magnitude <= 0) throw new Error('Coincident screen roles: '+by+'/'+against);
    return {by,against,from:times[start],to:times[end],center:[(a[0]+b[0])/2,(a[1]+b[1])/2],
      tangent:[-dy/magnitude,dx/magnitude]};
  }));
}
