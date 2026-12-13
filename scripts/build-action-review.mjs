import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { lineup, reference, sources } from '../content/teaching/actions/catalog.mjs';
import { review } from '../content/teaching/actions/review.mjs';
import { focused, reviewScreens, rollForReview } from '../content/teaching/actions/focused-review.mjs';
import { gameReview, containsGameReview } from '../content/teaching/actions/game-review.mjs';
import { loadCompetition } from '../lib/competition.mjs';
import { browserTimelineSource } from './timeline-source.mjs';

const assets = new URL('../content/teaching/actions/', import.meta.url);
const web = new URL('../web/', import.meta.url);
const docs = new URL('../docs/', import.meta.url);
const baseline = '1c5858081adbbb36f97bd9dc7b53e160c6ea5b7f';
export const referenceFile = 'core-actions.html';
export const calibrationFile = 'action-calibration.html';

function pageRenderer(program, template, behavior) {
  const script = (program + '\n;\n' + behavior).replace(/<\/script/gi,'<\\/script');
  const hash = "'sha256-" + createHash('sha256').update(script).digest('base64') + "'";
  return (title, payload) => template.replace('__TITLE__',title).replace('__TITLE__',title)
    .replace('__HASH__',hash).replace('__DATA__',()=>JSON.stringify(payload).replace(/</g,'\\u003c'))
    .replace('__PROGRAM__',()=>script);
}

async function setup(court, player) {
  const [renderer, panel, template, timeline] = await Promise.all([
    ...['reference-render.js','panel.js','panel.html'].map(file=>readFile(new URL(file,assets),'utf8')),
    browserTimelineSource(),
  ]);
  const program = ['window.PL = {};',timeline,court,player,renderer].join('\n;\n');
  const sandbox = {window:{}};
  runInNewContext(program, sandbox, {timeout:1000});
  const PL = sandbox.window.PL;
  const cards = reference.map(record => ({
    id:record.id, category:record.category, title:record.title, focus:record.focus,
    test:record.test, source:record.source, label:'校准示意 · 教学坐标',
    play:PL.referencePlay(record, lineup),
  }));
  return {PL,cards,html:pageRenderer(program,template,panel),sandbox,program};
}

function libraryHtml({cards, html}) {
  return html('核心动作教学库',{
    baseline, sources, review:[], current:[], reference:cards,
    intro:'播放或逐帧检查站位、挡拆分支、跑位与球权。每个动作附一张关键帧图和可以照做的判定方法。',
    scope:'<p><strong>坐标基准</strong> 半场向右攻时，画面下方是进攻右侧。示意以五对五球衣、线路和球权为准。短线、距离和时间是用于人工校准的教学夹具。</p>',
  });
}

async function gameDocument(parts, plays) {
  const [template,behavior] = await Promise.all(
    ['game.html','game.js'].map(file=>readFile(new URL(file,assets),'utf8')));
  const games = gameReview(parts,plays);
  return pageRenderer(parts.program,template,behavior)('Playlines 进攻与防守战术复核',games);
}

export async function buildCoreActions(court, player, plays) {
  const parts = await setup(court, player);
  // Reduced or rollback manifests must not leak lessons outside their selection.
  if (!plays || !containsGameReview(plays)) return focusedHtml(parts);
  return gameDocument(parts,plays);
}

export async function buildActionCalibration(court, player) {
  return libraryHtml(await setup(court, player));
}

function focusedSequence({PL,cards}, includeOrigins = false) {
  return focused.map(({ref,...item})=>{
    const standard = cards.find(card=>card.id === ref);
    const play = standard?.play || rollForReview(PL);
    const planned = [];
    if (ref) {
      for (const [index,frame] of play.frames.entries()) {
        if (!frame.marks?.length || play.frames[index-1]?.marks?.length) continue;
        let end = index;
        while (play.frames[end+1]?.marks?.length) end++;
        planned.push({start:index,end,pairs:frame.marks.map(({by,against})=>[by,against])});
      }
    } else planned.push({start:1,end:2,pairs:[['o4','d1']]});
    const end = play.frames.length-1;
    if (item.phases[0].first !== 0 || item.phases.at(-1).last !== end ||
      item.phases.some((phase,index)=>phase.first>phase.last || phase.last>end ||
        (index>0 && phase.first!==item.phases[index-1].last))) {
      throw new Error('分段不连续：'+item.id);
    }
    return {...item,focus:item.focus ?? standard.focus,
      label:ref ? '专项教学示意' : '原「挡拆顺下」重拆 · 掩护修订',
      ...(includeOrigins ? {origin:{id:ref,title:standard?.title ?? play.title}} : {}),
      source:item.source ?? standard.source,
      play:{...play,id:item.id,title:item.title,screens:reviewScreens(PL,play,planned)}};
  });
}

function focusedHtml(parts) {
  const sequence = focusedSequence(parts);
  const {html} = parts;
  return html('篮球动作动画复核报告',{
    baseline,revision:'十套复核版',sources,review:sequence,current:[],reference:[],
    storageKey:'playlines-action-review-focused-10',
    intro:'复核目录共 10 套。可看完整回合，也可逐段播放。每段会突出相关球员，并给出判断标准。',
    scope:'<p><strong>本轮口径</strong> AR-01 沿用原「挡拆顺下」的主要站位和路线，重新切分掩护、顺下、接球与出手。其余九套是专项教学示意，供逐个核对动作。浅色球衣提供空间背景，红色进攻、蓝色防守，面朝篮筐判定左右。</p>',
  });
}

async function sequenceDocument(parts) {
  const [template,behavior] = await Promise.all(
    ['sequence.html','sequence.js'].map(file=>readFile(new URL(file,assets),'utf8')));
  const render = pageRenderer(parts.program,template,behavior);
  return render('Playlines 十套战术与核心动作图解',focusedSequence(parts,true));
}

async function buildReview() {
  const [court, player, match, logged] = await Promise.all([
    ...['court.js','player.js','match.js'].map(file=>readFile(new URL(file,web),'utf8')),
    readFile(new URL('current-elevator.json',assets),'utf8'),
  ]);
  const parts = await setup(court, player);
  const {PL,cards,html,sandbox} = parts;
  runInNewContext(match, sandbox, {timeout:1000});
  const competition = await loadCompetition({mode:'release'});
  const normalized = [];
  const register = (play, category, label) => {
    if (play.scenarios?.length) {
      for (const scenario of play.scenarios) register(
        {...play,id:play.id+':'+scenario.id,title:play.title+' · '+scenario.name,
          frames:scenario.frames,scenarios:undefined},
        category,label);
      return;
    }
    normalized.push({id:play.id,category,label,play,title:play.title,
      test:play.description || '逐帧检查原始线路、对位和球权时点。'});
  };
  for (const play of PL.teaching) register(play,'基础教学与自绘案例','已有页面帧');
  for (const play of PL.samples) register(play,'个人示例及动作练习','仓库预置示例');
  register(PL.actionLab,'个人示例及动作练习','仓库预置示例');
  for (const play of competition.plays) register(play,'公开实战案例',play.game.competition + ' · 公开目录帧');
  register({...JSON.parse(logged),side:'personal',description:'旧 AI 生成入口真实模型归档，构建 b496bf5cf03eddd2d4。'},
    '归档 AI 回放','真实模型归档');
  const byId = new Map(normalized.map(item=>[item.id,item]));
  const excerpts = review.map(record => {
    const actual = byId.get(record.key);
    if (!actual || record.last >= actual.play.frames.length || record.first > record.last) {
      throw new Error('片段时间范围无效 ' + record.id);
    }
    return {...actual,...record,test:record.observe,
      category:record.status==='待你复核'?'待你复核':'已提出或既有修复',
      label:record.status + ' · ' + actual.title};
  });
  const standards = new URL('figures/', assets);
  await mkdir(standards,{recursive:true});
  const generated = new URL('../test-results/action-review/generated/', import.meta.url);
  await mkdir(generated,{recursive:true});
  await Promise.all([
    writeFile(new URL('Playlines 篮球动作动画复核基线 v1.0.html',docs),html('篮球动作动画复核基线',{
      baseline, sources, current:normalized, reference:cards, review:excerpts,
      storageKey:'playlines-action-review-v1-' + baseline,
      intro:'先播放重点片段，再按动作跳到校准示意。可逐帧、用 0.1 秒步进、显示双方路线，也可留下评审结论并导出。',
      scope:'<p><strong>复核范围</strong> 基线 dev 1c58580。动画使用当前 Playlines 球场和时间线，帧来自基础教学、个人预置、动作图形练习、' + competition.counts.plays + ' 套公开实战及一条已留证的真实 AI 生成。现状片段默认以 0.5× 播放，原战术时间保持原值。已知的既往审核是工程记录，用户评审以本次明确指出的问题及所填结论为准。</p><p>双方路线开关可补显示已经写入但原单侧视角隐藏的移动线。目录不含私人浏览器存档、未公开的实战 24 和其他未留证的 AI 输出。</p>',
    })),
    writeFile(new URL('Playlines 篮球动作动画复核报告 v1.0.html',docs),focusedHtml(parts)),
    gameDocument(parts,competition.plays).then(html=>writeFile(new URL('Playlines 进攻与防守战术复核.html',generated),html)),
    sequenceDocument(parts).then(html=>writeFile(new URL('Playlines 十套战术与核心动作图解.html',docs),html)),
    writeFile(new URL('Playlines 核心动作教学库 v1.0.html',docs),libraryHtml(parts)),
    ...cards.map(item=>writeFile(new URL(item.id+'.svg',standards),PL.referenceCourt(item.play.frames[item.focus],item.play))),
  ]);
  const games = gameReview(parts,competition.plays);
  console.log(games.length+' 套攻防战术，'+games.flatMap(item=>item.phases).length+' 个复核点。原十套图解、基线和 '+cards.length+' 条校准素材另存。');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await buildReview();
