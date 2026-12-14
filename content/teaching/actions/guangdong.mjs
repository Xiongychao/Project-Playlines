// Guangdong v Liaoning, 2024 CBA semi-final, game 2. The sequence combines
// the documented SLOB reads with a teaching finish. Coordinates in metres.
export function guangdong(PL) {
  const id='O-04', caseNo=11, title='广东 · UCLA 边线球接手递手与弧顶挡拆';
  const lineup={
    o1:[4.25,15.31],o2:[6.8,12.25],o3:[5.05,7.45],o4:[12.05,.7],o5:[8.52,9.85],
    d1:[5.45,14.45],d2:[7.72,11.48],d3:[6.2,7.48],d4:[12.11,1.92],d5:[9.55,9.23],
  };
  const beats=[{t:0,title:'右边线外红 1 发球，红 2 准备接应',ball:'o1'}];
  function beat(t,title,positions,{via={},kinds={},starts,transfer}={}) {
    const holder=beats.at(-1).ball;
    const routes=Object.keys(positions).map(player=>({
      player,via:via[player],
      kind:kinds[player] ?? (player===holder?'dribble':player[0]==='d'?'defend':'run'),
    }));
    if(transfer) routes.push({player:holder,...transfer});
    beats.push({t,title,positions,routes,starts,ball:transfer ? transfer.target ?? null : holder});
  }

  // 02. Receive the inbound first. Red 1 does not cross the line with the ball.
  beat(.44,'红 2 拉开接球角度',{
    o2:[5.82,11.52],d2:[6.93,10.98],o3:[5.28,7.71],d3:[6.4,7.8],
  },{starts:{d2:.16,d3:.12}});
  beat(.92,'红 1 发给右翼红 2',{
    o3:[5.55,7.97],d3:[6.66,8.13],o5:[8.14,8.98],d5:[9.3,8.75],
  },{transfer:{kind:'pass',target:'o2'},starts:{d5:.15}});

  // 03–04. A high-post back screen lets Red 3 cut to the ball-side block.
  // Blue 5 stays inside and Blue 3 recovers into the passing lane.
  beat(1.35,'红 5 在蓝 3 背后站定，红 1 进场',{
    o1:[4.08,14.42],d1:[5.32,13.99],o5:[7.76,8.13],d5:[9.22,8.36],
  },{starts:{d1:.15}});
  beat(1.72,'红 3 绕向红 5 右肩，蓝 3 受阻',{
    o3:[6.22,9.16],o1:[4.05,13.82],d1:[5.23,13.66],
  });
  beat(2.17,'红 3 借背掩护下切，蓝 3 绕追',{
    o3:[8.12,9.31],d3:[6.85,9.48],o1:[4.04,13.3],d1:[5.14,13.28],d5:[9.95,8.38],
  },{kinds:{d3:'over'},starts:{d3:.42,d5:.16}});
  beat(2.75,'红 3 到低位，蓝 5 留守篮侧',{
    o3:[10.93,9.38],d3:[9.52,9.85],d5:[11.18,8.35],o5:[7.33,8.3],
    o1:[4.42,12.57],d1:[5.31,13.04],
  });

  // 05. The handoff is a one-metre exchange, after moving shoulder to
  // shoulder. Do not throw the ball from the wing to a distant arrival point.
  beat(3.25,'红 1 靠近红 2，红 3 往右底角清空',{
    o1:[4.78,11.49],d1:[4.95,12.6],o3:[12.16,11.6],d3:[10.99,11.22],
    o5:[7,8.26],d5:[9.84,8.18],
  },{kinds:{o3:'baseline'},via:{o3:[[11.87,10.48]]},starts:{d5:.18}});
  beat(3.54,'红 2 将球递回入场的红 1',{
    o3:[12.16,13.09],d3:[11.52,12.1],o5:[6.83,8.28],d5:[9.28,8.18],
  },{kinds:{o3:'baseline'},transfer:{kind:'pass',target:'o1'}});

  // 06–07. The guard recovers to the ball before the second screen.
  beat(4.05,'红 1 运向弧顶，红 2 拉开右翼',{
    o1:[4.41,10.11],d1:[5.32,10.99],o2:[6.91,12.46],d2:[7.93,11.81],
    o3:[12.16,14.31],d3:[11.86,13.02],o5:[6.32,8.29],d5:[8.06,8.08],
  },{via:{d1:[[4.95,11.61]]},starts:{d1:.16,d2:.14}});
  beat(4.55,'红 5 改挡蓝 1',{
    o1:[4.56,9.18],d1:[5.75,9.3],o5:[5.75,8.2],d5:[7.26,7.65],
    o2:[7.12,13.19],d2:[7.86,12.28],
  });
  beat(4.91,'红 1 先从红 5 身旁运过',{
    o1:[4.65,8.2],d5:[7.27,7.32],
  });
  beat(5.34,'蓝 1 向持球侧挤过，蓝 5 迎球',{
    o1:[5.44,7.02],d1:[4.68,8.09],d5:[7.48,6.87],
  },{via:{o1:[[4.91,7.48]],d1:[[5.06,9.04],[4.74,8.62]]},kinds:{d1:'over'}});
  beat(5.75,'红 1 转入中路，蓝 1 落在身后',{
    o1:[6.69,6.36],d1:[5.49,6.99],d5:[7.87,6.61],
  },{via:{d1:[[4.98,7.44]]},kinds:{d1:'over'}});

  // 08–09. The short roll is one possible finish after the high ball screen.
  beat(6.22,'红 5 顺下，红 1 拉开传球角度',{
    o1:[7.13,5.93],d1:[6.04,6.08],d5:[8.19,6.04],o5:[7.67,8.78],
  },{kinds:{o5:'roll'}});
  beat(6.82,'红 1 传向顺下的红 5',{
    o5:[10.12,8.89],d5:[9.69,7.38],d1:[6.58,5.04],d3:[11.85,11.49],d4:[11.33,3.29],
  },{kinds:{o5:'roll'},transfer:{kind:'pass',target:'o5'},starts:{d3:.24,d4:.27}});
  beat(7.37,'红 5 接稳后跨向篮下',{
    o5:[11.7,8.29],d5:[10.46,7.59],d3:[12.22,10.04],d4:[11.29,4.61],d1:[7.94,5.2],
  },{kinds:{o5:'run'},via:{d1:[[7.3,4.86]]}});
  beat(8,'红 5 在篮前出手',{
    d5:[11.13,7.36],d3:[12.3,9.34],d4:[11.55,5.76],
  },{transfer:{kind:'shot'}});
  const play=PL.referencePlay({id,title,beats},lineup);
  for(const [i,frame] of play.frames.entries()){
    if(beats[i].starts) frame.reviewStarts=beats[i].starts;
    if(i<=2) frame.players.find(p=>p.id==='o1').inbound='sideline';
  }
  play.frames.at(-1).actions.find(a=>a.kind==='shot').control=PL.unprojectCourtPoint([12.69,8.44],'half');
  const phase=(title,first,last,roles,test)=>({title,first,last,roles:roles.split(' '),test});
  return {
    id,caseNo,title,
    read:'第一道背掩护送红 3 切入。篮下被封后，发球人红 1 进场接手递手，再借红 5 的弧顶掩护找顺下。',
    notes:'WolfUp 根据同场多次边线球归纳了 UCLA 切入、发球人接手递手、弧顶挡拆的次序。新华社战报核实比赛背景。发球侧、角色、坐标、防守反应与顺下终结按教学需要编排。手递手用两人靠肩后的短距离球权交接表示。',
    sources:[{label:'FIBA 教练术语 · 第 12 页 UCLA 空切',url:'https://assets.fiba.basketball/image/upload/documents-corporate-regional-offices-europe-programs-fiba-europe-coaching-certificate-fiba-europe-basketball-terminology.pdf#page=12'}],
    phases:[
      phase('右边线界外发球站位',0,0,'o1 o2 o3 o4 o5 d1 d2 d3 d4 d5',
        '红 1 在右边线外持球，红 2 在同侧翼，红 3 在弧顶，红 5 在高位，红 4 拉开到左底角。十人中只有红 1 在界外。'),
      phase('红 2 靠近接发球',0,2,'o1 o2 d1 d2',
        '红 2 拉出接球角度，蓝 2 跟移。红 1 从边线外发球，球到红 2 手中才转移持球环。红 1 此时还在界外。'),
      phase('高位背掩护挡住蓝 3',2,3,'o1 o2 o3 o5 d3 d5',
        '红 1 进场，红 2 仍持球。红 5 在蓝 3 靠篮的一侧站稳后才出现实心屏。红 3 等到掩护成形再启动。'),
      phase('红 3 借掩护切入低位',3,6,'o2 o3 o5 d3 d5',
        '红 3 绕过红 5 的右肩切入，蓝 3 慢一步绕追。蓝 5 留在篮侧，蓝 3 回到传球线上，红 2 暂时不传。'),
      phase('发球人近身接手递手',6,8,'o1 o2 o3 d1 d2 d3',
        '红 3 向右底角清空。红 1 先靠近红 2，距离约一米时球才从红 2 递到红 1 手中。若红 1 还在边线就接到球，时机过早。'),
      phase('弧顶再设持球掩护',8,10,'o1 o2 o5 d1 d2 d5',
        '红 1 持球上提，蓝 1 追到篮侧。红 2 让出中路。红 5 到位时，第二道实心屏出现在红 5 和蓝 1 之间。'),
      phase('红 1 借过，蓝 5 迎球',10,13,'o1 o5 d1 d5',
        '红 5 在原地站稳。红 1 先借过，蓝 1 再从同一侧挤过。蓝 5 迎向持球人，红 5 还没顺下。'),
      phase('顺下接球，底角协防',13,15,'o1 o3 o4 o5 d1 d3 d4 d5',
        '红 5 先向禁区跑，红 1 再送出短传。蓝 5 转身追，蓝 3、4 等球离手后才内收。球到红 5 身上才切换持球环。'),
      phase('红 5 接稳后近筐出手',15,17,'o5 d3 d4 d5',
        '红 5 带球再跨一步，蓝 5 从侧后追，蓝 3 从右底角补来。红 5 靠近篮筐再出手，球离手后持球环消失。'),
    ],
    screens:[
      {start:3,end:4,pairs:[['o5','d3']]},
      {start:10,end:11,pairs:[['o5','d1']]},
    ],
    play,
  };
}
