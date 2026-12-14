const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const close=(a,b,epsilon=.002)=>Number.isFinite(a)&&Math.abs(a-b)<=epsilon;
const xy=(p)=>Array.isArray(p)?p:p?.split(',').map(Number);
const pair=(a,b,epsilon=.3)=>xy(a)?.length===2&&xy(a).every((v,i)=>close(v,b[i],epsilon));
const findAction=(fr,kind)=>fr?.f.actions.find(a=>a.kind===kind);
const actions=(state)=>state?.svg.actions.map(x=>x.kind);
const frameActions=(fr)=>fr?.f.actions.map(a=>a.kind);
const person=(fr,id)=>fr?.f.players.find(p=>p.id===id);
const pos=(person)=>person&&[person.x,person.y];
const allPlayers=(snap,opening)=>Object.entries(opening).every(([id,target])=>pair(pos(person(snap,id)),target));
const samplesOf=(r)=>r.preview?.ui.map(x=>({t:x.t,holder:x.svg.holder,flying:x.svg.flying,clock:x.clock,
  event:x.svg.phase,ballText:x.ballText}));
const windowState=(svg)=>svg?.players.map(({id,anchor})=>({id,anchor}));
const texts=(frame)=>frame?.text?.replace(/\s+/g,'')||'';
const keys=/[od][1-5]/;
const sameSteps=(r,a,b)=>r?.length===3&&close(r[0].t,a)&&close(r[1].t,b)&&close(r[2].t,a)&&same(r[0],r[2]);
const route=(snap,kind)=>snap?.svg.actions.find(x=>x.kind===kind);
const ball=(snap)=>snap?.f.ball;
const rendersBall=(s,id)=>s?.svg.holder===id;
const endpoint=(r,metric)=>pair(r?.end,metric,.05);

function byVersion(record, types, expectations) {
  if(!record) return false;
  return types.every(type=>{
    const frames=record[type]?.frames;
    if(frames?.length!==expectations.length) return false;
    return expectations.every((expected,i)=>{
      const f=frames[i];
      return texts(f).includes(expected.title.replace(/\s+/g,''))&&
        (type==='text'||same(f.svg.actions.map(a=>a.kind),expected.kinds))&&
        (type==='images'||expected.words.every(word=>texts(f).includes(word)));
    });
  });
}

export function checksFor(test,fixture,r,formal,{VERSION,rel,meters}){
  const d=test.testData;
  const variants={N01:'半场右攻／双分支',N02:'半场右攻／触控',N03:'全场左攻／过渡用时',
    N04:'半场右攻／进攻钟',N05:'全场右攻／抢断',N06:'半场右攻／封盖'};
  const f1=r.F01, f2=r.F02, f3=r.F03, f4=r.F04, f5=r.F05;
  const by={};
  const add=(id,asserted,actual,evidence)=>{by[id]={asserted,actual,evidence};};
  const ten=(snapshot)=>snapshot?.svg.players.length===10&&snapshot.svg.players.every(p=>keys.test(p.id)&&p.num===p.id.slice(1));
  const frameMask=(frames)=>frames?.map(x=>({id:x.id,t:x.t,holder:x.ball, actions:x.actions?.map(a=>a.kind),event:x.ballEvent?.kind}));
  const validSamples=(data,actual)=>data.every(x=>{
    const got=actual?.find(y=>close(y.t,x.t,.00049));
    return got&&got.holder===x.holder&&got.flying===x.flying&&(!x.ballPoint||pair(got.ballPoint,x.ballPoint,.002));
  });
  const evMatches=(actual,expected)=>actual?.kind===expected.kind&&actual.from===expected.from&&actual.target===expected.target&&
    (expected.intendedTarget===undefined||actual.intendedTarget===expected.intendedTarget)&&
    pair(actual.points?.[0],expected.origin,.002)&&pair(actual.points?.at(-1),expected.impact,.002)&&
    (!expected.control||pair(actual.control,expected.control,.002))&&
    close(actual.release,expected.releasePercent/100)&&close(actual.contact,expected.contactPercent/100)&&actual.result===expected.result;
  const matchFormal=(data,act)=>{
    const expected=data.find(x=>x.title===act.title);
    return expected&&act.ball===expected.holder&&close(act.t,expected.t);
  };
  if(fixture==='N01'){
    const inherited=r['F02-inherited'];
    const s=findAction(f2,'screen'), over=findAction(r.F03A,'over'),roll=findAction(r.F04A,'roll'),pass=findAction(r.F04A,'pass');
    const under=findAction(r.F03B,'under'),pullup=route(r.F04B,'pullup');
    const [a,b]=r.branchCreated??[];
    const branchFrames=r.branchReplay??{};
    const names=d.branches.map(x=>x.name);
    const wall=branchFrames[names[0]]?.steps[1].svg.walls??[];
    add('V01',ten(f1)&&allPlayers(f1,d.openingPositions)&&ball(f1)==='o1'&&rendersBall(f1,'o1')&&same(frameActions(f1),[]),
      {positions:Object.fromEntries(f1.f.players.map(x=>[x.id,pos(x)])),numbered:f1.svg.players.map(x=>x.num),holder:f1.svg.holder,actions:f1.f.actions},['F01']);
    add('V02',same(f1?.f.players,inherited?.f.players)&&ball(inherited)==='o1'&&ball(f2)==='o1'&&
      same(frameActions(f2),['screen'])&&s?.player==='o4'&&s.target==='o1'&&s.defender==='d1'&&
      pair(pos(person(f2,'o4')),[36,50])&&wall.length===1&&r.screenRecognition?.candidatePanel===0,
    {inheritedPositionsSame:same(f1?.f.players,inherited?.f.players),inheritedHolder:ball(inherited),holder:ball(f2),o4:pos(person(f2,'o4')),recognition:r.screenRecognition,
      screen:s,visibleWallsAtFormalF02:wall,visual:'截图显示一块短墙，可区分球衣。'},['F02-inherited','F02','step-at-0.9-true']);
    add('V03',same(frameActions(r.F03A),['over'])&&over?.player==='d1'&&pair(over.points[1],[29,57])&&pair(over.points.at(-1),[34,70])
      &&roll?.player==='o4'&&roll.landing==='禁区'&&pair(roll.points.at(-1),[69,47])&&pass?.player==='o1'&&pass.target==='o4'&&rendersBall(r.F04A,'o4'),
    {over,roll,pass,holder:r.F04A?.svg.holder},['F03A','F04A']);
    add('V04',a?.frames.length===4&&b?.frames.length===2&&same(a?.frames.slice(0,2),b?.frames)&&
      a.frames[2].id===r.F03A?.f.id&&a.frames[3].id===r.F04A?.f.id&&r.branchBack?.selected==='main',
    {branches:r.branchCreated?.map(x=>({name:x.name,frames:frameMask(x.frames)})),prefixUnchanged:same(a?.frames.slice(0,2),b?.frames),afterSwitch:r.branchBack},['F02-branch-copy','main-after-branch-copy']);
    add('V05',under?.player==='d1'&&pair(under.points[1],[44,54])&&pair(under.points.at(-1),[46,62])&&
      pullup?.player==='o1'&&endpoint(pullup,[12.425,7.5])&&rendersBall(r.F04B,null)&&rendersBall(r.F04A,'o4'),
    {under,pullupMeters:pullup,alternateHolder:r.F04B?.svg.holder,mainHolder:r.F04A?.svg.holder},['F03B','F04B','F04A']);
    add('V06',names.every(name=>{
      const branch=branchFrames[name];
      const orig=formal?.scenarios.find(s=>s.name===name);
      return orig?.frames.every(f=>matchFormal(d.frames,f))&&same(branch?.nodes,[0,1,2,3])&&sameSteps(branch.steps,.9,1)&&
        same(actions(branch.steps[1]),['screen'])&&branch.steps[1]?.svg.holder==='o1'&&branch.steps[1]?.svg.players.length===10;
    }),{branches:names.map(name=>({name,id:branchFrames[name]?.id,nodes:branchFrames[name]?.nodes,
      steps:branchFrames[name]?.steps.map(x=>({t:x.t,title:x.title,holder:x.svg.holder,actions:actions(x)})),
      sameStateOnReturn:same(branchFrames[name]?.steps[0],branchFrames[name]?.steps[2])}))},
    ['step-at-0.9-true','step-at-0.9-false','branch-replay-main','branch-replay-alternate','formal']);
    const expectedBranches=[
      [['F01',[],['进攻1号持球']],['F02',['screen'],['设掩护']],['F03A',['over'],['挤过']],['F04A',['roll','pass'],['顺下','进攻4号接球']]],
      [['F01',[],['进攻1号持球']],['F02',['screen'],['设掩护']],['F03B',['under'],['绕过']],['F04B',['pullup'],['进攻1号干拔','无持球']]],
    ].map(arr=>arr.map(([id,kinds,words])=>({title:d.frames.find(f=>f.id===id).title,kinds,words})));
    add('V07',r.reopened?.equal&&names.every((name,i)=>r.reloadBranches?.includes(name)&&r.reloadBranchesEditor?.includes(name)&&
      byVersion(branchFrames[name]?.versions,['images','steps','text'],expectedBranches[i])),
    {persisted:r.reopened,playerBranches:r.reloadBranches,editorBranches:r.reloadBranchesEditor,versions:names.map(name=>{
      const detail=branchFrames[name]?.versions;
      return {name,variants:Object.fromEntries(Object.entries(detail??{}).map(([v,x])=>[v,x.frames.map(f=>({text:f.text,actions:f.svg?.actions.map(a=>a.kind)}))]))};
    })},['branch-main-images','branch-main-steps','branch-main-text','branch-alternate-images','branch-alternate-steps','branch-alternate-text','restored-editor','formal']);
  }
  if(fixture==='N02'){
    const s=findAction(f2,'screen'), run=findAction(f2,'run'), inbound=findAction(f3,'pass'),entry=findAction(f4,'run');
    const edge=f1?.svg.players.find(p=>p.id==='o3');
    const visible=(v)=>v&&v.visibility==='visible'&&v.bbox[2]>0&&v.bbox[3]>0;
    const files=r.files??[];
    const dragged=r.operation.find(x=>x.type==='CDP touch drag'&&x.player==='o3'&&same(x.dest,[58,18]));
    add('V01',r.environment?.viewport[0]===390&&r.environment?.viewport[1]===844&&r.operation.filter(x=>x.type==='Chromium touchscreen tap').length===10&&
      ten(f1)&&allPlayers(f1,d.openingPositions)&&xy(edge?.anchor)?.[1]<0&&f1.svg.players.filter(x=>xy(x.anchor)[1]>=0).length===9&&rendersBall(f1,'o3'),
    {environment:r.environment,positions:Object.fromEntries(f1.f.players.map(x=>[x.id,pos(x)])),edgeAnchorMeters:edge?.anchor,holder:f1.svg.holder,
      touchPlacements:r.operation.filter(x=>x.type==='Chromium touchscreen tap')},['F01']);
    const wall=files[0]?.image.walls??[];
    add('V02',same(frameActions(f2),['screen','run'])&&s?.player==='o4'&&s.target==='o2'&&s.defender==='d2'&&run?.player==='o2'&&
      pair(run.points[1],[80,21])&&pair(run.points.at(-1),[86,9])&&rendersBall(f2,'o3')&&wall.length===1&&visible(wall[0]),
    {screen:s,run,shownHolder:f2?.svg.holder,wall,visual:'手机及 PNG 中可分辨短墙、4 号、2 号及防守 2 号。'},['F02','download-1']);
    add('V03',inbound?.player==='o3'&&inbound.target==='o2'&&pair(inbound.points[0],[63,2])&&pair(inbound.points.at(-1),[86,9])&&
      pair(route(f3,'pass')?.start,meters([63,2],'half'),.05)&&endpoint(route(f3,'pass'),meters([86,9],'half'))&&ten(f3),
    {pass:inbound,inspector:r.passInputs,svgMeters:route(f3,'pass'),numbers:f3?.svg.players.filter(p=>['o2','o3'].includes(p.id)),visual:'场线上方 3 号虚线指向右上场内 2 号。'},['F03','download-2']);
    add('V04',dragged&&pair(dragged.stored,[63,2])&&entry?.player==='o3'&&pair(entry.points[1],[60,10])&&pair(entry.points.at(-1),[58,18])
      &&same(frameActions(f4),['run'])&&rendersBall(f4,'o2'),
    {dragged,path:entry,actualPosition:pos(person(f4,'o3')),holder:f4?.svg.holder,actions:frameActions(f4)},['F03','F04']);
    add('V05',validSamples([{t:1.1,holder:'o3',flying:false},{t:1.5,holder:null,flying:true},{t:2,holder:'o2',flying:false},{t:4,holder:null,flying:false}],samplesOf(r))&&
      endpoint(route(f5,'shot'),[12.425,7.5]),{samples:samplesOf(r),shotMeters:route(f5,'shot')},['sample-1.5','sample-2','F05']);
    add('V06',r.reopened?.equal&&formal?.frames.length===5&&formal.frames.every(x=>matchFormal(d.frames,x))&&files.length===2&&
      files[0]?.image.walls.length===1&&files[1]?.image.actions.length===1&&files[1].image.actions[0].kind==='pass'&&
      endpoint(files[1].image.actions[0],meters([86,9],'half'))&&
      pair(files[1].image.actions[0].start,meters([63,2],'half'),.05)&&
      files.every(x=>x.court.canvas[0]>0&&x.court.canvas[1]>0),
    {reopened:r.reopened,formalFrames:frameMask(formal?.frames),files,visual:'两张实下载 PNG 均只有球场、号码和战术路径。F02 有掩护墙，F03 有界外传球虚线。'},['reopened','download-1','download-2','formal']);
  }
  if(fixture==='N03'){
    const rebound=findAction(f2,'rebound'), push=findAction(f3,'run'),pass=findAction(f3,'pass'),shot=findAction(f4,'shot');
    const entry=r.initial;
    const ratio=entry?.measure.screen[0]/entry?.measure.screen[1];
    add('V01',entry?.court==='full'&&entry.direction==='left'&&close(ratio/(28/15),1,.01)&&
      f1?.svg.rims===2&&ten(f1)&&allPlayers(f1,d.openingPositions)&&rendersBall(f1,null)&&formal?.direction==='left',
    {field:entry?.measure?.field,drawnRatio:ratio,court:entry?.court,direction:entry?.direction,rims:f1?.svg.rims,players:f1?.svg.players,holder:f1?.svg.holder},['F01','formal']);
    add('V02',rebound?.player==='d5'&&rebound.goal==='right'&&pair(route(f2,'rebound')?.start,[26.425,7.5],.05)&&
      pair(rebound.points.at(-1),pos(person(f2,'d5')))&&rendersBall(f2,'d5'),
    {rebound,drawn:route(f2,'rebound'),d5:pos(person(f2,'d5')),holder:f2?.svg.holder},['F02','sample-1.5']);
    add('V03',push?.player==='d2'&&pair(push.points[1],[46,22])&&pair(push.points.at(-1),[34,26])&&pass?.player==='d5'&&pass.target==='d2'&&
      validSamples([{t:1.6,holder:'d5',flying:false},{t:2,holder:null,flying:true},{t:2.5,holder:'d2',flying:false}],samplesOf(r)),
    {push,pass,samples:samplesOf(r)?.filter(x=>x.t>=1.6&&x.t<=2.5)},['F03','sample-2']);
    add('V04',shot?.player==='d2'&&shot.goal==='default'&&pair(shot.points[0],[17,49])&&endpoint(route(f4,'shot'),[1.575,7.5])&&
      pair(route(f2,'rebound')?.start,[26.425,7.5],.05)&&rendersBall(f4,null),
    {rightReboundMeters:route(f2,'rebound')?.start,shotLegacy:shot,shotMeters:route(f4,'shot'),holder:f4?.svg.holder},['F02','F04']);
    const nodes=r.preview?.timeline.nodes;
    add('V05',same(nodes,[0,1.5,2.5,3.2])&&nodes[2]-nodes[1]===1&&same(r.restoredDuration,[null,'1.5','','0.7'])&&
      same(samplesOf(r)?.filter(x=>nodes.includes(x.t)).map(x=>x.holder),[null,'d5','d2',null]),
    {durationInputs:r.restoredDuration,nodes,flatTime:nodes?.[2]-nodes?.[1],matches:samplesOf(r)},['sample-1.5','sample-2','restoredDuration','formal']);
    const expected=d.frames.map((f,i)=>({title:f.title,kinds:f.actions.map(a=>a.kind),
      words:[['无持球'],['防守5号抢下篮板'],['防守5号传球','防守2号接球'],['防守2号出手投篮']][i]}));
    add('V06',r.blankName?.error==='true'&&r.blankName.message.includes('请输入战术名称')&&r.blankName.formalCount===0&&
      r.formal?.count===1&&r.searchTitle?.includes(d.archive.name)&&r.searchTag?.includes(d.archive.tags.at(-1))&&
      r.reopened?.equal&&byVersion(r.versions,['images','steps','text'],expected),
    {blankName:r.blankName,formalCount:r.formal?.count,matchedTitle:r.searchTitle,matchedTag:r.searchTag,reopened:r.reopened,
      versions:Object.fromEntries(Object.entries(r.versions??{}).map(([v,x])=>[v,x.frames.map(f=>({text:f.text,actions:f.svg?.actions.map(a=>a.kind)}))]))},
    ['blankName','personal-search','reopened','full-left-images','full-left-steps','full-left-text','formal']);
  }
  if(fixture==='N04'){
    const pass=findAction(f2,'pass'), p3=f3?.f.actions,p4=f4?.f.actions, filter=r.filtered??[], before=r.beforeFilter??[];
    const specs=[['d1',[58,39],[61,30],[64,23]],['d4',[77,50],[74,44],[69,40]],['d5',[75,74],[77,70],[79,65]]];
    add('V01',ten(f1)&&allPlayers(f1,d.openingPositions)&&rendersBall(f1,'o1')&&same(frameActions(f2),['pass'])&&pass?.player==='o1'&&pass.target==='o2'&&rendersBall(f2,'o2'),
      {defensePositions:f1?.f.players.filter(p=>p.id[0]==='d'),openingHolder:f1?.svg.holder,pass,endHolder:f2?.svg.holder},['F01','F02']);
    add('V02',same(frameActions(f3),['defend','defend'])&&same(frameActions(f4),['defend'])&&
      [p3?.[0],p3?.[1],p4?.[0]].every((p,i)=>p?.player===specs[i][0]&&p.points.every((v,j)=>pair(v,specs[i][j+1])))&&
      rendersBall(f3,'o2')&&rendersBall(f4,'o2'),
    {f03:p3,f04:p4,holders:[f3?.svg.holder,f4?.svg.holder]},['F03','F04']);
    add('V03',same(r.invalidClock?.values,['24','24','','19'])&&r.invalidClock?.route.includes('#editor')&&r.invalidClock?.error==='true'&&
      r.invalidClock.messages.some(x=>x.includes('需小于上一次进攻钟读数'))&&r.correctedClock?.error==='false'&&
      same(r.correctedClock.values,['24','23','','19'])&&r.preview?.ui.length>=4&&r.formal?.count===1,
    {invalid:r.invalidClock,corrected:r.correctedClock,previewNodes:r.preview?.timeline.nodes,formalCount:r.formal?.count},['invalidClock','correctedClock','step-preview','formal']);
    const steps=r.preview?.steps;
    add('V04',same(r.preview?.timeline.nodes,[0,1,3,5])&&sameSteps(steps,3,3.1)&&steps[0].clock==='进攻钟 21.0 秒'&&steps[1].clock==='进攻钟 20.9 秒',
    {nodes:r.preview?.timeline.nodes,samples:samplesOf(r),step:steps?.map(x=>({t:x.t,clock:x.clock}))},['step-preview','correctedClock','formal']);
    add('V05',same(before.map(actions),[['pass'],['defend','defend'],['defend']])&&same(filter.map(actions),[[],['defend','defend'],['defend']])&&
      same(filter.map(v=>v.svg.actions.map(a=>a.player)),[[],['d1','d4'],['d5']])&&filter.every((x,i)=>x.svg.players.length===10&&x.svg.holder==='o2'&&
      same(windowState(x.svg),windowState(before[i]?.svg))&&x.t===before[i]?.t)&&r.afterFilter?.t===3,
    {before:before.map(x=>({t:x.t,ball:x.svg.holder,players:x.svg.players.length,actions:x.svg.actions})),
      filtered:filter.map(x=>({t:x.t,ball:x.svg.holder,players:x.svg.players.length,actions:x.svg.actions})),switchT:r.afterFilter?.t},['defenseFilter','F02','F03','F04']);
    const note=d.frames[2].note;
    const expectedTimes=[0,1,3,5];
    const inputs=['24','23','','19'];
    const clockLabels=['24.0','23.0','21.0','19.0'].map(value=>`进攻钟 ${value} 秒`);
    const rawSnapshots=[r.rawClock?.saved,r.rawClock?.replayRefresh,r.rawClock?.openEditor,r.rawClock?.editorRefresh];
    const copiedClockLabels=r.clockClipboard?.split('\n').map(line=>line.trim()).filter(line=>line.startsWith('进攻钟 '));
    const exactF03=snapshot=>snapshot?.t===3&&snapshot.title===d.frames[2].title&&snapshot.clock==='进攻钟 21.0 秒'&&
      snapshot.note===note&&snapshot.svg.holder==='o2'&&same(snapshot.svg.actions.map(action=>action.player),['d1','d4']);
    const correctText=r.clockTextRows?.length===4&&r.clockTextRows.every((entry,i)=>
      entry.title===`第 ${i+1} 帧 · ${expectedTimes[i].toFixed(1)} 秒 · ${d.frames[i].title}`&&same(entry.clockLabels,[clockLabels[i]]));
    add('V06',r.reopened?.equal&&same(r.restoredClock,inputs)&&same(r.refreshedEditorClock,inputs)&&
      same(formal?.frames.map(frame=>frame.clock),[24,23,null,19])&&
      rawSnapshots.every(snapshot=>snapshot?.timeMode==='clock'&&same(snapshot.frames,rawSnapshots[0]?.frames))&&
      same(rawSnapshots[0]?.frames.map(({t})=>t),expectedTimes)&&
      [r.stepJump,r.clockReplayAfterRefresh,r.clockReplayAfterText].every(exactF03)&&
      correctText&&r.stepText?.includes(note)&&r.clockTextRows[2].content.includes(note)&&same(copiedClockLabels,clockLabels),
    {editorInputs:r.restoredClock,editorInputsAfterRefresh:r.refreshedEditorClock,rawClock:r.rawClock,
      step:{t:r.stepJump?.t,clock:r.stepJump?.clock,note:r.stepJump?.note,actions:r.stepJump?.svg.actions},
      replayAfterRefresh:r.clockReplayAfterRefresh&&{t:r.clockReplayAfterRefresh.t,clock:r.clockReplayAfterRefresh.clock},
      afterText:r.clockReplayAfterText&&{t:r.clockReplayAfterText.t,clock:r.clockReplayAfterText.clock},
      stepText:r.stepText,textRows:r.clockTextRows,copiedClockLabels},
    ['stepJump','clockText','restoredClock','refreshedEditorClock','formal']);
  }
  if(fixture==='N05'||fixture==='N06'){
    const isSteal=fixture==='N05';
    const ev=d.frames[1].ballEvent, expectedImpact=meters(ev.impact,d.court);
    const f3Inherited=r['F03-inherited'];
    const beforeEvent=r['F02-inherited'];
    const timing=r.preview?.timeline.samples;
    const shown=samplesOf(r);
    const exact=d.eventSamples.every(x=>{
      const ui=shown?.find(y=>close(y.t,x.t,.00049));return ui&&ui.holder===x.holder&&ui.flying===x.flying;
    })&&validSamples(d.eventSamples,timing);
    const frames=frameMask(formal?.frames), svgPreview=r.eventPreview;
    const eventRecord=f2?.f.ballEvent;
    const contactSvg=r.preview?.ui.find(x=>close(x.t,ev.contactPercent/100,.00049))?.svg;
    if(isSteal){
      add('V01',ball(beforeEvent)==='o1'&&same(r.receiverOptions,['o2','o3','o4','o5']),
        {inherited:ball(beforeEvent),receiverOptions:r.receiverOptions},['F02-inherited','normal-pass-options']);
      add('V02',evMatches(eventRecord,ev)&&same(frameActions(f2),[])&&rendersBall(f2,'d5')&&
        same(Object.values(svgPreview??{}).map(x=>[x.phase,x.holder,x.flying]),[['before','o1',false],['flight',null,true],['contact','d5',false],['settled','d5',false]]),
      {event:eventRecord,holder:f2?.svg.holder,ordinaryActions:frameActions(f2),stages:Object.entries(svgPreview??{}).map(([key,x])=>({key,phase:x.phase,holder:x.holder,flying:x.flying}))},
      ['F02','event-release','event-flight','event-contact','event-end']);
      const dribble=findAction(f3,'dribble'),pass=findAction(f4,'pass'),shot=findAction(f5,'shot');
      add('V03',dribble?.player==='d5'&&pair(dribble.points[1],[61,61])&&pair(dribble.points.at(-1),[69,56])&&
        r.dribbleReplay?.t===1.5&&r.dribbleReplay?.svg.holder==='d5'&&r.dribbleReplay?.svg.actions.some(x=>x.kind==='dribble'&&x.player==='d5')&&
        pass?.player==='d5'&&pass.target==='d2'&&rendersBall(f4,'d2')&&shot?.goal==='right'&&shot.player==='d2'&&rendersBall(f5,null)&&
        [f3,f4,f5].every(f=>f.f.ballEvent?.kind!=='interception'&&!f.svg.actions.some(x=>x.kind==='interception')),
      {dribble,at1_5:{holder:r.dribbleReplay?.svg.holder,actions:r.dribbleReplay?.svg.actions},pass,shot,holders:[f3?.svg.holder,f4?.svg.holder,f5?.svg.holder],frames},
      ['F03','dribble-transition','F04','F05']);
      add('V04',exact&&sameSteps(r.preview?.steps,.6,.7)&&same(r.preview?.steps[1],r.preview?.direct)&&
        contactSvg?.contacts.some(x=>x.kind==='interception'&&pair(x.point,expectedImpact,.05)),
      {timeline:timing,screenSamples:shown,steps:r.preview?.steps.map(x=>({t:x.t,holder:x.svg.holder,flying:x.svg.flying})),
        directMatch:same(r.preview?.steps[1],r.preview?.direct),contactMeters:contactSvg?.contacts},['sample-0.699','sample-0.7','step-preview']);
      const file=r.files?.[0];
      add('V05',r.reopened?.equal&&formal?.frames.length===5&&evMatches(formal.frames[1].ballEvent,ev)&&file?.court.canvas.length===2&&
        same(file.image.actions.map(a=>a.kind),['interception'])&&file.image.contacts.length===1&&
        pair(file.image.contacts[0].point,expectedImpact,.05)&&r.eventStep?.includes('防守 5 号接管'),
      {reopened:r.reopened,formalEvent:formal?.frames[1].ballEvent,file,step:r.eventStep,
        visual:'PNG 只见一条抢断线及接触标记，看不到独立普通传球线。'},['reopened','download-1','interception-step','formal']);
      add('V06',shot?.goal==='right'&&r.ending?.t===4&&endpoint(route(r.ending,'shot'),[26.425,7.5])&&
        r.ending?.svg.holder===null&&r.ending?.svg.rims===2&&r.searchTitle?.includes(d.archive.name),
      {savedShot:shot,actualT:r.ending?.t,shotMeters:route(r.ending,'shot'),hoops:r.ending?.svg.rims,holder:r.ending?.svg.holder,searchTitle:r.searchTitle},
      ['personal-search','right-hoop','formal']);
    } else {
      const moved=r['F02-moved'];
      const bad=r.invalidEvent;
      add('V01',rendersBall(f1,'o2')&&ball(beforeEvent)==='o2'&&rendersBall(moved,'o2')&&pair(pos(person(moved,'d3')),[74,51])&&
        same(frameActions(moved),[])&&moved?.f.ballEvent===undefined,
      {initialHolder:f1?.svg.holder,inherited:ball(beforeEvent),d3:pos(person(moved,'d3')),movedHolder:moved?.svg.holder,actions:frameActions(moved),event:moved?.f.ballEvent??null},
      ['F01','F02-inherited','F02-moved']);
      add('V02',bad?.release==='80'&&bad.contact==='60'&&bad.message.includes('放球和接触时点')&&bad.disabled&&bad.previews.every(Boolean)&&
        bad.before.ballEvent===undefined&&bad.before.ball==='o2',
      {release:bad?.release,contact:bad?.contact,message:bad?.message,previewDisabled:bad?.previews,confirmDisabled:bad?.disabled,
        event:bad?.before.ballEvent??null,holder:bad?.before.ball},['invalidEvent']);
      add('V03',evMatches(eventRecord,ev)&&same(frameActions(f2),[])&&rendersBall(f2,null)&&rendersBall(f3Inherited,null)&&
        same(Object.values(svgPreview??{}).map(x=>[x.phase,x.holder,x.flying]),[['before','o2',false],['flight',null,true],['contact',null,false],['settled',null,false]]),
      {event:eventRecord,holder:f2?.svg.holder,nextFrameInherited:f3Inherited?.svg.holder,
        stages:Object.entries(svgPreview??{}).map(([key,x])=>({key,phase:x.phase,holder:x.holder,flying:x.flying}))},
      ['F02','F03-inherited','event-release','event-flight','event-contact','event-end']);
      const nearImpact=timing?.find(x=>x.t===.799)?.ballPoint;
      add('V04',exact&&pair(nearImpact,ev.impact,.06)&&sameSteps(r.preview?.steps,.7,.8)&&same(r.preview?.steps[1],r.preview?.direct)&&r.preview?.steps[1].svg.holder===null,
      {timeline:timing,screenSamples:shown,nearImpact,steps:r.preview?.steps.map(x=>({t:x.t,holder:x.svg.holder,flying:x.svg.flying})),
        directMatch:same(r.preview?.steps[1],r.preview?.direct)},['sample-0.799','sample-0.8','step-preview']);
      add('V05',[contactSvg,r.eventStepSvg,r.eventImage].every(svg=>same(svg?.actions.map(a=>a.kind),['block'])&&
        endpoint(svg.actions[0],expectedImpact)&&svg.contacts.length===1&&pair(svg.contacts[0].point,expectedImpact,.05))&&
        r.eventStep?.includes('防守 3 号封盖进攻 2 号')&&r.eventStep?.includes('无持球'),
      {expectedAnchorMeters:expectedImpact,replaySvg:{actions:contactSvg?.actions,markers:contactSvg?.contacts},
        imageSvg:{actions:r.eventImage?.actions,markers:r.eventImage?.contacts},steps:r.eventStep},['sample-0.8','block-step','block-image']);
      const evs=Object.values(r.eventRoundTrip??{});
      add('V06',evs.length===4&&evs.every(e=>evMatches(e,ev)&&same(e,evs[0]))&&r.ending?.t===2&&r.ending?.svg.holder===null&&
        r.ending?.svg.actions.some(a=>a.kind==='defend'&&a.player==='d3')&&pair(pos(person(f3,'d3')),[71,65]),
      {events:r.eventRoundTrip,ending:{t:r.ending?.t,holder:r.ending?.svg.holder,actions:r.ending?.svg.actions},d3:pos(person(f3,'d3'))},
      ['block-confirmed','block-restored','block-ending','formal']);
    }
  }
  const identifiers=d.frames.map(x=>{
    const generated=[...(formal?.frames??[]),...(formal?.scenarios??[]).flatMap(s=>s.frames)].find(g=>g.title===x.title);
    return {fixtureFrameId:x.id, appFrameId:generated?.id??r[x.id]?.f.id??null,title:x.title};
  });
  return test.expectedResults.map(check=>{
    const row=by[check.id], passed=Boolean(row?.asserted);
    const necessarilyBlocked=!row||(!row.asserted&&r.failure);
    const steps=test.steps.filter(s=>s.expectedResultIds.includes(check.id));
    const status=passed?'PASS':necessarilyBlocked?'BLOCKED':'FAIL';
    return {caseId:test.id,variant:variants[fixture],environmentId:d.touch?'P':'D',fixtureSet:[fixture],checkpointId:test.id+'.'+check.id,
      steps,viewport:{css:r.environment.viewport,visual:r.environment.visualViewport},browser:{name:'Chromium',version:VERSION,userAgent:r.environment.userAgent},
      input:d.touch?'Chromium 移动触控模拟，touchscreen.tap 和 CDP touch drag；浏览器输入控件':'桌面鼠标及浏览器输入控件',
      samples:[{id:formal?.id,title:formal?.title??d.archive.name,frameIds:identifiers,branches:formal?.scenarios?.map(s=>({id:s.id,name:s.name,frames:s.frames.map(f=>f.id)}))??[]}],
      expected:check.assertion,actual:row?.actual??r.failure,status,
      evidence:[rel('measurements.json'),...(row?.evidence??[]).map(k=>k==='formal'?rel('formal.json'):r.evidence[k]).filter(Boolean)],
      ...(status==='FAIL'?{
        defectId:fixture==='N04'&&check.id==='V06'?'NEW-04-文字版缺少进攻钟读数':test.id+'.'+check.id,
        failureDetail:fixture==='N04'&&check.id==='V06'?
          '检查截图、逐帧文字与复制内容、重开的回放和编辑输入，并对照四次原始正式存档读数。':
          '见该检查点的实际值与截图。',
        reproduction:fixture==='N04'&&check.id==='V06'?[
          '在同一候选用 NEW-04 数据创建并保存「验收｜二三联防转侧轮转」，进攻钟输入 24、23、留空、19。',
          '打开正式回放、选只看防守线路，再从步骤版点击第三帧「上线扑防，中路补位」的「看这一帧」。观察 t=3.0，进攻钟为 21.0 秒。',
          '刷新回放并切到「文字版」。核对四帧文字及复制内容的进攻钟依次为 24.0、23.0、21.0、19.0 秒。',
          '再打开编辑器的「时间（选填）」，核对仍是 24、23、留空、19。',
        ]:['使用干净配置打开同一候选，进入「我的战术 → 开始画战术 → 开始布阵」。',...steps.map(s=>s.action)]}:{}),
      ...(status==='BLOCKED'?{blockedReason:r.failure?.message??'检查点缺少充足取证。'}:{}),
    };
  });
}
