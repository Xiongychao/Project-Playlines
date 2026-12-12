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
  const shotKinds = new Set(['shot','pullup','rebound']);
  const basketField = (kind) => kind==='rebound'?'start':'end';
  const eventKinds = {interception:'抢断',block:'封盖'};
  const draggableMarker = '[data-player],[data-inbound-anchor]';
  const samePoint = (a,b) => !!a && !!b && Math.hypot(a[0]-b[0],a[1]-b[1])<0.025;
  const sameData = (a,b) => JSON.stringify(a)===JSON.stringify(b);
  const limitPoint = (point, limit=104) => point.map((value)=>Math.max(100-limit,Math.min(limit,value)));
  const specialEvent = (frame) => frame?.ballEvent?.points?.length>=2 &&
    Object.hasOwn(eventKinds,frame.ballEvent.kind) ? frame.ballEvent : null;
  const eventBall = (event) => event.result==='possession' ? event.receiver || event.target : null;
  const pointText = (coordinates) => coordinates ? coordinates.map(numberText).join(', ') : '';
  function readPoint(value, limit = 104) {
    const parts = value.trim().split(/[,，]/).map(timeNumber);
    return parts.length===2 && parts.every((part)=>Number.isFinite(part) && part>=100-limit && part<=limit) ? parts : null;
  }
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
  const shortCourt = (court,direction='right') => PL.court({}, {court,direction,label:`${court==='full'?'全场':'半场'}球场示意`});
  function renderEditor(root, route) {
    let storedVersion = PL.draftVersion(route.id);
    const recent = route.snapshot;
    const compatible = !route.reload || recent?.draftPending || recent?.storedVersion === storedVersion;
    const restored = recent?.play?.id === route.id && compatible ? clone(recent) : null;
    const original = restored?.play || PL.getDraft(route.id);
    if (!original && !route.creating) return;
    let play = original || {id:route.id,title:'',category:'',tags:[],court:'half',direction:'right',description:'',side:'personal',frames:[initialFrame(false)],timeMode:'auto'};
    let scenario = restored?.scenario ?? play.editorScenario ?? play.scenarios?.[0]?.id ?? '';
    let index = restored?.index ?? play.editorFrame ?? 0;
    let selected = restored?.selected ?? play.editorSelection ?? '';
    let activeTool = restored?.activeTool ?? 'move';
    let pending = restored?.pending ?? null;
    let composer = restored?.composer ?? null;
    let timeOpen = restored?.timeOpen ?? false;
    let draftStarted = restored?.draftStarted ?? !!original;
    let modal = draftStarted ? '' : 'setup';
    let saveForm = null;
    let branchName = '';
    let frameMenu = false;
    let notice = restored?.notice ?? '';
    let saveStatus = restored?.saveStatus ?? (original && !PL.hasDraft(play.id) ? '正式版本' : '草稿已保存');
    let draftChanged = restored?.draftChanged ?? false;
    let draftPending = restored?.draftPending ?? false;
    let recentMover = restored?.recentMover ?? '';
    let drag = null;
    let selectedDirection = restored?.selectedDirection ?? play.direction ?? 'right';
    let selectedCourt = restored?.selectedCourt ?? play.court ?? 'half';
    let historyStack = restored?.historyStack ?? [];
    let futureHistory = restored?.futureHistory ?? [];
    let frameScroll = restored?.frameScroll ?? 0;
    let inspectorScroll = restored?.inspectorScroll ?? 0;
    let restoreFocus = '';
    let leaveRequest = null;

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
    function pageSnapshot() {
      return {
        ...snapshot(),historyStack:clone(historyStack),futureHistory:clone(futureHistory),
        draftStarted,draftChanged,draftPending,storedVersion,saveStatus,notice,selectedCourt,selectedDirection,
        frameScroll:root.querySelector('.ed-strip')?.scrollLeft ?? frameScroll,
        inspectorScroll:root.querySelector('.ed-inspector-scroll')?.scrollTop ?? inspectorScroll
      };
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
        storedVersion=PL.draftVersion(play.id);
        draftPending=false;
        saveStatus='草稿已保存';
      } catch {
        if (!draftPending) return true;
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
    function leave(proceed, cancel) {
      if (leaveRequest) return false;
      if (!draftPending || persist()) {
        proceed();
        return true;
      }
      leaveRequest={proceed,cancel,trigger:root.ownerDocument.activeElement};
      render();
      return false;
    }
    function continueEditing() {
      const request=leaveRequest;
      leaveRequest=null;
      request.cancel?.();
      render();
      if (request.trigger?.isConnected) request.trigger.focus({preventScroll:true});
    }
    function retryLeave() {
      if (!leaveRequest || !persist()) return;
      const {proceed}=leaveRequest;
      leaveRequest=null;
      proceed();
    }
    function commit(operation, redraw = true) {
      pushHistory();
      draftChanged=draftPending=true;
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
      draftChanged=draftPending=true;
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
    function basketMode(action, court=play.court, direction=play.direction) {
      return PL.courtGoal(action,{court,direction});
    }
    function anchorsFor(action, frame, previous, court=play.court, direction=play.direction) {
      const {kind,player,target,points=[]}=action;
      const oldStart=coordinates(previous,player);
      const oldEnd=coordinates(frame,player);
      const matchesPlayer=(point)=>{
        if (samePoint(point,oldEnd)) return 'arrival';
        if (samePoint(point,oldStart)) return 'departure';
        return 'fixed';
      };
      const bound={start:'fixed',end:'fixed',curve:'fixed'};
      if (kind==='pass') {
        bound.start=samePoint(points[0],oldStart)?'departure':matchesPlayer(points[0]);
        if (samePoint(points.at(-1),coordinates(frame,target))) bound.end='receiver';
      } else if (routeKinds.has(kind)) {
        bound.start=samePoint(points[0],oldStart)?'departure':matchesPlayer(points[0]);
        bound.end=matchesPlayer(points.at(-1));
      } else if (kind==='boxout') {
        bound.end=matchesPlayer(action.at || points.at(-1));
      } else if (shotKinds.has(kind)) {
        const basket=basketMode(action,court,direction)==='fixed'?'fixed':'basket';
        if (kind==='rebound') {
          bound.start=basket;
          bound.end=matchesPlayer(points.at(-1));
        } else {
          bound.start=matchesPlayer(points[0]);
          bound.end=basket;
        }
        if (points.length===2 && samePoint(action.control,ballisticCurve(points[0],points[1]))) bound.curve='automatic';
      }
      return {...bound,...action.anchors};
    }
    function actionGeometry(action, frame, previous, anchors=anchorsFor(action,frame,previous), bindBasket=false) {
      const points=(action.points||[]).slice();
      if (!points.length) return action;
      const locations={
        arrival:coordinates(frame,action.player),
        departure:coordinates(previous,action.player) || coordinates(frame,action.player),
        receiver:coordinates(frame,action.target)
      };
      points[0]=locations[anchors.start] || points[0];
      points[points.length-1]=locations[anchors.end] || points.at(-1);
      const bound=bindBasket?PL.resolveCourtAction({...action,points,anchors},{court:play.court,direction:play.direction}):{...action,points};
      const control=anchors.curve==='automatic' && bound.points.length===2 &&
        (!samePoint(points[0],action.points[0]) || !samePoint(points.at(-1),action.points.at(-1)))
        ? ballisticCurve(bound.points[0],bound.points[1]) : bound.control;
      const result={...bound};
      if (action.at && anchors.end!=='fixed') result.at=bound.points.at(-1);
      if (control) result.control=control;
      return result;
    }
    function recalculateAction(action, frame, previous, before, beforePrevious, oldCourt, oldDirection) {
      if (action.kind==='screen') {
        const oldScreener=coordinates(before,action.player);
        const newScreener=coordinates(frame,action.player);
        if (!oldScreener || !newScreener) return action;
        const oldPosition=screenPosition(oldScreener,coordinates(before,action.target),coordinates(before,action.defender));
        const original=action.at || action.points?.[0];
        if (!samePoint(original,oldPosition.points[0])) {
          if (!samePoint(original,oldScreener) || samePoint(original,newScreener)) return action;
          return action.at?{...action,at:newScreener}:{...action,points:[newScreener]};
        }
        const next=screenPosition(newScreener,coordinates(frame,action.target),coordinates(frame,action.defender));
        return {...action,...next,angle:action.angle===undefined || Math.abs(action.angle-oldPosition.angle)<0.1?next.angle:action.angle};
      }
      const anchors=anchorsFor(action,before,beforePrevious,oldCourt,oldDirection);
      const candidate=actionGeometry(action,frame,previous,anchors);
      return sameData(candidate,action)?action:{...candidate,anchors};
    }

    function previousFrames() {
      const snapshot=historyStack.at(-1);
      return snapshot?.play.scenarios?.find((item)=>item.id===scenario)?.frames || snapshot?.play.frames || [];
    }
    function eventAnchors(event,frame,previous) {
      if (event.anchors) return event.anchors;
      const start=event.points[0];
      return {
        start:samePoint(start,coordinates(previous,event.from))?'departure':
          samePoint(start,coordinates(frame,event.from))?'arrival':'fixed',
        contact:samePoint(event.points.at(-1),coordinates(frame,event.target))?'interceptor':'fixed'
      };
    }
    function recalculateEvent(event,frame,previous,before,beforePrevious) {
      const anchors=eventAnchors(event,before,beforePrevious);
      const start=anchors.start==='departure'?coordinates(previous,event.from):
        anchors.start==='arrival'?coordinates(frame,event.from):null;
      const contact=anchors.contact==='interceptor'?coordinates(frame,event.target):null;
      const points=[start || event.points[0],...event.points.slice(1,-1),contact || event.points.at(-1)];
      if (sameData(points,event.points)) return event;
      return {...event,points,anchors,...(event.after?.length?{after:[points.at(-1),...event.after.slice(1)]}:{})};
    }
    function reviewGeometry(frames, frameIndex, playerId) {
      const frame=frames[frameIndex];
      if (!frame) return;
      const affects=(action)=> !playerId || [action.player,action.target,action.defender].includes(playerId);
      const previous=frames[frameIndex-1];
      const original=previousFrames();
      const previousIndex=original.findIndex(({id})=>id===frame.id);
      const before=original[previousIndex] || frame;
      const beforePrevious=previousIndex>=0?original[previousIndex-1]:previous;
      if (frame.actions.some(affects)) {
        const revised=frame.actions.map((action)=>affects(action)?recalculateAction(action,frame,previous,before,beforePrevious):action);
        if (playerId && !sameData(frame.actions,revised)) markAuthoredReview(frame);
        frame.actions=revised;
        frame.review=true;
      }
      if (frame.ballAction && affects(frame.ballAction)) {
        frame.ballAction=recalculateAction(frame.ballAction,frame,previous,before,beforePrevious);
        frame.review=true;
      }
      const event=specialEvent(frame);
      if (event && (!playerId || [event.from,event.target,event.receiver].includes(playerId))) {
        const revised=recalculateEvent(event,frame,previous,before,beforePrevious);
        if (revised!==event) {
          frame.ballEvent=revised;
          markAuthoredReview(frame);
        }
        frame.review=true;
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
          for (const field of ['ballAction','ballEvent','flying','motionActions','trigger','reviewNote']) delete duplicate[field];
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
        if (later.ballManuallySet || later.ball!==oldBall || later.ballAction || later.ballEvent || later.actions.some(({kind})=>flightKinds.has(kind))) break;
        later.ball=id;
        if (play.caseRef) markAuthoredReview(later);
      }
    }
    function setBall(id) {
      commit(()=>{
        const frame=current();
        updateBall(id,true);
        if(id) selected=id;
        if (frame.ballEvent || frame.ballAction || frame.actions.some(({kind})=>flightKinds.has(kind))) frame.review=true;
        if (specialEvent(list()[index+1]) || list()[index+1]?.ballEvent) touchNext();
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
    function proposedScreen(handler,defender,options,actionIndex=null,manual=false,chosen=null) {
      return {type:'screen',handler,defender,options,chosen,actionIndex,manual};
    }
    function screenPosition(screener,handler,defender) {
      if (!handler || !defender) return {at:undefined,points:[screener]};
      const marker=screener.map((coordinate,axis)=>coordinate+(defender[axis]-coordinate)*0.3);
      const angle=Math.atan2((defender[1]-handler[1])*.62,defender[0]-handler[0])*180/Math.PI;
      return {at:undefined,points:[marker],angle};
    }
    function finishAction() {
      pending=null;
      composer=null;
      notice='';
    }
    function markAuthoredReview(frame) {
      if (frame.note?.trim() || frame.trigger?.trim()) {
        frame.review=true;
        frame.reviewNote=true;
      }
    }
    function screen(id,handler,defender,actionIndex=null) {
      const frame=current();
      const spot=coordinates(frame,id);
      if (!spot || !isPlaced(handler) || !isPlaced(defender) || id===handler ||
        id[0]!==handler[0] || id[0]===defender[0]) return;
      const original=actionIndex===null?null:frame.actions[actionIndex];
      if (original && original.player===id && original.target===handler && original.defender===defender) {
        finishAction();
        render();
        return;
      }
      commit(()=>{
        const action={kind:'screen',team:'offense',player:id,target:handler,defender,
          ...screenPosition(spot,coordinates(frame,handler),coordinates(frame,defender)),
          label:`${nameOf(id)} 为 ${nameOf(handler)}设掩护，影响${nameOf(defender)}。`};
        updateAutoTitle(frame,action,original);
        if (original) {
          const previousAnchor=coordinates(frame,original.player);
          const previousSpot=previousAnchor?screenPosition(previousAnchor,coordinates(frame,original.target),coordinates(frame,original.defender)):null;
          const position=original.at || original.points?.[0];
          if (!samePoint(position,previousSpot?.points[0]) && !samePoint(position,previousAnchor)) {
            action.points=original.points;
            if (original.at) action.at=original.at;
          }
          if (original.angle!=null && previousSpot && Math.abs(original.angle-previousSpot.angle)>0.1) action.angle=original.angle;
          frame.actions[actionIndex]={...original,...action};
          markAuthoredReview(frame);
        } else frame.actions.push(action);
        finishAction();
        selected=id;
      });
    }
    function recognizeScreen(editIndex = null, manual=false) {
      activeTool='screen';
      composer=null;
      notice='';
      const frame=current();
      const previous=editIndex!==null?frame.actions[editIndex]:null;
      const handler=previous?.target || (frame.ball?.[0]==='o'?frame.ball:null);
      if (!handler && !manual) {
        notice='请先设置一位进攻球员持球。';
        activeTool='ball';
        render();
        return;
      }
      const defender=previous?.defender || (handler?`d${handler.slice(1)}`:'');
      const candidates=offense.filter((id)=>id!==handler && isPlaced(id));
      const nearest=candidates.filter((id)=>distance(coordinates(frame,id),coordinates(frame,defender))<=14);
      if (!previous && !manual && nearest.length===1 && !frame.actions.some(({kind})=>kind==='screen')) {
        screen(nearest[0],handler,defender);
        return;
      }
      const options=previous || manual?candidates:nearest.length?nearest:candidates;
      if (options.includes(recentMover)) options.unshift(...options.splice(options.indexOf(recentMover),1));
      pending=proposedScreen(handler || '',isPlaced(defender)?defender:'',options,editIndex,manual,previous?.player);
      render();
    }
    function selectTool(tool) {
      activeTool=tool;
      pending=null;
      composer=null;
      notice='';
      if (tool==='screen' || tool==='off-ball-screen') recognizeScreen(null,tool==='off-ball-screen');
      else {
        if (tool==='pass' || tool==='route') initComposer(tool==='pass'?'pass':'run');
        if (tool==='event') initEvent();
        render();
      }
    }
    function buildAction(kind,player,destination,waypoints,landing,goal=undefined) {
      const position=coordinates(current(),player);
      if (!position || !isPlaced(player)) return null;
      const origin=coordinates(prior(),player) || position;
      const base={kind,team:player[0]==='o'?'offense':'defense',player,points:[origin,...waypoints,position]};
      if (kind==='pass') {
        if (!destination || !isPlaced(destination) || destination===player || destination[0]!==player[0]) return null;
        return {...base,target:destination,points:[position,coordinates(current(),destination)],label:`${nameOf(player)}传球，${nameOf(destination)}接球。`};
      }
      if (shotKinds.has(kind)) {
        const basket=PL.fibaHoop(play.court,play.court==='full'&&['left','right'].includes(goal)?goal:play.direction);
        const points=kind==='rebound'?[basket,position]:[position,basket];
        const detail=kind==='rebound'?'抢下篮板并获得球权':kind==='pullup'?'干拔出手':'出手投篮';
        return {...base,goal:goal || 'default',points,control:ballisticCurve(...points),label:`${nameOf(player)}${detail}。`};
      }
      if (kind==='boxout') return {...base,points:[position],label:`${nameOf(player)}在当前站位卡位。`};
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
      const action=actionIndex==='legacy'?current().ballAction:actionIndex!==null ? current().actions[actionIndex] : null;
      if (action?.kind==='screen') {
        recognizeScreen(actionIndex);
        return;
      }
      const passing=['pass','shot','pullup'].includes(kind);
      const previousPoints=action?.points || [];
      composer={kind,player:action?.player || (passing?(prior()?.ball || currentBall()):selected) || '',
        target:action?.target || '',waypoints:previousPoints.slice(1,-1),landing:action?.landing || '',
        goal:action && shotKinds.has(kind)?basketMode(action):'default',actionIndex,preview:false,draw:false,
        geometry:{},source:action?clone(action):null};
      activeTool=passing?'pass':'route';
      pending=null;
    }
    function composedAction() {
      const {kind,player,target,waypoints,landing,goal,source,geometry}=composer;
      const built=buildAction(kind,player,target,waypoints,landing,goal);
      if (!built) return null;
      const basketChanged=source?.kind===kind && shotKinds.has(kind) && goal!==basketMode(source);
      if (source?.kind===kind) {
        const rolesChanged=player!==source.player || target!==(source.target || '');
        const pathChanged=!sameData(waypoints,(source.points || []).slice(1,-1));
        const landingChanged=landing!==(source.landing || '');
        if (!rolesChanged && !basketChanged && !pathChanged && !landingChanged && !Object.keys(geometry).length) return source;
        const anchors=anchorsFor(source,current(),prior());
        if (target!==(source.target || '') && kind==='pass') anchors.end='receiver';
        if (basketChanged) anchors[basketField(kind)]=goal==='fixed'?'fixed':'basket';
        Object.assign(built,{
          ...source,
          ...built,
          ...(shotKinds.has(kind)?{goal}:{}),
          points:[source.points[0],...waypoints,source.points.at(-1)],
          ...(source.control && {control:source.control}),
          label:rolesChanged || landingChanged?built.label:source.label
        });
        if (source.points.length===1) built.points=[source.points[0]];
        built.anchors=anchors;
      } else {
        built.anchors=anchorsFor(built,current(),prior());
        if (kind==='pass') built.anchors.start='arrival';
      }
      for (const field of Object.keys(geometry)) {
        const value=readPoint(geometry[field],field==='curve'?124:104);
        if (!value) return null;
        if (field==='curve') built.control=value;
        else built.points[field==='start'?0:built.points.length-1]=value;
        if (field==='end' && built.at) built.at=value;
        built.anchors[field]='fixed';
        if (shotKinds.has(kind) && field===basketField(kind)) built.goal='fixed';
      }
      return actionGeometry(built,current(),prior(),built.anchors,basketChanged);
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
    function recordedFlight(frame) {
      return frame.ballAction || frame.actions.find(({kind})=>flightKinds.has(kind));
    }
    function setFlight(frame,action) {
      if (!action) delete frame.ballEvent;
      else if (action.kind==='pass') frame.ballEvent={kind:'pass',from:action.player,target:action.target};
      else frame.ballEvent={kind:action.kind,from:action.player};
      updateBall(ballAfter(action),false);
    }
    function applyAction(action,actionIndex = null) {
      if (!action) return;
      const frame=current();
      const original=actionIndex==='legacy'?frame.ballAction:frame.actions[actionIndex];
      if (original && sameData(action,original)) {
        finishAction();
        render();
        return;
      }
      commit(()=>{
        const flight=flightKinds.has(action.kind);
        const duplicates=(item)=>flight ? flightKinds.has(item.kind) :
          routeKinds.has(action.kind) && routeKinds.has(item.kind) && item.player===action.player;
        const replacements=frame.actions.findIndex(duplicates);
        const previous=original || frame.actions[replacements];
        const replaceAt=Number.isInteger(actionIndex)?actionIndex:replacements;
        if (replaceAt>=0) frame.actions[replaceAt]=action;
        else frame.actions.push(action);
        frame.actions=frame.actions.filter((item)=>item===action || !duplicates(item));
        if (actionIndex==='legacy' || flight) delete frame.ballAction;
        if (flight || flightKinds.has(previous?.kind)) {
          if (specialEvent(frame) || previous && (previous.player!==action.player || previous.target!==action.target ||
            flightKinds.has(previous.kind) && !sameData(previous.points,action.points))) markAuthoredReview(frame);
          setFlight(frame,recordedFlight(frame));
          touchNext();
        } else if (previous && previous.player!==action.player) {
          markAuthoredReview(frame);
        }
        updateAutoTitle(frame,action,previous);
        finishAction();
        selected=action.player;
      });
    }
    function removeAction(actionIndex) {
      commit(()=>{
        const frame=current();
        let removed;
        if (actionIndex==='legacy') {
          removed=frame.ballAction;
          delete frame.ballAction;
        } else [removed]=frame.actions.splice(actionIndex,1);
        updateAutoTitle(frame,frame.actions.at(-1),removed);
        if (flightKinds.has(removed?.kind) && !specialEvent(frame)) {
          markAuthoredReview(frame);
          setFlight(frame,recordedFlight(frame));
          touchNext();
        }
        finishAction();
      });
    }

    function initEvent() {
      const source=specialEvent(current());
      const from=source?.from || prior()?.ball || currentBall() || '';
      const origin=source?.points[0] || coordinates(prior(),from) || coordinates(current(),from);
      const target=source?.target || (from && (from[0]==='o'?'d':'o')+from[1]);
      composer={type:'event',source:source?clone(source):null,kind:source?.kind || 'interception',from,target,
        origin:pointText(origin),impact:pointText(source?.points.at(-1) || coordinates(current(),target)),
        route:(source?.points || []).slice(1,-1).map(pointText).join('; '),control:pointText(source?.control),
        after:(source?.after || []).slice(1).map(pointText).join('; '),
        release:numberText((source?.release??0.2)*100),contact:numberText((source?.contact??0.8)*100),
        result:source?.result || 'possession',receiver:source?.receiver || '',intendedTarget:source?.intendedTarget || '',
        anchors:source?eventAnchors(source,current(),prior()):{start:'departure',contact:'interceptor'},preview:null};
      activeTool='event';
      pending=null;
      notice='';
    }
    function eventDetails() {
      const {kind,from,target,result,receiver,intendedTarget,source}=composer;
      if (!index || !isPlaced(from) || !isPlaced(target) || from[0]===target[0]) return null;
      if (receiver && !isPlaced(receiver) || intendedTarget && (!isPlaced(intendedTarget) || intendedTarget[0]!==from[0] || intendedTarget===from)) return null;
      const readRoute=(value)=>value.trim()?value.split(/[;；]/).map((point)=>readPoint(point)):[];
      const start=readPoint(composer.origin);
      const end=readPoint(composer.impact);
      const route=readRoute(composer.route);
      const after=readRoute(composer.after);
      const curve=composer.control.trim()?readPoint(composer.control,124):null;
      const release=timeNumber(composer.release)/100;
      const contact=timeNumber(composer.contact)/100;
      if (!start || !end || route.includes(null) || after.includes(null) || composer.control.trim() && !curve ||
        !(release>=0 && contact>release && contact<=1) || curve && route.length ||
        kind==='interception' && result!=='possession' || after.length && (contact===1 || result!=='loose')) return null;
      const editedPoint=(input,original)=>original && input===pointText(original)?original:readPoint(input,124);
      const oldRoute=(source?.points || []).slice(1,-1);
      const oldAfter=(source?.after || []).slice(1);
      const contactPoint=editedPoint(composer.impact,source?.points.at(-1));
      const points=[editedPoint(composer.origin,source?.points[0]),
        ...(source && composer.route===oldRoute.map(pointText).join('; ')?oldRoute:route),contactPoint];
      const event={...source,kind,from,target,points,release:source && composer.release===numberText(source.release*100)?source.release:release,
        contact:source && composer.contact===numberText(source.contact*100)?source.contact:contact,result};
      if (curve) event.control=editedPoint(composer.control,source?.control);
      else delete event.control;
      if (after.length) event.after=[contactPoint,...(source && composer.after===oldAfter.map(pointText).join('; ')?oldAfter:after)];
      else delete event.after;
      if (receiver && result==='possession') event.receiver=receiver;
      else delete event.receiver;
      if (intendedTarget && kind==='interception') event.intendedTarget=intendedTarget;
      else delete event.intendedTarget;
      if (!source || !sameData(source,event)) event.anchors=composer.anchors;
      return event;
    }
    function applyEvent() {
      const event=eventDetails();
      if (!event) return;
      const frame=current();
      const original=specialEvent(frame);
      if (original && sameData(original,event)) {
        finishAction();
        render();
        return;
      }
      commit(()=>{
        if (original || recordedFlight(frame)) markAuthoredReview(frame);
        frame.actions=frame.actions.filter(({kind})=>!flightKinds.has(kind));
        delete frame.ballAction;
        frame.ballEvent=event;
        updateBall(eventBall(event),false);
        touchNext();
        finishAction();
        selected=event.target;
      });
    }
    function removeEvent() {
      commit(()=>{
        const frame=current();
        markAuthoredReview(frame);
        frame.actions=frame.actions.filter(({kind})=>!flightKinds.has(kind));
        delete frame.ballAction;
        setFlight(frame,null);
        touchNext();
        finishAction();
      });
    }
    function transitionError(frames,index) {
      const frame=frames[index];
      const before=frames[index-1];
      const event=frame.ballEvent;
      if (!event) return '';
      if (!before) return '起始帧不能保留过渡球事件。请移除事件，或重新核对帧顺序。';
      if (specialEvent(frame)) {
        if (recordedFlight(frame)) return '同一过渡只能有一条球路线，请移除重复标注。';
        if (before.ball!==event.from) return `上一帧应由${nameOf(event.from)}持球，请核对球事件的出球人。`;
        if (frame.ball!==eventBall(event)) return '帧末球权与球事件的结果不一致，请重新确认球事件。';
        if (!coordinates(before,event.from) || !coordinates(frame,event.target) || event.receiver && !coordinates(frame,event.receiver) ||
          event.from[0]===event.target[0] || event.kind==='interception' && event.result!=='possession' ||
          !(event.release>=0 && event.contact>event.release && event.contact<=1) || !(event.points?.length>=2)) {
          return '请核对球事件的参与者、接触点及放球与接触时点。';
        }
      } else if (flightKinds.has(event.kind)) {
        const action=recordedFlight(frame);
        if (event.kind!=='rebound' && before.ball!==event.from) return `上一帧应由${nameOf(event.from)}持球，请核对出球人和帧顺序。`;
        const matchingKind=action?.kind===event.kind || event.kind==='shot' && action?.kind==='pullup';
        if (!matchingKind || action.player!==event.from || event.kind==='pass' &&
          (event.target!==action.target || event.target?.[0]!==event.from?.[0]) || ballAfter(action)!==frame.ball) {
          return '请核对球路、帧末球权与当前过渡的球事件。';
        }
      }
      return '';
    }
    function canPreview() {
      const inconsistent=list().findIndex((frame,i)=>!!transitionError(list(),i));
      if (inconsistent>=0) {
        index=inconsistent;
        finishAction();
        notice=`第 ${index+1} 帧需要核对。${transitionError(list(),index)}`;
        render();
        return false;
      }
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
    function preview(fromCurrent, trigger) {
      if (!canPreview()) return;
      PL.preview(timedPlay(play),{frameIndex:fromCurrent?index:0,scenario,trigger});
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
      const failedBranch=allLists.findIndex((frames)=>frames.some((frame,i)=>transitionError(frames,i) || frame.reviewNote));
      let failedFrame=-1;
      if (incomplete) errors.general='请在编排的各帧布置两队各 5 人。返回画板补齐站位。';
      else if (!hasMotion) errors.general='请添加下一关键帧，并编排至少一段可演示的变化。';
      else if (invalidTime) errors.general='有关键帧时间需要修正。返回画板展开「时间（选填）」。';
      else if (failedBranch>=0) {
        const frames=allLists[failedBranch];
        failedFrame=frames.findIndex((frame,i)=>transitionError(frames,i) || frame.reviewNote);
        const branchName=play.scenarios?.[failedBranch]?.name;
        errors.general=`${branchName?`情景「${branchName}」的`:''}第 ${failedFrame+1} 帧需要核对。${transitionError(frames,failedFrame) || '动作已变更，请核对作者讲解或触发说明。'}`;
      }
      saveForm.errors=errors;
      if (Object.keys(errors).length) {
        if (failedFrame>=0) {
          if (play.scenarios?.length) scenario=play.scenarios[failedBranch].id;
          index=failedFrame;
          finishAction();
          persist();
        }
        render();
        return;
      }
      play.title=saveForm.title.trim();
      play.category=saveForm.category;
      play.tags=[...new Set(saveForm.tags.split(/[,，、]/).map((tag)=>tag.trim()).filter(Boolean))];
      draftChanged=draftPending=true;
      const draftSaved=persist();
      const formal=timedPlay(editablePlay());
      try {
        PL.saveFormal(formal);
        storedVersion=PL.draftVersion(play.id);
      } catch {
        saveForm.errors={failed:draftSaved
          ? '保存暂未完成。草稿和之前的正式版本仍可访问。'
          : '保存暂未完成。当前改动已保留在画板，请重试。'};
        render();
        return;
      }
      play=formal;
      draftChanged=draftPending=false;
      saveStatus='正式版本';
      modal='';
      PL.toast('战术已保存');
      PL.go('personal',{}, {savedId:play.id,bypass:true});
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
    function pickPointButton(label,key) {
      const choosing=composer.pickPoint===key;
      return `<button type="button" class="ed-button${active(choosing)}" data-ed="pick-point:${key}" aria-pressed="${choosing}" aria-label="在画板选择${label}">${choosing?'取消选点':'在画板选点'}</button>`;
    }
    function roster() {
      const teams=[['进攻',offense],['防守',defense]];
      const tools=[['move','选择／移动','move'],['ball','设持球','ball'],['screen','挡拆','screen'],
        ['off-ball-screen','新增无球掩护','screen'],['pass','传球与投篮','pass'],['route','路线与其他动作','route']];
      if (index) tools.push(['event','抢断与封盖','ball']);
      return `<section class="ed-panel ed-tools" aria-label="球员与工具"><h2 class="ed-panel-label">球员${`<span class="ed-subtle">${current().players.filter((p)=>p.placed!==false).length} / 10</span>`}</h2><div class="ed-panel-body">${teams.map(([label,team])=>`<div class="ed-roster-block"><span class="ed-subtle">${label}</span><div class="ed-roster-group">${team.map((id)=>`<button type="button" class="ed-chip-player${active(selected===id)}${isPlaced(id)?'':' unplaced'}" data-ed="select:${id}" data-roster="${id}" draggable="true" aria-label="${nameOf(id)}${isPlaced(id)?'':'，未上场'}${currentBall()===id?'，持球':''}" title="${nameOf(id)}${isPlaced(id)?'':'，未上场'}">${token(id,currentBall()===id)}</button>`).join('')}</div></div>`).join('')}${current().players.some((player)=>player.placed===false) ? `<div class="ed-roster-fill">${button('套用开场站位','fill')}</div>`:''}</div><div class="ed-tool-region"><h2 class="ed-panel-label">战术工具</h2><div class="ed-tool-list ed-panel-body">${tools.map(([id,label,glyph])=>`<button type="button" class="ed-tool${active(activeTool===id)}" data-ed="tool:${id}" aria-pressed="${activeTool===id}">${icon(glyph)}${label}</button>`).join('')}</div></div></section>`;
    }
    function stage() {
      const frame=current();
      const previewed=pending?.preview?pending.action:composer?.preview && composer.type!=='event'?composedAction():null;
      let visualFrame=previewed?{...frame,actions:[previewed],ballEvent:null,ballAction:null}:frame;
      const event=composer?.type==='event' && composer.preview && eventDetails();
      if (event) {
        const times={release:Math.max(0,event.release-0.02),flight:(event.release+event.contact)/2,
          contact:event.contact,end:1};
        const end={...frame,duration:1,ball:eventBall(event),ballEvent:event,ballAction:null,
          actions:frame.actions.filter(({kind})=>!flightKinds.has(kind))};
        visualFrame=PL.makeTimeline({timeMode:'duration',court:play.court,direction:play.direction},[prior(),end]).at(times[composer.preview]).frame;
      }
      const count=frame.players.filter((p)=>p.placed!==false).length;
      const placing=!!(composer?.draw || composer?.pickPoint);
      const hint=composer?.pickPoint?'点击球场设置所选坐标。':activeTool==='ball'?'点击球员设置球权。':composer?.draw?'点击球场补画经过点，完成后在动作面板确认。':activeTool==='screen'&&pending?.type==='screen'?'点击球场候选或使用动作面板名单。':count<10?'从名单拖入球员，或选中后点击球场放置。':'拖动球员调整站位。';
      return `<section class="ed-stage" aria-label="战术画板"><div class="ed-panel"><div class="ed-stage-head"><div class="ed-frame-current"><b class="ed-frame-index">第 ${index+1} 帧</b><span>${esc(textOf(frame))}</span></div><div class="ed-hstack">${button('半场','court:half',{active:play.court==='half'})}${button('全场','court:full',{active:play.court==='full'})}<span class="ed-split"></span>${iconButton('撤销','undo','undo',!historyStack.length)}${iconButton('重做','redo','redo',!futureHistory.length)}</div></div><div class="ed-court" data-tool="${placing?'point':activeTool}" tabindex="0" aria-label="球场。可选中球员后按 Enter 使用默认站位">${courtFor(visualFrame,{selected,candidates:pending?.type==='screen'?pending.options:[]})}</div><div class="ed-stage-foot"><span>${hint}</span>${play.court==='full'?`<label class="ed-direction">进攻篮筐 <select data-field="direction" aria-label="进攻篮筐"><option value="right"${play.direction!=='left'?' selected':''}>右端</option><option value="left"${play.direction==='left'?' selected':''}>左端</option></select></label>`:`<span>朝 ${play.direction==='left'?'左':'右'} 篮进攻</span>`}</div></div><div class="ed-offcourt"><div class="ed-branch-controls"><span class="ed-subtle">防守情景</span>${play.scenarios?.length?`<select aria-label="防守情景" data-field="scenario">${play.scenarios.map((item)=>`<option value="${esc(item.id)}"${item.id===scenario?' selected':''}>${esc(item.name)}</option>`).join('')}</select>`:'<span class="ed-subtle">主情景</span>'}</div>${button('新增防守情景','branch',{icon:'branch'})}</div></section>`;
    }
    function participant(id,role) {
      return id?`<div class="ed-participant">${token(id)}<span>${nameOf(id)}</span><small>${role}</small></div>`:'';
    }
    function playerOptions(options,value) {
      return `<option value="">请选择球员</option>${options.map((id)=>`<option value="${id}"${id===value?' selected':''}>${nameOf(id)}</option>`).join('')}`;
    }
    function roleChooser() {
      const item=pending;
      const choices=current().actions.map((action,index)=>action.kind==='screen'?[action,index]:null).filter(Boolean);
      const replace=choices.length && item.actionIndex===null?`<label class="ed-field">现有掩护<select data-field="screen-replace"><option value="">保留现有并新增</option>${choices.map(([action,index])=>`<option value="${index}">${esc(actionSummary(action))}</option>`).join('')}</select></label>`:'';
      return `<div class="ed-action-card warn"><strong>${item.manual?'新增无球掩护':'确认掩护参与者'}</strong><p>${item.manual?'选择掩护人、受益者和被阻挡的防守人。':item.options.length>1?'有多个掩护候选。选择掩护人后确认。':'场上关系未确定。选择动作参与者后确认。'}</p><div class="ed-player-choices" aria-label="掩护人候选">${item.options.map((id)=>`<button type="button" class="ed-chip-player${active(item.chosen===id)}" data-ed="candidate:${id}" aria-pressed="${item.chosen===id}" title="${nameOf(id)}" aria-label="${nameOf(id)}">${token(id)}</button>`).join('')||'<span class="ed-subtle">先放置掩护球员</span>'}</div><label class="ed-field">被掩护人<select data-field="screen-handler">${playerOptions(offense.filter(isPlaced),item.handler)}</select></label><label class="ed-field">对应防守人<select data-field="screen-defender">${playerOptions(defense.filter(isPlaced),item.defender)}</select></label>${replace}<div class="ed-hstack">${button('确认掩护','confirm-screen',{primary:true,disabled:!item.chosen||!item.handler||!item.defender||item.chosen===item.handler})}${button('取消','cancel-action')}</div></div>`;
    }
    function suggestion() {
      const item=pending;
      return `<div class="ed-action-card warn"><strong>建议${actions[item.action.kind]}${item.action.landing?'到'+item.action.landing:''}</strong><p>${esc(actionSummary(item.action))}</p><div class="ed-hstack">${button(item.preview?'关闭动作预览':'预看动作','suggest-preview')}${button('确认建议','confirm-suggest',{primary:true})}${button('手动选择','suggest-manual')}</div></div>`;
    }
    function composeCard() {
      const {kind,player,target,landing,draw,preview:showPreview,goal,source,geometry}=composer;
      const displayedGoal=geometry[basketField(kind)]!==undefined?'fixed':goal;
      const canPaint=!['pass','shot','pullup','boxout','rebound'].includes(kind);
      const kinds=activeTool==='pass'?['pass','shot','pullup']:['run','dribble','defend','over','under','roll','pop','stepback','baseline','boxout','rebound'];
      const recommendation=routeSuggestion();
      const valid=!!composedAction();
      const displayed=source?.kind===kind?source:buildAction(kind,player,target,composer.waypoints,landing,goal);
      const geometryLabel=(label,key,point)=>`<div class="ed-point-field"><label class="ed-field">${label} x,y<input data-field="action-fixed-${key}" data-original="${esc(pointText(point))}" value="${esc(geometry[key]??pointText(point))}" inputmode="text" placeholder="x,y"></label>${pickPointButton(label,key)}</div>`;
      const locationFields=displayed?.points?.length>1?`<details class="ed-geometry-details"${Object.keys(geometry).length || composer.pickPoint?' open':''}><summary>起点、终点与曲线</summary>${geometryLabel('起点','start',displayed.points[0])}${geometryLabel('终点','end',displayed.points.at(-1))}${shotKinds.has(kind)?geometryLabel('曲线控制点','curve',displayed.control):''}</details>`:'';
      return `<div class="ed-action-card"><strong>${composer.actionIndex!==null?'修改动作':'标注动作'}</strong>
        <label class="ed-field">动作<select data-field="action-kind">${kinds.map((id)=>`<option value="${id}"${kind===id?' selected':''}>${actions[id]}</option>`).join('')}</select></label>
        <label class="ed-field">${kind==='pass'?'出球人':'执行球员'}<select data-field="action-player">${playerOptions(ids.filter(isPlaced),player)}</select></label>
        ${kind==='pass'?`<label class="ed-field">接球人<select data-field="action-target">${playerOptions(ids.filter((id)=>isPlaced(id) && player && id!==player && id[0]===player[0]),target)}</select></label>`:''}
        ${shotKinds.has(kind) && play.court==='full'?`<label class="ed-field">动作篮筐<select data-field="action-goal">${[['default','默认进攻篮筐'],['left','固定左端'],['right','固定右端'],['fixed','固定坐标']].map(([id,label])=>`<option value="${id}"${displayedGoal===id?' selected':''}${id==='fixed' && displayedGoal!==id?' hidden':''}>${label}</option>`).join('')}</select></label>`:''}
        ${['roll','pop'].includes(kind)?`<label class="ed-field">落点说明<select data-field="action-landing"><option value="">使用场上站位</option>${(kind==='roll'?['高位','低位','禁区','篮下']:['外线','底角','侧翼']).map((item)=>`<option${landing===item?' selected':''}>${item}</option>`).join('')}</select></label>`:''}
        ${canPaint?`<div class="ed-hstack">${button(draw?'完成途经点':'补画途经点','action-draw',{active:draw,disabled:!player})}${composer.waypoints.length?button('清空途经点','action-clear'):''}</div>`:''}
        ${recommendation?`<div class="ed-route-suggestion"><span>路线经过短墙的${recommendation==='under'?'靠篮侧':'持球侧'}。</span>${button(`使用「${actions[recommendation]}」`,`suggest-route:${recommendation}`)}</div>`:''}
        ${locationFields}
        <div class="ed-hstack">${button(showPreview?'关闭预览':'预看动作','action-preview',{disabled:!valid})}${button('确认动作','confirm-action',{primary:true,disabled:!valid})}${button('取消','cancel-action')}</div></div>`;
    }
    function eventCard() {
      const {kind,from,target,result,receiver,intendedTarget,preview,source}=composer;
      const field=(label,name,mode='text')=>`<label class="ed-field">${label}<input data-field="event-${name}" inputmode="${mode}" value="${esc(composer[name])}" spellcheck="false"></label>`;
      const pointField=(label,name)=>`<div class="ed-point-field">${field(`${label} x,y`,name)}${pickPointButton(label,name)}</div>`;
      const valid=!!eventDetails();
      const opponents=ids.filter((id)=>isPlaced(id) && (!from || id[0]!==from[0]));
      const teammates=ids.filter((id)=>isPlaced(id) && from && id!==from && id[0]===from[0]);
      const options=[['possession','明确接管'],['dead','停在接触点或死球'],['loose','偏转或无明确接管']];
      const guidance=prior()?.ball===from?'':'出球人和上一帧持球人不同，正式保存前需要核对。';
      return `<div class="ed-action-card warn"><strong>${source?'修改球事件':'新增球事件'}</strong>
        <label class="ed-field">事件<select data-field="event-kind">${Object.entries(eventKinds).map(([id,label])=>`<option value="${id}"${id===kind?' selected':''}>${label}</option>`).join('')}</select></label>
        <label class="ed-field">${kind==='block'?'出手人':'出球人'}<select data-field="event-from">${playerOptions(ids.filter(isPlaced),from)}</select></label>
        <label class="ed-field">${kind==='block'?'封盖人':'抢断人'}<select data-field="event-target">${playerOptions(opponents,target)}</select></label>
        ${kind==='interception'?`<label class="ed-field">原拟接球人（可选）<select data-field="event-intendedTarget">${playerOptions(teammates,intendedTarget)}</select></label>`:''}
        ${pointField('放球点','origin')}${pointField('接触点','impact')}
        <div class="ed-field-grid">${field('放球时点 %','release','decimal')}${field('接触时点 %','contact','decimal')}</div>
        <label class="ed-field">接触结果<select data-field="event-result">${options.filter(([id])=>kind==='block'||id==='possession').map(([id,label])=>`<option value="${id}"${id===result?' selected':''}>${label}</option>`).join('')}</select></label>
        ${kind==='block' && result==='possession'?`<label class="ed-field">接管球员（默认封盖人）<select data-field="event-receiver">${playerOptions(ids.filter(isPlaced),receiver)}</select></label>`:''}
        <details class="ed-geometry-details"${composer.route || composer.control || composer.after || composer.pickPoint==='control'?' open':''}><summary>球路经过点与偏转</summary>
          ${field('经过点，以分号分隔','route')}${pointField('曲线控制点','control')}${kind==='block' && result==='loose'?field('接触后经过点，以分号分隔','after'):''}</details>
        <p class="ed-subtle" data-ui="event-guidance">${esc(guidance || (valid?'':'请核对两队角色、坐标及放球和接触时点。'))}</p>
        <div class="ed-hstack">${[['release','放球前'],['flight','飞行中'],['contact','接触时'],['end','帧末']].map(([id,label])=>button(label,`event-preview:${id}`,{active:preview===id,disabled:!valid})).join('')}</div>
        <div class="ed-hstack">${button(recordedFlight(current())?'替换为该球事件':'确认球事件','confirm-event',{primary:true,disabled:!valid})}${button('取消','cancel-action')}</div></div>`;
    }
    function confirmedActions() {
      const confirmed=current().actions.map((action,index)=>({action,index}));
      if (activeTool==='screen') confirmed.sort((a,b)=>Number(b.action.kind==='screen')-Number(a.action.kind==='screen'));
      const event=specialEvent(current());
      if (!event && current().ballAction && !confirmed.some(({action})=>flightKinds.has(action.kind))) {
        confirmed.push({action:current().ballAction,index:'legacy'});
      }
      const eventCard=event?`<div class="ed-action-card ok"><strong>${eventKinds[event.kind]}</strong>
        <p>${esc(PL.eventAction?.(event).label || `${nameOf(event.target)}完成${eventKinds[event.kind]}。`)}</p>
        ${participant(event.from,event.kind==='block'?'出手人':'出球人')}${participant(event.target,eventKinds[event.kind]+'人')}
        <p>接触点 ${esc(pointText(event.points?.at(-1)))} · 过渡的 ${numberText(event.contact*100)}%</p>
        <div class="ed-hstack">${button('修改球事件','edit-event')}${button('移除球事件','remove-event')}</div></div>`:'';
      return eventCard+confirmed.map(({action,index:i})=>{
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
      const focusCard=pending?.type==='screen'?roleChooser():pending?.type==='suggestion'?suggestion():composer?.type==='event'?eventCard():composer?composeCard():'';
      const ballFocus=activeTool==='ball'?`<label class="ed-field ed-ball-select">选择持球人<select data-field="set-ball"><option value="">无持球人</option>${ids.filter(isPlaced).map((id)=>`<option value="${id}"${id===frame.ball?' selected':''}>${nameOf(id)}</option>`).join('')}</select></label>`:'';
      const trigger=frame.trigger || play.caseRef?`<label class="ed-field">触发与对位<textarea data-field="trigger" placeholder="记录触发动作和接手对位">${esc(frame.trigger||'')}</textarea></label>`:'';
      const details=`<div class="ed-inspector-section"><div class="ed-inspector-fields"><label class="ed-field">步骤标题<input data-field="title" maxlength="48" value="${esc(frame.title)}" placeholder="给这一步加标题"></label><label class="ed-field">教练讲解<textarea data-field="note" placeholder="补充这一步要看的细节">${esc(frame.note||'')}</textarea></label>${trigger}</div><div class="ed-selected-line"><b>球权</b>${frame.ball?token(frame.ball,true):''}<span>${esc(nameOf(frame.ball))}</span></div>${oldBall!==undefined&&oldBall!==frame.ball?`<p class="ed-subtle ed-ball-change">上一帧 ${esc(nameOf(oldBall))}</p>`:''}${ballFocus}</div>`;
      const error=transitionError(list(),index);
      const hasAction=frame.actions.length || frame.ballAction || specialEvent(frame);
      const review=frame.review || error;
      const messaging=error || (frame.reviewNote?'动作已变更，请复核作者讲解与触发说明。':'前后站位或顺序有变化，请核对动作落点。');
      const actionDetails=`<div class="ed-inspector-section"><h3>动作${review?'<span class="ed-state-tag warn">待复核</span>':hasAction?'<span class="ed-state-tag ok">已确认</span>':''}</h3>${review?`<div class="ed-notice ed-compact">${esc(messaging)}${button('已核对','review-done',{disabled:!!error})}</div>`:''}${focusCard}${confirmedActions()}${!hasAction&&!focusCard?`<p class="ed-subtle">${index?'如需描述传球、掩护或跑位，请选战术工具。':'先布置开场站位，再添加下一关键帧。'}</p>`:''}</div>`;
      const reviewActions=!!focusCard || activeTool==='screen';
      return `<aside class="ed-panel ed-inspector" aria-label="当前关键帧详情"><h2 class="ed-panel-label">当前关键帧<span class="ed-subtle">${index+1} / ${list().length}</span></h2><div class="ed-inspector-scroll">${timeOpen?timePanel():''}${reviewActions?actionDetails+details:details+actionDetails}</div>${timeOpen?'':timePanel()}<div class="ed-inspector-section ed-preview-from">${button('从当前帧预览','preview-current',{icon:'play'})}</div></aside>`;
    }
    function timeline() {
      const all=list();
      const {times}=timeValues(all,modesFor(play));
      return `<section class="ed-panel ed-timeline" aria-label="关键帧帧带"><div class="ed-timeline-head"><h2>关键帧 <small>${all.length} 帧</small></h2><div class="ed-hstack">${iconButton('上一帧','previous','left',index===0)}${iconButton('下一帧','next','right',index===all.length-1)}<div class="ed-menu-anchor">${iconButton('管理当前帧','frame-menu','dots')}${frameMenu?`<div class="ed-popover"><button data-ed="insert">在当前帧后插入</button><button data-ed="duplicate">复制当前帧</button><button data-ed="earlier"${disabled(index===0)}>向前移动</button><button data-ed="later"${disabled(index===all.length-1)}>向后移动</button><button data-ed="delete"${disabled(all.length===1)}>删除当前帧</button></div>`:''}</div>${button('添加下一关键帧','add',{primary:true,icon:'plus'})}</div></div><div class="ed-strip">${all.map((frame,i)=>`<div class="ed-frame-tile${active(i===index)}"><button type="button" class="ed-frame-select" data-ed="frame:${i}" aria-label="第 ${i+1} 帧，${esc(textOf(frame))}" aria-current="${i===index?'step':'false'}"><div class="ed-frame-court">${courtFor(frame)}</div><span class="ed-tile-caption"><b>${String(i+1).padStart(2,'0')}</b><span>${esc(textOf(frame))}</span></span><span class="ed-frame-note">${frame.review?'待复核':modesFor(play)!=='auto'?`${numberText(times[i])} 秒`:frame.actions.length?`${frame.actions.length} 个已确认动作`:i===0?'开场':'待编排'}</span></button></div>`).join('')}<button type="button" class="ed-add-tile" data-ed="add">＋ 下一关键帧</button></div></section>`;
    }
    const activeLayer = () => leaveRequest ? 'leave' : modal;
    function closeLayer(trigger) {
      if (leaveRequest) {
        continueEditing();
        return;
      }
      if (modal==='setup') {
        PL.back(trigger);
        return;
      }
      restoreFocus=modal==='save'?'save':'branch';
      modal='';
      render();
    }
    function dialog(layer) {
      if (!layer) return '';
      let body='';
      if (layer==='setup') {
        body=`<h2 id="ed-dialog-title">开始画战术</h2><p>选择场型。你可以在画板上继续调整进攻方向。</p><div class="ed-court-choice"><button type="button" data-ed="setup-court:half" class="${active(selectedCourt==='half')}" aria-pressed="${selectedCourt==='half'}">${shortCourt('half')}半场</button><button type="button" data-ed="setup-court:full" class="${active(selectedCourt==='full')}" aria-pressed="${selectedCourt==='full'}">${shortCourt('full')}全场</button></div>${selectedCourt==='full'?`<label class="ed-field">进攻篮筐<select data-field="setup-direction"><option value="right"${selectedDirection==='right'?' selected':''}>右端</option><option value="left"${selectedDirection==='left'?' selected':''}>左端</option></select></label>`:''}<div class="ed-modal-actions">${button('取消新建','cancel-new')}${button('开始布阵','begin',{primary:true})}</div>`;
      } else if (layer==='leave') {
        body=`<h2 id="ed-dialog-title">草稿未保存</h2><p>浏览器暂时无法写入草稿。保存成功后将继续前往刚才选择的页面。</p><div class="ed-modal-actions">${button('继续编辑','continue-editing')}${button('重试保存并返回','retry-leave',{primary:true})}</div>`;
      } else if (layer==='branch') {
        body=`<h2 id="ed-dialog-title">新增防守情景</h2><p>从第 ${index+1} 帧「${esc(textOf(current()))}」分岔，沿用此前的十人站位、动作与球权。</p><form data-edform="branch"><label class="ed-field">情景名称<input name="branchName" required maxlength="24" placeholder="例如 绕后后外线出手" value="${esc(branchName)}"></label>${notice?`<div class="ed-notice error">${esc(notice)}</div>`:''}<div class="ed-modal-actions">${button('取消','close-modal')}<button type="submit" class="ed-button primary">创建情景</button></div></form>`;
      } else {
        const e=saveForm.errors;
        body=`<h2 id="ed-dialog-title">保存战术</h2><p>正式保存后，可在「我的战术」打开回放和三种版本。</p><form data-edform="save" novalidate><label class="ed-field">战术名称<input name="title" maxlength="48" aria-required="true" aria-invalid="${!!e.title}" placeholder="例如 本队挡拆应对" value="${esc(saveForm.title)}">${e.title?`<span class="ed-field-error">${e.title}</span>`:''}</label><label class="ed-field">分类<select name="category" aria-required="true" aria-invalid="${!!e.category}"><option value="">请选择分类</option>${[...new Set([...PL.categories,saveForm.category].filter(Boolean))].map((item)=>`<option value="${esc(item)}"${item===saveForm.category?' selected':''}>${esc(item)}</option>`).join('')}</select>${e.category?`<span class="ed-field-error">${e.category}</span>`:''}</label><label class="ed-field">标签（选填）<input name="tags" placeholder="用顿号分隔" value="${esc(saveForm.tags)}"></label>${e.failed||e.general?`<div class="ed-notice error" role="alert">${e.failed||e.general}</div>`:''}<div class="ed-modal-actions">${button('返回画板','close-modal')}<button type="submit" class="ed-button primary">${e.failed?'重试保存':'保存战术'}</button></div></form>`;
      }
      return `<dialog class="ed-modal" data-dialog aria-labelledby="ed-dialog-title">${body}</dialog>`;
    }
    function render() {
      const oldStrip=root.querySelector('.ed-strip');
      if (oldStrip) frameScroll=oldStrip.scrollLeft;
      const before=root.ownerDocument.activeElement;
      const focusID=restoreFocus || (root.contains(before)?before.dataset.ed||'':'');
      const focusName=root.contains(before)?before.name:'';
      const focusField=root.contains(before)?before.dataset.field:'';
      inspectorScroll=root.querySelector('.ed-inspector-scroll')?.scrollTop ?? inspectorScroll;
      const layer=activeLayer();
      restoreFocus='';
      root.innerHTML=`<div class="pl-editor"><header class="ed-header"><h1 class="ed-title">${esc(play.title || '未命名战术')}</h1><div class="ed-header-actions">${draftStarted?`<span class="ed-save-state${saveStatus.includes('失败')?' error':''}" role="status">${esc(saveStatus)}</span>${button('重试保存草稿','retry-draft',{hidden:saveStatus!=='草稿保存失败'})}`:''}${button('预览','preview',{icon:'play',disabled:!draftStarted})}${button('保存','save',{primary:true,icon:'save',disabled:!draftStarted})}</div></header>${notice&&modal!=='branch'?`<div class="ed-notice" role="status"><span>${esc(notice)}</span>${iconButton('关闭提示','dismiss-notice','close')}</div>`:''}<div class="ed-grid">${roster()}${stage()}${inspector()}</div>${timeline()}${dialog(layer)}</div>`;
      root.querySelector('.ed-strip').scrollLeft=frameScroll;
      root.querySelector('.ed-inspector-scroll').scrollTop=inspectorScroll;
      root.querySelector('.ed-court').addEventListener('touchstart',reservePlayerDrag,{passive:false});
      const modalElement=root.querySelector('.ed-modal');
      if (modalElement) {
        modalElement.showModal();
        modalElement.addEventListener('cancel',(event)=>{event.preventDefault();closeLayer(event.target);});
        const sameInput=focusName&&[...modalElement.querySelectorAll('[name]')].find((item)=>item.name===focusName);
        const sameControl=focusID&&[...modalElement.querySelectorAll('button[data-ed]')].find((item)=>item.dataset.ed===focusID);
        const validationField=layer==='save'&&Object.keys(saveForm.errors).length&&modalElement.querySelector('[aria-invalid=true]');
        const initial=layer==='setup'?'button.active':layer==='leave'?'[data-ed="continue-editing"]':'input';
        (validationField || sameInput || sameControl || modalElement.querySelector(initial))?.focus({preventScroll:true});
      } else if(focusID) {
        [...root.querySelectorAll('button[data-ed]')].find((item)=>item.dataset.ed===focusID && !item.disabled && !item.hidden)?.focus({preventScroll:true});
      } else if (focusField) {
        [...root.querySelectorAll('[data-field]')].find((item)=>item.dataset.field===focusField)?.focus({preventScroll:true});
      }
    }
    function stagePoint(event, onCanvas=false) {
      const svg=root.querySelector('.ed-court svg');
      const matrix=svg?.getScreenCTM();
      if (!matrix) return null;
      const location=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
      if (onCanvas) {
        const {x,y,width,height}=svg.viewBox.baseVal;
        if (location.x<x || location.x>x+width || location.y<y || location.y>y+height) return null;
      }
      return PL.unprojectCourtPoint([location.x,location.y],play.court);
    }
    function placeComposerPoint(location) {
      const key=composer.pickPoint;
      const value=limitPoint(location,key==='curve'||key==='control'?124:104).join(', ');
      if (composer.type==='event') {
        composer[key]=value;
        if (key==='origin') composer.anchors.start='fixed';
        if (key==='impact') composer.anchors.contact='fixed';
        composer.preview=key==='impact'?'contact':'flight';
      } else {
        composer.geometry[key]=value;
        composer.preview=true;
      }
      composer.pickPoint='';
      render();
    }
    function pickPlayer(id) {
      if (activeTool==='ball') {
        if (isPlaced(id)) setBall(id);
        return;
      }
      if (pending?.type==='screen' && pending.options.includes(id)) {
        pending.chosen=id;
      } else if (composer?.type==='event' && isPlaced(id)) {
        if (composer.from && id[0]!==composer.from[0]) selectEventRole('target',id);
        else selectEventRole('from',id);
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
        const oldCourt=play.court;
        const oldDirection=play.direction;
        const editingFrame=current();
        play.court=court;
        play.direction=direction;
        const branches=play.scenarios?.map((item)=>item.frames) || [play.frames];
        for (const frames of branches) frames.forEach((frame,i)=>{
          const previous=frames[i-1];
          let geometryChanged=false;
          const adjust=(action)=>{
            if (!shotKinds.has(action.kind)) return action;
            const goal=basketMode(action,oldCourt,oldDirection);
            if (goal==='default') {
              const adjusted=actionGeometry({...action,goal},frame,previous,anchorsFor(action,frame,previous,oldCourt,oldDirection),true);
              geometryChanged ||= !sameData(adjusted.points,action.points) || !sameData(adjusted.control,action.control);
              return adjusted;
            }
            // Keep the old far rim intentional when changing which side is the default.
            return !action.goal && basketMode(action)!==goal?{...action,goal}:action;
          };
          const adjusted=frame.actions.map(adjust);
          const ballAction=frame.ballAction?adjust(frame.ballAction):undefined;
          if (geometryChanged) {
            frame.review=true;
            markAuthoredReview(frame);
          }
          frame.actions=adjusted;
          if (ballAction) frame.ballAction=ballAction;
          if (frame===editingFrame && composer?.source && composer.type!=='event') {
            composer.source=clone(composer.actionIndex==='legacy'?ballAction:adjusted[composer.actionIndex]);
          }
        });
        if (pending?.type==='suggestion') pending=null;
      });
    }
    function click(event) {
      if (event.target.matches('.ed-modal') && ['save','branch'].includes(activeLayer())) {
        const {left,right,top,bottom}=event.target.getBoundingClientRect();
        if (event.clientX<left || event.clientX>right || event.clientY<top || event.clientY>bottom) closeLayer(event.target);
      }
      const control=event.target.closest('[data-ed]');
      if (!control) {
        if (frameMenu && !event.target.closest('.ed-popover')) {frameMenu=false;render();}
        return;
      }
      const [key,value]=control.dataset.ed.split(':');
      switch (key) {
        case 'cancel-new': closeLayer(control); break;
        case 'continue-editing': continueEditing(); break;
        case 'retry-leave': retryLeave(); break;
        case 'retry-draft':
          if (persist()) notice='';
          render();
          break;
        case 'setup-court': selectedCourt=value; render(); break;
        case 'begin':
          draftStarted=true;
          draftChanged=draftPending=true;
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
        case 'review-done': commit(()=>{current().review=false;delete current().reviewNote;}); break;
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
        case 'edit-action': {
          const actionIndex=value==='legacy'?value:Number(value);
          const action=actionIndex==='legacy'?current().ballAction:current().actions[actionIndex];
          if (action) {initComposer(action.kind,actionIndex);render();}
          break;
        }
        case 'remove-action': removeAction(value==='legacy'?value:Number(value)); break;
        case 'edit-event': initEvent(); render(); break;
        case 'remove-event': removeEvent(); break;
        case 'confirm-event': applyEvent(); break;
        case 'event-preview': composer.preview=composer.preview===value?null:value; render(); break;
        case 'pick-point':
          composer.pickPoint=composer.pickPoint===value?'':value;
          composer.draw=false;
          render();
          if (composer.pickPoint) {
            const board=root.querySelector('.ed-court');
            board.focus({preventScroll:true});
            board.scrollIntoView({block:'nearest'});
          }
          break;
        case 'action-draw': composer.draw=!composer.draw; composer.pickPoint=''; render(); break;
        case 'action-clear': composer.waypoints=[]; render(); break;
        case 'action-preview': composer.preview=!composer.preview; render(); break;
        case 'suggest-route':
          composer.kind=value;
          composer.draw=false;
          composer.preview=true;
          render();
          break;
        case 'confirm-action': applyAction(composedAction(),composer.actionIndex); break;
        case 'time-toggle': timeOpen=!timeOpen; render(); break;
        case 'time-mode': commit(()=>{play.timeMode=value;}); break;
        case 'preview': preview(false,control); break;
        case 'preview-current': preview(true,control); break;
        case 'save': showSave(); break;
        case 'close-modal': closeLayer(control); break;
        case 'dismiss-notice': notice=''; render(); break;
      }
    }
    function selectEventRole(role,id) {
      if (role==='from') {
        if (composer.anchors.start!=='fixed') {
          composer.origin=pointText((composer.anchors.start==='departure'?coordinates(prior(),id):null) || coordinates(current(),id));
        }
        if (composer.target[0]===id[0]) composer.target='';
        if (composer.intendedTarget===id || composer.intendedTarget[0]!==id[0]) composer.intendedTarget='';
      } else if (composer.anchors.contact!=='fixed') {
        composer.impact=pointText(coordinates(current(),id));
      }
      composer[role]=id;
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
        case 'screen-replace': if (value!=='') recognizeScreen(Number(value),true); break;
        case 'event-kind':
          composer.kind=value;
          if (value==='interception') {composer.result='possession';composer.after='';composer.receiver='';}
          else if (!composer.source || composer.source.kind!=='block') composer.result='dead';
          render();
          break;
        case 'event-result':
          composer.result=value;
          if (value!=='loose') composer.after='';
          render();
          break;
        case 'event-from': case 'event-target': selectEventRole(control.dataset.field.slice(6),value); render(); break;
        case 'event-receiver': case 'event-intendedTarget': composer[control.dataset.field.slice(6)]=value; render(); break;
        case 'action-kind':
          composer.kind=value; composer.landing=''; composer.draw=false; composer.pickPoint=''; composer.geometry={}; render();
          break;
        case 'action-player':
          composer.player=value;
          if (!value || value===composer.target || composer.target[0]!==value[0]) composer.target='';
          render();
          break;
        case 'action-target': composer.target=value; render(); break;
        case 'action-goal':
          composer.goal=value;
          if (value!=='fixed') delete composer.geometry[basketField(composer.kind)];
          render();
          break;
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
      root.querySelectorAll('.ed-frame-note').forEach((caption,i)=>{
        caption.textContent=list()[i].review || transitionError(list(),i)?'待复核':`${numberText(times[i])} 秒`;
      });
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
      if (composer?.type==='event' && key?.startsWith('event-') && control.matches('input')) {
        if (key==='event-origin' && control.value!==composer.origin) composer.anchors.start='fixed';
        if (key==='event-impact' && control.value!==composer.impact) composer.anchors.contact='fixed';
        composer[key.slice(6)]=control.value;
        const valid=!!eventDetails();
        root.querySelectorAll('[data-ed="confirm-event"],[data-ed^="event-preview:"]').forEach((button)=>button.disabled=!valid);
        const guidance=root.querySelector('[data-ui="event-guidance"]');
        if (guidance) guidance.textContent=prior()?.ball!==composer.from?'出球人和上一帧持球人不同，正式保存前需要核对。':
          valid?'':'请核对两队角色、坐标及放球和接触时点。';
        return;
      }
      if (composer && key?.startsWith('action-fixed-')) {
        const field=key.slice('action-fixed-'.length);
        if (control.value===control.dataset.original) delete composer.geometry[field];
        else composer.geometry[field]=control.value;
        if (shotKinds.has(composer.kind) && field===basketField(composer.kind)) {
          const menu=root.querySelector('[data-field="action-goal"]');
          if (menu) {
            const goal=composer.geometry[field]!==undefined?'fixed':composer.goal;
            menu.querySelector('[value="fixed"]').hidden=goal!=='fixed';
            menu.value=goal;
          }
        }
        const valid=!!composedAction();
        root.querySelectorAll('[data-ed="confirm-action"],[data-ed="action-preview"]').forEach((button)=>button.disabled=!valid);
        return;
      }
      if (!key || !['title','note','trigger'].includes(key) && !key.startsWith('time:')) return;
      if (!control.dataset.edHistory) {
        pushHistory();
        control.dataset.edHistory='true';
        const undoButton=root.querySelector('[data-ed="undo"]');
        const redoButton=root.querySelector('[data-ed="redo"]');
        if (undoButton) undoButton.disabled=false;
        if (redoButton) redoButton.disabled=true;
      }
      draftChanged=draftPending=true;
      if (key==='title' || key==='note' || key==='trigger') {
        current()[key]=control.value;
        if (key==='title') {
          root.querySelector('.ed-frame-current span').textContent=textOf(current());
          root.querySelector('.ed-frame-tile.active .ed-tile-caption span').textContent=textOf(current());
        }
      } else {
        const rowIndex=Number(key.split(':')[1]);
        const raw=control.value.trim();
        const value=timeNumber(raw);
        const frames=list();
        const mode=modesFor(play);
        const edited=!raw?null:Number.isFinite(value)?value:control.value;
        if (frames[rowIndex][mode]!==edited) {
          frames[rowIndex][mode]=edited;
          for (const frame of frames.slice(Math.max(0,rowIndex-1),rowIndex+2)) {
            if (frame.ballEvent || frame.ballAction || frame.actions.length) frame.review=true;
          }
        }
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
    function reservePlayerDrag(event) {
      // SVG hit targets can otherwise yield vertical drags to the surrounding scroll gesture.
      if (activeTool==='move' && event.cancelable && event.target.closest(draggableMarker)) event.preventDefault();
    }
    function pointerDown(event) {
      const court=event.target.closest('.ed-court');
      if (!court || event.button!==0 || activeLayer() || drag) return;
      const marker=event.target.closest(draggableMarker);
      const id=marker?.dataset.player || marker?.dataset.inboundAnchor;
      drag={id,origin:coordinates(current(),id),x:event.clientX,y:event.clientY,court,
        pointer:event.pointerId,moved:false,start:stagePoint(event)};
      court.setPointerCapture(event.pointerId);
    }
    function dragPosition(event,gesture) {
      const location=stagePoint(event);
      return location && gesture.start && gesture.origin &&
        limitPoint(location.map((value,i)=>gesture.origin[i]+value-gesture.start[i]));
    }
    function pointerMove(event) {
      if (!drag || drag.pointer!==event.pointerId || !drag.id || activeTool!=='move') return;
      if (Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<4&&!drag.moved) return;
      const location=dragPosition(event,drag);
      if (!location) return;
      drag.moved=true;
      drag.court.classList.add('dragging');
      const frame=current();
      const players=frame.players.map((player)=>player.id===drag.id?{...player,x:location[0],y:location[1]}:player);
      drag.court.innerHTML=courtFor({...frame,players},{selected:drag.id});
    }
    function pointerUp(event) {
      if (!drag || drag.pointer!==event.pointerId) return;
      const previous=drag;
      drag=null;
      if (event.type==='pointercancel') {
        if (previous.moved) render();
        return;
      }
      const location=previous.moved?dragPosition(event,previous):stagePoint(event,true);
      if (previous.moved) {
        if (location) movePlayer(previous.id,location);
        else render();
      } else if (composer?.pickPoint && location) {
        placeComposerPoint(location);
      } else if (composer?.draw && location) {
        composer.waypoints.push(limitPoint(location));
        composer.preview=true;
        render();
      } else if (previous.id) {
        pickPlayer(previous.id);
      } else if (selected && !isPlaced(selected) && location) {
        movePlayer(selected,limitPoint(location));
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
      const location=stagePoint(event,true);
      if (ids.includes(id)&&location) {
        event.preventDefault();
        activeTool='move';
        movePlayer(id,limitPoint(location));
      }
    }
    function keydown(event) {
      if (activeLayer()) {
        if (event.key==='Escape') {
          event.preventDefault();
          closeLayer(event.target);
        } else if (event.key==='Tab') {
          const controls=[...root.querySelectorAll('.ed-modal button:not(:disabled),.ed-modal input,.ed-modal select')];
          if (event.shiftKey && event.target===controls[0]) {event.preventDefault();controls.at(-1)?.focus();}
          if (!event.shiftKey && event.target===controls.at(-1)) {event.preventDefault();controls[0]?.focus();}
        }
        return;
      }
      if (event.key==='Escape') {
        if (pending || composer || frameMenu) {
          pending=null;composer=null;frameMenu=false;render();
        }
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
    const dispose=()=>{
      root.querySelector('.ed-modal[open]')?.close();
      Object.entries(listeners).forEach(([type,handler])=>root.removeEventListener(type,handler));
    };
    PL.pageLifecycle({snapshot:pageSnapshot,leave,refresh:()=>draftPending,dispose});
    render();
  }
  PL.renderEditor=renderEditor;
})();
