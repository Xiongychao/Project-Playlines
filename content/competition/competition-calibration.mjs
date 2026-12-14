const singleReplay = '单回合教学复原';
const composite = '多个实战回合合成';
const tacticalPlan = '源于实战的教学编排';

const aliases = {
  '圣安东尼奥马刺': ['San Antonio Spurs', 'Spurs', '圣安东尼奥', '马刺'],
  '洛杉矶快船': ['Los Angeles Clippers', 'LA Clippers', '快船'],
  '金州勇士': ['Golden State Warriors', 'Warriors', '金州', '勇士'],
  '萨克拉门托国王': ['Sacramento Kings', '国王'],
  '洛杉矶湖人': ['Los Angeles Lakers', 'LA Lakers', '湖人'],
  '迈阿密热火': ['Miami Heat', '热火'],
  '菲尼克斯太阳': ['Phoenix Suns', '太阳'],
  '犹他爵士': ['Utah Jazz', '爵士'],
  '丹佛掘金': ['Denver Nuggets', '掘金'],
  '华盛顿神秘人': ['Washington Mystics', '神秘人'],
  '康涅狄格太阳': ['Connecticut Sun', '太阳'],
  '拉斯维加斯王牌': ['Las Vegas Aces', '王牌'],
  '深圳': ['Shenzhen Leopards', '深圳男篮'],
  '新疆': ['Xinjiang Flying Tigers', '新疆男篮'],
  '广东': ['Guangdong Southern Tigers', '广东男篮'],
  '辽宁': ['Liaoning Flying Leopards', '辽宁男篮'],
  '塞尔维亚': ['Serbia'],
  '南苏丹': ['South Sudan'],
  '加拿大': ['Canada'],
  '比利时女篮': ['Belgium', 'Belgian Cats'],
  '意大利女篮': ['Italy'],
  '多伦多猛龙': ['Toronto Raptors', '猛龙'],
  '明尼苏达山猫': ['Minnesota Lynx', '明尼苏达', '山猫'],
  '洛杉矶火花': ['Los Angeles Sparks', '火花'],
  '纽约自由人': ['New York Liberty', '自由人'],
  '菲尼克斯水星': ['Phoenix Mercury', '水星'],
  '北京金隅': ['Beijing Ducks', '北京首钢', '北京男篮'],
  '北京北控': ['Beijing Royal Fighters', 'Beikong', '北控'],
  '山东': ['Shandong Hi-Speed', 'Shandong Heroes', '山东男篮'],
  '法国': ['France'],
  '斯洛文尼亚': ['Slovenia'],
  '西班牙': ['Spain'],
  '意大利': ['Italy']
};

const a = {
  'cba-post-double': {
    reconstruction: tacticalPlan,
    evidence: '国家体育总局赛后战报确认广东上半场对兰多夫·莫里斯实施夹击，莫里斯半场得 2 分，北京第二节得到 8 分。',
    boundary: '01–03 为低位入球前组织，04 入球，06–07 协防合夹，10 回传解围，11 夹击者回位。十人站位、接应路径和演示时长属于教学编排。',
    primary: { label: '中新网｜首回合战报与莫里斯赛后回应', url: 'https://www.chinanews.com/ty/2014/03-05/5911564.shtml' },
    sources: [
      { label: '国家体育总局｜首回合防守分析', url: 'https://www.sport.gov.cn/n20001280/n20745751/n20767274/c22181903/content.html' },
      { label: '搜狐体育｜本场文字直播的夹击与比分记录', url: 'https://sports.sohu.com/20140304/n396038327.shtml' }
    ],
    frames: {
      '04': { trigger: '侧翼 1 号发出低位传球后，防守 4 号从弱侧向中路收缩，防守 5 号继续占住低位 5 号的篮侧。' },
      '06': { trigger: '低位 5 号开始背身推进，防守 4 号跨进禁区，防守 3 号在两名弱侧接应人之间补位。' },
      '07': { trigger: '低位 5 号停球护球时，防守 4 号由中路合夹，防守 5 号守篮侧；弱侧三人分守回传和外线。' },
      '10': { trigger: '低位 5 号回传给 1 号，防守 1 号扑到外线，防守 4 号读取出球准备退出夹击。' },
      '11': { trigger: '外线 1 号已经接稳，防守 4 号回弱侧、3 号恢复接应距离，5 号保留低位对位。' }
    }
  },
  'cba-two-three-zone': {
    reconstruction: tacticalPlan,
    locator: '2021 年 10 月 16 日常规赛揭幕战首节，北控开局使用二三联防',
    evidence: '齐鲁晚报的徐长锁访谈确认北控开局采用二三联防，山东通过提前换上丁彦雨航和外线投射拉开比分。新京报战报用于核对比赛日期、对阵和比分。',
    boundary: '01–07 用教学过渡表现强侧滑步，08 为弱侧转移，09–10 为扑防与底角出手，11 为下线保护篮板。教学站位与时间属于示意。',
    primary: { label: '新京报｜首轮对阵、比分与山东首节外线得分', url: 'https://m.bjnews.com.cn/detail/163438498414725.html' },
    sources: [
      { label: '齐鲁晚报｜徐长锁复盘北控二三联防（A14 电子报存档）', url: 'https://sjb.qlwb.com.cn/qlwb/PDF/20211024/A14.pdf#page=1' },
      { label: '中新社｜同日首轮赛后简报', url: 'https://www.chinanews.com/ty/2021/10-16/9588279.shtml' }
    ],
    frames: {
      '08': { trigger: '强侧 2 号向弱侧底角 3 号出球。防守 3 号先扑底角，防守 1 号回向弱侧肘区，防守 4 号留在篮下。' },
      '09': { trigger: '弱侧底角 3 号接稳后，防守 3 号继续外扑，防守 4 号保护切入线路并维持中间位置。' },
      '10': { trigger: '底角 3 号出手，外扑人防守 3 号完成干扰；下线仍顾及护筐和冲抢者。' },
      '11': { trigger: '球已离手，下线防守 4、5 号各先找身边的冲抢者，上线在肘区一带保护长篮板。' }
    }
  }
};

const sourceLabels = {
  'nba-spurs-horns-backdoor': singleReplay,
  'nba-warriors-drive-kick-extra-pass': singleReplay,
  'nba-warriors-high-post-split': singleReplay,
  'nba-spurs-roll-skip-corner': singleReplay,
  'nba-spurs-transition-give-back-three': singleReplay,
  'nba-suns-spain-roll': singleReplay,
  'nba-nuggets-dho-pullup': singleReplay,
  'wnba-baseline-return-corner': singleReplay,
  'wnba-decoy-stagger-back-screen': singleReplay,
  'cba-baseline-lob': singleReplay,
  'cba-ucla-sideline': composite,
  'fiba-serbia-gortat-screen': singleReplay,
  'fiba-serbia-box-one-reversal': singleReplay,
  'fiba-belgium-corner-reversal': singleReplay,
  'nba-raptors-box-and-one': composite,
  'nba-lakers-scram-switch': singleReplay,
  'wnba-hedge-low-help': singleReplay,
  'wnba-inbound-lane-jump': singleReplay,
  'wnba-matchup-zone-elbow': tacticalPlan,
  'cba-full-court-press': tacticalPlan,
  'cba-post-double': tacticalPlan,
  'cba-two-three-zone': tacticalPlan,
  'fiba-france-hedge-recover-block': singleReplay,
  'fiba-spain-italy-blitz-rotate': tacticalPlan
};

const anchorPlans = {
  'wnba-baseline-return-corner': { player: 'o1', axis: 'x', value: 98.4, through: 3, kind: 'baseline' },
  'wnba-decoy-stagger-back-screen': { player: 'o2', axis: 'y', value: 98, through: 3, kind: 'sideline' },
  'cba-baseline-lob': { player: 'o4', axis: 'x', value: 1.6, through: 8, kind: 'baseline' },
  'cba-ucla-sideline': { player: 'o1', axis: 'y', value: 98, through: 5, kind: 'sideline' },
  'wnba-inbound-lane-jump': { player: 'o1', axis: 'y', value: 98, through: 7, kind: 'sideline' },
  'cba-full-court-press': { player: 'o4', axis: 'x', value: 1.6, through: 4, kind: 'baseline' }
};

const eventPlans = {
  'wnba-inbound-lane-jump-07': { kind: 'interception', from: 'o1', target: 'd5', intendedTarget: 'o5', release: 0.2, contact: 0.75, result: 'possession' },
  'cba-full-court-press-10': { kind: 'interception', from: 'o1', target: 'd2', release: 0.2, contact: 0.8, result: 'possession' },
  'fiba-france-hedge-recover-block-12': { kind: 'block', from: 'o2', target: 'd2', release: 0.2, contact: 0.8, result: 'dead' }
};

const recordedPassOrigins = {
  'nba-spurs-horns-backdoor-05': [22, 51],
  'nba-warriors-drive-kick-extra-pass-03': [46, 64],
  'nba-warriors-drive-kick-extra-pass-07': [69, 64],
  'nba-spurs-transition-give-back-three-03': [27, 52],
  'nba-spurs-transition-give-back-three-06': [61, 37],
  'fiba-serbia-box-one-reversal-08': [60, 48],
  'fiba-belgium-corner-reversal-03': [28, 45],
  'nba-raptors-box-and-one-03': [26, 45]
};

const edits = {
  'nba-spurs-horns-backdoor': {
    locator: '第四节约 3:40 发起，3:31 吉诺比利接邓肯助攻追成 94 平',
    sources: [{ label: 'ESPN｜第 4 场第四节逐回合', url: 'https://www.espn.com/nba/playbyplay/_/gameId/320520012' }]
  },
  'nba-warriors-drive-kick-extra-pass': {
    frames: {
      '03': { title: '汤普森传给跟进球员', note: '汤普森出球后向禁区右侧切走。麦考接球面对底角，格林继续上到弧顶。', trigger: '来源回放中的击地传球用本帧说明，场图只标起点与接球点。' },
      '08': { teaching: '球转左翼是对中段传导的教学补画。' },
      '09': { teaching: '左翼回球给格林是对中段传导的教学补画。' }
    }
  },
  'nba-warriors-high-post-split': {
    frames: {
      '05': { teaching: '把杜兰特变向切入拆成第一观察拍。' },
      '06': { title: '第二观察拍，库里外拉到三分线', note: '杜兰特启动后看库里向相反方向外拉。防守 1 号随库里向外，留下分切传球窗。两帧按教学顺序展示彼此配合。' },
      '11': { note: '杜兰特从篮筐另一侧反扣。回看分切阶段，先看杜兰特转身内切，下一教学帧再读库里的外拉。帕楚里亚等切入进入视野再传球。' }
    }
  },
  'nba-spurs-roll-skip-corner': {
    frames: { '07': { teaching: '吉诺比利直传迪奥表示实战中的策应衔接，直传路线属于教学补画。' } }
  },
  'nba-spurs-transition-give-back-three': {
    sources: [{ label: 'ESPN｜总决赛第 1 场第四节逐回合', url: 'https://www.espn.com/nba/playbyplay/_/gameId/400559374' }]
  },
  'nba-nuggets-dho-pullup': {
    title: '掘金高位手递手走位与球权顺序示意',
    frames: {
      '05': { title: '靠肩接应，示意球权交接', note: '约基奇站稳遮挡追防者，默里相向接应。用普通短传示意受球顺序，记录进攻 1 号接管球权。', teaching: '手递手的交接高度和时点用相向站位与短传示意。' },
      '06': { trigger: '1 号接球后，防守 5 号由内侧接手 1 号，原追防的防守 1 号准备补向 5 号。' },
      '07': { trigger: '持球 1 号沿外侧推进，防守 5 号继续压住弧外的收球点。' },
      '08': { trigger: '进攻 5 号转回内线，防守 1 号接走 5 号，防守 5 号维持对持球人 1 号的新对位。' },
      '11': { note: '默里接球外移后急停出手。回看从交接示意到出手的顺序，比较换防后第一步的封堵方向。' }
    }
  },
  'cba-baseline-lob': {
    title: '后场底线长传找篮下',
    description: '用教学分帧观察后场底线发球窗口、接球落点及右篮终结。实战空接绝杀见比赛出处。',
    locator: '比赛第四节剩 1.7 秒，双方 102 平；现场空接绝杀使深圳赢到 104 比 102',
    boundary: '原比赛为空接绝杀。01–07 拆出界外发球和接应选择，08–10 依次示意长传、接球落点及右篮终结；演示时长和分帧属于教学选择。',
    frames: {
      '08': { title: '界外长传找到右篮前的接球窗口', note: '顾全从后场底线外出球，观察 5 号的切入轴线和防守回追。', teaching: '长传窗口用独立教学帧表示。' },
      '09': { title: '5 号在接球落点控制球', note: '5 号在右篮前控制来球，调整为面向篮板的位置。', teaching: '接球以落点和持球环表达。' },
      '10': { title: '篮前接球后的近筐终结示意', note: '在教学分帧中，5 号从近筐位置投向全场右篮。实际比赛的连续空中接力见出处。' },
      '11': { title: '回看长传轴线与右篮终结', note: '回看界外出球点、接球窗口以及右篮终结的对应位置。' }
    }
  },
  'cba-ucla-sideline': {
    title: 'UCLA 边线球与手递手走位及球权顺序示意',
    frames: { '07': { title: '靠肩接应，2 号短传回给 1 号', note: '2 号侧身护球，1 号贴近持球一侧。场图用短传表示交接顺序。', teaching: '这一教学帧示意手递手的走位和球权顺序。' } }
  },
  'fiba-serbia-gortat-screen': {
    evidence: 'FIBA 战术专题描述博格达诺维奇攻筐时，约基奇在篮下挡住准备上提的协防者。FIBA 教练术语资料第 41 页解释 Gortat 掩护机制，NBA 转载的美联社战报提供同场定位。',
    sources: [
      { label: 'NBA 战报｜塞尔维亚对南苏丹（比赛定位）', url: 'https://www.nba.com/news/serbia-south-sudan-group-play-paris-olympics' },
      { label: 'FIBA 教练术语，第 41 页｜Gortat 掩护（战术机制）', url: 'https://assets.fiba.basketball/image/upload/documents-corporate-regional-offices-europe-programs-fiba-europe-coaching-certificate-fiba-europe-basketball-terminology.pdf#page=41' }
    ]
  },
  'fiba-serbia-box-one-reversal': {
    frames: {
      '03': { teaching: '转移到右翼的路线属于教学补画，用来观察下线分工。' },
      '05': { teaching: '弱侧转移为教学过渡。' },
      '08': { teaching: '回传弧顶为教学补画。球先从 [60,48] 离手，5 号随后下沉。' }
    }
  },
  'fiba-belgium-corner-reversal': {
    locator: '据 Eurosport 实况，第四节剩 17.8 秒，安东尼娅·德拉埃尔命中反超三分，比利时 65 比 64 领先',
    boundary: '01–05 的落位、短接应与先行传导为教学补画；06–11 对应范洛突分、德拉埃尔底角出手的实战顺序，站位与演示时长为教学示意。',
    frames: {
      '01': { teaching: '暂停后初始落位为教学补画。' },
      '02': { teaching: '外线拉开是教学补画。' },
      '03': { teaching: '对侧第一传是教学补画。' },
      '04': { teaching: '肘区接应为教学补画。' },
      '05': { teaching: '传到范洛一侧的过渡为教学补画。' }
    }
  },
  'nba-raptors-box-and-one': {
    evidence: 'NBA 录像拆解说明范弗利特专盯库里、其余四人守区。Sports Illustrated 的第 2 场赛后复盘用于定位末节这组轮转。NBA 第 2 场比赛记录核对赛事和赛果。',
    boundary: '本课合成同一比赛的多个防守回合。03 右翼、06 同侧底角、09 对侧翼是便于比较轮转的三个教学传球触发。',
    frames: {
      '03': { trigger: '1 号传给其右翼的 2 号，防守 3 号先接有球侧；防守 1 号继续追踪原盯人目标。' },
      '06': { trigger: '右翼 2 号把球传给同侧底角 4 号，下线防守 5 号扑向球侧底角，盯人职责沿原对位移动。' },
      '09': { trigger: '底角 4 号跨场传到对侧翼 3 号，原弱侧上线防守 2 号转为迎球，防守 3 号向中路收。' }
    }
  },
  'nba-lakers-scram-switch': {
    frames: {
      '08': { trigger: '球还在 1 号手上。防守 4 号詹姆斯接手内线 5 号，防守 1 号里夫斯从原内线错位换出并改守翼侧 4 号。' },
      '10': { trigger: '新的外线掩护触发第二次换防，防守 5 号戴维斯接进攻 5 号，防守 4 号詹姆斯接持球 1 号，防守 1 号留在翼侧。' },
      '11': { title: '追到出手点干扰急停三分', note: '持球 1 号急停出手，防守 4 号最后补一步干扰。换防效果与投篮结果分别观察。' }
    }
  },
  'wnba-hedge-low-help': {
    frames: {
      '06': { trigger: '进攻 5 号顺下启动，弱侧低位防守先护顺下路线，暂代延误者照顾篮下。' },
      '07': { trigger: '原领防人先回有球侧；上提协防者看到球已重新被接管后，才换回顺下职责。' },
      '08': { trigger: '顺下球员回到原防守人的范围，临时护顺下者准备回外线本职。' },
      '10': { trigger: '1 号投不进顺下窗口，改从内侧传向 4 号外弹点。弱侧临时协防者要立刻判断回扑距离。' },
      '11': { trigger: '外接 4 号先完成出手，补防人外扑，原内线对位继续保护篮下。' }
    }
  },
  'wnba-inbound-lane-jump': {
    evidence: 'WNBA 官方逐回合记录确认卡尔顿出球失误、琼克尔·琼斯抢断并反击追平。The IX 的回合报道确认拟接球人是阿兰娜·史密斯。',
    primary: { label: 'The IX Basketball｜抢断经过与拟接球人', url: 'https://www.theixsports.com/features/jonquel-jones-performance-not-enough-new-york-liberty-wnba-finals-game-1/' },
    sources: [
      { label: 'WNBA 官方技术报告（第 20 页，加时逐回合）', url: 'https://statsdmz.nba.com/pdfs/20241010/20241010_MINNYL_book.pdf#page=20' },
      { label: 'WNBA 官方总决赛首场赛况及球员数据', url: 'https://www.wnba.com/game/1042400301/MIN-vs-NYL' }
    ]
  },
  'wnba-matchup-zone-elbow': {
    boundary: '比赛分析支持联防对位的策略背景。教学回合在 06 用肘区传球触发就近对位，09 用转移球触发外扑；传球顺序与位置为教学组织。',
    sources: [{ label: 'WNBA 官方记分报告｜总决赛首场与节比分', url: 'https://cdn.wnba.com/sites/1611661319/2025/10/20251003_PHXLVA_book-FINAL.pdf#page=1' }],
    frames: {
      '06': { trigger: '2 号把球送到肘区 5 号，最近的防守 3 号接管 5 号，防守 2 号延续有球侧的外线职责。' },
      '09': { trigger: '肘区 5 号转给弱侧 3 号，防守 4 号外扑，防守 3 号从肘区恢复中路职责，5 号回篮下。' }
    }
  },
  'cba-full-court-press': {
    boundary: '比赛报道支持末节全场施压迫使失误。01–04 示意后场界外球及首传，05–09 示意延阻与夹击，10–11 示意截断及护球。角色和坐标属于教学方案。',
    primary: { label: '中新社｜首场比赛及末节紧逼报道', url: 'https://news.youth.cn/zc/202405/t20240516_15255507.htm' },
    sources: [
      { label: '北京青年报｜杨鸣谈应对新疆全场紧逼', url: 'https://app.bjtitle.com/8816/newshow.php?did=867950049830928&mood=&newsid=6524601&typeid=3&uid=0' }
    ],
    frames: { '10': { trigger: '进攻 1 号从边线附近向中路出球。防守 2 号切进传线，在 [34,30] 接管。' } }
  },
  'fiba-france-hedge-recover-block': {
    primary: { label: '国际奥委会官方半决赛回放', url: 'https://www.youtube.com/watch?v=GqskwcEmcpU' },
    sources: [
      { label: 'FIBA｜最后一攻的挡拆防守与补防', url: 'https://www.fiba.basketball/en/news/olympics-men-2020-news-three-takeaways-from-france-v-slovenia-defense-on-doncic-tlc-factor-end-of-a-streak' },
      { label: 'FIBA 官方赛报｜巴图姆封盖送法国进决赛', url: 'https://www.fiba.basketball/en/news/olympics-men-2020-news-batums-block-sends-france-to-the-final' }
    ],
    frames: { '12': { trigger: '进攻 2 号在 [78,59] 出手。防守 2 号在 [81,56] 封盖，画面在已确认接触点结束，未展示后续持球。' } }
  },
  'fiba-spain-italy-blitz-rotate': {
    locator: 'ADB Hoops 第 29 页为西班牙对意大利的防守方案复盘，比赛页只用于核对赛事',
    boundary: '战术分析支持西班牙对突破和掩护后夹击的方案。06–07 用短顺下牵制组织教学回合，09、11 分两拍显示弱侧先后补位。十人位置与本课传导为教学编排。',
    primary: { label: 'FIBA 官方比赛录像｜西班牙对意大利（录像定位）', url: 'https://www.youtube.com/watch?v=PmzAplAJK_Q' },
    sources: [
      { label: 'ADB Hoops 作者原刊｜西班牙防守分析第 29 页（出版存档）', url: 'https://alqueriadelbasket.com/revista/adbhoops-05-eng.pdf#page=29' },
      { label: '西班牙篮协｜当场防守和轮换战报', url: 'https://www.feb.es/2019/9/6/baloncesto/defensa-solidaridad-llevan-espana-cuartos/79936.aspx' }
    ],
    frames: {
      '06': { trigger: '进攻 5 号短顺下时，弱侧低位防守 3 号先收内，暂时卡住接球窗口。' },
      '07': { trigger: '弱侧 3 号护短顺下，防守 4 号兼顾侧翼与底角，等待出球决定外扑方向。' },
      '09': { trigger: '进攻 1 号越过夹击把球传至左翼 4 号，弱侧防守 4 号先离开两点中间去扑侧翼。' },
      '11': { trigger: '左翼 4 号再把球传给左底角 3 号，防守 3 号第二拍沿底线外扑，防守 4 号留意回传。' }
    }
  },
  ...a
};

function patchValue(object, key, value, location, reason, changes) {
  const before = object[key];
  if (JSON.stringify(before) === JSON.stringify(value)) return;
  changes.push({ location: location + '.' + key, before: before ?? null, after: value ?? null, reason });
  if (value === undefined) delete object[key];
  else object[key] = value;
}

function moveInbound(play, plan, changes) {
  const axis = plan.axis === 'x' ? 0 : 1;
  const reason = '将明确的界外发球人标记在边界外，保留原来的进场帧并同步相连路径。';
  const original = play.frames.map(frame => {
    const player = frame.players.find(candidate => candidate.id === plan.player);
    return [player.x, player.y];
  });
  for (let index = 0; index < play.frames.length; index++) {
    const frame = play.frames[index];
    const player = frame.players.find(candidate => candidate.id === plan.player);
    const current = original[index];
    const previous = original[index - 1];
    if (index < plan.through) {
      patchValue(player, plan.axis, plan.value, frame.id + '.' + plan.player, reason, changes);
      patchValue(player, 'inbound', plan.kind, frame.id + '.' + plan.player, reason, changes);
    }
    for (const [key, actions] of [['actions', frame.actions], ['ballAction', frame.ballAction ? [frame.ballAction] : []]]) {
      actions.forEach((action, actionIndex) => {
        if (action.player !== plan.player || !action.points.length) return;
        const points = action.points.map(point => [...point]);
        if (index > 0 && index <= plan.through && points[0].every((value, i) => value === previous[i])) points[0][axis] = plan.value;
        const moving = !['pass', 'screen', 'shot'].includes(action.kind);
        if (moving && index < plan.through && points.at(-1).every((value, i) => value === current[i])) points.at(-1)[axis] = plan.value;
        patchValue(action, 'points', points, frame.id + '.' + key + '[' + actionIndex + ']', reason, changes);
      });
    }
  }
}

export function calibrateCompetition(plays) {
  const curated = structuredClone(plays);
  const changes = [];
  for (const play of curated) {
    const lesson = edits[play.id] ?? {};
    const path = play.id + '.game';
    const apply = (object, key, value, location, reason) => patchValue(object, key, value, location, reason, changes);

    apply(play.game, 'reconstruction', lesson.reconstruction ?? sourceLabels[play.id], path, '区分单回合、合成及比赛方案教学。');
    apply(play.game, 'aliases', [...new Set([...(aliases[play.game.team] ?? []), ...(aliases[play.game.opponent] ?? [])])], path, '收录比赛双方的中英文检索别名。');
    if (lesson.title) apply(play, 'title', lesson.title, play.id, '按现有画板可表达的示意方式命名。');
    if (lesson.description) apply(play, 'description', lesson.description, play.id, '区分比赛原动作与教学示意。');
    if (lesson.locator) apply(play.game, 'locator', lesson.locator, path, '明确比赛事件或策略所在阶段。');
    if (lesson.evidence) apply(play.game, 'evidence', lesson.evidence, path, '限定来源可支持的事实。');
    if (lesson.boundary) apply(play.game, 'designNotes', lesson.boundary, path, '给出可核对的教学帧范围和复原边界。');
    if (lesson.primary || lesson.sources) {
      const sources = [lesson.primary, ...play.game.sources.filter(source => !lesson.primary || source.url !== play.referenceUrl), ...(lesson.sources ?? [])]
        .filter(Boolean);
      apply(play.game, 'sources', Array.from(new Map(sources.map(source => [source.url, source])).values()), path, '补充可定位的作者原刊或官方备用来源。');
      if (lesson.primary) {
        apply(play, 'referenceUrl', lesson.primary.url, play.id, '优先链接到可定位的作者原刊。');
        apply(play, 'referenceLabel', lesson.primary.label, play.id, '区分策略分析与比赛页。');
      }
    }
    if (anchorPlans[play.id]) moveInbound(play, anchorPlans[play.id], changes);

    for (const [suffix, update] of Object.entries(lesson.frames ?? {})) {
      const id = play.id + '-' + suffix;
      const frame = play.frames.find(candidate => candidate.id === id);
      if (!frame) throw new Error('校订找不到帧 ' + id);
      for (const [key, value] of Object.entries(update)) apply(frame, key, value, id, '按逐帧核对的动作、触发与示意口径校订。');
    }
    if (play.id === 'wnba-hedge-low-help') {
      const established = play.frames.find(frame => frame.id === 'wnba-hedge-low-help-03');
      const wall = established?.actions.find(action => action.kind === 'screen');
      if (!wall) throw new Error('找不到作为延续结构的原短墙 wnba-hedge-low-help-03');
      for (const id of ['wnba-hedge-low-help-04', 'wnba-hedge-low-help-05']) {
        const frame = play.frames.find(candidate => candidate.id === id);
        if (!frame) throw new Error('找不到短墙延续帧 ' + id);
        const sameWall = { ...structuredClone(wall), continuationOf: established.id, label: '沿用 03 的掩护站位' };
        apply(frame, 'actions', [...frame.actions, sameWall], id, '沿用上一阶段已经录入的同一道短墙作为结构提示。');
        const note = '图上沿用 03 的同一掩护站位，用来观察挤过和追防的相对位置。';
        apply(frame, 'teaching', frame.teaching ? frame.teaching + ' ' + note : note, id, '说明短墙为相邻教学拍的结构延续。');
      }
    }
    for (const frame of play.frames) {
      const recordedOrigin = recordedPassOrigins[frame.id];
      if (recordedOrigin) {
        const pass = frame.actions.find(action => action.kind === 'pass');
        if (!pass || !recordedOrigin.every((value, axis) => value === pass.points[0][axis])) {
          throw new Error('校订出球点与评审值不一致 ' + frame.id);
        }
        apply(pass, 'anchors', { ...pass.anchors, start: 'fixed' }, frame.id + '.pass', '保留作者单独录入的出球点，不从站位相等推断绑定。');
      }
      const plan = eventPlans[frame.id];
      if (plan) {
        const route = frame.ballAction || frame.actions.find(action => action.player === plan.from && action.kind === 'shot');
        if (!route) throw new Error('球事件找不到原轨迹 ' + frame.id);
        apply(frame, 'ballEvent', { ...plan, points: route.points, ...(route.control ? { control: route.control } : {}) }, frame.id, '将旧球事件和原轨迹合为一个有接触时点的已确认事件。');
        if (frame.ballAction) apply(frame, 'ballAction', undefined, frame.id, '移除抢断重复的跨队普通传球投影。');
        if (frame.actions.includes(route)) apply(frame, 'actions', frame.actions.filter(action => action !== route), frame.id, '移除封盖重复的普通投篮投影。');
      }
      const explicitGoal = (frame.id === 'cba-baseline-lob-10' || frame.id === 'wnba-inbound-lane-jump-11');
      if (explicitGoal) {
        const shot = frame.actions.find(action => action.kind === 'shot');
        apply(shot, 'goal', 'right', frame.id + '.shot', '记录有明确比赛方向的右篮目标，免受默认篮筐变化影响。');
      }
      if (frame.id === 'nba-lakers-scram-switch-11' || frame.id === 'nba-nuggets-dho-pullup-11') {
        const shot = frame.actions.find(action => action.kind === 'shot');
        apply(shot, 'kind', 'pullup', frame.id + '.shot', '对齐已记录的急停动作说明与图例。');
      }
    }
  }
  return { plays: curated, changes };
}
