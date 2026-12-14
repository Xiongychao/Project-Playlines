// Horns, high-low read. WABC Level 3 §2.1.5 and FIBA National Referee
// Curriculum Level 2 §8.1, p. 107. Positions are teaching coordinates in metres.
export function horns(PL) {
  const id = 'O-08';
  const title = '基础牛角 · 双肘起手接高低位';
  const lineup = {
    o1:[4.7,7.5], o2:[12.1,.69], o3:[12.1,14.31], o4:[8.15,9.95], o5:[8.15,5.05],
    d1:[5.85,7.5], d2:[12.16,1.85], d3:[12.16,13.15], d4:[9.15,9.38], d5:[9.15,5.62],
  };
  const run = (player, via = [], kind = player[0] === 'd' ? 'defend' : 'run') => ({player,via,kind});
  const pass = (player,target) => ({kind:'pass',player,target});
  const beats = [
    {t:0, title:'双肘站位', note:'面朝右篮，红 4 在右肘，红 5 在左肘。红 2、红 3 各守一侧底角。'},
    {t:1.25, title:'红 4 在蓝 1 右侧站定', note:'红 1 先停在弧顶。红 4 到位才显示实心屏，红 5 提到另一侧高位。',
      positions:{o4:[5.85,8.65],o5:[6.15,5.95],d4:[7.35,9.05],d5:[7.32,6.19]},
      routes:[run('o4'),run('o5'),run('d4'),run('d5')]},
    {t:1.65, title:'红 1 起步向右', note:'红 4 不跟随持球人移动，蓝 1 被挡住第一步。',
      positions:{o1:[4.74,8.65]},routes:[run('o1',[],'dribble')]},
    {t:2.95, title:'蓝 1 挤过，蓝 4 延误', note:'红 1 绕过红 4 外肩。蓝 1 落在身后，蓝 4 上前封突破。',
      positions:{o1:[6.7,10.7],d1:[5.55,10.08],d4:[7.81,10.36]},
      routes:[run('o1',[[4.95,9.44],[5.64,10.15]],'dribble'),
        run('d1',[[5.03,7.86],[4.9,8.76],[5.08,9.48]],'over'),run('d4')]},
    {t:4.1, title:'一人顺下，一人留高', note:'红 4 从蓝 4 内侧顺下，蓝 4 转身追。红 5 留在高位，红 1 向外拉开传球角度。',
      positions:{o1:[5.7,11.4],o4:[9.5,8.02],o5:[5.3,5.8],d1:[6.95,10.95],d4:[9.3,9.35],d5:[6.44,5.59]},
      routes:[run('o1',[[6.32,11.24]],'dribble'),run('o4',[[7.38,8.02]],'roll'),run('o5'),
        run('d1',[[6.55,9.88]]),run('d4'),run('d5')]},
    {t:5, title:'红 1 回传红 5', note:'红 5 接到横传，篮下的红 4 继续向前要位。',
      positions:{o4:[10.12,7.76],d4:[10,9.01]},ball:'o5',
      routes:[pass('o1','o5'),run('o4',[],'roll'),run('d4')]},
    {t:5.65, title:'红 5 对准低位', note:'红 5 在高位调整一步，从蓝 5 的右侧找到传球角度。',
      positions:{o5:[5.82,6.43],d5:[6.78,5.75],o4:[10.41,7.57],d4:[10.55,8.76]},
      routes:[run('o5',[],'dribble'),run('d5'),run('o4'),run('d4')]},
    {t:6.6, title:'红 5 高位喂红 4', note:'红 4 保持在蓝 4 的另一侧迎球，红 5 把球送到他的前方。',
      positions:{o4:[10.98,7.27],d4:[11.08,8.44],d2:[11.9,3.28]},ball:'o4',
      routes:[pass('o5','o4'),run('o4'),run('d4'),run('d2')]},
    {t:7.15, title:'红 4 收球靠篮', note:'红 4 已接稳低位传球，蓝 4 侧后追防，蓝 2 从弱侧补入。',
      positions:{o4:[11.72,6.78],d4:[11.56,7.98],d2:[11.65,4.69]},
      routes:[run('o4'),run('d4'),run('d2')]},
    {t:8, title:'红 4 近筐终结', note:'球从红 4 的位置离手，飞向右篮。',
      positions:{d2:[11.61,5.49]},ball:null,routes:[{kind:'shot',player:'o4'},run('d2')]},
  ];
  const phase = (title,first,last,roles,test) => ({title,first,last,roles:roles.split(' '),test});
  return {
    id,title,
    read:'红 4 掩护后顺下，红 5 留在高位。蓝 4 封住突破时，红 1 先传红 5，再由红 5 送到篮下。',
    phases:[
      phase('双肘与双底角',0,0,'o1 o2 o3 o4 o5 d1 d2 d3 d4 d5',
        '红 1 弧顶持球，红 4、红 5 分站罚球线两端，红 2、红 3 拉开到底角。五名蓝方都在各自对位与篮筐之间。'),
      phase('红 4 到位设掩护',0,1,'o1 o4 o5 d1 d4 d5',
        '红 4 站定时才在红 4 与蓝 1 的正中间出现实心屏。红 5 在另一侧接应，没有第二道屏。'),
      phase('红 1 借过，蓝 4 延误',1,3,'o1 o4 d1 d4',
        '红 1 向右贴肩借过，红 4 原地不动。蓝 1 必须绕过红 4 才能追赶，蓝 4 先迎向持球人。'),
      phase('红 4 顺下，红 5 留高',3,4,'o1 o4 o5 d1 d4 d5',
        '红 4 向篮下切，红 5 留在弧顶附近。蓝 1 追回红 1，蓝 4 回追红 4。若两名内线同时下切则错误。'),
      phase('红 1 回传高位',4,5,'o1 o4 o5 d1 d4 d5',
        '第一传从红 1 到高位红 5，球到达才转移持球环。红 4 此时在禁区内无球要位。'),
      phase('红 5 高位传低位',5,7,'o2 o4 o5 d2 d4 d5',
        '红 5 调整角度从蓝 5 身侧送球，球离手后蓝 2 才从底角收向篮下。红 4 在蓝 4 追上前接稳球。'),
      phase('红 4 篮下终结',7,9,'o4 d4 d2',
        '红 4 接球后向篮筐靠近一步，蓝 2 继续从底角补入。球从红 4 身边飞至篮筐，红 5 留在高位。'),
    ],
    screens:[{start:1,end:2,pairs:[['o4','d1']]}],
    play:PL.referencePlay({id,title,beats},lineup),
  };
}
