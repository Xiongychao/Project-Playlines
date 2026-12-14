import { movementReview } from './movement-review.mjs';
import { offense } from './match-offense.mjs';
import { defense } from './match-defense.mjs';
import { nuggetsHammer } from './nuggets-hammer.mjs';
import { guangdong } from './guangdong.mjs';
import { gortat } from './gortat.mjs';
import { mystics } from './mystics.mjs';
import { horns } from './horns.mjs';
import { adjust } from './match-geometry.mjs';
import { focused, rollForReview, reviewScreens } from './focused-review.mjs';
import { sources } from './catalog.mjs';

const phase = (title,first,last,roles,test)=>({title,first,last,roles:roles.split(' '),test});
const identifiers = {
  1:'nba-spurs-horns-backdoor',6:'nba-suns-spain-roll',3:'nba-warriors-high-post-split',
  11:'cba-ucla-sideline',12:'fiba-serbia-gortat-screen',8:'wnba-baseline-return-corner',15:'nba-raptors-box-and-one',16:'nba-lakers-scram-switch',
  17:'wnba-hedge-low-help',21:'cba-post-double',22:'cba-two-three-zone',
};
const titles = [
  '马刺 GDP 牛角反跑','太阳西班牙挡拆','掘金锤子战术','广东 UCLA 边线球','勇士高位分切',
  '塞尔维亚二次掩护','神秘人底线四传','基础牛角与高低位','挡拆顺下','挡拆外弹',
  '猛龙一盯四联','湖人解围换防','山猫延误与协防','广东低位夹击','北控二三联防',
];
const associations = {
  'O-01':['O-08','对照基础牛角'],'O-08':['O-01','对照马刺牛角'],
  'O-02':['D-03','对照延误与协防'],'D-03':['O-02','对照西班牙挡拆'],
  'O-03':['O-07','对照两种底角接球'],'D-01':['D-05','对照二三联防'],
  'O-04':['O-07','对照底线发球'],'O-07':['O-04','对照边线发球'],
  'O-05':['O-01','对照两种后门反跑'],
  'O-06':['O-02','对照两次掩护的对象'],'D-02':['D-03','对照延误后的回位'],
  'O-09':['O-10','对照挡拆外弹'],'O-10':['O-09','对照挡拆顺下'],
  'D-04':['D-05','对照联防补位'],'D-05':['D-04','对照夹击补位'],
};
const standard = (...keys)=>keys.map(key=>({label:sources[key][0],url:sources[key][1]}));
export const containsGameReview = plays=>Object.values(identifiers).every(id=>plays.some(play=>play.id===id));

// This counterfactual shares the Lynx diagram's exact start. Keep it out of
// the recorded game sequence and label it explicitly when shown.
function underComparison(frames) {
  const frame=structuredClone(frames[3]);
  const guard=frame.players.find(p=>p.id==='d1');
  Object.assign(guard,{x:54,y:36});
  const line=frame.actions.find(a=>a.player==='d1');
  Object.assign(line,{kind:'under',points:[[47,26],[53,28],[55,33],[54,36]]});
  return {phase:2,frame,title:'蓝 1 从靠篮侧绕后',
    test:'教学变体，原比赛采用挤过。蓝 1 从红 5 靠篮的一侧绕开。红 1 仍从外侧借过，两人的路径分在掩护两边。'};
}

function fundamentals(PL,cards){
  return [
    {...horns(PL),origin:'Horns',sources:[
      {label:'FIBA 教练手册 L3 · 2.1.5 牛角阵型',url:'https://assets.fiba.basketball/image/upload/documents-corporate-wabc-coaching-manual-level-3-eng.pdf#page=172'},
      {label:'FIBA 裁判教材 L2 · 牛角高低位选项',url:'https://nz.basketball/wp-content/uploads/2022/02/2020_FIBA_RefereeCurriculum_L2_v2-updated.pdf#page=109'}]},
    {id:'O-09',origin:'AR-01',title:'挡拆顺下 · 红 4 掩护后接球终结',
      read:'先看蓝 1 与红 4 之间的实心屏，再看红 1 借过后，红 4 何时转身向篮下跑。',
      phases:[...focused[0].phases.slice(0,3),
        phase('红 4 顺下，蓝 1 归位',3,4,'o1 o4 o5 d1 d4 d5','红 1 借过后红 4 才向禁区切。蓝 1 从侧后绕回红 1 篮侧，蓝 4 转身追红 4，蓝 5 从弱侧收缩。'),
        phase('传给顺下的红 4',4,5,'o1 o4 o5 d1 d4 d5','红 1 给到禁区的红 4，蓝 4 从侧后追防，蓝 5 补向篮下。接稳球后金环才转移。'),
        phase('红 4 近筐出手',5,6,'o4 o5 d4 d5','红 4 持球靠近篮筐后出手。蓝 4 追上来，蓝 5 留在篮前，不能两人一起绕到红 4 身后。'),
      ],play:rollForReview(PL),screens:[{start:1,end:2,pairs:[['o4','d1']]}],
      sources:standard('roll','screen')},
    {id:'O-10',origin:'CT-11',title:'挡拆外弹 · 红 2 拉到三分线外接球',
      read:'红 1 借掩护向中路运球，蓝 2 暂时保护突破。看红 2 如何利用这段空当外弹接投。',
      phases:[...focused.find(p=>p.ref==='CT-11').phases.slice(0,2),
        phase('红 1 先借过，蓝 1 再挤过',1,2,'o1 o2 d1 d2','红 1 先运过红 2 的外肩。蓝 1 受阻后再挤过，不能先向相反方向退一步。蓝 2 靠向持球人。'),
        phase('红 2 外弹，蓝 1 归位',2,3,'o1 o2 d1 d2','红 2 拉到三分线外。蓝 1 追回红 1 的篮侧，蓝 2 仍在内侧保护突破，红 2 出现接球空间。'),
        phase('红 2 接球，蓝 2 回扑',3,4,'o1 o2 d1 d2','红 1 传球离手后，蓝 2 才转向外线回扑。红 2 接球时仍与蓝 2 隔着距离。'),
        phase('迎着回扑出手',4,5,'o2 d2','蓝 2 继续缩短距离，红 2 在三分线外接稳再出手。篮球离手后持球环消失。'),
      ],play:cards.find(c=>c.id==='CT-11').play,
      screens:[{start:1,end:2,pairs:[['o2','d1']]}],sources:standard('roll','coverage')},
  ];
}

// Fractions of the incoming segment. A pass leaves at .20 in makeTimeline.
// These are individual reading cues, never a blanket lag on all defenders.
const cues = {
  'O-01':{7:{d2:.18}},
  'O-02':{3:{d1:.16},6:{d5:.26},7:{d1:.16}},
  'O-05':{2:{d2:.25},4:{d2:.13}},
  'O-08':{7:{d2:.24}},
  'O-09':{3:{d1:.12},4:{d4:.16,d5:.25}},
  'O-10':{2:{d1:.19},4:{d2:.24}},
  'D-01':{2:{d3:.24},5:{d5:.24},8:{d2:.24,d3:.24,d4:.24,d5:.24}},
  'D-02':{2:{d1:.17}},
  'D-03':{3:{d1:.14},8:{d4:.12}},
  'D-04':{4:{d4:.12},9:{d4:.24}},
  'D-05':{3:{d1:.24,d2:.24,d3:.24,d4:.24,d5:.24},7:{d1:.24,d2:.24,d3:.24,d4:.24,d5:.24}},
};

function teachingTempo(id,frames) {
  const fixed = id==='O-09' ? 2 : 0;
  const offset = fixed ? 1.55 : 0;
  const span = frames.slice(fixed+1).reduce((total,f)=>total+f.duration,0);
  let elapsed=0, previous=0;
  for(const [index,frame] of frames.entries()){
    if(cues[id]?.[index]) frame.reviewStarts=cues[id][index];
    if(index<=fixed) elapsed+=frame.duration||0;
    else elapsed+=frame.duration*(8-offset)/span;
    const milliseconds=Math.round(1000*elapsed);
    frame.duration=(milliseconds-previous)/1000;
    frame.t=milliseconds/1000;
    previous=milliseconds;
  }
}

export function gameReview({PL,cards},plays){
  const byId = new Map(plays.map(play=>[play.id,play]));
  const replacements=[nuggetsHammer(PL),guangdong(PL),gortat(PL),mystics(PL)];
  const attacks = [...offense,...replacements,...fundamentals(PL,cards)];
  const items = [...attacks.sort((a,b)=>a.id.localeCompare(b.id)),...defense];
  return items.map((entry,index)=>{
    const item=structuredClone(entry);
    const {id,caseNo,phases}=item;
    const side = id[0]==='O'?'offense':'defense';
    const original = caseNo ? byId.get(identifiers[caseNo]) : item.play;
    if (!original || (caseNo && original.side!==side)) throw new Error('Missing selected play '+id);
    const {frames,court,direction}=adjust(item.play ?? original,PL);
    teachingTempo(id,frames);
    if(phases[0].first!==0 || phases[0].last!==0 || phases.at(-1).last!==frames.length-1 ||
      phases.some((p,i)=>!p.roles.length||!p.test||i>0&&(p.first!==phases[i-1].last||p.last<=p.first))) {
      throw new Error('Missing or discontinuous phase '+id);
    }
    const play = {id,court,direction,frames,timeMode:'duration',measuredDiagram:true,
      ...(id==='O-09'?{diagramRadius:10.35}:{})};
    play.screens=reviewScreens(PL,play,item.screens);
    if(court!=='half') throw new Error('Half court required for '+id);
    const game = item.game ?? original.game;
    const references = [...(item.sources || []), ...(game?.sources || []).filter(ref=>
      !(item.sources || []).some(updated=>updated.url.split('&t=')[0]===ref.url.split('&t=')[0]))];
    if(id==='D-03') references.push(...standard('coverage'));
    return {id,caseNo,title:item.title,short:titles[index],side,read:item.read,phases,play,
      origin:item.origin||original.id,source:item.source ?? (caseNo?original.source.split(' ')[0]:'基础'),related:associations[id],
      ...(replacements.includes(entry)?{replaced:true}:{}),
      ...(id==='O-03'?{latest:true}:{}),
      ...(id==='D-03'?{comparison:underComparison(frames)}:{}),
      ...(game?{game:{date:game.date,competition:game.competition,team:game.team,opponent:game.opponent,
        locator:item.locator ?? game.locator,evidence:item.evidence ?? game.evidence,reconstruction:game.reconstruction,
        notes:item.notes ?? game.notes ?? game.designNotes}}:{}),
      audit:movementReview(id,phases),sources:references};
  });
}
