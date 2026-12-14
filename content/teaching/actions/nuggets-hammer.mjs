// NBA Film Study, Denver's post entries, Play 5. Coordinates are in metres.
// The two back screens, switch and finish are the reads in the film review.
export function nuggetsHammer(PL) {
  const id='O-03', title='掘金 · 锤子战术，底角接球后突破';
  const lineup={
    o1:[6.54,12.43],o2:[6.34,5.93],o3:[5.31,3.35],o4:[10.85,3.94],o5:[5.24,8.74],
    d1:[7.42,11.62],d2:[7.49,6.22],d3:[6.28,4.08],d4:[11.31,5.15],d5:[6.42,8.48],
  };
  const beats=[{t:0,title:'红 1 右翼持球，红 5 在高位',ball:'o1'}];
  function beat(t,title,positions,{target,via={},starts}={}){
    const holder=beats.at(-1).ball;
    const routes=Object.keys(positions).map(player=>({player,via:via[player],
      kind:player[0]==='d'?'defend':player===holder?'dribble':'run'}));
    if(target!==undefined)routes.push(target?{kind:'pass',player:holder,target}:{kind:'shot',player:holder});
    beats.push({t,title,positions,routes,starts,ball:target===undefined?holder:target});
  }
  beat(.82,'红 2 站到蓝 5 靠篮的一侧',{
    o2:[7.56,8.48],d2:[8.45,7.36],o3:[4.6,4.21],d3:[5.78,4.79],
  },{starts:{d2:.14,d3:.23}});
  beat(1.19,'红 5 先向右侧借过，蓝 5 受阻',{
    o5:[5.96,9.69],o1:[6.61,12.86],d1:[7.45,11.83],
  },{starts:{d1:.17}});
  beat(1.69,'红 5 越过掩护，蓝 5 从同侧绕追',{
    o5:[8.07,9.84],d5:[6.81,9.73],o1:[6.85,13.17],d1:[7.29,11.82],
  },{via:{d5:[[6.33,9.22]]},starts:{d5:.09}});
  beat(2.24,'红 5 落右低位，红 2 拆向左翼',{
    o5:[10.66,10.06],d5:[9.32,9.51],o2:[7.21,6.35],d2:[8.41,6.15],
    o3:[4.38,5.16],d3:[5.66,5.67],
  },{starts:{d2:.19,d3:.2}});
  beat(2.91,'右翼喂低位，红 2 继续拉开',{
    o2:[7.16,4.07],d2:[8.34,4.81],d5:[10.05,9.08],d1:[7.66,11.97],
    o3:[4.27,6.35],d3:[5.57,6.49],
  },{target:'o5',starts:{d1:.3}});
  beat(3.55,'红 5 转向底线，红 4 迎向蓝 2',{
    o5:[11.24,10.68],d5:[10.62,9.53],o1:[6.26,12.5],d1:[7.45,11.94],
    o2:[7.47,2.63],d2:[8.53,3.42],o4:[10.11,3.64],d4:[11.14,4.82],
  },{starts:{d5:.13,d1:.21,d4:.21}});
  beat(3.92,'红 4 在弱侧站定，第二道背掩护成形',{
    o5:[11.67,10.59],d5:[10.86,9.57],o4:[9.69,3.42],d4:[10.85,4.43],
  });
  beat(4.36,'红 2 借过，蓝 4 转向左底角',{
    o2:[9.23,2.07],o5:[11.89,10.14],d5:[10.94,9.22],d4:[11.08,3.78],
  },{via:{o2:[[8.29,2.04]]},starts:{d4:.28}});
  beat(4.95,'蓝 4 接管红 2，蓝 2 留给红 4',{
    o2:[11.41,1.04],d2:[9.29,4.55],d4:[11.16,2.69],o5:[11.84,9.35],
    d5:[10.80,8.53],d3:[6.18,6.54],d1:[7.98,11.49],
  },{via:{d2:[[8.65,4.17]]},starts:{d2:.12}});
  beat(5.86,'红 5 沿底线横传，红 2 在左底角接球',{
    o2:[12.15,.67],d4:[11.24,1.56],d2:[10.21,4.42],d5:[10.95,8.41],
    d3:[6.72,6.13],d1:[8.51,10.94],
  },{target:'o2',starts:{d5:.31,d3:.29,d1:.28}});
  beat(6.34,'蓝 4 封投，红 2 贴底线过人',{
    o2:[13.08,2.24],d4:[11.95,1.36],o4:[9.11,3.81],d2:[10.09,4.61],
    o5:[11.79,10.01],d5:[11.28,8.27],
  },{via:{o2:[[12.91,1.21]]},starts:{d4:.14,d2:.17}});
  beat(6.92,'蓝 4 回追，蓝 5 向篮前补位',{
    o2:[12.96,4.73],d4:[12.31,3.48],o4:[8.46,4.17],d2:[10.01,5.39],
    o5:[11.31,10.34],d5:[11.61,8.09],d1:[9.32,10.63],
  });
  beat(7.33,'红 2 进入篮下，蓝 4 仍落后',{
    o2:[12.64,6.38],d4:[12.36,5.14],d2:[10.64,6.16],d5:[11.52,7.68],
    d1:[9.86,10.59],
  });
  beat(8,'红 2 近筐挑篮',{
    d4:[12.21,5.37],d5:[11.61,7.36],d2:[10.91,6.52],
  },{target:null});
  const play=PL.referencePlay({id,title,beats},lineup);
  for(const [i,beat] of beats.entries())if(beat.starts)play.frames[i].reviewStarts=beat.starts;
  play.frames.at(-1).actions.find(a=>a.kind==='shot').control=PL.unprojectCourtPoint([13.13,7.05]);
  const phase=(title,first,last,roles,test)=>({title,first,last,roles:roles.split(' '),test});
  return {
    id,title,play,origin:'nba-nuggets-hammer',source:'NBA',
    read:'红 2 先给红 5 做背掩护，再借红 4 的掩护落到左底角。蓝 4 换防扑掉三分机会，红 2 接球后沿底线突破。',
    notes:'红 2、4、5 分别代表哈里斯、米尔萨普、约基奇，蓝 4 代表帕斯卡尔。红 1 喂低位、蓝 2 换去守红 4、蓝 1 内收照看红 5、最后突破走底线和具体站位均为教学补画。',
    game:{date:'2020-03-03',competition:'NBA 常规赛',team:'丹佛掘金',opponent:'金州勇士',
      locator:'NBA Film Study 低位进攻部分的第 5 个回合（Play 5），哈里斯从掩护人变为底角接球人。',
      evidence:'NBA 战术复盘记录了两次背掩护。约基奇在右低位接应并沿底线突破，送球到左底角。帕斯卡尔换防封住三分，哈里斯过掉他上篮。',
      reconstruction:'单回合教学复原'},
    sources:[
      {label:'NBA 官方战术复盘 · 约基奇低位进攻，Play 5',url:'https://www.nba.com/news/schuhmann-film-study-denver-nuggets'},
      {label:'StatMuse · 勇士对掘金逐回合记录',url:'https://www.statmuse.com/nba/game/3-3-2020-gsw-at-den-70399'},
      {label:'NBC Sports · Hammer 弱侧背掩护图解',url:'https://www.nbcsports.com/nba/news/hammer-action-basketball-san-antonio-spurs-nba-glossary-carbaugh-video'},
    ],
    screens:[{start:1,end:2,pairs:[['o2','d5']]},{start:7,end:8,pairs:[['o4','d2']]}],
    phases:[
      phase('右翼持球，右低位留空',0,0,'o1 o2 o3 o4 o5 d1 d2 d3 d4 d5','红 1 在右翼持球，红 5 在高位。红 2 在左侧，红 4 在弱侧低位。看蓝方五人是否都在对位人与篮筐之间。'),
      phase('红 2 给红 5 做背掩护',0,1,'o1 o2 o5 d2 d5','红 2 移到蓝 5 靠篮的一侧，蓝 2 跟进。红 2 站定后，实心屏才出现在他与蓝 5 之间。红 5 还没切。'),
      phase('红 5 借过，蓝 5 绕追',1,4,'o1 o2 o5 d2 d5','红 5 先从画面下方绕过红 2，蓝 5 受阻再追。红 5 越过掩护后红 2 才拆开去左翼。若蓝 5 穿屏或先到低位就判错。'),
      phase('右翼传给右低位',4,5,'o1 o2 o5 d1 d2 d5','红 1 送球给右低位的红 5。蓝 5 已追到篮侧。红 2 继续向左翼拉开，球到红 5 手里才亮持球环。'),
      phase('右侧走底线，左侧设屏',5,7,'o2 o4 o5 d2 d4 d5','红 5 持球往右底线走，红 4 同时靠近蓝 2。第二道屏在红 4 与蓝 2 之间出现。红 2 此时仍在左翼。'),
      phase('红 2 切向底角，蓝 4 换防',7,9,'o2 o4 o5 d2 d4 d5','红 2 从红 4 外肩切向左底角。蓝 2 先受阻，蓝 4 见红 2 启动才接管。蓝 2 留守红 4，不能两人都跟到角落。'),
      phase('横传左底角，换防封三分',9,10,'o2 o4 o5 d2 d4 d5','红 5 从右侧沿底线横传。红 2 在左底角三分线外接稳，蓝 4 已扑近。持球环不能早于接球出现，红 2 不能直接投三分。'),
      phase('红 2 过掉扑防',10,12,'o2 o4 o5 d2 d4 d5','红 2 接球后从蓝 4 身旁沿底线突破。蓝 4 转身回追，蓝 5 从篮筐另一侧补来。红 2 保持球权，不再回传。'),
      phase('红 2 近筐上篮',12,14,'o2 o5 d2 d4 d5','红 2 进入篮下才出手，蓝 4 仍在身后，蓝 5 靠近篮筐。全回合仅有这一次出手，最后篮球落向右篮。'),
    ],
  };
}
