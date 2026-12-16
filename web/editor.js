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
  const version = 'half-court-v1';
  const isVersioned = play => play.animationVersion === version;
  const isConflict = error => error?.code === 'PLAYLINES_STORAGE_CONFLICT';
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
  function timeValues(frames, play) {
    const mode=modesFor(play);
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
    return {errors,times:PL.makeTimeline(isVersioned(play)?play:{timeMode:mode},source).times};
  }
  function ballAfter(action) {
    if (action.kind==='pass') return action.target;
    if (action.kind==='rebound') return action.player;
    return null;
  }
  function recordedFlight(frame) {
    return frame.ballAction || frame.actions?.find(({kind})=>flightKinds.has(kind));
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
  // Both the board and a selected Agent version must be playable before formal storage.
  function saveIssue(play) {
    const allLists=play.scenarios?.length?play.scenarios.map((item)=>item.frames):[play.frames];
    const practice = isVersioned(play) && play.rosterMode==='practice';
    const incomplete = !practice && allLists.some((frames)=>frames.some((frame)=>ids.some((id)=>!frame.players.some((p)=>p.id===id && p.placed!==false))));
    const hasMotion = allLists.every((frames)=>frames.some((frame,i)=>i>0 && (frame.actions?.length || frame.ball!==frames[i-1].ball || frame.players.some((p)=>{
      const from=coordinates(frames[i-1],p.id);
      return (!practice || (p.placed!==false && from)) && distance(point(p),from)>0.1;
    }))));
    if (incomplete) return {message:'请在编排的各帧布置两队各 5 人。返回画板补齐站位。'};
    if (!hasMotion) return {message:'请添加下一关键帧，并编排至少一段可演示的变化。'};
    const invalidTime=allLists.some((frames)=>Object.keys(timeValues(frames,play).errors).length);
    if (invalidTime) return {message:'有关键帧时间需要修正。返回画板展开「时间（选填）」。'};
    for (const [branchIndex,frames] of allLists.entries()) {
      for (const [frameIndex,frame] of frames.entries()) {
        const error=transitionError(frames,frameIndex);
        if (!error && !frame.reviewNote) continue;
        const branch=play.scenarios?.[branchIndex]?.name;
        const message=`${branch?`情景「${branch}」的`:''}第 ${frameIndex+1} 帧需要核对。${error || '动作已变更，请核对作者讲解或触发说明。'}`;
        return {branchIndex,frameIndex,message};
      }
    }
    return null;
  }
  PL.saveIssue=saveIssue;
  function timedPlay(play) {
    const saved = clone(play);
    const calculate = (frames) => {
      const {times}=timeValues(frames,play);
      return frames.map((frame,index)=>({...frame,t:times[index]}));
    };
    saved.frames=calculate(saved.frames);
    saved.scenarios?.forEach((scenario)=>{scenario.frames=calculate(scenario.frames);});
    return saved;
  }
  function transformCourt(play, court, direction) {
    const sourceCourt=play.court;
    const rotate=play.direction!==direction;
    const sourceLength=PL.courtGeometry(sourceCourt).length;
    const targetLength=PL.courtGeometry(court).length;
    const rotatedPoint=point=>rotate?PL.Animation.rotateAnimationPoint(point,sourceCourt):point;
    const transformAction=action=>{
      const result={...action};
      for (const key of ['control','at']) {
        if (Array.isArray(result[key])) result[key]=rotatedPoint(result[key]);
      }
      for (const key of ['points','after']) {
        if (Array.isArray(result[key])) result[key]=result[key].map(rotatedPoint);
      }
      const oldBasket=PL.fibaHoop(sourceCourt,play.direction);
      const newBasket=PL.fibaHoop(court,direction);
      const endpoint=action.kind==='rebound'?0:action.points?.length-1;
      if (court!==sourceCourt && shotKinds.has(action.kind) && action.points?.[endpoint] &&
          (action.goal==='default' || samePoint(action.points[endpoint],oldBasket))) {
        result.points[endpoint]=newBasket;
      }
      return result;
    };
    const frames=all=>all.map(frame=>{
      if (!rotate && sourceCourt===court) return frame;
      const result={...frame,players:frame.players.map(player=>{
        const [x,y]=rotatedPoint([player.x,player.y]);
        return {...player,x,y};
      })};
      for (const key of ['actions','motionActions','annotations']) {
        if (result[key]) result[key]=result[key].map(transformAction);
      }
      for (const key of ['ballEvent','ballAction']) {
        if (result[key]) result[key]=transformAction(result[key]);
      }
      return result;
    });
    const screens=all=>all?.map(screen=>{
      const scale=targetLength/sourceLength;
      const polarity=rotate?-1:1;
      const center=([x,y])=>[(rotate?sourceLength-x:x)*scale,rotate?15-y:y];
      const tangent=([x,y])=>{
        const length=Math.hypot(x*scale,y);
        return [polarity*x*scale/length,polarity*y/length];
      };
      return {...screen,center:center(screen.center),tangent:tangent(screen.tangent),
        ...(screen.logicalCenter&&{logicalCenter:center(screen.logicalCenter)}),
        ...(screen.logicalTangent&&{logicalTangent:tangent(screen.logicalTangent)})};
    });
    return {...play,court,direction,frames:frames(play.frames),
      ...(play.constraints&&{constraints:{...play.constraints,
        ...(play.constraints.court&&{court}),...(play.constraints.direction&&{direction})}}),
      ...(play.screens&&{screens:screens(play.screens)}),
      ...(play.scenarios&&{scenarios:play.scenarios.map(branch=>({...branch,frames:frames(branch.frames),
        ...(branch.screens&&{screens:screens(branch.screens)})}))}),
      ...(play.comparison?.frame&&{comparison:{...play.comparison,frame:frames([play.comparison.frame])[0]}})};
  }
  const shortCourt = (court,direction='right') => PL.court({}, {court,direction,label:`${court==='full'?'全场':'半场'}球场示意`});
  function renderEditor(root, route) {
    let storedVersion = PL.draftVersion(route.id);
    const recent = route.snapshot;
    const compatible = !route.reload || recent?.draftPending || recent?.storedVersion === storedVersion;
    const restored = recent?.play?.id === route.id && compatible ? clone(recent) : null;
    const original = restored?.play || PL.getDraft(route.id);
    if (!original && !route.creating) return;
    if (original?.animationVersion && !isVersioned(original)) {
      root.innerHTML='<section class="ed-panel"><h1>此版本仅供保留</h1><p>当前客户端无法编辑此动画版本。原始记录已保留，可从首页重新打开。</p><a href="#personal">返回我的战术</a></section>';
      return;
    }
    let play = original || {id:route.id,title:'',category:'',tags:[],court:'half',direction:'right',description:'',side:'personal',
      frames:[initialFrame(false)],timeMode:'auto',animationVersion:version,rulesVersion:version,rosterMode:'five-on-five'};
    let scenario = restored?.scenario ?? play.editorScenario ?? play.scenarios?.[0]?.id ?? '';
    let index = restored?.index ?? play.editorFrame ?? 0;
    let selected = restored?.selected ?? play.editorSelection ?? '';
    let activeTool = restored?.activeTool ?? 'move';
    let pending = restored?.pending ?? null;
    let composer = restored?.composer ?? null;
    let screenEditor = restored?.screenEditor ?? null;
    let timeOpen = restored?.timeOpen ?? false;
    let draftStarted = restored?.draftStarted ?? !!original;
    let modal = draftStarted ? '' : 'setup';
    let saveForm = null;
    let proposal = null;
    let branchName = '';
    let templateEditor = null;
    let frameMenu = false;
    let notice = restored?.notice ?? '';
    let saveStatus = restored?.saveStatus ?? (original && !PL.hasDraft(play.id) ? '正式版本' : '草稿已保存');
    let draftChanged = restored?.draftChanged ?? false;
    let draftPending = restored?.draftPending ?? false;
    let draftConflict = restored?.draftConflict ?? false;
    let recentMover = restored?.recentMover ?? '';
    let drag = null;
    let selectedDirection = restored?.selectedDirection ?? play.direction ?? 'right';
    let selectedCourt = restored?.selectedCourt ?? play.court ?? 'half';
    let selectedRoster = restored?.selectedRoster ?? play.rosterMode ?? 'five-on-five';
    let historyStack = restored?.historyStack ?? [];
    let futureHistory = restored?.futureHistory ?? [];
    let frameScroll = restored?.frameScroll ?? 0;
    let inspectorScroll = restored?.inspectorScroll ?? 0;
    let restoreFocus = '';
    let leaveRequest = null;
    let checkedEditor = null;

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
      if (play.scenarios?.length && play.scenarios[0].id===scenario) {
        const main=play.scenarios[0];
        play.frames=main.frames;
        if (main.screens) play.screens=main.screens;
        if (main.phases) play.phases=main.phases;
      }
    }
    function state() {
      return {index,selected,scenario,activeTool,timeOpen,recentMover,screenEditor:screenEditor?clone(screenEditor):null};
    }
    function snapshot() {
      return {play:clone(play),...state(),pending:pending?clone(pending):null,composer:composer?clone(composer):null};
    }
    function pageSnapshot() {
      return {
        ...snapshot(),historyStack:clone(historyStack),futureHistory:clone(futureHistory),
        draftStarted,draftChanged,draftPending,draftConflict,storedVersion,saveStatus,notice,selectedCourt,selectedDirection,selectedRoster,
        frameScroll:root.querySelector('.ed-strip')?.scrollLeft ?? frameScroll,
        inspectorScroll:root.querySelector('.ed-inspector-scroll')?.scrollTop ?? inspectorScroll
      };
    }
    function readSnapshot(saved) {
      ({play,index,scenario,selected,activeTool,timeOpen,pending,composer,recentMover,screenEditor}=saved);
    }
    function pushHistory() {
      historyStack.push(snapshot());
      if (historyStack.length>75) historyStack.shift();
      futureHistory=[];
    }
    function editablePlay() {
      return {...play,editorFrame:index,editorSelection:selected,editorScenario:scenario};
    }
    function savedCandidate() {
      synchronize();
      return timedPlay(editablePlay());
    }
    function editorValidation() {
      if (!isVersioned(play) || !draftStarted || !PL.validateAnimation) return null;
      const candidate=savedCandidate();
      const key=JSON.stringify(candidate);
      if (checkedEditor?.key!==key) {
        checkedEditor={key,result:PL.validateAnimation(candidate,{stage:'editor'})};
      }
      return checkedEditor.result;
    }
    function validationPanel() {
      const result=editorValidation();
      if (!result) return '';
      const problems=result.issues || [];
      const actions=problems.map((issue,i)=>{
        const time=Number.isFinite(issue.timeMs)?`${numberText(issue.timeMs/1000)} 秒`:'';
        const label=[issue.rule,issue.branch,time].filter(Boolean).join(' · ');
        const confirm=issue.severity==='confirm' && !issue.confirmed ? `<label class="ed-field">教练说明<input data-check-reason="${i}" maxlength="240"></label>${button('确认本次例外',`confirm-check:${i}`)}`:'';
        return `<li><strong>${esc(label)}</strong> ${esc(issue.message)} ${button('定位',`locate-issue:${i}`)}${Number.isFinite(issue.timeMs)?button('慢看',`preview-issue:${i}`):''}${confirm}</li>`;
      }).join('');
      const state=result.passed?'检查通过':problems.some(issue=>issue.severity==='error')?'需要修正':'待确认';
      return `<details class="ed-inspector-section ed-validation"${result.passed?'':' open'}><summary>动作检查 · ${state}</summary>${actions?`<ul>${actions}</ul>`:''}</details>`;
    }
    function locateIssue(issue) {
      if (!issue) return;
      const target=play.scenarios?.find(item=>item.id===issue.branch);
      scenario=target?.id || '';
      const id=issue.frameId || issue.frameIds?.at(-1);
      const frame=list().findIndex(frame=>frame.id===id);
      if (frame>=0) index=frame;
      selected=issue.actors?.find(isPlaced) || '';
      finishAction();
      notice=issue.message;
      render();
    }
    function confirmIssue(issueIndex) {
      const issue=editorValidation()?.issues?.[issueIndex];
      const reason=root.querySelector(`[data-check-reason="${issueIndex}"]`)?.value.trim();
      if (!reason) {
        notice='请填写说明，记录这次例外的职责或触发条件。';
        render();
        return;
      }
      const candidate=savedCandidate();
      if (!issue || !PL.Animation?.confirmAnimationIssue(candidate,issue,reason)) return;
      commit(()=>{play.confirmations=candidate.confirmations;});
    }
    function draftControls() {
      if (draftConflict) return button('重新载入','reload-latest')+button('另存副本','save-conflict-copy');
      return button('重试保存草稿','retry-draft',{hidden:saveStatus!=='草稿保存失败'});
    }
    function persist() {
      if (!draftStarted || !draftChanged) return true;
      synchronize();
      try {
        PL.saveDraft(editablePlay(),{expectedRevision:storedVersion});
        storedVersion=PL.draftVersion(play.id);
        draftPending=false;
        draftConflict=false;
        saveStatus='草稿已保存';
      } catch (error) {
        if (!draftPending) return true;
        saveStatus='草稿保存失败';
        draftConflict=isConflict(error);
        if (draftConflict) notice='另一个标签页已保存此战术。请重新载入，或将当前编辑另存为副本。';
      }
      const saveText = root.querySelector('.ed-save-state');
      const draftButtons = root.querySelector('[data-ed-draft-controls]');
      const failed = saveStatus === '草稿保存失败';
      if (saveText) {
        saveText.textContent = draftConflict?`${saveStatus} · 版本冲突`:saveStatus;
        saveText.classList.toggle('error', failed);
      }
      if (draftButtons) draftButtons.innerHTML=draftControls();
      return !failed;
    }
    function reopenLatest() {
      const latest=PL.getDraft(play.id);
      if (!latest) return;
      play=latest;
      storedVersion=PL.draftVersion(play.id);
      draftChanged=draftPending=draftConflict=false;
      scenario=latest.editorScenario || '';
      index=latest.editorFrame || 0;
      selected=latest.editorSelection || '';
      historyStack=[];
      futureHistory=[];
      finishAction();
      saveStatus=PL.hasDraft(play.id)?'草稿已保存':'正式版本';
      render();
    }
    function saveConflictCopy(trigger) {
      const draft={...savedCandidate(),id:uid(),title:`${play.title || '未命名战术'}（副本）`};
      try {
        PL.saveDraft(draft,{expectedRevision:null});
      } catch {
        notice='另存副本失败。当前编辑仍保留，请重试。';
        render();
        return;
      }
      PL.go('editor',{id:draft.id},{trigger,bypass:true});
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
    function timedScenarios(tactic) {
      const branches=tactic.scenarios?.length?tactic.scenarios:[{id:'main',frames:tactic.frames,screens:tactic.screens,phases:tactic.phases}];
      return branches.map(branch=>({...branch,times:timeValues(branch.frames,tactic).times}));
    }
    function alignScreensAndPhases(previous) {
      const original=timedScenarios(previous);
      for (const branch of timedScenarios(play)) {
        const old=original.find(({id})=>id===branch.id);
        if (!old || sameData(old.times,branch.times) &&
            sameData(old.frames.map(({id})=>id),branch.frames.map(({id})=>id))) continue;
        const frames=new Map(branch.frames.map(({id},index)=>[id, index]));
        const mappedTime=(time)=>{
          const toIndex=old.times.findIndex(value=>value>=time-1e-9);
          if (toIndex<0) return time;
          const end=frames.get(old.frames[toIndex].id);
          const start=frames.get(old.frames[toIndex-1]?.id);
          if (end===undefined) return time;
          if (Math.abs(old.times[toIndex]-time)<=1e-9) return branch.times[end];
          if (start===undefined || start>=end) return time;
          const fraction=(time-old.times[toIndex-1])/(old.times[toIndex]-old.times[toIndex-1]);
          return branch.times[start]+fraction*(branch.times[end]-branch.times[start]);
        };
        for (const screen of branch.screens || []) {
          const inherited=old.screens?.find(({id})=>id===screen.id);
          if (!inherited || inherited.from!==screen.from || inherited.to!==screen.to) continue;
          screen.from=mappedTime(inherited.from);
          screen.to=mappedTime(inherited.to);
        }
        for (const phase of branch.phases || []) {
          const first=frames.get(phase.firstFrameId || old.frames[phase.first]?.id);
          const last=frames.get(phase.lastFrameId || old.frames[phase.last]?.id);
          if (first!==undefined) phase.first=first;
          if (last!==undefined) phase.last=last;
        }
      }
      synchronize();
    }
    function propagateSharedPrefix(previous) {
      if (!play.scenarios?.length || !previous.scenarios?.length) return;
      const main=play.scenarios[0];
      const active=play.scenarios.find(item=>item.id===scenario) || main;
      const before=previous.scenarios.find(item=>item.id===active.id);
      if (!before) return;
      const activeAnchor=active===main?active.frames.length-1:active.frames.findIndex(frame=>frame.id===active.fromFrame);
      const changed=active.frames.slice(0,activeAnchor+1).filter(frame=>{
        const prior=before.frames.find(item=>item.id===frame.id);
        return !!prior && !sameData(frame,prior);
      });
      for (const branch of play.scenarios) {
        if (branch===active || !changed.length) continue;
        const stop=branch===main?branch.frames.length-1:branch.frames.findIndex(frame=>frame.id===branch.fromFrame);
        branch.frames=branch.frames.map((frame,i)=>{
          if (i>stop) return frame;
          const shared=changed.find(item=>item.id===frame.id);
          return shared?clone(shared):frame;
        });
      }
      play.frames=main.frames;
    }
    function alignAffected(previous) {
      propagateSharedPrefix(previous);
      alignScreensAndPhases(previous);
    }
    function commit(operation, redraw = true) {
      pushHistory();
      draftChanged=draftPending=true;
      operation();
      if (isVersioned(play)) alignAffected(historyStack.at(-1).play);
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
      screenEditor=null;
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
      if (action.independent) return action;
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
      if (isVersioned(play) && frame.motionActions?.some(affects)) {
        frame.motionActions=frame.motionActions.map(action=>affects(action)?recalculateAction(action,frame,previous,before,beforePrevious):action);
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
          const previousScreen=recentScreen();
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
    function screenList() {
      const branch=play.scenarios?.find(item=>item.id===scenario);
      return branch?.screens || play.screens || [];
    }
    function updateScreens(screens) {
      const branch=play.scenarios?.find(item=>item.id===scenario);
      if (branch) branch.screens=screens;
      if (!branch || branch===play.scenarios?.[0]) play.screens=screens;
    }
    function screenPlacement(by, against, frame=current()) {
      const a=coordinates(frame,by);
      const b=coordinates(frame,against);
      if (!a || !b) return null;
      const [ax,ay]=PL.projectCourtPoint(a,play.court);
      const [bx,byCoord]=PL.projectCourtPoint(b,play.court);
      const length=Math.hypot(bx-ax,byCoord-ay);
      if (!length) return null;
      return {center:[(ax+bx)/2,(ay+byCoord)/2],tangent:[(ay-byCoord)/length,(bx-ax)/length]};
    }
    function beginScreenEdit(id) {
      const screen=screenList().find(item=>item.id===id);
      if (!screen) return;
      pending=null;
      composer=null;
      const [x,y]=PL.unprojectCourtPoint(screen.center,play.court);
      screenEditor={id,position:pointText([x,y]),rotation:numberText(Math.atan2(screen.tangent[1],screen.tangent[0])*180/Math.PI),
        from:Number(screen.from.toFixed(3)).toString(),to:Number(screen.to.toFixed(3)).toString(),hidden:!!screen.hidden,pick:false};
      // Preserve millisecond timing and sub-pixel geometry when opening a screen and saving without changes.
      screenEditor.original={...screenEditor};
      render();
    }
    function adjustedGeometry(screen, center, tangent) {
      return {...screen,center,tangent,handAdjusted:true,
        logicalCenter:screen.logicalCenter || screen.center,logicalTangent:screen.logicalTangent || screen.tangent};
    }
    function updateEditedScreen(operation) {
      const screen=screenList().find(item=>item.id===screenEditor?.id);
      if (!screen) return;
      const {position,rotation,from,to,hidden,original}=screenEditor;
      const point=readPoint(position);
      const angle=timeNumber(rotation)*Math.PI/180;
      const apply=operation==='apply' || operation==='annotation';
      const start=!apply || from===original.from ? screen.from : timeNumber(from);
      const end=!apply || to===original.to ? screen.to : timeNumber(to);
      const total=timeValues(list(),play).times.at(-1);
      if (apply && (!point || !Number.isFinite(angle) || !Number.isFinite(start) || !Number.isFinite(end) ||
          start<0 || end<=start || end>total+1e-9)) {
        notice='请检查屏的位置、角度和有效时间区间。';
        render();
        return;
      }
      const recomputed=operation==='recalculate'?screenPlacement(screen.by,screen.against):null;
      if (operation==='recalculate' && !recomputed) {
        notice='无法重算掩护屏。请先检查掩护人和防守人的站位。';
        render();
        return;
      }
      const adjusted={...screen,hidden,from:start,to:end};
      if (recomputed) Object.assign(adjusted,adjustedGeometry(screen,recomputed.center,recomputed.tangent));
      else if (apply && (position!==original.position || rotation!==original.rotation)) {
        const center=position===original.position?screen.center:PL.projectCourtPoint(point,play.court);
        const tangent=rotation===original.rotation?screen.tangent:[Math.cos(angle),Math.sin(angle)];
        Object.assign(adjusted,adjustedGeometry(screen,center,tangent));
      }
      commit(()=>{
        updateScreens(screenList().flatMap(item=>{
          if (item.id!==screen.id) return [item];
          if (operation==='delete-action') return [];
          if (operation==='hide') return [{...item,hidden:true}];
          if (operation==='annotation') {
            const {logicalCenter,logicalTangent,...logical}=item;
            return [{...logical,center:logicalCenter || item.center,tangent:logicalTangent || item.tangent,hidden:true,handAdjusted:false},
              {...adjusted,id:uid(),hidden:false,visualOnly:true,handAdjusted:true}];
          }
          return [adjusted];
        }));
        screenEditor=null;
        notice=operation==='hide'?'屏标注已隐藏，掩护事件仍保留。':'';
      });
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
      if (isVersioned(play)) {
        const placement=screenPlacement(id,defender);
        const times=timeValues(list(),play).times;
        if (!placement || !index || index>=times.length-1) {
          notice='请在已经到位且后面还有过渡的关键帧建立掩护。';
          render();
          return;
        }
        const start=times[index];
        const end=start+Math.min(.35,times[index+1]-start);
        commit(()=>{
          const marker={id:uid(),by:id,beneficiary:handler,against:defender,from:start,to:end,
            fromFrameId:frame.id,toFrameId:list()[index+1].id,length:.86,thickness:.18,...placement};
          updateScreens([...screenList(),marker]);
          finishAction();
          selected=id;
        });
        return;
      }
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
      const action=actionIndex!==null ? actionAt(actionIndex) : null;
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
        const value=readPoint(geometry[field],['curve','offset'].includes(field)?124:104);
        if (!value) return null;
        if (field==='offset') built.points=built.points.map(point=>point.map((axis,i)=>axis+value[i]));
        else if (field==='curve') built.control=value;
        else built.points[field==='start'?0:built.points.length-1]=value;
        if (field==='end' && built.at) built.at=value;
        built.anchors[field]='fixed';
        if (shotKinds.has(kind) && field===basketField(kind)) built.goal='fixed';
      }
      return actionGeometry(built,current(),prior(),built.anchors,basketChanged);
    }
    function routeSuggestion() {
      if (!['run','defend'].includes(composer.kind) || !composer.waypoints.length) return null;
      const lastScreen=recentScreen();
      if (!lastScreen || composer.player!==lastScreen.defender) return null;
      const spot=lastScreen.at || lastScreen.points?.at(-1);
      if (!spot) return null;
      const nearest=composer.waypoints.reduce((a,b)=>distance(a,spot)<distance(b,spot)?a:b);
      const progress=(nearest[0]-spot[0])*(play.direction==='left'?-1:1);
      if (distance(nearest,spot)>20 || Math.abs(progress)<3) return null;
      return progress>0?'under':'over';
    }
    function recentScreen() {
      if (isVersioned(play)) {
        const time=timeValues(list(),play).times[index];
        const screen=screenList().filter(item=>!item.visualOnly && item.from<time).sort((a,b)=>b.from-a.from)[0];
        if (screen) return {player:screen.by,target:screen.beneficiary,defender:screen.against,
          at:PL.unprojectCourtPoint(screen.center,play.court)};
      }
      return [...list().slice(0,index)].reverse()
        .map(frame=>frame.actions.find(({kind})=>kind==='screen')).find(Boolean);
    }
    function setFlight(frame,action) {
      if (!action) delete frame.ballEvent;
      else if (action.kind==='pass') frame.ballEvent={kind:'pass',from:action.player,target:action.target};
      else frame.ballEvent={kind:action.kind,from:action.player};
      updateBall(action ? ballAfter(action) : prior()?.ball ?? null,false);
    }
    function actionAt(ref) {
      const frame=current();
      if (ref==='legacy') return frame.ballAction;
      if (String(ref).startsWith('motion.')) return frame.motionActions?.[Number(ref.slice(7))];
      if (String(ref).startsWith('annotation.')) return frame.annotations?.[Number(ref.slice(11))];
      return frame.actions[ref];
    }
    function writeRoute(ref, updater) {
      const currentFrame=current();
      const action=actionAt(ref);
      if (!action || !routeKinds.has(action.kind)) return;
      const slot=String(ref);
      if (slot.startsWith('annotation.')) {
        const row=Number(slot.slice(11));
        currentFrame.annotations=currentFrame.annotations.flatMap((item,i)=> i===row ? updater(item) : [item]);
        return;
      }
      const target=slot.startsWith('motion.') ? 'motionActions' : 'actions';
      const row=target==='actions'?Number(slot):Number(slot.slice(7));
      currentFrame[target]=currentFrame[target].flatMap((item,i)=> i===row ? updater(item) : [item]);
    }
    function changeLine(ref, operation) {
      commit(()=>{
        writeRoute(ref,action=>{
          if (operation==='detach') {
            current().annotations=[...(current().annotations || []),{...clone(action),id:uid(),independent:true,
              hidden:false,anchors:{start:'fixed',end:'fixed',curve:'fixed'}}];
            return [{...action,hidden:true}];
          }
          if (operation==='remove') return [];
          if (operation==='show' || operation==='hide') return [{...action,hidden:operation==='hide'}];
          return [{...action,lineStyle:action.lineStyle==='dashed'?'solid':'dashed'}];
        });
      });
    }
    function applyAction(action,actionIndex = null) {
      if (!action) return;
      const frame=current();
      const original=actionAt(actionIndex);
      if (original && sameData(action,original)) {
        finishAction();
        render();
        return;
      }
      commit(()=>{
        if (isVersioned(play) && action.independent) {
          writeRoute(actionIndex,()=>[action]);
          finishAction();
          return;
        }
        if (isVersioned(play)) {
          action={...action,id:original?.id || uid(),fromFrameId:prior()?.id,toFrameId:frame.id};
          const changedEnd=routeKinds.has(action.kind) && composer?.geometry.end!==undefined;
          const player=changedEnd && frame.players.find(({id})=>id===action.player);
          if (player) {
            [player.x,player.y]=action.points.at(-1);
            action.anchors.end='arrival';
          }
          if (String(actionIndex).startsWith('motion.')) {
            writeRoute(actionIndex,()=>[action]);
            markAuthoredReview(frame);
            touchNext(action.player);
            finishAction();
            return;
          }
          if (player) {
            reviewGeometry(list(),index,player.id);
            touchNext(player.id);
          }
        }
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
        if (String(actionIndex).startsWith('motion.') || String(actionIndex).startsWith('annotation.')) {
          writeRoute(actionIndex,()=>[]);
          finishAction();
          return;
        }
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
    function canPreview() {
      const inconsistent=isVersioned(play)?-1:list().findIndex((frame,i)=>!!transitionError(list(),i));
      if (inconsistent>=0) {
        index=inconsistent;
        finishAction();
        notice=`第 ${index+1} 帧需要核对。${transitionError(list(),index)}`;
        render();
        return false;
      }
      const invalid=Object.keys(timeValues(list(),play).errors);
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
      PL.preview(savedCandidate(),{frameIndex:fromCurrent?index:0,scenario,trigger});
    }
    function showSave() {
      saveForm={title:play.title,category:play.category,tags:play.tags.join('、'),errors:{}};
      modal='save';
      render();
    }
    function save() {
      const errors={};
      if (!saveForm.title.trim()) errors.title='请输入战术名称。';
      if (!saveForm.category) errors.category='请选择分类。';
      const problem=saveIssue(play);
      if (problem) errors.general=problem.message;
      const fields={
        title:saveForm.title.trim(),
        category:saveForm.category,
        tags:[...new Set(saveForm.tags.split(/[,，、]/).map(tag=>tag.trim()).filter(Boolean))]
      };
      const formal={...savedCandidate(),...fields};
      const validation=isVersioned(formal)?PL.validateAnimation?.(formal,{stage:'save'}):null;
      if (!errors.general && validation && !validation.passed) {
        const issue=validation.issues.find(item=>['error','confirm'].includes(item.severity));
        errors.general=issue?.message || '战术动作尚未通过检查。请返回画板核对。';
        if (issue) {
          const target=play.scenarios?.find(item=>item.id===issue.branch);
          scenario=target?.id || '';
          const id=issue.frameId || issue.frameIds?.at(-1);
          const targetIndex=list().findIndex(item=>item.id===id);
          if (targetIndex>=0) index=targetIndex;
        }
      }
      saveForm.errors=errors;
      if (Object.keys(errors).length) {
        if (problem?.frameIndex>=0) {
          if (play.scenarios?.length) scenario=play.scenarios[problem.branchIndex].id;
          index=problem.frameIndex;
          finishAction();
          persist();
        }
        render();
        return;
      }
      Object.assign(play,fields);
      draftChanged=draftPending=true;
      const draftSaved=persist();
      if (draftConflict) {
        saveForm.errors={failed:'另一标签页已保存新版本。请返回画板，重新载入或另存副本。'};
        render();
        return;
      }
      try {
        PL.saveFormal(formal,{expectedRevision:storedVersion});
        storedVersion=PL.draftVersion(play.id);
      } catch (error) {
        saveForm.errors={failed:isConflict(error)?'另一标签页已保存新版本。请返回画板，重新载入或另存副本。':draftSaved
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
        const screens=screenList();
        if (!play.scenarios?.length) play.scenarios=[{id:'main',name:'主情景',frames:play.frames,
          ...(isVersioned(play)&&{screens:clone(screens),phases:clone(play.phases || [])})}];
        const branch={id:uid(),name:trimmed,frames:source,fromFrame:current().id};
        if (isVersioned(play)) {
          const end=timeValues(list(),play).times[index];
          branch.screens=clone(screens.filter(screen=>screen.from<=end));
          branch.phases=clone((play.phases || []).filter(phase=>phase.last<=index));
          branch.responsibilities=clone(responsibilities().filter(task=>source.some(frame=>frame.id===task.frameId)));
        }
        play.scenarios.push(branch);
        scenario=branch.id;
        composer=null;
        pending=null;
        recentMover='';
        modal='';
        notice='已沿用分支点之前的站位、动作和球权。可添加下一关键帧。';
      });
    }
    function responsibilities() {
      return play.scenarios?.find(item=>item.id===scenario)?.responsibilities || play.responsibilities || [];
    }
    function assignResponsibilities(tasks) {
      const branch=play.scenarios?.find(item=>item.id===scenario);
      if (branch) branch.responsibilities=tasks;
      if (!branch || branch===play.scenarios?.[0]) play.responsibilities=tasks;
    }
    function suggestOpening(count, fourth='corner') {
      const item=PL.Animation?.makeAnimationOpening(play,{strongSide:offense.slice(0,count),fourth});
      if (!item) return;
      proposal={...play,opening:item.opening,responsibilities:item.responsibilities,
        frames:[{...current(),players:item.players,ball:item.ball}]};
      modal='opening';
      render();
    }
    function applyOpening() {
      commit(()=>{
        current().players=proposal.frames[0].players;
        current().ball=proposal.frames[0].ball;
        play.opening=proposal.opening;
        assignResponsibilities(proposal.responsibilities);
        touchNext();
        proposal=null;
        modal='';
      });
    }
    const personalTemplateKey=PL.storageKey('playlines-personal-action-templates-v1');
    const drillId='screen-drill';
    const drillCoverage={switch:'换防',over:'挤过',under:'绕后',hedge:'大延误',drop:'沉退',trap:'夹击'};
    const drillFinishes={roll:'顺下接球上篮','short-roll':'短顺下接球',pop:'外弹接投','holder-shot':'持球人出手'};
    function personalTemplates() {
      try {
        const saved=JSON.parse(localStorage.getItem(personalTemplateKey));
        return Array.isArray(saved)?saved:[];
      } catch {
        return [];
      }
    }
    function availableTemplates() {
      const defaults=PL.actionTemplates || [];
      const drill=PL.compileScreenDrill && defaults.find(({id})=>id==='CT-04');
      const guided=drill?{...drill,id:drillId,title:'持球挡拆 · 自选攻防',
        test:'从同一开场选择防守应对和进攻终结，逐帧核对借过、交接、接球与出手。'}:null;
      return [...(guided?[guided]:[]),...defaults,...personalTemplates()];
    }
    function showTemplates() {
      const [first]=availableTemplates();
      if (!first) {
        notice='当前构建没有可用的动作素材。';
        render();
        return;
      }
      templateEditor={id:first.id,roles:Object.fromEntries(ids.map(id=>[id,id])),note:'',time:representativeTime(first),
        coverage:'switch',outcome:'roll',direction:play.direction};
      modal='template';
      render();
    }
    function currentTemplate() {
      return availableTemplates().find(({id})=>id===templateEditor?.id);
    }
    function representativeTime(template) {
      if (template.id===drillId) return 2.1;
      const focus=template.focus || 0;
      return template.representativeTime ?? ((template.play.frames[focus]?.t ?? 0)+(template.play.frames[focus-1]?.t ?? 0))/2;
    }
    function draftInsertion() {
      if (index!==list().length-1 || modesFor(play)==='clock') {
        return {ok:false,issues:[{message:'请选最后一个关键帧再接动作，或另起回合。进攻钟稿需先为新动作预留秒数。'}]};
      }
      const direction=templateEditor.direction;
      const selected=currentTemplate();
      if (selected.id===drillId) {
        const {roles,coverage,outcome}=templateEditor;
        const assembled=PL.compileScreenDrill({
          handler:roles.o1,screener:roles.o2,marker:roles.d1,partner:roles.d2,coverage,outcome,direction,
          title:`${drillCoverage[coverage]} · ${drillFinishes[outcome]}`
        });
        if (!assembled.ok) return assembled;
        return PL.compileActionTemplate({...selected,play:assembled.play},{court:play.court,direction,startFrame:current()});
      }
      return PL.compileActionTemplate(selected,{court:play.court,direction,roles:templateEditor.roles,startFrame:current()});
    }
    function applyTemplate() {
      const result=draftInsertion();
      if (!result?.ok) return;
      const start=current();
      const blank=list().length===1 && start.players.every(player=>player.placed===false);
      const base=blank?[]:list().slice();
      const offset=timeValues(list(),play).times.at(-1);
      const source=currentTemplate();
      const template=result.play;
      const keptFrames=blank?template.frames:template.frames.slice(1);
      const frameIds=new Map(template.frames.map((frame,i)=>[frame.id,(i!==0 || blank)?uid():start.id]));
      const adopted=keptFrames.map(({id,actions,...frame})=>({...frame,id:frameIds.get(id),weight:frame.duration || 1,
        actions:actions.map(action=>({...action,id:uid(),templateId:source.id,templateVersion:source.templateVersion,
          fromFrameId:frameIds.get(action.fromFrameId) || null,toFrameId:frameIds.get(action.toFrameId)}))
      }));
      commit(()=>{
        const revised=base.concat(adopted);
        if (blank) {
          play.direction=template.direction;
          play.title=play.title || template.title || source.title;
          play.category=play.category || (PL.categories.includes(template.category)?template.category:'其他');
          if (!play.tags.length && template.tags) play.tags=clone(template.tags);
          if (template.opening) play.opening=clone(template.opening);
          if (template.constraints && Object.keys(template.constraints).length) play.constraints=clone(template.constraints);
        }
        updateFrames(revised);
        const times=timeValues(revised,play).times;
        const startIndex=blank?0:base.length-1;
        const actualStart=times[startIndex];
        const duration=times.at(-1)-actualStart;
        const sourceDuration=template.frames.at(-1).t;
        const scale=sourceDuration?duration/sourceDuration:1;
        const screens=template.screens.map(screen=>({...screen,id:uid(),
          from:actualStart+screen.from*scale,to:actualStart+screen.to*scale}));
        updateScreens([...screenList(),...screens]);
        const basePhase=base.length?base.length-1:0;
        const phase={id:uid(),title:template.title || source.title,test:template.description || source.test,roles:Object.values(result.roles),
          first:basePhase,last:revised.length-1,firstFrameId:revised[basePhase].id,lastFrameId:revised.at(-1).id,
          templateId:source.id,templateVersion:source.templateVersion,source:source.source};
        const branch=play.scenarios?.find(item=>item.id===scenario);
        if (branch) branch.phases=[...(branch.phases || []),phase];
        if (!branch || branch===play.scenarios?.[0]) play.phases=[...(play.phases || []),phase];
        if (template.responsibilities?.length) {
          const attached=template.responsibilities.map(task=>({...task,
            frameId:frameIds.get(task.frameId),establishedFrameId:frameIds.get(task.establishedFrameId)}));
          assignResponsibilities([...responsibilities(),...attached]);
        }
        play.templateVersion=source.templateVersion;
        index=startIndex;
        finishAction();
        templateEditor=null;
        modal='';
        notice=offset || !blank?'动作已接到上一帧之后。请核对衔接与球权。':'动作已加入新战术，可逐帧调整。';
      });
    }
    function showCalibration() {
      if (!index) {
        notice='请选一个有前置站位的过渡，再另存个人动作。';
        render();
        return;
      }
      templateEditor={name:current().title || '个人校准动作',note:current().note || '',time:0};
      modal='calibration';
      render();
    }
    function saveCalibration() {
      const title=templateEditor.name.trim();
      if (!title) {
        notice='为个人动作填写名称。';
        render();
        return;
      }
      const id=uid();
      const times=timeValues(list(),play).times;
      const start=times[index-1];
      const end=times[index];
      const head={...clone(prior()),t:0,duration:0,actions:[]};
      for (const key of ['ballEvent','ballAction','motionActions','reviewStarts','annotations']) delete head[key];
      const finish={...clone(current()),t:end-start,duration:end-start,note:templateEditor.note.trim()};
      const screens=screenList().filter(screen=>screen.from<=end && screen.to>=start)
        .map(screen=>({...clone(screen),from:Math.max(0,screen.from-start),to:Math.min(end,screen.to)-start}));
      const calibration={id,title,category:'个人校准',test:templateEditor.note.trim(),templateVersion:play.animationVersion,
        source:play.caseRef?.game?.sources || [],focus:1,representativeTime:(end-start)/2,
        play:{id,title,court:play.court,direction:play.direction,timeMode:'duration',
          animationVersion:play.animationVersion,rulesVersion:play.rulesVersion,frames:[head,finish],screens}};
      try {
        localStorage.setItem(personalTemplateKey,JSON.stringify([...personalTemplates(),calibration]));
      } catch {
        notice='个人动作保存失败。请清理浏览器空间后重试。';
        render();
        return;
      }
      templateEditor=null;
      modal='';
      notice='个人动作已保存，可从「插入动作」选用。';
      render();
    }
    const tasks = {normal:'普通盯人',chase:'跟随',denial:'拒接',front:'绕前',switch:'换防',hedge:'大延误',
      help:'协防',recover:'回位',drop:'沉退',trap:'夹击',zone:'区域轮转'};
    function recordDefense(form) {
      const values=new FormData(form);
      const {kind,defender,attacker,fromAttacker,partner,passer,weakHelp,delay,note}=Object.fromEntries(values);
      const q=timeNumber(delay)/100;
      const rejectsPass=kind==='front' || kind==='denial';
      if (!tasks[kind] || !defender || (!attacker && kind!=='zone') || !(q>=0 && q<1) ||
          (kind==='switch' && (!fromAttacker || !partner || defender===partner || fromAttacker===attacker)) ||
          (rejectsPass && (!passer || passer===attacker)) || (kind==='front' && (!weakHelp || defender===weakHelp))) {
        notice='请核对职责、交接双方和启动延迟。';
        render();
        return;
      }
      const task={kind,frameId:current().id,defender,attacker,trigger:note.trim()};
      if (kind==='switch') Object.assign(task,{fromAttacker,partner,afterScreen:true});
      if (rejectsPass) task.passer=passer;
      if (kind==='front') task.partner=weakHelp;
      if (kind==='hedge') task.afterScreen=true;
      commit(()=>{
        const frame=current();
        const actual={...frame.reviewStarts};
        if (q && index) actual[defender]=q;
        else delete actual[defender];
        frame.reviewStarts=actual;
        assignResponsibilities([...responsibilities().filter(item=>item.frameId!==frame.id || item.defender!==defender),task]);
      });
    }
    const openingTasks={receive:'接应',space:'拉开牵制',clear:'清空通道',trailer:'拖后接应',advance:'前场推进'};
    function recordOpeningRole(form) {
      const {player,kind,reason}=Object.fromEntries(new FormData(form));
      if (!isPlaced(player) || !openingTasks[kind] || !reason.trim()) return;
      commit(()=>{
        play.opening={...play.opening,roles:{...play.opening?.roles,[player]:{kind,reason:reason.trim()}}};
      });
    }
    function courtFor(frame, extras={}) {
      return PL.court(frame,{court:play.court,direction:play.direction,showBall:true,
        ...(isVersioned(play)&&{...play,screens:screenList(),diagramTime:frame.t}),...extras});
    }
    function pickPointButton(label,key) {
      const choosing=composer.pickPoint===key;
      return `<button type="button" class="ed-button${active(choosing)}" data-ed="pick-point:${key}" aria-pressed="${choosing}" aria-label="在画板选择${label}">${choosing?'取消选点':'在画板选点'}</button>`;
    }
    function rosterModeField(field, mode) {
      return `<label class="ed-field">人数模式<select data-field="${field}"><option value="five-on-five"${mode!=='practice'?' selected':''}>五对五</option><option value="practice"${mode==='practice'?' selected':''}>少人练习</option></select></label>`;
    }
    function roster() {
      const teams=[['进攻',offense],['防守',defense]];
      const tools=[['move','选择／移动','move'],['ball','设持球','ball'],['screen','挡拆','screen'],
        ['off-ball-screen','新增无球掩护','screen'],['pass','传球与投篮','pass'],['route','路线与其他动作','route']];
      if (index) tools.push(['event','抢断与封盖','ball']);
      return `<section class="ed-panel ed-tools" aria-label="球员与工具"><h2 class="ed-panel-label">球员${`<span class="ed-subtle">${current().players.filter((p)=>p.placed!==false).length} / 10</span>`}</h2><div class="ed-panel-body">${isVersioned(play)&&draftStarted?rosterModeField('roster-mode',play.rosterMode):''}${teams.map(([label,team])=>`<div class="ed-roster-block"><span class="ed-subtle">${label}</span><div class="ed-roster-group">${team.map((id)=>`<button type="button" class="ed-chip-player${active(selected===id)}${isPlaced(id)?'':' unplaced'}" data-ed="select:${id}" data-roster="${id}" draggable="true" aria-label="${nameOf(id)}${isPlaced(id)?'':'，未上场'}${currentBall()===id?'，持球':''}" title="${nameOf(id)}${isPlaced(id)?'':'，未上场'}">${token(id,currentBall()===id)}</button>`).join('')}</div></div>`).join('')}${current().players.some((player)=>player.placed===false) ? `<div class="ed-roster-fill">${button('套用开场站位','fill')}</div>`:''}${isVersioned(play)&&!index?`<div class="ed-roster-fill">${button('三人起手','suggest-opening:3')}${button('四人起手','suggest-opening:4')}</div>`:''}</div><div class="ed-tool-region"><h2 class="ed-panel-label">战术工具</h2><div class="ed-tool-list ed-panel-body">${tools.map(([id,label,glyph])=>`<button type="button" class="ed-tool${active(activeTool===id)}" data-ed="tool:${id}" aria-pressed="${activeTool===id}">${icon(glyph)}${label}</button>`).join('')}</div></div></section>`;
    }
    function stage() {
      const frame=current();
      const timing=isVersioned(play)?timeValues(list(),play).times:null;
      let diagramTime=timing?.[index];
      const previewed=pending?.preview?pending.action:composer?.preview && composer.type!=='event'?composedAction():null;
      let visualFrame=previewed?{...frame,actions:[previewed],ballEvent:null,ballAction:null}:frame;
      const event=composer?.type==='event' && composer.preview && eventDetails();
      if (event) {
        const times={release:Math.max(0,event.release-0.02),flight:(event.release+event.contact)/2,
          contact:event.contact,end:1};
        const end={...frame,duration:1,ball:eventBall(event),ballEvent:event,ballAction:null,
          actions:frame.actions.filter(({kind})=>!flightKinds.has(kind))};
        const fraction=times[composer.preview];
        const settings={court:play.court,direction:play.direction,...(isVersioned(play)&&play),timeMode:'duration'};
        visualFrame=PL.makeTimeline(settings,[prior(),end]).at(fraction).frame;
        if (timing) diagramTime=timing[index-1]+(timing[index]-timing[index-1])*fraction;
      }
      const count=frame.players.filter((p)=>p.placed!==false).length;
      const placing=!!(composer?.draw || composer?.pickPoint || screenEditor?.pick);
      const hint=composer?.pickPoint || screenEditor?.pick?'点击球场设置所选坐标。':activeTool==='ball'?'点击球员设置球权。':composer?.draw?'点击球场补画经过点，完成后在动作面板确认。':activeTool==='screen'&&pending?.type==='screen'?'点击球场候选或使用动作面板名单。':count<10?'从名单拖入球员，或选中后点击球场放置。':'拖动球员调整站位。';
      return `<section class="ed-stage" aria-label="战术画板"><div class="ed-panel"><div class="ed-stage-head"><div class="ed-frame-current"><b class="ed-frame-index">第 ${index+1} 帧</b><span>${esc(textOf(frame))}</span></div><div class="ed-hstack">${button('半场','court:half',{active:play.court==='half'})}${button('全场','court:full',{active:play.court==='full'})}<span class="ed-split"></span>${iconButton('撤销','undo','undo',!historyStack.length)}${iconButton('重做','redo','redo',!futureHistory.length)}</div></div><div class="ed-court" data-tool="${placing?'point':activeTool}" tabindex="0" aria-label="球场。可选中球员后按 Enter 使用默认站位">${courtFor(visualFrame,{diagramTime,selected,candidates:pending?.type==='screen'?pending.options:[],editScreens:true,editRoutes:activeTool==='move',showAllScreens:!!screenEditor,showHiddenScreens:!!screenEditor,selectedScreen:screenEditor?.id})}</div><div class="ed-stage-foot"><span>${hint}</span>${(play.court==='full' || isVersioned(play))?`<label class="ed-direction">进攻篮筐 <select data-field="direction" aria-label="进攻篮筐"><option value="right"${play.direction!=='left'?' selected':''}>右端</option><option value="left"${play.direction==='left'?' selected':''}>左端</option></select></label>`:`<span>朝 ${play.direction==='left'?'左':'右'} 篮进攻</span>`}</div></div><div class="ed-offcourt"><div class="ed-branch-controls"><span class="ed-subtle">防守情景</span>${play.scenarios?.length?`<select aria-label="防守情景" data-field="scenario">${play.scenarios.map((item)=>`<option value="${esc(item.id)}"${item.id===scenario?' selected':''}>${esc(item.name)}</option>`).join('')}</select>`:'<span class="ed-subtle">主情景</span>'}</div>${button('新增防守情景','branch',{icon:'branch'})}${isVersioned(play)?button('插入动作','insert-template',{icon:'plus'})+button('另存个人动作','save-calibration',{disabled:!index}):''}</div></section>`;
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
      const recommendation=source?.independent?null:routeSuggestion();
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
        ${source?.independent?`<label class="ed-field">整条注记平移 x,y<input data-field="action-fixed-offset" value="${esc(geometry.offset??'')}" placeholder="例如 2, -1"></label>`:''}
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
      if (isVersioned(play)) {
        (current().motionActions || []).forEach((action,index)=>{
          if (!confirmed.some(item=>item.action.id===action.id && action.id)) confirmed.push({action,index:`motion.${index}`});
        });
        (current().annotations || []).forEach((action,index)=>confirmed.push({action,index:`annotation.${index}`}));
      }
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
        return `<div class="ed-action-card ok"><strong>${action.independent?'独立路线注记':screenAction?'已记录掩护':actions[action.kind] || '已记录动作'}</strong><p>${esc(actionSummary(action))}</p>${screenAction?`${participant(action.player,'掩护人')}${participant(handler,'被掩护人')}${participant(defender,'对应防守人')}`:''}<div class="ed-hstack">${button(screenAction?'更换参与者':'修改',`edit-action:${i}`)}${button(screenAction?'撤销标注':'移除',`remove-action:${i}`)}</div>${isVersioned(play) && routeKinds.has(action.kind)?`<div class="ed-hstack">${button(action.lineStyle==='dashed'?'改为实线':'改为虚线',`line-style:${i}`)}${action.independent?'':button(action.hidden?'显示路线':'隐藏路线',`line-${action.hidden?'show':'hide'}:${i}`)+button('转为独立注记',`line-detach:${i}`)}</div>`:''}</div>`;
      }).join('');
    }
    function screensPanel() {
      if (!isVersioned(play) || !screenList().length) return '';
      const labels=screenList().map(screen=>`<li>${button(`${screen.visualOnly?'注记':'掩护'} · ${nameOf(screen.by)} → ${nameOf(screen.beneficiary)} · ${screen.from.toFixed(3)} 秒${screen.hidden?'（已隐藏）':''}`, `select-screen:${screen.id}`, {active:screenEditor?.id===screen.id})}</li>`).join('');
      const marker=screenList().find(screen=>screen.id===screenEditor?.id);
      const field=(label,key)=>`<label class="ed-field">${label}<input data-screen-field="${key}" inputmode="text" value="${esc(screenEditor[key])}"></label>`;
      const settings=marker?`<div class="ed-action-card" aria-label="掩护屏设置">
        <strong>${marker.visualOnly?'独立掩护注记':'修改掩护屏'}</strong>
        <p>${nameOf(marker.by)}为${nameOf(marker.beneficiary)}掩护，挡住${nameOf(marker.against)}。</p>
        <div class="ed-point-field">${field('屏中心 x,y','position')}${button(screenEditor.pick?'取消选点':'在画板选点','pick-screen',{active:screenEditor.pick})}</div>
        ${field('旋转角度','rotation')}
        <div class="ed-field-grid">${field('出现秒数','from')}${field('消失秒数','to')}</div>
        <label class="ed-field"><span><input type="checkbox" data-screen-field="hidden"${screenEditor.hidden?' checked':''}> 隐藏掩护屏</span></label>
        <div class="ed-hstack">${button('应用','update-screen:apply',{primary:true})}${button('取消','cancel-screen')}${marker.visualOnly?'':button('按当前站位重算','update-screen:recalculate')}</div>
        <div class="ed-hstack">${marker.visualOnly?'':button('移除标注','update-screen:hide')+button('移为独立注记','update-screen:annotation')}${button(marker.visualOnly?'删除注记':'删除掩护事件','update-screen:delete-action')}</div>
      </div>`:'';
      return `<section class="ed-inspector-section ed-screens" aria-label="掩护屏"><h3>掩护屏</h3><ul>${labels}</ul>${settings}</section>`;
    }
    function defensePanel() {
      if (!isVersioned(play)) return '';
      const currentTasks=responsibilities().filter(task=>task.frameId===current().id);
      const labels=currentTasks.map(task=>`<li>${esc(tasks[task.kind] || task.kind)} · ${nameOf(task.defender)} → ${nameOf(task.attacker)}${task.passer?` · 封 ${nameOf(task.passer)} 的传球线`:''}${task.kind==='front'&&task.partner?` · ${nameOf(task.partner)} 护篮`:''} ${button('删除职责',`remove-defense:${task.defender}`)}</li>`).join('');
      return `<details class="ed-inspector-section"><summary>防守职责</summary>${labels?`<ul>${labels}</ul>`:''}<form data-edform="defense">
        <label class="ed-field">任务<select name="kind">${Object.entries(tasks).map(([id,label])=>`<option value="${id}">${label}</option>`).join('')}</select></label>
        <label class="ed-field">执行防守人<select name="defender">${playerOptions(defense.filter(isPlaced),selected?.startsWith('d')?selected:null)}</select></label>
        <label class="ed-field">负责进攻人<select name="attacker">${playerOptions(offense.filter(isPlaced),null)}</select></label>
        <label class="ed-field">原进攻对位（换防）<select name="fromAttacker">${playerOptions(offense.filter(isPlaced),null)}</select></label>
        <label class="ed-field">交接防守人（换防）<select name="partner">${playerOptions(defense.filter(isPlaced),null)}</select></label>
        <label class="ed-field">传球人（绕前／拒接）<select name="passer">${playerOptions(offense.filter(isPlaced),rightNowBall())}</select></label>
        <label class="ed-field">弱侧护篮（绕前）<select name="weakHelp">${playerOptions(defense.filter(isPlaced),null)}</select></label>
        <label class="ed-field">触发说明<input name="note" placeholder="例如 接稳后上夹击"></label>
        <label class="ed-field">过渡内延迟 %<input name="delay" inputmode="decimal" value="0"></label>
        <button type="submit" class="ed-button">记录职责</button></form></details>`;
    }
    function openingPanel() {
      if (!isVersioned(play) || index || !ids.some(isPlaced)) return '';
      const labels=Object.entries(play.opening?.roles || {}).map(([id,role])=>`<li>${nameOf(id)} · ${esc(openingTasks[role.kind] || role.kind)} · ${esc(role.reason)}</li>`).join('');
      return `<details class="ed-inspector-section"><summary>开场职责</summary>${labels?`<ul>${labels}</ul>`:''}<form data-edform="opening-role">
        <label class="ed-field">球员<select name="player" required>${playerOptions(ids.filter(isPlaced),selected)}</select></label>
        <label class="ed-field">开场任务<select name="kind">${Object.entries(openingTasks).map(([id,label])=>`<option value="${id}">${label}</option>`).join('')}</select></label>
        <label class="ed-field">站位依据<input name="reason" required maxlength="100" placeholder="例如 全场推进时保护后场"></label>
        <button type="submit" class="ed-button">记录开场职责</button></form></details>`;
    }
    function rightNowBall() {
      return currentBall() || prior()?.ball;
    }
    function timePanel() {
      const mode=modesFor(play);
      const {times,errors}=timeValues(list(),play);
      const timeForm=mode==='auto'?`<p class="ed-subtle">${isVersioned(play)?'按过渡权重分配全段 8 秒。单帧开场为 0 秒。':'每段默认 1 秒，可直接预览和保存。'}</p>`:`<div class="ed-clock-title"><strong>${mode==='clock'?'剩余秒数':'从上一帧到本帧'}</strong><span class="ed-subtle">${mode==='clock'?'0–24 秒':'秒'}</span></div><div class="ed-clock-table">${list().map((frame,i)=>`<div class="ed-clock-row${active(i===index)}"><label for="ed-time-${i}" title="${esc(textOf(frame))}">${i+1} · ${esc(textOf(frame))}</label>${mode==='duration'&&i===0?'<span aria-label="起始帧无需用时">—</span>':`<input id="ed-time-${i}" data-field="time:${i}" type="text" inputmode="decimal" maxlength="12" value="${esc(frame[mode]??'')}" placeholder="—" aria-invalid="${!!errors[i]}"${errors[i]?` aria-describedby="ed-time-error-${i}"`:''}>`}${errors[i]?`<span class="ed-field-error" id="ed-time-error-${i}">${esc(errors[i])}</span>`:''}</div>`).join('')}</div><div class="ed-time-foot"><p class="ed-subtle">${mode==='clock'?'读数间留空的帧均分时间，区间外采用自动节奏。':'留空的段使用自动节奏。'}</p><span class="ed-use-time">演示 ${numberText(times.at(-1)||0)} 秒</span></div>`;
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
      return `<aside class="ed-panel ed-inspector" aria-label="当前关键帧详情"><h2 class="ed-panel-label">当前关键帧<span class="ed-subtle">${index+1} / ${list().length}</span></h2><div class="ed-inspector-scroll">${timeOpen?timePanel():''}${reviewActions?actionDetails+details:details+actionDetails}${screensPanel()}${defensePanel()}${openingPanel()}${validationPanel()}</div>${timeOpen?'':timePanel()}<div class="ed-inspector-section ed-preview-from">${button('从当前帧预览','preview-current',{icon:'play'})}</div></aside>`;
    }
    function timeline() {
      const all=list();
      const {times}=timeValues(all,play);
      return `<section class="ed-panel ed-timeline" aria-label="关键帧帧带"><div class="ed-timeline-head"><h2>关键帧 <small>${all.length} 帧</small></h2><div class="ed-hstack">${iconButton('上一帧','previous','left',index===0)}${iconButton('下一帧','next','right',index===all.length-1)}<div class="ed-menu-anchor">${iconButton('管理当前帧','frame-menu','dots')}${frameMenu?`<div class="ed-popover"><button data-ed="insert">在当前帧后插入</button><button data-ed="duplicate">复制当前帧</button><button data-ed="earlier"${disabled(index===0)}>向前移动</button><button data-ed="later"${disabled(index===all.length-1)}>向后移动</button><button data-ed="delete"${disabled(all.length===1)}>删除当前帧</button></div>`:''}</div>${button('添加下一关键帧','add',{primary:true,icon:'plus'})}</div></div><div class="ed-strip">${all.map((frame,i)=>`<div class="ed-frame-tile${active(i===index)}"><button type="button" class="ed-frame-select" data-ed="frame:${i}" aria-label="第 ${i+1} 帧，${esc(textOf(frame))}" aria-current="${i===index?'step':'false'}"><div class="ed-frame-court">${courtFor(frame,{diagramTime:times[i]})}</div><span class="ed-tile-caption"><b>${String(i+1).padStart(2,'0')}</b><span>${esc(textOf(frame))}</span></span><span class="ed-frame-note">${frame.review?'待复核':modesFor(play)!=='auto'?`${numberText(times[i])} 秒`:frame.actions.length?`${frame.actions.length} 个已确认动作`:i===0?'开场':'待编排'}</span></button></div>`).join('')}<button type="button" class="ed-add-tile" data-ed="add">＋ 下一关键帧</button></div></section>`;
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
      restoreFocus=modal==='save'?'save':modal==='branch'?'branch':'preview';
      modal='';
      proposal=null;
      templateEditor=null;
      render();
    }
    function templatePreview(tactic, time) {
      const {frame}=PL.makeTimeline(tactic).at(time);
      return PL.court(frame,{...tactic,diagramTime:time});
    }
    function templateDialog() {
      const template=currentTemplate();
      const authored=draftInsertion();
      const candidate=authored?.ok?authored.play:template.play;
      const clock=PL.makeTimeline(candidate).duration;
      const pickRole=(key,label)=>`<label class="ed-field">${label}<select data-field="template-role:${key}">${playerOptions(key[0]==='o'?offense:defense,templateEditor.roles[key])}</select></label>`;
      const select=`<label class="ed-field">动作与攻防应对<select data-field="template-id">${availableTemplates().map(item=>`<option value="${esc(item.id)}"${item.id===template.id?' selected':''}>${esc(item.id.startsWith('CT-')?item.id+' · '+item.title:item.title)}</option>`).join('')}</select></label>`;
      const option=(label,field,choices)=>`<label class="ed-field">${label}<select data-field="template-${field}">${Object.entries(choices).map(([id,text])=>`<option value="${id}"${id===templateEditor[field]?' selected':''}>${text}</option>`).join('')}</select></label>`;
      const strategies=template.id===drillId?`<div class="ed-field-grid">${option('防守应对','coverage',drillCoverage)}${option('进攻选择','outcome',drillFinishes)}</div>`:'';
      const direction=list().length===1 && current().players.every(player=>player.placed===false)?option('进攻篮筐','direction',{right:'右端',left:'左端'}):'';
      const roleSelects=['o1','o2','d1','d2'].map((key,i)=>pickRole(key,['持球人','掩护人／接应人','持球对位','掩护对位'][i])).join('');
      const details=authored?.issues?.map(issue=>`<li>${esc(issue.message)} ${esc((issue.actors || []).map(nameOf).join('、'))}</li>`).join('');
      const references=(template.source || []).filter(item=>Array.isArray(item) && /^https:\/\//.test(item[1]))
        .map(([title,url])=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>`).join(' ');
      return `<h2 id="ed-dialog-title">插入动作</h2>${select}${direction}${strategies}<div class="ed-field-grid">${roleSelects}</div>
        <p>${esc(template.test || template.play.description)}</p><p>${references}</p>
        ${details?`<ul class="ed-notice warn">${details}</ul>`:''}
        <div data-ed-template-board>${templatePreview(candidate,templateEditor.time)}</div>
        <label class="ed-field">预演时间<input type="range" min="0" max="${clock}" step=".01" value="${templateEditor.time}" data-field="template-time"></label>
        <div class="ed-modal-actions">${button('取消','close-modal')}${button('接到当前战术','confirm-template',{primary:true,disabled:!authored?.ok})}</div>`;
    }
    function dialog(layer) {
      if (!layer) return '';
      let body='';
      if (layer==='setup') {
        body=`<h2 id="ed-dialog-title">开始画战术</h2><p>选择场型。你可以在画板上继续调整进攻方向和人数模式。</p><div class="ed-court-choice"><button type="button" data-ed="setup-court:half" class="${active(selectedCourt==='half')}" aria-pressed="${selectedCourt==='half'}">${shortCourt('half')}半场</button><button type="button" data-ed="setup-court:full" class="${active(selectedCourt==='full')}" aria-pressed="${selectedCourt==='full'}">${shortCourt('full')}全场</button></div>${isVersioned(play)?`<label class="ed-field">进攻篮筐<select data-field="setup-direction"><option value="right"${selectedDirection==='right'?' selected':''}>右端</option><option value="left"${selectedDirection==='left'?' selected':''}>左端</option></select></label>${rosterModeField('setup-roster',selectedRoster)}`:''}<div class="ed-modal-actions">${button('取消新建','cancel-new')}${button('开始布阵','begin',{primary:true})}</div>`;
      } else if (layer==='leave') {
        body=`<h2 id="ed-dialog-title">草稿未保存</h2><p>浏览器暂时无法写入草稿。保存成功后将继续前往刚才选择的页面。</p><div class="ed-modal-actions">${button('继续编辑','continue-editing')}${button('重试保存并返回','retry-leave',{primary:true})}</div>`;
      } else if (layer==='branch') {
        body=`<h2 id="ed-dialog-title">新增防守情景</h2><p>从第 ${index+1} 帧「${esc(textOf(current()))}」分岔，沿用此前的十人站位、动作与球权。</p><form data-edform="branch"><label class="ed-field">情景名称<input name="branchName" required maxlength="24" placeholder="例如 绕后后外线出手" value="${esc(branchName)}"></label>${notice?`<div class="ed-notice error">${esc(notice)}</div>`:''}<div class="ed-modal-actions">${button('取消','close-modal')}<button type="submit" class="ed-button primary">创建情景</button></div></form>`;
      } else if (layer==='opening') {
        body=`<h2 id="ed-dialog-title">预览开场站位</h2><p>进攻侧有 ${proposal.opening.strongSide.length} 人。弱侧负责接应，防守人保持篮侧对位。</p>${proposal.opening.strongSide.length===4?`<label class="ed-field">弱侧接应位置<select data-field="opening-fourth"><option value="corner"${proposal.opening.supportPosition==='corner'?' selected':''}>弱侧底角</option><option value="wing"${proposal.opening.supportPosition==='wing'?' selected':''}>弱侧 45°</option></select></label>`:''}${PL.court(proposal.frames[0],proposal)}<div class="ed-modal-actions">${button('取消','close-modal')}${button('采用站位','confirm-opening',{primary:true})}</div>`;
      } else if (layer==='template') {
        body=templateDialog();
      } else if (layer==='calibration') {
        body=`<h2 id="ed-dialog-title">保存个人动作</h2><p>保存本段起止位置、轨迹、掩护和球权，可在新战术中复用。</p>
          <label class="ed-field">动作名称<input maxlength="48" data-field="calibration-name" value="${esc(templateEditor.name)}"></label>
          <label class="ed-field">校准备注<textarea data-field="calibration-note">${esc(templateEditor.note)}</textarea></label>
          ${courtFor(current())}
          <div class="ed-modal-actions">${button('取消','close-modal')}${button('保存动作','confirm-calibration',{primary:true})}</div>`;
      } else if (layer==='turn' || layer==='upgrade') {
        const source=list()[index] || list()[0];
        const amended=proposal.scenarios?.find(item=>item.id===scenario)?.frames || proposal.frames;
        const candidate=amended[index] || amended[0];
        const total=play=>timeValues(play.frames,play).times.at(-1) || 0;
        const checks=layer==='upgrade'?PL.validateAnimation?.(timedPlay(proposal),{stage:'editor'}):null;
        const details=checks?.issues?.slice(0,4).map(issue=>`<li>${esc(issue.message)}</li>`).join('');
        body=`<h2 id="ed-dialog-title">${layer==='turn'?'预览攻筐变更':'按新版另存'}</h2><div class="ed-court-choice"><div>原版 · ${numberText(total(play))} 秒${courtFor(source)}</div><div>拟议版本 · ${numberText(total(proposal))} 秒${PL.court(candidate,{...proposal,diagramTime:candidate.t})}</div></div>${details?`<ul>${details}</ul>`:''}<div class="ed-modal-actions">${button('取消','close-modal')}${button(layer==='turn'?'应用换向':'另存新版草稿',layer==='turn'?'confirm-turn':'confirm-upgrade',{primary:true})}</div>`;
      } else {
        const e=saveForm.errors;
        body=`<h2 id="ed-dialog-title">保存战术</h2><p>正式保存后，可在「我的战术」打开回放和三种版本。</p><form data-edform="save" novalidate><label class="ed-field">战术名称<input name="title" maxlength="48" aria-required="true" aria-invalid="${!!e.title}" placeholder="例如 本队挡拆应对" value="${esc(saveForm.title)}">${e.title?`<span class="ed-field-error">${e.title}</span>`:''}</label><label class="ed-field">分类<select name="category" aria-required="true" aria-invalid="${!!e.category}"><option value="">请选择分类</option>${[...new Set([...PL.categories,saveForm.category].filter(Boolean))].map((item)=>`<option value="${esc(item)}"${item===saveForm.category?' selected':''}>${esc(item)}</option>`).join('')}</select>${e.category?`<span class="ed-field-error">${e.category}</span>`:''}</label><label class="ed-field">标签（选填）<input name="tags" placeholder="用顿号分隔" value="${esc(saveForm.tags)}"></label>${e.failed||e.general?`<div class="ed-notice error" role="alert">${esc(e.failed||e.general)}</div>`:''}<div class="ed-modal-actions">${button('返回画板','close-modal')}<button type="submit" class="ed-button primary">${e.failed?'重试保存':'保存战术'}</button></div></form>`;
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
      root.innerHTML=`<div class="pl-editor"><header class="ed-header"><h1 class="ed-title">${esc(play.title || '未命名战术')}</h1><div class="ed-header-actions">${draftStarted?`<span class="ed-save-state${saveStatus.includes('失败')?' error':''}" role="status">${esc(draftConflict?`${saveStatus} · 版本冲突`:saveStatus)}</span><span data-ed-draft-controls>${draftControls()}</span>`:''}${draftStarted && original && !isVersioned(play)?button('按新版另存','upgrade'):''}${button('预览','preview',{icon:'play',disabled:!draftStarted})}${button('保存','save',{primary:true,icon:'save',disabled:!draftStarted})}</div></header>${notice&&modal!=='branch'?`<div class="ed-notice" role="status"><span>${esc(notice)}</span>${iconButton('关闭提示','dismiss-notice','close')}</div>`:''}<div class="ed-grid">${roster()}${stage()}${inspector()}</div>${timeline()}${dialog(layer)}</div>`;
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
      if (isVersioned(play)) {
        proposal=transformCourt(play,court,direction);
        modal='turn';
        render();
        return;
      }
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
      if (event.target.matches('.ed-modal') && ['save','branch','turn','upgrade','opening','template','calibration'].includes(activeLayer())) {
        const {left,right,top,bottom}=event.target.getBoundingClientRect();
        if (event.clientX<left || event.clientX>right || event.clientY<top || event.clientY>bottom) closeLayer(event.target);
      }
      const control=event.target.closest('[data-ed]');
      if (!control) {
        if (frameMenu && !event.target.closest('.ed-popover')) {frameMenu=false;render();}
        return;
      }
      const command=control.dataset.ed;
      const delimiter=command.indexOf(':');
      const key=delimiter<0?command:command.slice(0,delimiter);
      const value=delimiter<0?undefined:command.slice(delimiter+1);
      switch (key) {
        case 'cancel-new': closeLayer(control); break;
        case 'continue-editing': continueEditing(); break;
        case 'retry-leave': retryLeave(); break;
        case 'reload-latest': reopenLatest(); break;
        case 'save-conflict-copy': saveConflictCopy(control); break;
        case 'locate-issue': locateIssue(editorValidation()?.issues?.[Number(value)]); break;
        case 'preview-issue': {
          const issue=editorValidation()?.issues?.[Number(value)];
          if (Number.isFinite(issue?.timeMs)) PL.preview(savedCandidate(),{time:Math.max(0,issue.timeMs/1000-.2),
            scenario:issue.branch,speed:.2,actors:issue.actors,trigger:control});
          break;
        }
        case 'confirm-check': confirmIssue(Number(value)); break;
        case 'select-screen': beginScreenEdit(value); break;
        case 'cancel-screen': screenEditor=null; render(); break;
        case 'pick-screen': screenEditor.pick=!screenEditor.pick; render(); break;
        case 'update-screen': updateEditedScreen(value); break;
        case 'retry-draft':
          if (persist()) notice='';
          render();
          break;
        case 'setup-court': selectedCourt=value; render(); break;
        case 'begin':
          draftStarted=true;
          draftChanged=draftPending=true;
          play.court=selectedCourt;
          play.direction=selectedDirection;
          if (isVersioned(play)) play.rosterMode=selectedRoster;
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
              const [x,y]=defaultBoardPoint(source);
              Object.assign(player,{x,y,placed:true});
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
        case 'suggest-opening': suggestOpening(Number(value)); break;
        case 'confirm-opening': applyOpening(); break;
        case 'insert-template': showTemplates(); break;
        case 'confirm-template': applyTemplate(); break;
        case 'save-calibration': showCalibration(); break;
        case 'confirm-calibration': saveCalibration(); break;
        case 'remove-defense':
          commit(()=>assignResponsibilities(responsibilities().filter(task=>task.frameId!==current().id || task.defender!==value)));
          break;
        case 'confirm-turn':
          commit(()=>{
            play=proposal;
            proposal=null;
            modal='';
            finishAction();
          });
          break;
        case 'upgrade':
          proposal={...clone(play),id:uid(),title:`${play.title || '未命名战术'}（新版）`,animationVersion:version,rulesVersion:version};
          modal='upgrade';
          render();
          break;
        case 'confirm-upgrade':
          try {
            PL.saveDraft(timedPlay(proposal),{expectedRevision:null});
            PL.go('editor',{id:proposal.id},{trigger:control,bypass:true});
          } catch {
            notice='另存新版失败。原战术及当前修改均保留。';
            modal='';
            proposal=null;
            render();
          }
          break;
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
          const actionIndex=/^\d+$/.test(value)?Number(value):value;
          const action=actionAt(actionIndex);
          if (action) {initComposer(action.kind,actionIndex);render();}
          break;
        }
        case 'remove-action': removeAction(/^\d+$/.test(value)?Number(value):value); break;
        case 'line-style': case 'line-show': case 'line-hide': case 'line-detach':
          changeLine(value,key.slice(5));
          break;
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
      if (templateEditor && control.dataset.field.startsWith('template-role:')) {
        const key=control.dataset.field.slice('template-role:'.length);
        const original=templateEditor.roles[key];
        const swap=Object.keys(templateEditor.roles).find(role=>role!==key && templateEditor.roles[role]===value);
        if (swap) templateEditor.roles[swap]=original;
        if (value) templateEditor.roles[key]=value;
        render();
        return;
      }
      switch (control.dataset.field) {
        case 'template-id': templateEditor.id=value; templateEditor.time=representativeTime(currentTemplate()); render(); break;
        case 'template-coverage': case 'template-outcome': case 'template-direction':
          templateEditor[control.dataset.field.slice('template-'.length)]=value;
          templateEditor.time=0;
          render();
          break;
        case 'setup-direction': selectedDirection=value; break;
        case 'setup-roster': selectedRoster=value; break;
        case 'roster-mode':
          commit(()=>{ play.rosterMode=value; });
          break;
        case 'opening-fourth': suggestOpening(4,value); break;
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
      const {times,errors}=timeValues(list(),play);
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
      if (isVersioned(play) && !composer?.preview) {
        const board=root.querySelector('.ed-court');
        if (board) board.innerHTML=courtFor(current(),{diagramTime:times[index],selected,editScreens:true,editRoutes:activeTool==='move'});
      }
    }
    function input(event) {
      const control=event.target;
      const key=control.dataset.field;
      if (templateEditor && key?.startsWith('calibration-')) {
        templateEditor[key.slice('calibration-'.length)]=control.value;
        return;
      }
      if (key==='template-time') {
        templateEditor.time=Number(control.value);
        const authored=draftInsertion();
        root.querySelector('[data-ed-template-board]').innerHTML=templatePreview(authored?.ok?authored.play:currentTemplate().play,templateEditor.time);
        return;
      }
      if (screenEditor && control.dataset.screenField) {
        const field=control.dataset.screenField;
        screenEditor[field]=control.type==='checkbox'?control.checked:control.value;
        return;
      }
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
      const previous=isVersioned(play)?clone(play):null;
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
        if (previous) alignAffected(previous);
        updateTimeInline();
      }
      if (previous && (key==='title' || key==='note' || key==='trigger')) alignAffected(previous);
      persist();
      const oldChecks=root.querySelector('.ed-validation');
      if (oldChecks) oldChecks.outerHTML=validationPanel();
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
      } else if (form.dataset.edform==='branch') createBranch(String(values.get('branchName')||''));
      else if (form.dataset.edform==='defense') recordDefense(form);
      else if (form.dataset.edform==='opening-role') recordOpeningRole(form);
    }
    function reservePlayerDrag(event) {
      // SVG hit targets can otherwise yield vertical drags to the surrounding scroll gesture.
      if (activeTool==='move' && event.cancelable && event.target.closest(`${draggableMarker},[data-screen-id],[data-route-annotation],[data-route-endpoint]`)) event.preventDefault();
    }
    function translatedAnnotation(action, distance) {
      const points=[...action.points,...[action.control,action.at].filter(Array.isArray)];
      const offset=distance.map((value,axis)=>Math.max(-4-Math.min(...points.map(point=>point[axis])),
        Math.min(104-Math.max(...points.map(point=>point[axis])),value)));
      const shifted=point=>point.map((value,axis)=>value+offset[axis]);
      return {...action,points:action.points.map(shifted),
        ...(action.control&&{control:shifted(action.control)}),...(action.at&&{at:shifted(action.at)})};
    }
    function pointerDown(event) {
      const court=event.target.closest('.ed-court');
      if (!court || event.button!==0 || activeLayer() || drag) return;
      const marker=event.target.closest(draggableMarker);
      const endpoint=event.target.closest('[data-route-endpoint]')?.getAttribute('data-route-endpoint');
      const id=marker?.dataset.player || marker?.dataset.inboundAnchor || endpoint;
      const screen=event.target.closest('[data-screen-id]')?.getAttribute('data-screen-id');
      const annotationId=event.target.closest('[data-route-annotation]')?.getAttribute('data-route-annotation');
      const annotation=current().annotations?.find(item=>item.id===annotationId);
      const pickedScreen=screenList().find(item=>item.id===screen);
      const origin=pickedScreen && !id?PL.unprojectCourtPoint(pickedScreen.center,play.court):annotation?.points?.[0] || coordinates(current(),id);
      drag={id,screen,annotation,endpoint,origin,x:event.clientX,y:event.clientY,court,
        pointer:event.pointerId,moved:false,start:stagePoint(event)};
      court.setPointerCapture(event.pointerId);
    }
    function dragPosition(event,gesture) {
      const location=stagePoint(event);
      return location && gesture.start && gesture.origin &&
        limitPoint(location.map((value,i)=>gesture.origin[i]+value-gesture.start[i]));
    }
    function pointerMove(event) {
      if (!drag || drag.pointer!==event.pointerId || (!drag.id && !drag.screen && !drag.annotation) || activeTool!=='move' || screenEditor?.pick) return;
      if (Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<4&&!drag.moved) return;
      const location=dragPosition(event,drag);
      if (!location) return;
      drag.moved=true;
      drag.court.classList.add('dragging');
      const frame=current();
      if (drag.annotation) {
        const shift=location.map((value,axis)=>value-drag.origin[axis]);
        const annotations=frame.annotations.map(item=>item.id===drag.annotation.id?translatedAnnotation(item,shift):item);
        drag.court.innerHTML=courtFor({...frame,annotations},{selected,editScreens:true,editRoutes:true});
        return;
      }
      if (drag.screen && !drag.id) {
        const screens=screenList().map(item=>item.id===drag.screen?{...item,center:PL.projectCourtPoint(location,play.court)}:item);
        drag.court.innerHTML=courtFor(frame,{screens,selectedScreen:drag.screen,showAllScreens:true,showHiddenScreens:true});
        return;
      }
      const players=frame.players.map((player)=>player.id===drag.id?{...player,x:location[0],y:location[1]}:player);
      const next={...frame,players};
      if (drag.endpoint) {
        const preview=action=>action.player===drag.endpoint && routeKinds.has(action.kind)
          ? recalculateAction(action,next,prior(),frame,prior(),play.court,play.direction) : action;
        next.actions=frame.actions.map(preview);
        if(frame.motionActions) next.motionActions=frame.motionActions.map(preview);
      }
      drag.court.innerHTML=courtFor(next,{selected:drag.id,editScreens:true,editRoutes:true});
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
        if (location && previous.annotation) {
          const shift=location.map((value,axis)=>value-previous.origin[axis]);
          commit(()=>{current().annotations=current().annotations.map(item=>item.id===previous.annotation.id?
            translatedAnnotation(item,shift):item);});
        } else if (location && previous.screen && !previous.id) {
          commit(()=>updateScreens(screenList().map(item=>item.id===previous.screen?
            adjustedGeometry(item,PL.projectCourtPoint(location,play.court),item.tangent):item)));
        } else if (location) movePlayer(previous.id,location);
        else render();
      } else if (screenEditor?.pick && location) {
        screenEditor.position=pointText(limitPoint(location));
        screenEditor.pick=false;
        render();
      } else if (composer?.pickPoint && location) {
        placeComposerPoint(location);
      } else if (composer?.draw && location) {
        composer.waypoints.push(limitPoint(location));
        composer.preview=true;
        render();
      } else if (previous.annotation) {
        const slot=current().annotations.findIndex(item=>item.id===previous.annotation.id);
        if (slot>=0) {
          initComposer(previous.annotation.kind,`annotation.${slot}`);
          render();
        }
      } else if (previous.screen && isVersioned(play)) {
        beginScreenEdit(previous.screen);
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
    function defaultBoardPoint(player) {
      const point=[player.x,player.y];
      if (play.direction!=='left') return point;
      return isVersioned(play)?PL.Animation.rotateAnimationPoint(point,play.court):[100-player.x,player.y];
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
        movePlayer(selected,defaultBoardPoint(spot));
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
