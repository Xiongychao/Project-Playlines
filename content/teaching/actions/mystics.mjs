// Washington vs Connecticut, 2019 Finals G3. Metres on a half court, facing right.
export function mystics(PL) {
  const id='O-07', title='神秘人 · 底线发球，四传回到右底角';
  const lineup={
    o1:[14.32,5.04],o2:[10.68,1.24],o3:[8.48,13.65],o4:[5.36,9.38],o5:[6.95,2.86],
    d1:[12.32,6.05],d2:[10.39,2.48],d3:[9.25,12.57],d4:[6.63,9.14],d5:[7.97,3.71],
  };
  const beats=[{t:0,title:'红 1 在左侧底线外发球',ball:'o1'}];
  function beat(t,title,positions,{target,starts,via={}}={}){
    const ball=beats.at(-1).ball;
    const routes=Object.keys(positions).map(player=>({player,via:via[player],
      kind:player[0]==='d'?'defend':player===ball?'dribble':'run'}));
    if(target!==undefined) routes.push(target?{kind:'pass',player:ball,target}:{kind:'shot',player:ball});
    beats.push({t,title,positions,routes,starts,ball:target===undefined?ball:target});
  }
  beat(.94,'红 2 在发球侧接第一传',{
    o2:[11.38,1.08],d2:[10.68,2.14],o5:[6.36,3.19],d5:[7.56,4.02],
  },{target:'o2',starts:{d2:.28,d5:.18}});
  beat(1.61,'发球人踏进场，沿底线切到篮下',{
    o1:[13.18,6.69],d1:[11.83,6.51],o4:[5.1,9.86],d4:[7.54,8.98],
  },{starts:{d1:.2,d4:.32}});
  beat(2.42,'红 2 回传，红 1 在篮下接稳',{
    o1:[12.81,7.89],d1:[11.73,7.32],d4:[9.94,8.23],d3:[10.68,10.74],
  },{target:'o1',starts:{d4:.26,d3:.33}});
  beat(3.09,'蓝 4 守篮，蓝 3 向球侧收缩',{
    o1:[12.88,8.77],d1:[11.71,8.76],d4:[11.24,7.58],d3:[11.07,9.65],
    o3:[8.01,13.42],o4:[4.82,9.52],d2:[10.46,2.24],
  });
  beat(4.09,'红 1 分右翼，蓝 3 见球扑出',{
    d3:[9.18,10.95],d1:[9.97,8.93],d4:[11.09,8.38],o5:[6.56,2.67],d5:[7.76,3.55],
  },{target:'o3',starts:{d3:.25,d1:.3,d4:.29,d5:.24}});
  beat(4.95,'红 1 沿底线跑，蓝 1 补向弧顶',{
    o1:[12.76,11.96],o3:[7.71,13.31],d3:[8.87,12.43],d1:[7.72,9.07],d4:[11.17,9.04],
    o4:[4.73,9.17],
  });
  beat(5.62,'红 1 落右底角，蓝 4 仍在禁区',{
    o1:[12.36,14.32],d1:[6.21,9.04],d3:[8.67,12.52],d4:[11.24,9.36],
  });
  beat(6.55,'红 3 回传底角，蓝 4 起步晚了',{
    d4:[11.39,11.31],d3:[8.99,12.77],d1:[5.97,9.12],
  },{target:'o1',starts:{d4:.37,d3:.31}});
  beat(6.94,'红 1 对筐，蓝 4 还没有贴上',{
    d4:[11.46,12.39],o3:[7.09,13.48],d3:[8.41,12.74],
  });
  beat(8,'底角三分出手，蓝 4 迟到',{
    d4:[11.19,13.77],o4:[5.76,8.92],d1:[6.98,8.84],
  },{target:null,starts:{d1:.23}});
  const play=PL.referencePlay({id,title,beats},lineup);
  for(const [i,frame] of play.frames.entries()){
    if(i<=1)frame.players.find(p=>p.id==='o1').inbound='baseline';
    if(beats[i].starts)frame.reviewStarts=beats[i].starts;
  }
  play.frames.at(-1).actions.find(a=>a.kind==='shot').control=PL.unprojectCourtPoint([13.52,10.77]);
  const phase=(title,first,last,roles,test)=>({title,first,last,roles:roles.split(' '),test});
  return {id,caseNo:8,title,play,screens:[],
    read:'从发球人红 1 开始看。她进场接回传，分到右翼后再跑去右底角。看蓝 1 去弧顶时，谁还能赶到底角。',
    evidence:'WNBA 官方复盘确认克劳德从左侧底线发球，在篮下接回传，分给右翼的阿特金斯后跑到右底角接回球命中三分。威廉姆斯扑向侧翼，托马斯去守弧顶，第四传离手时琼斯仍在禁区。这里复现的是一次漏防。',
    notes:'红 1、2、3、4 依次代表克劳德、托利弗、阿特金斯、桑德斯。蓝 3 扑翼、蓝 1 补弧顶、蓝 4 滞留禁区对应威廉姆斯、托马斯和琼斯。编号为教学角色。按官方复盘和动图重画四传，起始对位、弱侧移动、补防路径和停顿为示意。',
    sources:[{label:'WNBA 官方动图 · 首节第三记三分',url:'https://cdn.wnba.com/sites/4/2019/10/3-cloud-1st-7m46s.gif'}],
    phases:[
      phase('左侧底线发球站位',0,0,'o1 o2 o3 o4 o5 d1 d2 d3 d4 d5','红 1 在左侧底线外（画面右边界，篮板上方），红 2 在同侧接应。只有发球人能在界外。红 3 在另一侧翼，右底角留空。'),
      phase('第一传给同侧的红 2',0,1,'o1 o2 d1 d2','红 1 向同侧传，蓝 2 跟着红 2 接近落点。红 1 不能持球进场，红 2 接稳才亮持球环。'),
      phase('红 1 入场，篮下接回传',1,3,'o1 o2 d1 d2 d3 d4','红 1 先跨回底线内，再向篮下跑。红 2 的回传到达时，红 1 在篮下，蓝 1 跟进，蓝 4 收向篮前。'),
      phase('吸引收缩，再分右翼',3,5,'o1 o3 o4 d1 d3 d4','红 1 在篮下牵动防守，再把球给右翼红 3。蓝 3 先收缩，第三传离手后才转向红 3。若蓝 3 早早扑到外线则失败。'),
      phase('发球人沿底线换到底角',5,7,'o1 o3 o4 d1 d3 d4','球在红 3 手里。红 1 沿底线跑到右底角，蓝 3 扑红 3，蓝 1 误补红 4，蓝 4 留在禁区。若蓝 1 跟去底角就没有这次漏防。'),
      phase('第四传回角，蓝 4 迟扑',7,8,'o1 o3 o4 d1 d3 d4','红 3 出球时蓝 4 仍在禁区，球在空中才往底角扑。红 1 接球时蓝 4 仍相距数步。若提前封住底角或传给弧顶就判错。'),
      phase('右底角接稳投三分',8,10,'o1 o3 d3 d4','红 1 在右底角三分线外出手。蓝 4 继续缩短距离，但没能在出手前贴住。出手后持球环消失，球飞向右篮。'),
    ]};
}
