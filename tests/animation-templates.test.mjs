import assert from 'node:assert/strict';
import test from 'node:test';
import { buildActionTemplates, browserActionTemplateSource } from '../lib/animation-templates.mjs';
import { compileActionTemplate } from '../lib/animation-template-compiler.mjs';
import { checkTactic } from '../lib/tactic-agent-rules.mjs';
import { validateAnimation } from '../lib/animation-rules.mjs';
import { animationVersion, projectCourtPoint, unprojectCourtPoint } from '../lib/timeline-core.mjs';
import { runInNewContext } from 'node:vm';

const templates=buildActionTemplates();
const find=id=>templates.find(item=>item.id===id);
const defaultOptions={court:'half',direction:'right'};

test('exposes all calibration actions and the six distinct pick-and-roll defensive routes',()=>{
  assert.equal(templates.length,21);
  assert.equal(new Set(templates.map(({id})=>id)).size,21);
  for (const item of templates) {
    assert.ok(item.source.length);
    assert.ok(item.play.frames.every(frame=>frame.players.length===10));
    assert.equal(item.play.animationVersion,animationVersion);
    assert.equal(item.play.frames[0].actions.length,0);
    const validation=validateAnimation(item.play);
    assert.ok(validation.passed,JSON.stringify([item.id,validation.issues]));
  }
  const coverage=['CT-05','CT-06','CT-07','CT-08','CT-20','CT-21'].map(find);
  assert.equal(new Set(coverage.map(({option})=>option)).size,6);
  const first=coverage[0].play.frames[0].players;
  const signatures=coverage.map(template=>template.play.frames.slice(2).map(frame=>frame.players
    .filter(({id})=>['d1','d2'].includes(id)).map(({id,x,y})=>[id,x,y])));
  assert.ok(coverage.every(template=>JSON.stringify(template.play.frames[0].players)===JSON.stringify(first)));
  assert.equal(new Set(signatures.map(signature=>JSON.stringify(signature))).size,6);
});

test('the same compiler maps roles and rotates all of the actual paths and screen geometry',async()=>{
  const template=find('CT-09');
  const options={court:'half',direction:'left',roles:{o1:'o4',o2:'o5',d1:'d4',d2:'d5'}};
  const results=compileActionTemplate(template,options);
  assert.equal(results.ok,true);
  assert.equal(results.play.frames[0].ball,'o4');
  assert.equal(results.play.frames.at(-1).ball,'o5');
  const pass=results.play.frames.at(-1).ballEvent;
  assert.deepEqual([pass.from,pass.target],['o4','o5']);
  const old=template.play.screens[0];
  const rotated=results.play.screens[0];
  assert.deepEqual([rotated.by,rotated.against,rotated.beneficiary],['o5','d4','o4']);
  assert.deepEqual(rotated.center,[14-old.center[0],15-old.center[1]]);
  const vm={window:{PlaylinesTimeline:{animationVersion,projectCourtPoint,unprojectCourtPoint},PL:{}}};
  runInNewContext(await browserActionTemplateSource(),vm);
  const browser=vm.window.PL.compileActionTemplate(template,options);
  assert.equal(JSON.stringify(browser),JSON.stringify(results));
});

test('rejects same-role duplicates, wrong possession and disconnected geometry without mutating source',()=>{
  const template=find('CT-04');
  const first=structuredClone(template.play.frames[0]);
  const serialized=JSON.stringify(template);
  assert.equal(compileActionTemplate(template,{...defaultOptions,roles:{o1:'o4',o2:'o4'}}).issues[0].code,'template.roles');
  assert.equal(compileActionTemplate(template,{...defaultOptions,startFrame:{...first,ball:'o2'}}).issues[0].code,'template.possession');
  first.players.find(({id})=>id==='o1').x+=1;
  assert.equal(compileActionTemplate(template,{...defaultOptions,startFrame:first}).issues[0].code,'template.disconnected');
  assert.equal(compileActionTemplate(template,{...defaultOptions,startFrame:template.play.frames[0]}).ok,true);
  assert.equal(JSON.stringify(template),serialized);
});

test('checks possession after expanding a template and carries its stages into a locked Agent prefix',()=>{
  const template=find('CT-09');
  const frame=(index,id,t)=>{
    const { title,note,ball,players }=template.play.frames.at(index);
    return {id,t,title,note,ball,positions:Object.fromEntries(players.map(({id,x,y})=>[id,{x,y}])),actions:[]};
  };
  const shot={...frame(-1,'shot',3),title:'接稳后出手',ball:null,
    actions:[{kind:'shot',player:'o2',label:'进攻 2 号出手'}]};
  const decision=[frame(0,'open',0),frame(1,'set',1),frame(-1,'catch',2),shot];
  const draft={mode:'create',title:'挡拆顺下',description:'接球后出手。',category:'半场进攻',tags:['顺下'],
    ...defaultOptions,frames:decision,subactions:[{templateId:template.id,templateVersion:template.templateVersion,
      from:1,to:template.play.frames.length-1,after:1,roles:[]}]};
  const options={animation:true,templates,requirements:{requiredActions:[{kind:'pass',player:'o1',target:'o2'}]}};
  const original=checkTactic(draft,options);
  assert.ok(original.passed,JSON.stringify(original.issues));
  const source=original.play;
  const anchor=source.frames.find(item=>item.id==='catch');
  assert.deepEqual(source.decisionFrameIds,['open','set','catch','shot']);
  assert.ok(source.frames.some(item=>item.parentFrameId===anchor.id&&item.decision===false));
  assert.equal(anchor.ballEvent.target,'o2');
  const missingEvent=checkTactic({...draft,subactions:[]},options).issues[0];
  assert.deepEqual([missingEvent.rule,missingEvent.code,missingEvent.frameId,missingEvent.actors],
    ['R08','ball.unexplained_transfer','catch',['o1','o2']]);
  const broken=structuredClone(draft);
  broken.frames[2].positions.o3.x+=1;
  assert.equal(checkTactic(broken,options).issues[0].code,'template.boundary');
  const continuation={...frame(-1,'dribble',3),title:'接球后运球',
    actions:[{kind:'dribble',player:'o2',label:'进攻 2 号向侧翼运球'}]};
  continuation.positions.o2.y+=2.6;
  const revised=checkTactic({mode:'replace_suffix',frames:[continuation]},{animation:true,templates,source,anchor});
  assert.ok(revised.passed,JSON.stringify(revised.issues));
  assert.deepEqual(revised.play.frames.slice(0,-1),source.frames.slice(0,-1));
  assert.deepEqual(revised.play.templateRefs,source.templateRefs);
  assert.deepEqual(revised.play.decisionFrameIds,['open','set','catch','dribble']);
  assert.equal(revised.play.frames.at(-1).ball,'o2');
});
