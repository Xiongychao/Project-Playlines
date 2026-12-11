(() => {
  'use strict';
  const PL = window.PL;
  const esc = (value) => PL.escape(value ?? '');
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const uid = () => PL.newId();
  const numberText = (value) => Number(value.toFixed(2)).toString();
  const offense = ['o1','o2','o3','o4','o5'];
  const defense = ['d1','d2','d3','d4','d5'];
  const ids = [...offense, ...defense];
  const describedModes = {auto:'自动节奏', duration:'过渡用时', clock:'进攻钟'};
  const actions = {run:'跑位',dribble:'运球',pass:'传球',screen:'挡拆',defend:'调整对位',over:'挤过',under:'绕后',roll:'顺下',pop:'外弹',shot:'投篮',pullup:'干拔',stepback:'后撤步',baseline:'溜底线',boxout:'卡位',rebound:'抢篮板'};
  const flightKinds = new Set(['pass', 'shot', 'pullup', 'rebound']);
  const routeKinds = new Set(['run', 'dribble', 'defend', 'over', 'under', 'roll', 'pop', 'stepback', 'baseline']);
  const iconPaths = {
    move:'<path d="m4 3 15 10-7 1-3 7-5-18z"/>', ball:'<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16"/>',
    screen:'<path d="m9 5-4 14m8-14-4 14M14 12h7m-3-3 3 3-3 3"/>', pass:'<path d="M3 16h2m3-3h2m3-3h2m2-3h4m-3-3 3 3-3 3"/>',
    route:'<path d="M4 18c0-7 9-3 9-9V5m-3 3 3-3 3 3"/><circle cx="4" cy="19" r="1.2"/>', dots:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    left:'<path d="m14 6-6 6 6 6"/>', right:'<path d="m10 6 6 6-6 6"/>', down:'<path d="m6 10 6 6 6-6"/>', up:'<path d="m6 14 6-6 6 6"/>',
    undo:'<path d="M9 5 4 10l5 5m-5-5h10a5 5 0 0 1 0 10h-3"/>', redo:'<path d="m15 5 5 5-5 5m5-5H10a5 5 0 0 0 0 10h3"/>',
    play:'<path d="m8 5 11 7-11 7V5z"/>', plus:'<path d="M12 5v14M5 12h14"/>', close:'<path d="m6 6 12 12M18 6 6 18"/>', check:'<path d="m5 12 4 4L19 6"/>',
    branch:'<path d="M6 5v14m0-7h7a4 4 0 0 0 4-4V6m-3 2 3-3 3 3"/>', save:'<path d="M5 4h11l3 3v12H5zM8 4v6h8V4M8 19v-5h8v5"/>'
  };
  function icon(name) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.dots}</svg>`;
  }
  const nameOf = (id) => id ? `${id[0]==='o'?'进攻':'防守'} ${id.slice(1)} 号` : '无持球人';
  const disabled = (test) => test ? ' disabled' : '';
  const active = (test) => test ? ' active' : '';
  function token(id, ball = false) {
    return `<span class="ed-token${id?.[0]==='d'?' def':''}${ball?' ball':''}">${esc(id?.slice(1) || '—')}</span>`;
  }
  function button(label, id, options={}) {
    return `<button type="button" class="ed-button${options.primary?' primary':''}${active(options.active)}" data-ed="${id}"${options.active===undefined?'':` aria-pressed="${options.active}"`}${disabled(options.disabled)}${options.hidden?' hidden':''}>${options.icon?icon(options.icon):''}${esc(label)}</button>`;
  }
  function iconButton(label, id, glyph, isDisabled = false) {
    return `<button type="button" class="ed-icon-button" data-ed="${id}" title="${esc(label)}" aria-label="${esc(label)}"${disabled(isDisabled)}>${icon(glyph)}</button>`;
  }
  function point(player) {
    return player ? [player.x,player.y] : null;
  }
  function coordinates(frame, id) {
    return point(frame?.players.find((player)=>player.id===id && player.placed!==false));
  }
  function distance(a,b) {
    return a && b ? Math.hypot(a[0]-b[0],(a[1]-b[1])*.63) : Infinity;
  }
  function textOf(frame) {
    return frame.title || '未命名关键帧';
  }
  function initialFrame(withPlayers) {
    return {id:uid(),title:'起始站位',note:'',players:PL.opening().map((player)=>withPlayers?player:{...player,placed:false}),ball:null,actions:[],duration:null,clock:null,t:0};
  }
  function modesFor(play) {
    return play.timeMode || 'auto';
  }
  function timeNumber(value) {
    if (typeof value === 'number') return value;
    return typeof value === 'string' && /^-?(?:\d+\.?\d*|\.\d+)$/.test(value.trim()) ? Number(value) : NaN;
  }
  function timeValues(frames, mode) {
    const errors = {};
    let lastClock=Infinity;
    const source=frames.map((frame,index)=>{
      const raw=frame[mode];
      if (mode==='auto' || raw==null || raw==='') return frame;
      const value=timeNumber(raw);
      if (mode==='clock') {
        if (!Number.isFinite(value) || value<0 || value>24) errors[index]='请输入 0 到 24 秒。';
        else if (value>=lastClock) errors[index]='此读数需小于上一次进攻钟读数。';
        else lastClock=value;
      } else if (index && (!Number.isFinite(value) || value<=0)) {
        errors[index]='请输入大于 0 的用时。';
      }
      return {...frame,[mode]:errors[index]?null:value};
    });
    return {errors,times:PL.makeTimeline({timeMode:mode},source).times};
  }
  function timedPlay(play) {
    const saved = clone(play);
    const calculate = (frames) => {
      const {times}=timeValues(frames,modesFor(play));
      return frames.map((frame,index)=>({...frame,t:times[index]}));
    };
    saved.frames=calculate(saved.frames);
    saved.scenarios?.forEach((scenario)=>{scenario.frames=calculate(scenario.frames);});
    return saved;
  }
  function shortCourt(type) {
    return `<svg viewBox="0 0 150 70" fill="none" stroke="#8b6d4f" stroke-width="1.1" aria-hidden="true"><rect fill="#ead6b4" stroke="none" width="150" height="70" rx="4"/><rect x="6" y="6" width="138" height="58" rx="2"/><path d="M143 26h-25v18h25m-5-12v7m-26-18a22 22 0 0 0 0 28"/>${type==='full'?'<path d="M75 6v58M7 26h25v18H7m5-12v7m26-18a22 22 0 0 1 0 28"/><circle cx="75" cy="35" r="8"/>':'<path d="M7 27a9 9 0 0 1 0 16"/>'}</svg>`;
  }
  function renderEditor(root, route) {
    const original = route.resumePlay || (route.id && route.id!=='new' ? PL.getDraft(route.id) : null);
    const setup = !original;
    let play = original ? clone(original) : {id:route.id && route.id!=='new'?route.id:uid(),title:'',category:'',tags:[],court:'half',direction:'right',description:'',side:'personal',frames:[initialFrame(false)],timeMode:'auto'};
    let scenario = route.editorState?.scenario ?? play.editorScenario ?? play.scenarios?.[0]?.id ?? '';
    let index = route.editorState?.index ?? play.editorFrame ?? 0;
    let selected = route.editorState?.selected ?? play.editorSelection ?? '';
    let activeTool = route.editorState?.activeTool ?? 'move';
    let pending = route.editorState?.pending ?? null;
    let composer = route.editorState?.composer ?? null;
    let timeOpen = route.editorState?.timeOpen ?? false;
    let modal = setup ? 'setup' : '';
    let saveForm = null;
    let branchName = '';
    let frameMenu = false;
    let notice = '';
    let saveStatus = route.editorState?.saveStatus ??
      (PL.hasDraft && original && !PL.hasDraft(play.id) ? '正式版本' : '草稿已保存');
    let draftStarted = !setup;
    let draftChanged = route.editorState?.draftChanged ?? false;
    let recentMover = route.editorState?.recentMover ?? '';
    let drag = null;
    let selectedDirection = play.direction || 'right';
    let selectedCourt = play.court || 'half';
    let historyStack = route.editorState?.historyStack ?? [];
    let futureHistory = route.editorState?.futureHistory ?? [];
    let frameScroll = 0;
    let restoreFocus = '';

    function list() {
      return play.scenarios?.find((item)=>item.id===scenario)?.frames || play.frames;
    }
    function current() {
      index = Math.max(0,Math.min(index,list().length-1));
      return list()[index];
    }
    function prior() {
      return list()[index-1];
    }
    function updateFrames(frames) {
      const item=play.scenarios?.find((item)=>item.id===scenario);
      if (item) item.frames=frames;
      if (!item || play.scenarios?.[0]?.id===scenario) play.frames=frames;
    }
    function synchronize() {
      if (play.scenarios?.length && play.scenarios[0].id===scenario) play.frames = play.scenarios[0].frames;
    }
    function state() {
      return {index,selected,scenario,activeTool,timeOpen,recentMover};
    }
    function snapshot() {
      return {play:clone(play),...state(),pending:pending?clone(pending):null,composer:composer?clone(composer):null};
    }
    function readSnapshot(saved) {
      ({play,index,scenario,selected,activeTool,timeOpen,pending,composer,recentMover}=saved);
    }
    function pushHistory() {
      historyStack.push(snapshot());
      if (historyStack.length>75) historyStack.shift();
      futureHistory=[];
    }
    function editablePlay() {
      return {...play,editorFrame:index,editorSelection:selected,editorScenario:scenario};
    }
    function persist() {
      if (!draftStarted || !draftChanged) return true;
      synchronize();
      try {
        PL.saveDraft(editablePlay());
        saveStatus='草稿已保存';
      } catch {
        saveStatus='草稿保存失败';
      }
      const saveText = root.querySelector('.ed-save-state');
      const retry = root.querySelector('[data-ed="retry-draft"]');
      const failed = saveStatus === '草稿保存失败';
      if (saveText) {
        saveText.textContent = saveStatus;
        saveText.classList.toggle('error', failed);
      }
      if (retry) retry.hidden= !failed;
      return !failed;
    }
    function commit(operation, redraw = true) {
      pushHistory();
      draftChanged=true;
      operation();
      persist();
      if (redraw) render();
    }
    function undo(redo = false) {
      const source = redo ? futureHistory : historyStack;
      const target = redo ? historyStack : futureHistory;
      if (!source.length) return;
      target.push(snapshot());
      readSnapshot(source.pop());
      draftChanged=true;
      persist();
      render();
    }
    function touchNext(playerId) {
      reviewGeometry(list(), index+1, playerId);
    }
    function selectFrame(next) {
      if (next<0 || next>=list().length) return;
      index=next;
      recentMover='';
      pending=null;
      composer=null;
      frameMenu=false;
      notice='';
      persist();
      render();
    }
    const currentBall = () => current().ball;
    const isPlaced = (id) => !!current().players.find((player)=>player.id===id && player.placed!==false);
    function ballisticCurve(start,end) {
      return [(start[0]+end[0])/2, Math.min(start[1],end[1])-8.6];
    }
    function recalculateAction(action, frame, previous) {
      const end=coordinates(frame,action.player);
      if (!end) return action;
      const start=coordinates(previous,action.player) || end;
      const basket=PL.hoop(play.court,play.direction);
      if (action.kind==='screen') {
        return {...action,...screenPosition(end,coordinates(frame,action.target),coordinates(frame,action.defender))};
      }
      if (routeKinds.has(action.kind)) return {...action,points:[start,...(action.points||[]).slice(1,-1),end]};
      if (action.kind==='boxout') return {...action,at:undefined,points:[end]};
      if (action.kind==='pass') {
        const receiver=coordinates(frame,action.target);
        return receiver ? {...action,points:[end,receiver]} : action;
      }
      if (action.kind==='rebound') {
        return {...action,points:[basket,end],control:ballisticCurve(basket,end)};
      }
      if (action.kind==='shot' || action.kind==='pullup') {
        return {...action,points:[end,basket],control:ballisticCurve(end,basket)};
      }
      return action;
    }
    function reviewGeometry(frames, frameIndex, playerId) {
      const frame=frames[frameIndex];
      if (!frame) return;
      const affects=(action)=> !playerId || [action.player,action.target,action.defender].includes(playerId);
      const previous=frames[frameIndex-1];
      if (frame.actions.some(affects)) {
        frame.actions=frame.actions.map((action)=>affects(action)?recalculateAction(action,frame,previous):action);
        frame.review=true;
      }
      if (frame.ballAction && affects(frame.ballAction)) {
        frame.ballAction=recalculateAction(frame.ballAction,frame,previous);
      }
    }
    function movePlayer(id,xy) {
      const position=current().players.find((player)=>player.id===id);
      if (!position) return;
      const wasPlaced = position.placed!==false;
      commit(()=>{
        Object.assign(position,{x:xy[0],y:xy[1],placed:true});
        selected=id;
        recentMover=id;
        if (wasPlaced) reviewGeometry(list(), index, id);
        touchNext(id);
        if (index && !current().actions.some((action)=>action.player===id)) {
          const previousScreen=prior()?.actions.find((action)=>action.kind==='screen');
          if (previousScreen?.player===id && distance(coordinates(prior(),id),xy)>4) {
            const [basket]=PL.hoop(play.court,play.direction);
            const before=Math.abs((coordinates(prior(),id)||xy)[0]-basket);
            const after=Math.abs(xy[0]-basket);
            const toward=after<before;
            const landing=after<14?'低位':xy[1]>33&&xy[1]<68?'禁区':'高位';
            propose(toward?'roll':'pop',id,toward?landing:'外线');
          }
        }
      });
    }
    function addFrame(kind) {
      const base=current();
      commit(()=>{
        const duplicate=clone(base);
        duplicate.id=uid();
        if (kind!=='duplicate') {
          Object.assign(duplicate,{title:'新关键帧',actions:[],note:'',duration:null,review:false,ballManuallySet:false});
          delete duplicate.ballAction;
        }
        duplicate.clock=null;
        duplicate.t=undefined;
        const frames=list().slice();
        frames.splice(index+1,0,duplicate);
        index+=1;
        updateFrames(frames);
        if (kind==='duplicate') reviewGeometry(frames,index);
        touchNext();
        pending=null;
        composer=null;
        recentMover='';
        frameMenu=false;
        notice='';
      });
      const tile=root.querySelector('.ed-frame-tile.active');
      tile?.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    function alterFrames(operation) {
      if (operation==='delete' && list().length<2) return;
      const frames=list().slice();
      commit(()=>{
        if (operation==='delete') {
          frames.splice(index,1);
          reviewGeometry(frames,index);
          index=Math.min(index,frames.length-1);
        } else {
          const target=index+(operation==='earlier'?-1:1);
          [frames[target],frames[index]]=[frames[index],frames[target]];
          for (const affected of [target,index,Math.max(target,index)+1]) reviewGeometry(frames,affected);
          index=target;
        }
        updateFrames(frames);
        frameMenu=false;
        pending=null;
        composer=null;
        recentMover='';
      });
    }
    function updateBall(id, manuallySet) {
      const frame=current();
      const oldBall=frame.ball;
      frame.ball=id;
      frame.ballManuallySet=manuallySet;
      if (oldBall===id) return;
      const following=list().slice(index+1);
      for (const later of following) {
        if (later.ballManuallySet || later.ball!==oldBall || later.ballAction || later.actions.some(({kind})=>flightKinds.has(kind))) break;
        later.ball=id;
      }
    }
    function setBall(id) {
      commit(()=>{
        const frame=current();
        updateBall(id,true);
        if(id) selected=id;
        if (frame.ballAction || frame.actions.some(({kind})=>flightKinds.has(kind))) frame.review=true;
      });
    }
    function actionSummary(action) {
      return action.label || actions[action.kind] || '已标注动作';
    }
    function autoTitle(action) {
      const label=action.kind==='screen'?'上提掩护':actions[action.kind];
      return `${action.player.slice(1)} 号${label}`;
    }
    function updateAutoTitle(frame, action, previous) {
      if (!index) return;
      if (!frame.title || frame.title==='新关键帧' || (previous?.player && frame.title===autoTitle(previous))) {
        frame.title=action?.player ? autoTitle(action) : '新关键帧';
      }
    }
    function proposedScreen(handler,defender,options,actionIndex=null) {
      return {type:'screen',handler,defender,options,chosen:null,actionIndex};
    }
    function screenPosition(screener,handler,defender) {
      if (!handler || !defender) return {at:undefined,points:[screener]};
      const marker=screener.map((coordinate,axis)=>coordinate+(defender[axis]-coordinate)*0.3);
      const angle=Math.atan2((defender[1]-handler[1])*.62,defender[0]-handler[0])*180/Math.PI;
      return {at:undefined,points:[marker],angle};
    }
    function screen(id,handler,defender,actionIndex=null) {
      const frame=current();
      const spot=coordinates(frame,id);
      if (!spot || !isPlaced(handler) || !isPlaced(defender) || id===handler) return;
      commit(()=>{
        const action={kind:'screen',team:'offense',player:id,target:handler,defender,
          ...screenPosition(spot,coordinates(frame,handler),coordinates(frame,defender)),
          label:`${nameOf(id)} 为 ${nameOf(handler)}设掩护，影响${nameOf(defender)}。`};
        const target=actionIndex ?? frame.actions.findIndex((item)=>item.kind==='screen');
        updateAutoTitle(frame,action,frame.actions[target]);
        if (target<0) frame.actions.push(action);
        else frame.actions[target]=action;
        pending=null;
        composer=null;
        notice='';
        selected=id;
      });
    }
    function recognizeScreen(editIndex = null) {
      activeTool='screen';
      composer=null;
      notice='';
      const frame=current();
      const previous=editIndex!==null?frame.actions[editIndex]:null;
      const handler=previous?.target || (frame.ball?.[0]==='o'?frame.ball:null);
      if (!handler) {
        notice='请先设置一位进攻球员持球。';
        activeTool='ball';
        render();
        return;
      }
      const defender=previous?.defender || `d${handler.slice(1)}`;
      const candidates=offense.filter((id)=>id!==handler && isPlaced(id));
      const nearest=candidates.filter((id)=>distance(coordinates(frame,id),coordinates(frame,defender))<=14);
      if (!previous && nearest.length===1) {
        screen(nearest[0],handler,defender);
        return;
      }
      const options=previous?candidates:nearest.length?nearest:candidates;
      if (options.includes(recentMover)) options.unshift(...options.splice(options.indexOf(recentMover),1));
      pending=proposedScreen(handler,isPlaced(defender)?defender:'',options,editIndex);
      render();
    }
    function selectTool(tool) {
      activeTool=tool;
      pending=null;
      composer=null;
      notice='';
      if (tool==='screen') recognizeScreen();
      else {
        if (tool==='pass' || tool==='route') initComposer(tool==='pass'?'pass':'run');
        render();
      }
    }
    function buildAction(kind,player,destination,waypoints,landing) {
      const position=coordinates(current(),player);
      if (!position || !isPlaced(player)) return null;
      const origin=coordinates(prior(),player) || position;
      const basket=PL.hoop(play.court,play.direction);
      const base={kind,team:player[0]==='o'?'offense':'defense',player,points:[origin,...waypoints,position]};
      if (kind==='pass') {
        if (!destination || !isPlaced(destination) || destination===player || destination[0]!==player[0]) return null;
        return {...base,target:destination,points:[position,coordinates(current(),destination)],label:`${nameOf(player)}传球，${nameOf(destination)}接球。`};
      }
      if (kind==='shot' || kind==='pullup') return {...base,points:[position,basket],control:ballisticCurve(position,basket),label:`${nameOf(player)}${kind==='pullup'?'干拔出手':'出手投篮'}。`};
      if (kind==='boxout') return {...base,points:[position],label:`${nameOf(player)}在当前站位卡位。`};
      if (kind==='rebound') return {...base,points:[basket,position],control:ballisticCurve(basket,position),label:`${nameOf(player)}抢下篮板并获得球权。`};
      let label=`${nameOf(player)}${actions[kind]}${landing?'到'+landing:''}。`;
      if (kind==='over') label=`${nameOf(player)}从持球侧挤过掩护。`;
      if (kind==='under') label=`${nameOf(player)}从靠篮侧绕过掩护。`;
      return {...base,landing,label};
    }
    function propose(kind,player,landing) {
      const action=buildAction(kind,player,'',[],landing);
      if (!action) return;
      pending={type:'suggestion',action,preview:false};
      composer=null;
    }
    function initComposer(kind, actionIndex = null) {
      const action=actionIndex!==null ? current().actions[actionIndex] : null;
      if (action?.kind==='screen') {
        recognizeScreen(actionIndex);
        return;
      }
      const passing=['pass','shot','pullup'].includes(kind);
      const previousPoints=action?.points || [];
      composer={kind,player:action?.player || (passing?currentBall():selected) || '',target:action?.target || '',waypoints:previousPoints.slice(1,-1),landing:action?.landing || '',actionIndex,preview:false,draw:false};
      activeTool=passing?'pass':'route';
      pending=null;
    }
    function routeSuggestion() {
      if (!['run','defend'].includes(composer.kind) || !composer.waypoints.length) return null;
      const lastScreen=[...list().slice(0,index)].reverse()
        .map((frame)=>frame.actions.find(({kind})=>kind==='screen')).find(Boolean);
      if (!lastScreen || composer.player!==lastScreen.defender) return null;
      const spot=lastScreen.at || lastScreen.points?.at(-1);
      if (!spot) return null;
      const nearest=composer.waypoints.reduce((a,b)=>distance(a,spot)<distance(b,spot)?a:b);
      const progress=(nearest[0]-spot[0])*(play.direction==='left'?-1:1);
      if (distance(nearest,spot)>20 || Math.abs(progress)<3) return null;
      return progress>0?'under':'over';
    }
    function ballAfter(action) {
      if (!action) return prior()?.ball ?? null;
      if (action.kind==='pass') return action.target;
      if (action.kind==='rebound') return action.player;
      return null;
    }
    function applyAction(action,actionIndex = null) {
      if (!action) return;
      commit(()=>{
        const frame=current();
        const flight=flightKinds.has(action.kind);
        const duplicate=frame.actions.findIndex((item,i)=>i!==actionIndex && (flight
          ? flightKinds.has(item.kind)
          : routeKinds.has(action.kind) && routeKinds.has(item.kind) && item.player===action.player));
        const previous=frame.actions[actionIndex ?? duplicate];
        if (actionIndex===null) {
          if (duplicate < 0) frame.actions.push(action);
          else frame.actions[duplicate]=action;
        } else {
          frame.actions[actionIndex]=action;
          if (duplicate>=0) frame.actions.splice(duplicate,1);
        }
        if (flight) {
          delete frame.ballAction;
          updateBall(ballAfter(action),false);
        } else if (flightKinds.has(previous?.kind) && !frame.ballManuallySet) {
          updateBall(ballAfter(frame.actions.findLast(({kind})=>flightKinds.has(kind)) || frame.ballAction),false);
        }
        updateAutoTitle(frame,action,previous);
        pending=null;
        composer=null;
        notice='';
        selected=action.player;
      });
    }
    function removeAction(actionIndex) {
      commit(()=>{
        const frame=current();
        const [removed]=frame.actions.splice(actionIndex,1);
        updateAutoTitle(frame,frame.actions.at(-1),removed);
        if (flightKinds.has(removed?.kind) && !frame.ballManuallySet) {
          updateBall(ballAfter(frame.actions.findLast(({kind})=>flightKinds.has(kind)) || frame.ballAction),false);
        }
        pending=null;
        composer=null;
      });
    }
    function canPreview() {
      const invalid=Object.keys(timeValues(list(),modesFor(play)).errors);
      if (invalid.length) {
        index=Number(invalid[0]);
        notice='当前情景的时间读数有误，修改或清空后可预览。';
        timeOpen=true;
        render();
        return false;
      }
      return true;
    }
    function preview(fromCurrent) {
      if (!canPreview()) return;
      persist();
      PL.preview(timedPlay(play),{frameIndex:fromCurrent?index:0,scenario,
        editorState:{...state(),pending,composer,historyStack,futureHistory,draftChanged,saveStatus}});
    }
    function showSave() {
      saveForm={title:play.title,category:play.category,tags:play.tags.join('、'),errors:{}};
      modal='save';
      render();
    }
    function save() {
      const errors={};
      const allLists=play.scenarios?.length?play.scenarios.map((item)=>item.frames):[play.frames];
      if (!saveForm.title.trim()) errors.title='请输入战术名称。';
      if (!saveForm.category) errors.category='请选择分类。';
      const incomplete = allLists.some((frames)=>frames.some((frame)=>ids.some((id)=>!frame.players.some((p)=>p.id===id && p.placed!==false))));
      const hasMotion = allLists.every((frames)=>frames.some((frame,i)=>i>0 && (frame.actions.length || frame.ball!==frames[i-1].ball || frame.players.some((p)=>distance(point(p),coordinates(frames[i-1],p.id))>0.1))));
      const invalidTime=allLists.some((frames)=>Object.keys(timeValues(frames,modesFor(play)).errors).length);
      if (incomplete) errors.general='请在编排的各帧布置两队各 5 人。返回画板补齐站位。';
      else if (!hasMotion) errors.general='请添加下一关键帧，并编排至少一段可演示的变化。';
      else if (invalidTime) errors.general='有关键帧时间需要修正。返回画板展开「时间（选填）」。';
      saveForm.errors=errors;
      if (Object.keys(errors).length) {render();return;}
      play.title=saveForm.title.trim();
      play.category=saveForm.category;
      play.tags=[...new Set(saveForm.tags.split(/[,，、]/).map((tag)=>tag.trim()).filter(Boolean))];
      draftChanged=true;
      const draftSaved=persist();
      try {
        PL.saveFormal(timedPlay(editablePlay()));
      } catch {
        saveForm.errors={failed:draftSaved
          ? '保存暂未完成。草稿和之前的正式版本仍可访问。'
          : '保存暂未完成。当前改动已保留在画板，请重试。'};
        render();
        return;
      }
      PL.toast('战术已保存');
      PL.go('personal',{saved:play.id});
    }
    function createBranch(name) {
      const trimmed=name.trim();
      const usedNames=play.scenarios?.map((item)=>item.name) || ['主情景'];
      if (!trimmed || usedNames.includes(trimmed)) {
        notice=trimmed?'已有同名情景，请换一个名称。':'请输入情景名称。';
        render();
        return;
      }
      commit(()=>{
        const source=clone(list().slice(0,index+1));
        if (!play.scenarios?.length) play.scenarios=[{id:'main',name:'主情景',frames:play.frames}];
        const branch={id:uid(),name:trimmed,frames:source,fromFrame:current().id};
        play.scenarios.push(branch);
        scenario=branch.id;
        composer=null;
        pending=null;
        recentMover='';
        modal='';
        notice='已沿用分支点之前的站位、动作和球权。可添加下一关键帧。';
      });
    }
    function courtFor(frame, extras={}) {
      return PL.court(frame,{court:play.court,direction:play.direction,showBall:true,...extras});
    }
    function roster() {
      const teams=[['进攻',offense],['防守',defense]];
      return `<section class="ed-panel ed-tools" aria-label="球员与工具"><h2 class="ed-panel-label">球员${`<span class="ed-subtle">${current().players.filter((p)=>p.placed!==false).length} / 10</span>`}</h2><div class="ed-panel-body">${teams.map(([label,team])=>`<div class="ed-roster-block"><span class="ed-subtle">${label}</span><div class="ed-roster-group">${team.map((id)=>`<button type="button" class="ed-chip-player${active(selected===id)}${isPlaced(id)?'':' unplaced'}" data-ed="select:${id}" data-roster="${id}" draggable="true" aria-label="${nameOf(id)}${isPlaced(id)?'':'，未上场'}${currentBall()===id?'，持球':''}" title="${nameOf(id)}${isPlaced(id)?'':'，未上场'}">${token(id,currentBall()===id)}</button>`).join('')}</div></div>`).join('')}${current().players.some((player)=>player.placed===false) ? `<div class="ed-roster-fill">${button('套用开场站位','fill')}</div>`:''}</div><div class="ed-tool-region"><h2 class="ed-panel-label">战术工具</h2><div class="ed-tool-list ed-panel-body">${[['move','选择／移动','move'],['ball','设持球','ball'],['screen','挡拆','screen'],['pass','传球与投篮','pass'],['route','路线与其他动作','route']].map(([id,label,glyph])=>`<button type="button" class="ed-tool${active(activeTool===id)}" data-ed="tool:${id}" aria-pressed="${activeTool===id}">${icon(glyph)}${label}</button>`).join('')}</div></div></section>`;
    }
    function stage() {
      const frame=current();
      const previewed=pending?.preview ? pending.action : composer?.preview ? buildAction(composer.kind,composer.player,composer.target,composer.waypoints,composer.landing) : null;
      const visualFrame=previewed?{...frame,actions:[previewed]}:frame;
      const count=frame.players.filter((p)=>p.placed!==false).length;
      const hint=activeTool==='ball'?'点击球员设置球权。':composer?.draw?'点击球场补画经过点，完成后在右侧确认。':activeTool==='screen'&&pending?.type==='screen'?'点击球场候选或使用右侧名单。':count<10?'从名单拖入球员，或选中后点击球场放置。':'拖动球员调整站位。';
      return `<section class="ed-stage" aria-label="战术画板"><div class="ed-panel"><div class="ed-stage-head"><div class="ed-frame-current"><b class="ed-frame-index">第 ${index+1} 帧</b><span>${esc(textOf(frame))}</span></div><div class="ed-hstack">${button('半场','court:half',{active:play.court==='half'})}${button('全场','court:full',{active:play.court==='full'})}<span class="ed-split"></span>${iconButton('撤销','undo','undo',!historyStack.length)}${iconButton('重做','redo','redo',!futureHistory.length)}</div></div><div class="ed-court" data-tool="${composer?.draw?'route':activeTool}" tabindex="0" aria-label="球场。可选中球员后按 Enter 使用默认站位">${courtFor(visualFrame,{selected,candidates:pending?.type==='screen'?pending.options:[]})}</div><div class="ed-stage-foot"><span>${hint}</span>${play.court==='full'?`<label class="ed-direction">进攻篮筐 <select data-field="direction" aria-label="进攻篮筐"><option value="right"${play.direction!=='left'?' selected':''}>右端</option><option value="left"${play.direction==='left'?' selected':''}>左端</option></select></label>`:`<span>朝 ${play.direction==='left'?'左':'右'} 篮进攻</span>`}</div></div><div class="ed-offcourt"><div class="ed-branch-controls"><span class="ed-subtle">防守情景</span>${play.scenarios?.length?`<select aria-label="防守情景" data-field="scenario">${play.scenarios.map((item)=>`<option value="${esc(item.id)}"${item.id===scenario?' selected':''}>${esc(item.name)}</option>`).join('')}</select>`:'<span class="ed-subtle">主情景</span>'}</div>${button('新增防守情景','branch',{icon:'branch'})}</div></section>`;
    }
    function participant(id,role) {
      return id?`<div class="ed-participant">${token(id)}<span>${nameOf(id)}</span><small>${role}</small></div>`:'';
    }
    function playerOptions(options,value) {
      return `<option value="">请选择球员</option>${options.map((id)=>`<option value="${id}"${id===value?' selected':''}>${nameOf(id)}</option>`).join('')}`;
    }
    function roleChooser() {
      const item=pending;
      return `<div class="ed-action-card warn"><strong>确认掩护参与者</strong><p>${item.options.length>1?'有多个掩护候选。选择掩护人后确认。':'场上关系未确定。选择动作参与者后确认。'}</p><div class="ed-player-choices" aria-label="掩护人候选">${item.options.map((id)=>`<button type="button" class="ed-chip-player${active(item.chosen===id)}" data-ed="candidate:${id}" aria-pressed="${item.chosen===id}" title="${nameOf(id)}" aria-label="${nameOf(id)}">${token(id)}</button>`).join('')||'<span class="ed-subtle">先放置掩护球员</span>'}</div><label class="ed-field">被掩护人<select data-field="screen-handler">${playerOptions(offense.filter(isPlaced),item.handler)}</select></label><label class="ed-field">对应防守人<select data-field="screen-defender">${playerOptions(defense.filter(isPlaced),item.defender)}</select></label><div class="ed-hstack">${button('确认掩护','confirm-screen',{primary:true,disabled:!item.chosen||!item.handler||!item.defender||item.chosen===item.handler})}${button('取消','cancel-action')}</div></div>`;
    }
    function suggestion() {
      const item=pending;
      return `<div class="ed-action-card warn"><strong>建议${actions[item.action.kind]}${item.action.landing?'到'+item.action.landing:''}</strong><p>${esc(actionSummary(item.action))}</p><div class="ed-hstack">${button(item.preview?'关闭动作预览':'预看动作','suggest-preview')}${button('确认建议','confirm-suggest',{primary:true})}${button('手动选择','suggest-manual')}</div></div>`;
    }
    function composeCard() {
      const {kind,player,target,landing,draw,preview:showPreview}=composer;
      const canPaint=!['pass','shot','pullup','boxout','rebound'].includes(kind);
      const kinds=activeTool==='pass'?['pass','shot','pullup']:['run','dribble','defend','over','under','roll','pop','stepback','baseline','boxout','rebound'];
      const recommendation=routeSuggestion();
      const valid=!!buildAction(kind,player,target,composer.waypoints,landing);
      return `<div class="ed-action-card"><strong>${composer.actionIndex!==null?'修改动作':'标注动作'}</strong>
        <label class="ed-field">动作<select data-field="action-kind">${kinds.map((id)=>`<option value="${id}"${kind===id?' selected':''}>${actions[id]}</option>`).join('')}</select></label>
        <label class="ed-field">${kind==='pass'?'出球人':'执行球员'}<select data-field="action-player">${playerOptions(ids.filter(isPlaced),player)}</select></label>
        ${kind==='pass'?`<label class="ed-field">接球人<select data-field="action-target">${playerOptions(ids.filter((id)=>isPlaced(id) && player && id!==player && id[0]===player[0]),target)}</select></label>`:''}
        ${['roll','pop'].includes(kind)?`<label class="ed-field">落点说明<select data-field="action-landing"><option value="">使用场上站位</option>${(kind==='roll'?['高位','低位','禁区','篮下']:['外线','底角','侧翼']).map((item)=>`<option${landing===item?' selected':''}>${item}</option>`).join('')}</select></label>`:''}
        ${canPaint?`<div class="ed-hstack">${button(draw?'完成途经点':'补画途经点','action-draw',{active:draw,disabled:!player})}${composer.waypoints.length?button('清空途经点','action-clear'):''}</div>`:''}
        ${recommendation?`<div class="ed-route-suggestion"><span>路线经过短墙的${recommendation==='under'?'靠篮侧':'持球侧'}。</span>${button(`使用「${actions[recommendation]}」`,`suggest-route:${recommendation}`)}</div>`:''}
        <div class="ed-hstack">${button(showPreview?'关闭预览':'预看动作','action-preview',{disabled:!valid})}${button('确认动作','confirm-action',{primary:true,disabled:!valid})}${button('取消','cancel-action')}</div></div>`;
    }
    function confirmedActions() {
      const confirmed=current().actions.map((action,index)=>({action,index}));
      if (activeTool==='screen') confirmed.sort((a,b)=>Number(b.action.kind==='screen')-Number(a.action.kind==='screen'));
      return confirmed.map(({action,index:i})=>{
        const screenAction=action.kind==='screen';
        const handler=action.target || (rightNowBall()?.[0]==='o'?rightNowBall():'o1');
        const defender=action.defender || `d${handler.slice(1)}`;
        return `<div class="ed-action-card ok"><strong>${screenAction?'已记录掩护':actions[action.kind] || '已记录动作'}</strong><p>${esc(actionSummary(action))}</p>${screenAction?`${participant(action.player,'掩护人')}${participant(handler,'被掩护人')}${participant(defender,'对应防守人')}`:''}<div class="ed-hstack">${button(screenAction?'更换参与者':'修改',`edit-action:${i}`)}${button(screenAction?'撤销标注':'移除',`remove-action:${i}`)}</div></div>`;
      }).join('');
    }
    function rightNowBall() {
      return currentBall() || prior()?.ball;
    }
    function timePanel() {
      const mode=modesFor(play);
      const {times,errors}=timeValues(list(),mode);
      const timeForm=mode==='auto'?`<p class="ed-subtle">每段默认 1 秒，可直接预览和保存。</p>`:`<div class="ed-clock-title"><strong>${mode==='clock'?'剩余秒数':'从上一帧到本帧'}</strong><span class="ed-subtle">${mode==='clock'?'0–24 秒':'秒'}</span></div><div class="ed-clock-table">${list().map((frame,i)=>`<div class="ed-clock-row${active(i===index)}"><label for="ed-time-${i}" title="${esc(textOf(frame))}">${i+1} · ${esc(textOf(frame))}</label>${mode==='duration'&&i===0?'<span aria-label="起始帧无需用时">—</span>':`<input id="ed-time-${i}" data-field="time:${i}" type="text" inputmode="decimal" maxlength="12" value="${esc(frame[mode]??'')}" placeholder="—" aria-invalid="${!!errors[i]}"${errors[i]?` aria-describedby="ed-time-error-${i}"`:''}>`}${errors[i]?`<span class="ed-field-error" id="ed-time-error-${i}">${esc(errors[i])}</span>`:''}</div>`).join('')}</div><div class="ed-time-foot"><p class="ed-subtle">${mode==='clock'?'读数间留空的帧均分时间，区间外采用自动节奏。':'留空的段使用自动节奏。'}</p><span class="ed-use-time">演示 ${numberText(times.at(-1)||0)} 秒</span></div>`;
      return `<div class="ed-inspector-section"><button type="button" data-ed="time-toggle" class="ed-disclosure" aria-expanded="${timeOpen}"><span>时间（选填）</span><small>${describedModes[mode]} ${timeOpen?'⌃':'⌄'}</small></button>${timeOpen?`<div class="ed-segmented" aria-label="时间方式">${Object.entries(describedModes).map(([id,label])=>button(label,`time-mode:${id}`,{active:mode===id})).join('')}</div>${timeForm}`:''}</div>`;
    }
    function inspector() {
      const frame=current();
      const oldBall=prior()?.ball;
      const focusCard=pending?.type==='screen'?roleChooser():pending?.type==='suggestion'?suggestion():composer?composeCard():'';
      const ballFocus=activeTool==='ball'?`<label class="ed-field ed-ball-select">选择持球人<select data-field="set-ball"><option value="">无持球人</option>${ids.filter(isPlaced).map((id)=>`<option value="${id}"${id===frame.ball?' selected':''}>${nameOf(id)}</option>`).join('')}</select></label>`:'';
      const details=`<div class="ed-inspector-section"><div class="ed-inspector-fields"><label class="ed-field">步骤标题<input data-field="title" maxlength="48" value="${esc(frame.title)}" placeholder="给这一步加标题"></label><label class="ed-field">教练讲解<textarea data-field="note" placeholder="补充这一步要看的细节">${esc(frame.note||'')}</textarea></label></div><div class="ed-selected-line"><b>球权</b>${frame.ball?token(frame.ball,true):''}<span>${esc(nameOf(frame.ball))}</span></div>${oldBall!==undefined&&oldBall!==frame.ball?`<p class="ed-subtle ed-ball-change">上一帧 ${esc(nameOf(oldBall))}</p>`:''}${ballFocus}</div>`;
      const actionDetails=`<div class="ed-inspector-section"><h3>动作${frame.review?'<span class="ed-state-tag warn">待复核</span>':frame.actions.length?'<span class="ed-state-tag ok">已确认</span>':''}</h3>${frame.review?`<div class="ed-notice ed-compact">前后站位或顺序有变化，请核对动作落点。${button('已核对','review-done')}</div>`:''}${focusCard}${confirmedActions()}${!frame.actions.length&&!focusCard?`<p class="ed-subtle">${index?'如需描述传球、掩护或跑位，请选战术工具。':'先布置开场站位，再添加下一关键帧。'}</p>`:''}</div>`;
      const reviewActions=!!focusCard || activeTool==='screen';
      return `<aside class="ed-panel ed-inspector" aria-label="当前关键帧详情"><h2 class="ed-panel-label">当前关键帧<span class="ed-subtle">${index+1} / ${list().length}</span></h2><div class="ed-inspector-scroll">${timeOpen?timePanel():''}${reviewActions?actionDetails+details:details+actionDetails}</div>${timeOpen?'':timePanel()}<div class="ed-inspector-section ed-preview-from">${button('从当前帧预览','preview-current',{icon:'play'})}</div></aside>`;
    }
    function timeline() {
      const all=list();
      const {times}=timeValues(all,modesFor(play));
      return `<section class="ed-panel ed-timeline" aria-label="关键帧帧带"><div class="ed-timeline-head"><h2>关键帧 <small>${all.length} 帧</small></h2><div class="ed-hstack">${iconButton('上一帧','previous','left',index===0)}${iconButton('下一帧','next','right',index===all.length-1)}<div class="ed-menu-anchor">${iconButton('管理当前帧','frame-menu','dots')}${frameMenu?`<div class="ed-popover"><button data-ed="insert">在当前帧后插入</button><button data-ed="duplicate">复制当前帧</button><button data-ed="earlier"${disabled(index===0)}>向前移动</button><button data-ed="later"${disabled(index===all.length-1)}>向后移动</button><button data-ed="delete"${disabled(all.length===1)}>删除当前帧</button></div>`:''}</div>${button('添加下一关键帧','add',{primary:true,icon:'plus'})}</div></div><div class="ed-strip">${all.map((frame,i)=>`<div class="ed-frame-tile${active(i===index)}"><button type="button" class="ed-frame-select" data-ed="frame:${i}" aria-label="第 ${i+1} 帧，${esc(textOf(frame))}" aria-current="${i===index?'step':'false'}"><div class="ed-frame-court">${courtFor(frame)}</div><span class="ed-tile-caption"><b>${String(i+1).padStart(2,'0')}</b><span>${esc(textOf(frame))}</span></span><span class="ed-frame-note">${frame.review?'待复核':modesFor(play)!=='auto'?`${numberText(times[i])} 秒`:frame.actions.length?`${frame.actions.length} 个已确认动作`:i===0?'开场':'待编排'}</span></button></div>`).join('')}<button type="button" class="ed-add-tile" data-ed="add">＋ 下一关键帧</button></div></section>`;
    }
    function dialog() {
      if (!modal) return '';
      let body='';
      if (modal==='setup') {
        body=`<h2 id="ed-dialog-title">开始画战术</h2><p>选择场型。你可以在画板上继续调整进攻方向。</p><div class="ed-court-choice"><button type="button" data-ed="setup-court:half" class="${active(selectedCourt==='half')}" aria-pressed="${selectedCourt==='half'}">${shortCourt('half')}半场</button><button type="button" data-ed="setup-court:full" class="${active(selectedCourt==='full')}" aria-pressed="${selectedCourt==='full'}">${shortCourt('full')}全场</button></div>${selectedCourt==='full'?`<label class="ed-field">进攻篮筐<select data-field="setup-direction"><option value="right"${selectedDirection==='right'?' selected':''}>右端</option><option value="left"${selectedDirection==='left'?' selected':''}>左端</option></select></label>`:''}<div class="ed-modal-actions">${button('取消','back')}${button('开始布阵','begin',{primary:true})}</div>`;
      } else if (modal==='branch') {
        body=`<h2 id="ed-dialog-title">新增防守情景</h2><p>从第 ${index+1} 帧「${esc(textOf(current()))}」分岔，沿用此前的十人站位、动作与球权。</p><form data-edform="branch"><label class="ed-field">情景名称<input name="branchName" required maxlength="24" placeholder="例如 绕后后外线出手" value="${esc(branchName)}"></label>${notice?`<div class="ed-notice error">${esc(notice)}</div>`:''}<div class="ed-modal-actions">${button('取消','close-modal')}<button type="submit" class="ed-button primary">创建情景</button></div></form>`;
      } else {
        const e=saveForm.errors;
        body=`<h2 id="ed-dialog-title">保存战术</h2><p>正式保存后，可在「我的战术」打开回放和三种版本。</p><form data-edform="save" novalidate><label class="ed-field">战术名称<input name="title" maxlength="48" aria-required="true" aria-invalid="${!!e.title}" placeholder="例如 本队挡拆应对" value="${esc(saveForm.title)}">${e.title?`<span class="ed-field-error">${e.title}</span>`:''}</label><label class="ed-field">分类<select name="category" aria-required="true" aria-invalid="${!!e.category}"><option value="">请选择分类</option>${[...new Set([...PL.categories,saveForm.category].filter(Boolean))].map((item)=>`<option value="${esc(item)}"${item===saveForm.category?' selected':''}>${esc(item)}</option>`).join('')}</select>${e.category?`<span class="ed-field-error">${e.category}</span>`:''}</label><label class="ed-field">标签（选填）<input name="tags" placeholder="用顿号分隔" value="${esc(saveForm.tags)}"></label>${e.failed||e.general?`<div class="ed-notice error" role="alert">${e.failed||e.general}</div>`:''}<div class="ed-modal-actions">${button('返回画板','close-modal')}<button type="submit" class="ed-button primary">${e.failed?'重试保存':'保存战术'}</button></div></form>`;
      }
      return `<div class="ed-overlay" data-dialog><section class="ed-modal" role="dialog" aria-modal="true" aria-labelledby="ed-dialog-title">${body}</section></div>`;
    }
    function render() {
      const oldStrip=root.querySelector('.ed-strip');
      if (oldStrip) frameScroll=oldStrip.scrollLeft;
      const before=root.ownerDocument.activeElement;
      const focusID=restoreFocus || (root.contains(before)?before.dataset.ed||'':'');
      const focusName=root.contains(before)?before.name:'';
      const focusField=root.contains(before)?before.dataset.field:'';
      const inspectorScroll=root.querySelector('.ed-inspector-scroll')?.scrollTop || 0;
      restoreFocus='';
      root.innerHTML=`<div class="pl-editor"><header class="ed-header"><div><nav class="ed-breadcrumb" aria-label="面包屑"><button type="button" data-ed="back">我的战术</button>${icon('right')}<span>关键帧编辑</span></nav><h1 class="ed-title">${esc(play.title || '未命名战术')}</h1></div><div class="ed-header-actions">${draftStarted?`<span class="ed-save-state${saveStatus.includes('失败')?' error':''}" role="status">${esc(saveStatus)}</span>${button('重试保存草稿','retry-draft',{hidden:saveStatus!=='草稿保存失败'})}`:''}${button('预览','preview',{icon:'play',disabled:!draftStarted})}${button('保存','save',{primary:true,icon:'save',disabled:!draftStarted})}</div></header>${notice&&modal!=='branch'?`<div class="ed-notice" role="status"><span>${esc(notice)}</span>${iconButton('关闭提示','dismiss-notice','close')}</div>`:''}<div class="ed-grid">${roster()}${stage()}${inspector()}</div>${timeline()}${dialog()}</div>`;
      root.querySelector('.ed-strip').scrollLeft=frameScroll;
      root.querySelector('.ed-inspector-scroll').scrollTop=inspectorScroll;
      const modalElement=root.querySelector('.ed-modal');
      if (modalElement) {
        const sameInput=focusName&&[...modalElement.querySelectorAll('[name]')].find((item)=>item.name===focusName);
        const sameControl=focusID&&[...modalElement.querySelectorAll('button[data-ed]')].find((item)=>item.dataset.ed===focusID);
        const validationField=modal==='save'&&Object.keys(saveForm.errors).length&&modalElement.querySelector('[aria-invalid=true]');
        (validationField || sameInput || sameControl || modalElement.querySelector(modal==='setup'?'button.active':'input'))?.focus({preventScroll:true});
      } else if(focusID) {
        [...root.querySelectorAll('button[data-ed]')].find((item)=>item.dataset.ed===focusID && !item.disabled && !item.hidden)?.focus({preventScroll:true});
      } else if (focusField) {
        [...root.querySelectorAll('[data-field]')].find((item)=>item.dataset.field===focusField)?.focus({preventScroll:true});
      }
    }
    function stagePoint(event) {
      const svg=root.querySelector('.ed-court svg');
      const matrix=svg?.getScreenCTM();
      if (!matrix) return null;
      const location=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
      const bounds=svg.viewBox.baseVal;
      return [Math.max(-4,Math.min(104,((location.x-bounds.x)/bounds.width)*100)),Math.max(-4,Math.min(104,((location.y-bounds.y)/bounds.height)*100))];
    }
    function pickPlayer(id) {
      if (activeTool==='ball') {
        if (isPlaced(id)) setBall(id);
        return;
      }
      if (pending?.type==='screen' && pending.options.includes(id)) {
        pending.chosen=id;
      } else if (composer && isPlaced(id)) {
        if (composer.kind==='pass' && composer.player && id!==composer.player && id[0]===composer.player[0]) composer.target=id;
        else composer.player=id;
      }
      selected=id;
      persist();
      render();
    }
    function switchScenario(id) {
      scenario=id;
      current();
      pending=null;
      composer=null;
      recentMover='';
      notice='';
      persist();
      render();
    }
    function setCourt(court,direction) {
      if (play.court===court && play.direction===direction) return;
      commit(()=>{
        play.court=court;
        play.direction=direction;
        const branches=play.scenarios?.map((item)=>item.frames) || [play.frames];
        const usesHoop=({kind})=>kind==='shot'||kind==='pullup'||kind==='rebound';
        for (const frames of branches) frames.forEach((frame,i)=>{
          frame.actions=frame.actions.map((action)=>usesHoop(action)?recalculateAction(action,frame,frames[i-1]):action);
          if (frame.ballAction && usesHoop(frame.ballAction)) {
            frame.ballAction=recalculateAction(frame.ballAction,frame,frames[i-1]);
          }
        });
        if (pending?.type==='suggestion') pending=null;
      });
    }
    function click(event) {
      if (event.target.matches('.ed-overlay') && modal!=='setup') {
        modal='';
        render();
        return;
      }
      const control=event.target.closest('[data-ed]');
      if (!control) {
        if (frameMenu && !event.target.closest('.ed-popover')) {frameMenu=false;render();}
        return;
      }
      const [key,value]=control.dataset.ed.split(':');
      switch (key) {
        case 'back':
          if (persist()) PL.go('personal');
          else {
            notice='草稿暂未写入浏览器。请重试保存，再返回「我的战术」。';
            render();
          }
          break;
        case 'retry-draft':
          if (persist()) notice='';
          render();
          break;
        case 'setup-court': selectedCourt=value; render(); break;
        case 'begin':
          draftStarted=true;
          draftChanged=true;
          play.court=selectedCourt;
          play.direction=selectedCourt==='full'?selectedDirection:'right';
          modal='';
          persist();
          render();
          root.querySelector('.ed-court')?.focus({preventScroll:true});
          break;
        case 'select': pickPlayer(value); break;
        case 'fill':
          commit(()=>{
            const defaults=PL.opening();
            for (const player of current().players) {
              if (player.placed!==false) continue;
              const source=defaults.find((item)=>item.id===player.id);
              Object.assign(player,{x:play.direction==='left'?100-source.x:source.x,y:source.y,placed:true});
            }
            touchNext();
          });
          break;
        case 'tool': selectTool(value); break;
        case 'court':
          setCourt(value,play.direction);
          break;
        case 'undo': undo(); break;
        case 'redo': undo(true); break;
        case 'previous': selectFrame(index-1); break;
        case 'next': selectFrame(index+1); break;
        case 'frame': selectFrame(Number(value)); break;
        case 'frame-menu': frameMenu=!frameMenu; render(); break;
        case 'add': case 'insert': case 'duplicate': addFrame(key); break;
        case 'earlier': case 'later': case 'delete': alterFrames(key); break;
        case 'branch': notice=''; branchName=''; modal='branch'; render(); break;
        case 'candidate': pending.chosen=value; selected=value; render(); break;
        case 'confirm-screen': screen(pending.chosen,pending.handler,pending.defender,pending.actionIndex); break;
        case 'cancel-action': pending=null; composer=null; activeTool='move'; render(); break;
        case 'review-done': commit(()=>{current().review=false;}); break;
        case 'suggest-preview': pending.preview=!pending.preview; render(); break;
        case 'confirm-suggest': applyAction(pending.action); break;
        case 'suggest-manual': {
          const item=pending.action;
          initComposer(item.kind);
          composer.player=item.player;
          composer.landing=item.landing || '';
          render();
          break;
        }
        case 'edit-action': initComposer(current().actions[Number(value)].kind,Number(value)); render(); break;
        case 'remove-action': removeAction(Number(value)); break;
        case 'action-draw': composer.draw=!composer.draw; render(); break;
        case 'action-clear': composer.waypoints=[]; render(); break;
        case 'action-preview': composer.preview=!composer.preview; render(); break;
        case 'suggest-route':
          composer.kind=value;
          composer.draw=false;
          composer.preview=true;
          render();
          break;
        case 'confirm-action': applyAction(buildAction(composer.kind,composer.player,composer.target,composer.waypoints,composer.landing),composer.actionIndex); break;
        case 'time-toggle': timeOpen=!timeOpen; render(); break;
        case 'time-mode': commit(()=>{play.timeMode=value;}); break;
        case 'preview': preview(false); break;
        case 'preview-current': preview(true); break;
        case 'save': showSave(); break;
        case 'close-modal': restoreFocus=modal==='save'?'save':'branch'; modal=''; render(); break;
        case 'dismiss-notice': notice=''; render(); break;
      }
    }
    function change(event) {
      const control=event.target;
      if (!control.matches('select[data-field]')) return;
      const value=control.value;
      switch (control.dataset.field) {
        case 'setup-direction': selectedDirection=value; break;
        case 'direction': setCourt(play.court,value); break;
        case 'scenario': switchScenario(value); break;
        case 'set-ball': setBall(value||null); break;
        case 'screen-handler':
          pending.handler=value;
          if (pending.chosen===value) pending.chosen=null;
          pending.options=offense.filter((id)=>id!==value && isPlaced(id));
          pending.defender=value && isPlaced(`d${value.slice(1)}`)?`d${value.slice(1)}`:'';
          render();
          break;
        case 'screen-defender': pending.defender=value; render(); break;
        case 'action-kind': composer.kind=value; composer.landing=''; composer.draw=false; render(); break;
        case 'action-player':
          composer.player=value;
          if (!value || value===composer.target || composer.target[0]!==value[0]) composer.target='';
          render();
          break;
        case 'action-target': composer.target=value; render(); break;
        case 'action-landing': composer.landing=value; if (composer.preview) render(); break;
      }
    }
    function updateTimeInline() {
      const {times,errors}=timeValues(list(),modesFor(play));
      root.querySelectorAll('.ed-clock-row input').forEach((input)=>{
        const rowIndex=Number(input.dataset.field.split(':')[1]);
        const error=errors[rowIndex];
        const errorId=`ed-time-error-${rowIndex}`;
        let label=input.parentElement.querySelector('.ed-field-error');
        input.setAttribute('aria-invalid',String(!!error));
        if (error) {
          if (!label) {
            label=document.createElement('span');
            label.id=errorId;
            label.className='ed-field-error';
            input.parentElement.append(label);
          }
          label.textContent=error;
          input.setAttribute('aria-describedby',errorId);
        } else {
          label?.remove();
          input.removeAttribute('aria-describedby');
        }
      });
      root.querySelector('.ed-use-time').textContent=`演示 ${numberText(times.at(-1)||0)} 秒`;
      root.querySelectorAll('.ed-frame-note').forEach((caption,i)=>{if (!list()[i].review) caption.textContent=`${numberText(times[i])} 秒`;});
    }
    function input(event) {
      const control=event.target;
      const key=control.dataset.field;
      if (control.closest('[data-edform="save"]') && control.name) {
        saveForm[control.name]=control.value;
        return;
      }
      if (control.name==='branchName') {
        branchName=control.value;
        return;
      }
      if (!key || !['title','note'].includes(key) && !key.startsWith('time:')) return;
      if (!control.dataset.edHistory) {
        pushHistory();
        control.dataset.edHistory='true';
        const undoButton=root.querySelector('[data-ed="undo"]');
        const redoButton=root.querySelector('[data-ed="redo"]');
        if (undoButton) undoButton.disabled=false;
        if (redoButton) redoButton.disabled=true;
      }
      draftChanged=true;
      if (key==='title' || key==='note') {
        current()[key]=control.value;
        if (key==='title') {
          root.querySelector('.ed-frame-current span').textContent=textOf(current());
          root.querySelector('.ed-frame-tile.active .ed-tile-caption span').textContent=textOf(current());
        }
      } else {
        const rowIndex=Number(key.split(':')[1]);
        const raw=control.value.trim();
        const value=timeNumber(raw);
        list()[rowIndex][modesFor(play)]=!raw?null:Number.isFinite(value)?value:control.value;
        updateTimeInline();
      }
      persist();
    }
    function submit(event) {
      const form=event.target;
      if (!form.dataset.edform) return;
      event.preventDefault();
      const values=new FormData(form);
      if (form.dataset.edform==='save') {
        saveForm.title=String(values.get('title')||'');
        saveForm.category=String(values.get('category')||'');
        saveForm.tags=String(values.get('tags')||'');
        save();
      } else createBranch(String(values.get('branchName')||''));
    }
    function pointerDown(event) {
      const court=event.target.closest('.ed-court');
      if (!court || event.button!==0 || modal) return;
      const playerNode=event.target.closest('[data-player]');
      const id=playerNode?.dataset.player;
      drag={id,node:playerNode,original:playerNode?.getAttribute('transform')||'',x:event.clientX,y:event.clientY,court,pointer:event.pointerId,moved:false,start:stagePoint(event)};
      court.setPointerCapture(event.pointerId);
    }
    function pointerMove(event) {
      if (!drag || drag.pointer!==event.pointerId || !drag.id || activeTool!=='move') return;
      if (Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<4&&!drag.moved) return;
      const location=stagePoint(event);
      if (!location || !drag.start) return;
      drag.moved=true;
      drag.court.classList.add('dragging');
      const bounds=drag.court.querySelector('svg').viewBox.baseVal;
      drag.node.setAttribute('transform',`translate(${(location[0]-drag.start[0])*bounds.width/100} ${(location[1]-drag.start[1])*bounds.height/100}) ${drag.original}`);
    }
    function pointerUp(event) {
      if (!drag || drag.pointer!==event.pointerId) return;
      const previous=drag;
      drag=null;
      const location=stagePoint(event);
      if (event.type==='pointercancel') {render();return;}
      if (previous.moved && location && previous.start) {
        const initial=coordinates(current(),previous.id);
        const moved=[initial[0]+location[0]-previous.start[0],initial[1]+location[1]-previous.start[1]].map((value)=>Math.max(-4,Math.min(104,value)));
        movePlayer(previous.id,moved);
      } else if (composer?.draw && location) {
        composer.waypoints.push(location);
        composer.preview=true;
        render();
      } else if (previous.id) {
        pickPlayer(previous.id);
      } else if (selected && !isPlaced(selected) && location) {
        movePlayer(selected,location);
      } else if (!pending && !composer && selected && activeTool==='move') {
        selected='';
        persist();
        render();
      }
    }
    function dragStart(event) {
      const player=event.target.closest('[data-roster]');
      if (player && event.dataTransfer) {
        event.dataTransfer.setData('text/plain',player.dataset.roster);
        event.dataTransfer.effectAllowed='move';
      }
    }
    function dragOver(event) {
      if (event.target.closest('.ed-court')) event.preventDefault();
    }
    function drop(event) {
      if (!event.target.closest('.ed-court')) return;
      const id=event.dataTransfer?.getData('text/plain');
      const location=stagePoint(event);
      if (ids.includes(id)&&location) {
        event.preventDefault();
        activeTool='move';
        movePlayer(id,location);
      }
    }
    function keydown(event) {
      if (event.key==='Escape') {
        if (modal==='setup') {PL.go('personal');return;}
        if (modal || pending || composer || frameMenu) {
          restoreFocus=modal==='save'?'save':modal==='branch'?'branch':'';
          modal='';pending=null;composer=null;frameMenu=false;render();
        }
      }
      if (event.key==='Tab' && modal) {
        const controls=[...root.querySelectorAll('.ed-modal button:not(:disabled),.ed-modal input,.ed-modal select')];
        if (event.shiftKey && event.target===controls[0]) {event.preventDefault();controls.at(-1)?.focus();}
        if (!event.shiftKey && event.target===controls.at(-1)) {event.preventDefault();controls[0]?.focus();}
      }
      if (event.target.matches('input,textarea,select')) return;
      if ((event.metaKey||event.ctrlKey) && event.key.toLowerCase()==='z') {event.preventDefault();undo(event.shiftKey);return;}
      if (event.target.matches('.ed-court') && selected && event.key==='Enter' && !isPlaced(selected)) {
        event.preventDefault();
        const spot=PL.opening().find((player)=>player.id===selected);
        movePlayer(selected,[play.direction==='left'?100-spot.x:spot.x,spot.y]);
        root.querySelector('.ed-court')?.focus({preventScroll:true});
      }
      if (event.target.matches('.ed-court') && selected && isPlaced(selected) && /^Arrow/.test(event.key)) {
        event.preventDefault();
        const vectors={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
        const position=coordinates(current(),selected);
        movePlayer(selected,position.map((value,i)=>Math.max(-4,Math.min(104,value+vectors[event.key][i]*(event.shiftKey?4:1)))));
        root.querySelector('.ed-court')?.focus({preventScroll:true});
      }
    }
    const listeners = {click,change,input,submit,pointerdown:pointerDown,pointermove:pointerMove,pointerup:pointerUp,pointercancel:pointerUp,dragstart:dragStart,dragover:dragOver,drop,keydown};
    Object.entries(listeners).forEach(([type,handler])=>root.addEventListener(type,handler));
    render();
    return ()=>Object.entries(listeners).forEach(([type,handler])=>root.removeEventListener(type,handler));
  }
  PL.renderEditor=renderEditor;
})();
