// Serbia vs South Sudan, Paris 2024. FIBA identifies the drive and the
// interior screen. The entry, help and finish are teaching positions in metres.
export function gortat(PL) {
  const id='O-06', caseNo=12, title='塞尔维亚 · 顺下后二次掩护（Gortat Screen）';
  const lineup={
    o1:[4.62,4.73],o2:[12.04,14.3],o3:[12.08,.7],o4:[5.8,12.05],o5:[7.25,7.45],
    d1:[5.78,5.02],d2:[12.11,13.11],d3:[12.15,1.9],d4:[6.85,11.39],d5:[8.45,7.46],
  };
  const beats=[{t:0,title:'红 1 左侧持球，红 5 在高位',ball:'o1'}];
  function beat(t,title,positions,{via={},kinds={},starts,shot=false}={}) {
    const routes=Object.keys(positions).map(player=>({
      player,via:via[player],
      kind:kinds[player] ?? (player==='o1'?'dribble':player[0]==='d'?'defend':'run'),
    }));
    if(shot) routes.push({kind:'shot',player:'o1'});
    beats.push({t,title,positions,routes,starts,ball:shot?null:'o1'});
  }

  // Red 5 stops at the guard's inside shoulder. The defender has to wait
  // for the dribbler to clear the outside of the screen before chasing.
  beat(.72,'红 5 向左侧靠近',{
    o5:[6.36,6.71],d5:[8.1,7.14],
  },{starts:{d5:.22}});
  beat(1.34,'红 5 站定，第一道屏挡蓝 1',{
    o5:[5.78,6.1],d5:[7.88,7.03],
  });
  beat(1.82,'红 1 贴肩借过，蓝 1 第一步受阻',{
    o1:[4.68,6.12],d5:[8.05,7.14],
  });
  beat(2.5,'蓝 1 从持球侧挤过',{
    o1:[5.26,7.21],d1:[4.74,6.22],d5:[8.5,7.43],
  },{kinds:{d1:'over'},via:{o1:[[4.84,6.72]],d1:[[5.16,5.23],[4.83,5.64]]}});
  beat(3.06,'红 1 转入中路，蓝 1 在后面追',{
    o1:[6.33,7.76],d1:[5.41,7.18],d5:[9.04,7.62],o4:[5.17,11.61],d4:[6.38,11.08],
  },{kinds:{d1:'over'},via:{d1:[[4.97,6.77]]},starts:{d4:.18}});

  // Red 1 keeps the ball. Red 5 rolls inside the ball handler and sets
  // up between the dropping big and the driving lane, without pushing him.
  beat(3.82,'红 5 拆开顺下，蓝 5 沉退',{
    o1:[7.13,8.63],d1:[6.06,8.06],o5:[7,6.28],d5:[10.01,7.58],
    o4:[4.7,10.77],d4:[5.78,10.24],
  },{kinds:{o5:'roll'}});
  beat(4.52,'红 5 沿罚球线中路跟进',{
    o1:[7.89,9.3],d1:[6.79,8.93],o5:[8.15,6.65],d5:[10.94,7.38],
    o4:[4.48,9.94],d4:[5.61,9.62],d3:[12.01,2.63],
  },{kinds:{o5:'roll'},starts:{d3:.2}});
  beat(5.05,'蓝 5 退到篮前，红 5 继续顺下',{
    o1:[8.53,9.75],d1:[7.44,9.45],o5:[9.53,7.09],d5:[11.69,7.16],
    o4:[4.37,9.02],d4:[5.64,8.81],d3:[11.75,3.54],
  },{kinds:{o5:'roll'}});
  beat(5.53,'红 5 在蓝 5 的上提路线上站定',{
    o1:[9.2,9.88],d1:[8.05,9.84],o5:[10.69,8.02],
    o4:[4.32,8.26],d4:[5.58,8.22],d3:[11.58,4.39],
  },{kinds:{o5:'roll'}});

  // The second screen holds in the paint. The guard is still trailing,
  // and the big can turn to contest only after the driver clears Red 5.
  beat(6.08,'蓝 5 无法上提，红 1 沿右路加速',{
    o1:[10.34,9.61],d1:[9.13,9.91],d3:[11.62,5.17],d2:[12.16,12.48],
  },{starts:{d2:.22}});
  beat(6.62,'红 1 从第二道屏右侧通过',{
    o1:[11.49,9.21],d1:[10.32,9.72],d3:[11.72,5.78],d2:[12.29,11.71],
  });
  beat(7.24,'红 1 收球，蓝 5 转身补防',{
    o1:[12.56,8.64],d1:[11.46,9.28],d5:[11.81,7.56],d3:[11.84,6.07],d2:[12.34,11.18],
  },{kinds:{o1:'run'},starts:{d5:.16}});
  beat(8,'红 1 近筐出手',{
    d1:[11.77,9.24],d5:[11.83,7.83],
  },{shot:true});
  const play=PL.referencePlay({id,title,beats},lineup);
  for(const [index,beat] of beats.entries()) {
    if(beat.starts) play.frames[index].reviewStarts=beat.starts;
  }
  play.frames.at(-1).actions.find(a=>a.kind==='shot').control=PL.unprojectCourtPoint([13.18,7.82],'half');
  const phase=(title,first,last,roles,test)=>({title,first,last,roles:roles.split(' '),test});
  return {
    id,caseNo,title,
    read:'看约基奇两次站定的位置。第一次挡住领防人，顺下后再挡住护筐人，博格达诺维奇全程持球攻筐。',
    notes:'FIBA 专题确认博格达诺维奇突破时，约基奇挡住准备从篮下上提的协防者。图中红 1、红 5 分别代表两人。左侧起手、蓝 1 挤过、蓝 5 沉退、其余球员的轮转和出手落点按教学需要补画，未标注投篮结果。',
    phases:[
      phase('左侧持球，双底角拉开',0,0,'o1 o2 o3 o4 o5 d1 d2 d3 d4 d5',
        '红 1 在弧顶左侧持球，红 5 站高位。红 2、3 分占底角，红 4 在右翼。五名蓝方都在对位人与篮筐之间。'),
      phase('红 5 上提，先挡蓝 1',0,2,'o1 o5 d1 d5',
        '红 1 等在原地。红 5 向蓝 1 靠中路的一侧移动，到位时两人之间才出现第一道实心屏。蓝 5 留在内侧。'),
      phase('红 1 先借过，蓝 1 再挤过',2,5,'o1 o5 d1 d5',
        '红 5 留在掩护点。红 1 从外肩运过后，蓝 1 才从同一侧挤过，落在红 1 身后。蓝 5 向篮筐退。'),
      phase('红 5 顺下，红 4 补弧顶',5,7,'o1 o4 o5 d1 d4 d5',
        '红 1 转向右路后，红 5 才拆开走中路。红 4 从右翼向弧顶补位，蓝 4 跟移。球仍在红 1 手中。'),
      phase('红 5 抢在护筐人前站定',7,9,'o1 o3 o5 d1 d3 d5',
        '蓝 5 沉到篮前，红 5 顺下到蓝 5 和持球人之间，蓝 3 从左底角内收。第二道实心屏只在红 5 站稳时出现。'),
      phase('第二道屏封住蓝 5 上提',9,10,'o1 o5 d1 d5',
        '红 1 从右路加速。红 5 保持站定，蓝 5 留在屏的篮侧，蓝 1 仍在后追。若蓝 5 穿过红 5 直接迎球，掩护就没有起作用。'),
      phase('红 1 越过掩护再收球',10,12,'o1 o2 o3 o5 d1 d2 d3 d5',
        '红 1 经过红 5 右侧后才向篮筐收。蓝 5 到这时才能转身补防，蓝 1 从后追。蓝 2、3 向内收，两底角仍拉开。'),
      phase('红 1 近筐出手',12,13,'o1 o5 d1 d5',
        '球从红 1 手中飞向篮筐，持球环消失。红 5 没有接球，两道掩护都已结束。'),
    ],
    screens:[
      {start:2,end:3,pairs:[['o5','d1']]},
      {start:9,end:11,pairs:[['o5','d5']]},
    ],
    play,
  };
}
