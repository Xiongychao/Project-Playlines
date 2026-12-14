// Coordinates use the 14 × 15 m court. For a right-facing basket, positive y is attack-right.
const lineup = {
  o1: [4.9, 11.3], o2: [7.6, 10.2], o3: [12.3, 13.6], o4: [7.2, 2.8], o5: [12.2, 1.2],
  d1: [5.8, 10.85], d2: [8.4, 9.75], d3: [12.25, 12.65], d4: [7.95, 3.48], d5: [12.24, 2.15],
};

const rule = 'https://www.nz.basketball/wp-content/uploads/2026/07/documents-corporate-fiba-official-rules-2026-v1-1.pdf#page=40';
const wabc1 = 'https://assets.fiba.basketball/image/upload/documents-corporate-wabc-coaching-level-manuals-level-1-eng.pdf';
const wabc2 = 'https://assets.fiba.basketball/image/upload/documents-corporate-wabc-coaching-manual-level-2-eng.pdf';
const terms = 'https://assets.fiba.basketball/image/upload/v1727441380/documents-corporate-regional-offices-europe-programs-fiba-europe-coaching-certificate-fiba-europe-basketball-terminology.pdf';
export const sources = {
  spacing: ['WABC L1 §2.1.1 场上间距与传切', wabc1 + '#page=310'],
  man: ['WABC L1 §1.1 人盯人与一传距离防守', wabc1 + '#page=250'],
  screen: ['FIBA 2026 规则 §33.7 掩护', rule],
  coverage: ['WABC L1 §1.2.5–1.2.9 挡拆防守', wabc1 + '#page=292'],
  reads: ['NBA 掘金挡拆复盘 短顺下、沉退、延误与夹击', 'https://www.nba.com/nuggets/news/series-preview-1-nuggets-vs-4-suns'],
  switch: ['NBA 录像解析 持球掩护换防', 'https://www.nba.com/news/power-rankings-notebook-defense-film-study'],
  hedge: ['WNBA 录像解析 挤过、延误回位与弱侧补位', 'https://www.wnba.com/news/film-study-minnesota-lynx-defense-game-2'],
  roll: ['WABC L1 §2.2.10 顺下、外弹与持球选择', wabc1 + '#page=342'],
  cut: ['WABC L1 §2.2.1 接球摆脱与后门切入', wabc1 + '#page=178'],
  front: ['WABC L2 §1.1.2 低位绕前与弱侧帮助', wabc2 + '#page=231'],
  help: ['WABC L2 §1.2.4 挡拆团队协防', wabc2 + '#page=240'],
  terms: ['FIBA Europe 战术术语与掩护图解', terms + '#page=45'],
};

// Each beat carries arrivals, explicitly authored movement waypoints and annotations.
const beat = (t, title, note, positions = {}, options = {}) => ({t, title, note, positions, ...options});
const route = (kind, player, via = []) => ({kind, player, via});
const pass = (player, target) => ({kind:'pass', player, target});
const shot = player => ({kind:'shot', player});
const wall = {by:'o2', against:'d1', ends:[[5.42, 10.18], [6.24, 10.16]]};
const set = beat(1.5, '2 号到位并站定', '看短线中心位于攻 2 与守 1 之间。攻 1 仍持球，等待掩护站定。',
  {o2:[5.8, 9.5], d2:[6.9, 9.35]}, {marks:[wall]});
const use = beat(3, '1 号贴掩护外肩借过', '攻 1 先越过掩护，守 1 绕行且暂时落后。攻 2 仍在原点。',
  {o1:[6.9,7.3], d1:[5.8,7.9]}, {marks:[wall], routes:[
    route('dribble','o1',[[4.8,10.4],[5.0,9.1],[5.25,8.1]]),
    route('over','d1',[[5.0,10.8],[4.98,9.75],[5.25,8.65]]),
  ]});
const reset = beat(4.8, '恢复原对位', '守 1 回到攻 1 靠篮侧，守 2 留在攻 2 附近。',
  {o1:[7.6,7.2],d1:[8.45,7.3]}, {routes:[route('dribble','o1'),route('defend','d1',[[6.4,8.3],[7.6,8.4]])]});
const open = beat(0, '十人开场', '进攻面向篮筐，攻 1 持球。弱侧两点保持宽度。');
const roll = beat(4.5, '2 号转身顺下', '掩护释放后攻 2 到篮下传球窗口，守 2 从内侧追近，攻 1 继续持球。',
  {o2:[10.2,8.55], d2:[10.9,7.7], d1:[7.7,7.2]},
  {routes:[route('roll','o2',[[7.4,9.4]]),route('defend','d2',[[8,8.45]]),route('defend','d1',[[6.5,8.5],[7.5,8.2]])]});
const rollCatch = beat(5.8, '顺下接球', '攻 1 向前传，球到攻 2 落点后才切换球权。',
  {o2:[10.9,8.2],d2:[11.65,7.35]}, {ball:'o2',routes:[route('roll','o2'),pass('o1','o2')]});
const recover = route('defend','d1',[[6.55,8.6],[7.7,8.55]]);
const pop = beat(4.5, '2 号外弹到三分线外', '掩护后攻 2 移向空的右侧外线，守 2 暂留内线，攻 1 持球。',
  {o2:[5.5,11.7],d2:[7.8,9.1],d1:[7.35,7.7]}, {routes:[route('pop','o2',[[5.65,10.65]]),recover]});
const popCatch = beat(5.8, '外弹人接球', '球从攻 1 到攻 2，守 2 此时才启动外扑。', {d2:[7.45,10.15]},
  {ball:'o2',routes:[pass('o1','o2'),route('defend','d2')]});
const help = beat(4.4,'弱侧守 4 暂挡顺下','弱侧守 4 填到顺下人的篮侧，守 2 仍在回追。',
  {o2:[9.55,8.65],d2:[8.1,9.2],d4:[10.05,7.75],d1:[7.65,7.1]},
  {routes:[route('roll','o2',[[7.55,10.05]]),route('defend','d4',[[8.9,5.5]]),route('defend','d2',[[7.15,9.0],[8.05,8.85]]),route('defend','d1',[[6.5,8.1],[7.65,8.0]])]});
const gateMarks = [
  {by:'o2',against:'d3',ends:[[7.86,7.95],[8.09,8.41]]},
  {by:'o4',against:'d3',ends:[[7.86,7.24],[8.09,6.79]]},
];

const ref = (id, category, title, test, source, beats, focus=1) =>
  ({id:'CT-'+id,category,title,test,source,beats,focus});

export const reference = [
  ref('01','开场与对位','三人右侧战术站位','攻 1、2、3 在进攻右侧，攻 4 在左翼 45°、攻 5 在左底角。暂停后逐一看 4、5 都远离中线与右侧执行走廊。',['spacing'],[
    beat(0,'右侧三人组','图上篮筐在右方。面对篮筐时，右侧在画面下方。'),
    beat(2,'弱侧保持两个接应点','看攻 4 和攻 5。两人留在弱侧，右侧发起走廊和近筐路径仍可使用。')
  ]),
  ref('02','开场与对位','四人右侧战术站位','第四名参与者可站中路作接应。攻 5 单独留左底角，变体移到左 45° 时仍在左侧。',['spacing'],[
    beat(0,'右侧与中路四人组','攻 1、2、3、4 参与，攻 5 占弱侧底角。',{o4:[6.6,8.3],d4:[7.6,8.15]}),
    beat(2,'弱侧换到 45° 的独立示意','攻 5 提到左翼，仍和发起侧保持间距。',{o5:[7.0,3.1],d5:[7.85,3.8]},{routes:[route('run','o5',[[10.5,1.7],[8.6,2.25]])]})
  ],0),
  ref('03','开场与对位','普通人盯人靠篮侧','在开场逐对检查攻守 1–5。每个防守人应靠近自己的对位，站在进攻点朝篮心的方向。',['man'],[
    open,beat(2,'持球换人，对位不换','攻 3 接球后，守 3 保持在攻 3 靠篮侧，其他四组也保持同侧。',{}, {ball:'o3',routes:[pass('o1','o3')]})
  ],0),
  ref('04','持球掩护','站定、短标识与贴肩借过','在 1.5、2.3、3.0 秒检查攻 2 坐标和短线坐标固定。攻 1 越过，守 1 延阻；画面应能看到短线位于设立时攻 2 与守 1 之间。',['screen','roll'],[open,set,use]),
  ref('05','挡拆防守','换防 Switch','过掩护后守 2 接攻 1，守 1 接攻 2。4.8 秒两组新对位均已成立，整个后段保持。',['coverage','switch'],[open,set,
    {...use,title:'通过后交接对位',note:'守 1 被掩护拖慢，守 2 从掩护人侧上前接攻 1。',positions:{...use.positions,d2:[7.65,7.75]},routes:[...use.routes,route('defend','d2',[[7.3,8.65]])]},
    beat(4.8,'新对位成立','守 2 在攻 1 篮侧，守 1 转向攻 2 的顺下路线。',{o1:[7.8,7.1],o2:[9.1,9.3],d1:[9.9,8.85],d2:[8.72,7.2]},
      {routes:[route('dribble','o1'),route('roll','o2'),route('defend','d1',[[6.5,8.15],[8.1,8.6]]),route('defend','d2')]})
  ],3),
  ref('06','挡拆防守','不换防：挤过 Over','比较 1.5–3.0 秒：守 1 从持球人一侧过掩护，3.0 秒尚落后，4.8 秒恢复到攻 1 篮侧；守 2 始终负责攻 2。',['coverage'],[open,set,use,reset],2),
  ref('07','挡拆防守','不换防：绕后 Under','同一开场中，守 1 的中途点在掩护靠篮侧，和挤过处于墙的另一边。4.8 秒回到攻 1 篮侧，守 2 仍守攻 2。',['coverage'],[open,set,
    {...use,title:'守 1 从靠篮侧绕',note:'守 1 绕到短线靠篮侧，不切穿攻 2 身体。',positions:{o1:[6.65,7.1],d1:[6.8,8.1],d2:[7.6,9.45]},
      routes:[use.routes[0],route('under','d1',[[6.48,10.6],[6.5,9.35]])]},
    {...reset, routes:[route('dribble','o1'),route('defend','d1',[[7.3,8.05]])]}
  ],2),
  ref('08','挡拆防守','大延误 Show / Hedge 后回位','2.9 秒守 2 迎向攻 1 的入口、攻 1 被迫走宽。4.2 秒守 1 先贴回，随后 5.8 秒守 2 回到攻 2 身边。',['coverage','hedge'],[open,set,
    beat(2.9,'守 2 大步上提','守 2 占持球人原定转入中路的入口，攻 1 被迫横向绕开。',{o1:[5.3,6.75],d1:[5.2,8.2],d2:[6.5,7.5]},
      {marks:[wall],routes:[route('dribble','o1',[[4.8,10.4],[4.95,9.1],[4.9,7.8]]),route('over','d1',[[5.0,10.8],[4.97,9.7]]),route('defend','d2',[[6.75,8.6]])]}),
    beat(4.2,'守 1 先归位','守 1 重新站到攻 1 靠篮侧，守 2 仍在延误区域。',{o1:[6.0,6.1],d1:[6.84,6.25],o2:[8.0,9.05]},
      {routes:[route('dribble','o1'),route('defend','d1',[[6.1,8.35],[7.15,8.22],[7.24,6.74]]),route('roll','o2')]}),
    beat(5.8,'守 2 再归位','守 2 快速回到顺下的攻 2 篮侧，守 1 留住原持球对位。',{o2:[9.7,8.85],d2:[10.55,8.01]},
      {routes:[route('roll','o2'),route('defend','d2',[[8.5,7.55]])]})
  ],2),
  ref('09','挡拆进攻','顺下 Roll 并接球','3.0 秒攻 2 仍站定，4.5 秒沿禁区走廊明显靠篮，5.8 秒传到攻 2。查攻 2 和守 2 的路线是否读得出领先与追防。',['roll'],[open,set,use,roll,rollCatch],3),
  ref('10','挡拆进攻','短顺下 Short Roll','攻 2 掩护后在罚球线一带停到接球点。球到攻 2 时，他仍停在高位，留出下一次分球或继续攻筐的选择。',['roll','reads'],[open,set,use,
    beat(4.4,'攻 2 到罚球线区域停住','短顺下的落点离篮较远，仍在中路接应。',{o2:[8.1,8.95],d2:[8.95,8.55],d1:[7.8,7.25]},
      {routes:[route('roll','o2',[[7.0,9.55]]),route('defend','d1',[[6.55,8.27],[7.65,8.25]])]}),
    beat(5.6,'高位短传接球','攻 2 原地接到攻 1 传球。',{}, {ball:'o2',routes:[pass('o1','o2')]})
  ],3),
  ref('11','挡拆进攻','外弹 Pop：掩护人接球出手','移向三分线外、出现空档、攻 2 接球、攻 2 出手依次发生。4.5 秒攻 1 仍持球，5.8 秒攻 2 持球，7.0 秒球已离手。',['roll'],[open,set,use,pop,popCatch,
    beat(7,'外弹人出手','有接球停点。防守向外扑，投篮路线从攻 2 落点起。',{d2:[6.42,11.05]}, {ball:null,routes:[shot('o2'),route('defend','d2')]})
  ],4),
  ref('12','挡拆进攻','外弹牵制：原持球人出手','攻 2 外弹拉走守 2。攻 1 的球权一直保留到自己出手，球路从攻 1 开始。',['roll'],[open,set,use,pop,
    beat(5.8,'防守外扩，攻 1 继续持球','守 2 扑向攻 2，攻 1 读到出手窗口。',{o1:[5.45,7.15],d1:[7.4,7.65],d2:[6.35,11.3]}, {routes:[route('dribble','o1'),route('defend','d2')]}),
    beat(7,'攻 1 出手','看投篮者号码和起球点。',{}, {ball:null,routes:[shot('o1')]})
  ],4),
  ref('13','无球与协防','低位绕前防接球 Front','先看守 5 篮侧，随后明确切换绕前。守 5 进入持球者到攻 5 的传球线，守 4 退到弱侧篮前保护过顶球。',['front','man'],[
    beat(0,'普通低位防守','攻 1 面向篮；攻 5 低位要球，守 5 在篮侧。',{o5:[10.65,6.2],d5:[11.4,6.78]}),
    beat(2.5,'绕前封低位传球','守 5 绕过侧肩，挡住攻 1 到攻 5 的直接球路。',{d5:[9.9,6.86],d4:[11.55,6.75]},
      {routes:[route('defend','d5',[[10.85,7.45],[10.03,7.48]]),route('defend','d4',[[11.55,5.0]])],guide:['o1','o5']})
  ]),
  ref('14','无球与协防','拒接后的后门空切 Backdoor','守 2 先压外线传球线。攻 2 从守 2 背后的篮侧切入，到近筐窗口才收到攻 1 的传球。',['cut','man'],[
    beat(0,'侧翼被拒接','虚线用来观察拒接关系，攻 1 保持持球。',{o2:[7.45,8.15],d2:[6.8,8.9]}, {guide:['o1','o2']}),
    beat(2.5,'从防守身后切入','攻 2 穿向篮下，守 2 转身晚半步。',{o2:[10.8,7.2],d2:[8.95,7.95]}, {routes:[route('run','o2',[[8.65,7.75]]),route('defend','d2',[[7.4,8.95]])]}),
    beat(3.9,'传到切入落点','攻 2 接球，攻 1 放掉球权。',{o2:[11.55,7.3],d2:[10.45,7.95]}, {ball:'o2',routes:[route('run','o2'),pass('o1','o2')]})
  ]),
  ref('15','无球与协防','传切 Give and Go','按顺序核对攻 1→攻 2、攻 1 无球切篮、攻 2→攻 1。守 1 从篮侧转身追上，切入有短暂接球窗。',['spacing'],[open,
    beat(1.2,'先传给翼侧','攻 2 持球后攻 1 才无球起切。',{}, {ball:'o2',routes:[pass('o1','o2')]}),
    beat(3.2,'原传球人无球切篮','攻 1 从自己防守侧肩绕过，走向篮下。',{o1:[10.3,7.3],d1:[8.9,8.3]}, {routes:[route('run','o1',[[4.96,9.7],[6.3,8.38]]),route('defend','d1',[[6.65,10.0]])]}),
    beat(4.6,'回传原传球人','球到攻 1 篮下落点时再切换球权。',{o1:[11.1,7.15],d1:[10.1,7.7]}, {ball:'o1',routes:[route('run','o1'),pass('o2','o1')]})
  ],2),
  ref('16','无球与协防','弱侧贴底线空切','攻 5 沿底线进场内近筐，守 5 从篮侧转身跟进，攻 1 等路线打开再传。点名检查攻 5 全程在边界内。',['cut','spacing'],[open,
    beat(2.8,'弱侧底角启动','攻 5 先沿底线跑动再进近筐，守 5 在篮侧调整追防。',{o5:[12.85,6.45],d5:[11.95,4.9]},
      {routes:[route('baseline','o5',[[13.2,2.9],[13.25,4.85]]),route('defend','d5',[[12.1,3.25]])]}),
    beat(4.2,'到近筐后接球','攻 1 向底线切入落点送球。',{d5:[12.05,5.9]}, {ball:'o5',routes:[pass('o1','o5')]})
  ]),
  ref('17','无球与协防','电梯门：先穿门、再关门','2.3 秒攻 3 已穿过两掩护人之间，守 3 仍在门后。两掩护人在守 3 到达前收拢并站定。攻 3 出门后才接球再出手。',['terms','screen'],[
    beat(0,'门后准备','攻 1 持球，攻 3 从低位往外跑。',{o1:[5.0,3.7],d1:[5.9,4.15],o2:[7.4,8.8],o3:[10.6,7.6],d3:[11.45,7.55],o4:[7.4,6.4],d4:[8.2,5.95],d2:[8.25,9.25]}),
    beat(2.3,'攻 3 穿过开启的门','注意攻 3 路线穿过两人的实际间隙。',{o3:[6.45,7.6],d3:[9.4,7.6]}, {routes:[route('run','o3'),route('defend','d3')]}),
    beat(3.25,'两人收拢后站定','守 3 到达前，两名掩护人收拢并站定，守 3 留足避让空间。',{o2:[7.4,8.12],o4:[7.4,7.08],o3:[5.25,7.35],d3:[8.85,7.65]},
      {routes:[route('run','o3'),route('defend','d3')],marks:gateMarks}),
    beat(4.8,'门外接球','守 3 从门外侧绕追，攻 3 已得到传球。',{o3:[5.3,7.3],d3:[7.35,5.98],d4:[8.38,4.78]},
      {ball:'o3',marks:gateMarks,routes:[pass('o1','o3'),route('defend','d3',[[8.15,6.2]])]}),
    beat(6,'攻 3 接球后出手','检查出手起点在门外的攻 3 处。',{}, {ball:null,routes:[shot('o3')]})
  ],2),
  ref('18','无球与协防','弱侧协防顺下并回位 Tag','守 4 短时接管顺下通道，等守 2 接回攻 2 才释放并回弱侧。守 4 护的是通道，同时给攻 4 留出可读的外线窗口。',['help','hedge'],[open,set,use,help,
    beat(5.65,'守 2 接回顺下人','守 4 继续在弱侧篮侧等待交接。',{o2:[10.9,8.55],d2:[11.7,8.18]}, {routes:[route('roll','o2'),route('defend','d2',[[8.8,9.55],[10.6,9.35],[11.4,9.05]])]}),
    beat(7,'守 4 回到弱侧 45°','守 4 恢复原对位，由守 2 独立保护近筐。',{d4:[8.,3.65]}, {routes:[route('defend','d4',[[9.25,5.6]])]})
  ],3),
  ref('19','无球与协防','背掩护接空切 Back Screen','攻 2 在守 3 篮侧设立掩护，攻 3 贴肩切篮，守 3 绕开并滞后。球来自攻 1，攻 2 在借用窗口内站定。',['terms','screen'],[
    beat(0,'翼侧待切','攻 3 在外侧吸引守 3，攻 2 从下方接近掩护点。',{o3:[6.5,12.15],d3:[7.4,11.55]}),
    beat(1.5,'攻 2 设背掩护','掩护在守 3 篮侧，给静止视野外的防守留避让距离。',{o2:[8.65,10.85],d2:[9.65,9.62]},
      {marks:[{by:'o2',against:'d3',ends:[[7.8,10.85],[8.25,11.55]]}]}),
    beat(3.3,'攻 3 贴外肩后切篮','守 3 走外侧追防，攻 3 获得篮下窗口。',{o3:[10.7,8.3],d3:[9.54,11.83]},
      {marks:[{by:'o2',against:'d3',ends:[[7.8,10.85],[8.25,11.55]]}],routes:[route('run','o3',[[7.2,13.03],[8.58,12.76],[10.22,11.43]]),route('defend','d3',[[7.49,12.25],[8.17,12.13]])]}),
    beat(4.7,'切入后接球','攻 3 继续向近筐跑，在落点接到攻 1 传球。',{o3:[11.45,8.0]}, {ball:'o3',routes:[route('run','o3'),pass('o1','o3')]})
  ],2),
  ref('20','挡拆防守','夹击 Trap','两名防守者在球的两侧同时封路。守 2 留在球侧形成夹击，弱侧守 4 补顺下接应区。',['coverage','help'],[open,set,
    beat(2.9,'双人到球前后两侧','守 1 压后肩，守 2 提到前方阻断转向。',{o1:[5.6,7.65],d1:[5.05,8.55],d2:[6.55,7.35]},
      {marks:[wall],routes:[route('dribble','o1',[[4.8,10.4],[4.95,9.1]]),route('over','d1',[[4.9,10.85],[4.95,9.65]]),route('defend','d2')]}),
    beat(4.5,'保持夹击并补短顺下','守 1 和守 2 继续封住持球人，守 4 内收挡攻 2。',{o1:[5.3,7.25],d1:[4.5,7.85],d2:[6.2,7.35],o2:[8.15,8.5],d4:[8.7,7.7]},
      {routes:[route('dribble','o1'),route('roll','o2'),route('defend','d4',[[8.3,5.2]])]})
  ],3),
  ref('21','挡拆防守','沉退 Drop','守 1 挤过后追，守 2 在掩护篮侧退守中路，随球接近禁区做两人之间的保护。',['coverage','help','reads'],[open,set,
    {...use,title:'守 1 挤过，守 2 沉退',note:'守 2 退向禁区，在球与篮筐之间留深度。',positions:{...use.positions,d2:[8.9,8.2]},
      routes:[...use.routes,route('defend','d2',[[8.1,8.9]])]},
    beat(4.6,'守 2 压住攻篮通道','守 2 保持在球与篮筐中间，并照顾近身顺下。',{o1:[8.2,7.05],d1:[7.4,7.55],o2:[9.35,9.5],d2:[9.6,8.05]},
      {routes:[route('dribble','o1'),route('roll','o2'),route('defend','d1'),route('defend','d2')]})
  ],3),
];

export {lineup};
