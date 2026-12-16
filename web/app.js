(() => {
  const PL = window.PL = {};
  const root = document.getElementById('main');
  const masthead = document.getElementById('masthead');
  const overlay = document.getElementById('overlay');
  const clone = x => x == null ? x : JSON.parse(JSON.stringify(x));
  const prefix = document.documentElement.dataset.storagePrefix || '';
  PL.storageKey = key => prefix + key;
  const storageKey = PL.storageKey('playlines-v1');
  const listDefaults = {
    personal: { q: '', category: '', tag: '', status: '' },
    teaching: { q: '', category: '', tag: '', source: '', side: 'offense' }
  };
  const categories = ['挡拆', '半场进攻', '个人攻防', '边线球与底线球', '人盯人防守', '区域防守', '其他'];
  const teachingSources = ['基础示范', 'NBA 案例', 'WNBA 案例', 'CBA 案例', 'FIBA 案例'];
  const icons = {
    plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>',
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
    book: '<path d="M12 6c-2.5-2-5.5-2-9-1v14c3.5-1 6.5-1 9 1 2.5-2 5.5-2 9-1V5c-3.5-1-6.5-1-9 1zm0 0v14"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>', 'chevron-right': '<path d="m9 6 6 6-6 6"/>',
    'chevron-left': '<path d="m15 6-6 6 6 6"/>', 'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>', 'arrow-right': '<path d="M4 12h15m-6-6 6 6-6 6"/>',
    'arrow-left': '<path d="M20 12H5m6 6-6-6 6-6"/>', back: '<path d="M20 12H5m6 6-6-6 6-6"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    play: '<path d="m8 5 12 7-12 7z" fill="currentColor" stroke="none"/>', pause: '<path d="M9 5v14M15 5v14" stroke-width="3"/>',
    previous: '<path d="M5 5v14m14-14L8 12l11 7z"/>', next: '<path d="M19 5v14M5 5l11 7-11 7z"/>',
    skipBack: '<path d="M5 5v14m14-14L8 12l11 7z"/>', skipForward: '<path d="M19 5v14M5 5l11 7-11 7z"/>',
    replay: '<path d="M4 11a8 8 0 1 1 1 6M4 4v7h7"/>', reset: '<path d="M4 11a8 8 0 1 1 1 6M4 4v7h7"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>',
    check: '<path d="m5 12 4 4L19 6"/>', circle: '<circle cx="12" cy="12" r="8"/>',
    pencil: '<path d="m5 16-1 4 4-1L20 7l-3-3zM14 7l3 3"/>', edit: '<path d="m5 16-1 4 4-1L20 7l-3-3zM14 7l3 3"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    trash: '<path d="M4 7h16m-14 0 1 13h10l1-13M9 7V4h6v3m-5 4v5m4-5v5"/>',
    filter: '<path d="M4 7h16M7 12h10m-7 5h4"/>', clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
    tag: '<path d="M4 4h8l8 8-8 8-8-8z"/><circle cx="8.5" cy="8.5" r="1"/>',
    folder: '<path d="M3 7h7l2 2h9v10H3z"/>', list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m4 17 5-4 4 3 4-5 4 5"/>',
    text: '<path d="M5 5h14M5 10h14M5 15h14M5 20h8"/>',
    maximize: '<path d="M8 4H4v4m12-4h4v4m0 8v4h-4m-8 0H4v-4"/>',
    minimize: '<path d="M4 8h4V4m12 4h-4V4m0 16v-4h4M8 20v-4H4"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2"/>',
    note: '<path d="M5 4h14v12l-4 4H5zm10 16v-4h4M8 8h8m-8 4h7"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5m0-8h.01"/>',
    help: '<circle cx="12" cy="12" r="8.5"/><path d="M10 9a2 2 0 1 1 3 1.7l-1 1.3m0 3h.01"/>',
    alert: '<path d="M12 3 2.8 20h18.4zM12 9v4m0 3h.01"/>',
    court: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M12 5v14M3 9h4v6H3m18-6h-4v6h4"/><circle cx="12" cy="12" r="2.5"/>',
    ball: '<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12M6 18 18 6M4 11c4 0 7-3 7-7m2 16c0-4 3-7 7-7"/>',
    branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="6" r="2"/><path d="M6 7v10m12-9c-1 4-4 6-12 6"/>',
    save: '<path d="M4 4h14l2 2v14H4zm4 0v7h8V4m-8 16v-5h8v5"/>',
    undo: '<path d="m9 5-5 5 5 5m-5-5h10a5 5 0 0 1 0 10"/>',
    redo: '<path d="m15 5 5 5-5 5m5-5H10a5 5 0 0 0 0 10"/>',
    move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"/>',
    cursor: '<path d="m4 3 14 10-7 1-3 7z"/>', route: '<path d="M4 18c3 0 4-1 4-4V9c0-3 2-4 5-4h6m-4-3 4 3-4 3"/>',
    screen: '<path d="m7 5 10 14M4 7l6-4m4 18 6-4"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    square: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
    film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16m10-16v16M3 9h4m-4 6h4m10-6h4m-4 6h4"/>',
    external: '<path d="M13 4h7v7m0-7-9 9m7 0v6H5V6h6"/>',
    refresh: '<path d="M5 12a7 7 0 1 1 2 5m-2-9v4h4"/>',
    chat: '<path d="M20 12a3 3 0 0 1-3 3H9l-5 4V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3zM8 8h8m-8 3h5"/>'
  };

  PL.icon = (name, size = 18) => `<svg class="ui-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.circle}</svg>`;
  PL.escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  PL.categories = categories;
  PL.clone = clone;
  PL.newId = () => `play-${globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2,8)}`;
  const e = PL.escape;
  const i = PL.icon;

  let cachedRecords;
  function loadRecords() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (Array.isArray(saved)) return cachedRecords = saved;
      cachedRecords = [];
    } catch {}
    return cachedRecords || [];
  }

  function putRecords(records) {
    localStorage.setItem(storageKey, JSON.stringify(records));
    cachedRecords = records;
  }

  const supportedAnimation = play => !play?.animationVersion || play.animationVersion === 'half-court-v1' &&
    (!play.rulesVersion || play.rulesVersion === 'half-court-v1');
  function editableRecords() {
    const records = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(records)) throw recordError('浏览器记录无法读取。','PLAYLINES_STORAGE');
    return records;
  }

  function recordError(message, code, validation) {
    return Object.assign(new Error(message),{code,validation});
  }

  const sessionSaved = (records,id) => records.some(record => record.completedAgentSessionId === id && !!record.formal);
  function writePlay(play, formal, {agentSessionId,expectedRevision} = {}) {
    let records = editableRecords();
    const snapshot = records.find(record => record.id === play.id);
    if (expectedRevision !== undefined && expectedRevision !== (snapshot?.date ?? null)) {
      throw recordError('另一标签页已更新战术。请重载或另存副本。','PLAYLINES_STORAGE_CONFLICT');
    }
    const origin = snapshot?.draft || snapshot?.formal;
    if (!supportedAnimation(play) || origin && origin.animationVersion !== play.animationVersion) {
      throw recordError('此战术的动画版本需要以原版本打开，或明确按新版另存。','PLAYLINES_VERSION');
    }
    if (formal && play.animationVersion) {
      const validation = PL.validateAnimation?.(play,{stage:'save'});
      if (!validation?.passed) {
        throw recordError(validation?.issues?.[0]?.message || '战术尚未通过保存前检查。','PLAYLINES_VALIDATION',validation);
      }
      records = editableRecords();
    }
    // Only direct Agent saves supply a session here. Existing board drafts stay independent.
    if (formal && agentSessionId && sessionSaved(records,agentSessionId)) {
      throw recordError('本次会话的战术已保存，请到「我的战术」查看。','PLAYLINES_STORAGE_CONFLICT');
    }
    let row = records.find(record => record.id === play.id);
    if ((row?.date ?? null) !== (snapshot?.date ?? null)) {
      throw recordError('另一标签页已更新战术。请重载或另存副本。','PLAYLINES_STORAGE_CONFLICT');
    }
    if (!row) {
      row = {id: play.id, formal: null, draft: null};
      records.push(row);
    }
    row.date = Math.max(Date.now(),(Number(row.date) || 0) + 1);
    row.draft = formal ? null : clone(play);
    const completedSession = formal ? (row.agentSessionId ?? agentSessionId) : null;
    if (formal) {
      row.formal = clone(play);
      if (completedSession) row.completedAgentSessionId = completedSession;
      delete row.agentSessionId;
    } else if (agentSessionId) {
      row.agentSessionId = agentSessionId;
    }
    putRecords(records);
    if (formal) {
      try { PL.completeAgentSession?.(play.id, completedSession); }
      catch { /* The formal record already marks its Agent session as saved. */ }
    }
  }

  function unchangedRecord(records, snapshot) {
    const live = records.find(record=>record.id===snapshot.id);
    if (!live || live.date !== snapshot.date) {
      throw recordError('另一标签页已更新战术。请重载后再处理。','PLAYLINES_STORAGE_CONFLICT');
    }
    return live;
  }

  PL.getDraft = id => {
    const row = loadRecords().find(r => r.id === id);
    return clone(row?.draft || row?.formal);
  };
  PL.draftVersion = id => loadRecords().find(record => record.id === id)?.date ?? null;
  PL.hasDraft = id => loadRecords().some(record => record.id === id && !!record.draft);
  PL.hasFormalAgentSession = id => sessionSaved(loadRecords(),id);
  PL.getPlay = id => clone((PL.teaching || []).find(p => p.id === id) ||
    (PL.historicalTeaching || []).find(p => p.id === id) ||
    (PL.actionLab?.id === id ? PL.actionLab : null) ||
    loadRecords().find(r => r.id === id)?.formal);
  PL.currentLesson = key => (PL.teaching || []).find(play=>play.id===(PL.teachingPresets?.[key] ?? key));
  PL.saveDraft = (play,options) => writePlay(play, false, options);
  PL.saveFormal = (play,options) => writePlay(play, true, options);

  PL.preview = (play, opts = {}) => {
    PL.go('player', {id:play.id, preview:'1', frameIndex:opts.frameIndex, scenario:opts.scenario, at:opts.time,
      speed:opts.speed, actors:opts.actors?.join(',')},
      {preview:clone(play), trigger:opts.trigger});
  };
  PL.getPreview = () => clone(previews.get(current?.key));
  PL.returnEditor = () => PL.back();
  PL.copyLesson = (play, scenario, options) => {
    const selected = play.scenarios?.find(s => s.id === scenario);
    const alternate = play.comparison?.id && play.comparison.id === scenario ? play.comparison : null;
    const sourceFrames = clone(selected?.frames || play.frames);
    const alternateIndex = alternate ? sourceFrames.findIndex(frame=>frame.id === alternate.frameId) : -1;
    if (alternateIndex >= 0) sourceFrames[alternateIndex] = clone(alternate.frame);
    const frames = play.animationVersion ? sourceFrames : sourceFrames.map(({ motionActions = [], actions = [], ...frame }) => {
      const shown = new Set(actions.map(action => `${action.kind}:${action.player}`));
      return { ...frame, actions: [...actions, ...motionActions.filter(action => !shown.has(`${action.kind}:${action.player}`))] };
    });
    const draft = {
      ...clone(play), id: PL.newId(), title: `${play.title}（副本）`, side: 'personal',
      source: undefined, related: undefined, scenarios: undefined, referenceUrl: undefined, frames
    };
    if (alternate) {
      draft.title = `${play.title} · ${alternate.title}（副本）`;
      draft.sourceBranch = alternate.id;
      delete draft.comparison;
    }
    if (play.caseRef) {
      draft.caseRef = clone({
        ...play.caseRef, title: play.title, source: play.source,
        game: play.game, referenceUrl: play.referenceUrl, referenceLabel: play.referenceLabel
      });
    }
    try {
      PL.saveDraft(draft);
      PL.toast('已复制到我的战术');
      PL.go('editor', {id:draft.id}, options);
    } catch {
      PL.toast('无法写入浏览器存储，复制未完成');
    }
  };

  function copyTeamExample() {
    const example = PL.teachingCatalog ? PL.currentLesson('roll') : PL.samples?.find(play => play.id === 'team-pnr');
    if (!example) return;
    try {
      const id = PL.newId();
      PL.saveFormal(PL.teachingCatalog
        ? { ...clone(example), id, side:'personal', title:'示例 · 挡拆顺下', related:undefined }
        : { ...clone(example), id, title:'示例 · 本队挡拆应对' });
      PL.toast('示例已添加到我的战术');
      PL.go('player', { id });
    } catch (error) {
      PL.toast(error.code === 'PLAYLINES_VALIDATION' ? error.message : '无法写入浏览器存储，示例未添加');
    }
  }

  PL.href = (view, params = {}) => {
    const query = new URLSearchParams(Object.entries(params).filter(([key,value]) =>
      key !== 'view' && value !== undefined && value !== null && value !== ''
    ));
    return '#'+view+(query.size?'?'+query:'');
  };

  const validViews = new Set(['personal','teaching','player','editor','legend','agent']);
  const navStorageKey = PL.storageKey('playlines-navigation-v1');
  const spaceKey = PL.storageKey('playlinesNavigation');
  const previews = new Map();
  let navigation;
  let current;
  let lifecycle;
  let intent;
  let traversal;
  let activeModal;

  function readRoute(hash = location.hash) {
    const [name, ...query] = hash.slice(1).split('?');
    const search = new URLSearchParams(query.join('?'));
    const params = Object.fromEntries(search);
    delete params.state;
    delete params.fixture;
    const view = !name ? 'personal' : validViews.has(name) ? name : 'missing';
    return {...params, view};
  }

  function newEntry(hash, index, from = null) {
    if (hash.split('?')[0] === '#generate') hash = '#agent';
    const route = readRoute(hash);
    if (route.view === 'editor' && (route.id === undefined || route.id === 'new')) {
      route.id = PL.newId();
      route.creating = true;
      hash = PL.href('editor', {id:route.id});
    }
    const entry = {key:PL.newId(), index, hash, route, from};
    navigation.entries[entry.key] = entry;
    return entry;
  }

  function setAddress(entry, method = 'replaceState') {
    const marker = {session:navigation.session, key:entry.key};
    const url = entry.hash || location.pathname + location.search;
    history[method]({[spaceKey]:marker}, '', url);
  }

  function entryAtAddress() {
    const marker = history.state?.[spaceKey];
    const entry = marker?.session === navigation.session && navigation.entries[marker.key];
    if (entry?.hash !== location.hash) return null;
    if (entry.route.view === 'generate') {
      entry.hash = '#agent';
      entry.route = {view:'agent'};
      delete entry.snapshot;
      delete entry.position;
      setAddress(entry);
    }
    return entry;
  }

  function remember() {
    try { sessionStorage.setItem(navStorageKey, JSON.stringify(navigation)); } catch {}
  }

  function matchTrigger(node) {
    if (!(node instanceof HTMLElement) || !node.isConnected) return '';
    for (const attr of ['data-menu','data-ed','data-command','data-legend-item','data-nav-home','data-agent-edit','data-reference']) {
      if (!node.hasAttribute(attr)) continue;
      const value = node.getAttribute(attr);
      const context = node.getAttribute('data-value');
      return `[${attr}="${CSS.escape(value)}"]${context == null ? '' : `[data-value="${CSS.escape(context)}"]`}`;
    }
    const href = node.getAttribute('href');
    if (!href?.startsWith('#')) return '';
    const kind = ['card-open','court-legend-lab','top-new','brand','hero-btn','inline-link'].find(name => node.classList.contains(name));
    return `${kind ? '.'+kind : 'a'}[href="${CSS.escape(href)}"]`;
  }

  function capture(trigger) {
    if (!current) return;
    const node = trigger || document.activeElement;
    const selector = matchTrigger(node);
    const former = current.position;
    const scroller = pageScroller();
    current.position = {x:scroller.scrollLeft, y:scroller.scrollTop, width:innerWidth, height:innerHeight,
      anchor:selector || former?.anchor || '', offset:selector ? node.getBoundingClientRect().top : former?.offset};
    const snapshot = lifecycle?.snapshot?.();
    if (snapshot !== undefined) current.snapshot = snapshot;
    if (current.snapshot?.prefs) navigation.latestLists[current.route.view] = current.snapshot.prefs;
    remember();
  }

  function requestNavigation(run, bypass = false) {
    if (intent || traversal) return false;
    const request = {};
    intent = request;
    const cancel = () => { if (intent === request) intent = null; };
    const proceed = () => {
      if (intent !== request) return;
      intent = null;
      run();
    };
    if (!bypass && lifecycle?.leave) lifecycle.leave(proceed, cancel);
    else proceed();
    return true;
  }

  function moveHistory(delta, target, done) {
    traversal = {target, done};
    history.go(delta);
  }

  function jumpTo(entry, {replace = false, trigger, savedId, top = false, preview} = {}) {
    capture(trigger);
    if (!replace) {
      for (const candidate of Object.values(navigation.entries)) {
        if (candidate === entry || candidate.index <= current.index) continue;
        previews.delete(candidate.key);
        delete navigation.entries[candidate.key];
      }
    } else {
      previews.delete(current.key);
      delete navigation.entries[current.key];
    }
    if (savedId) entry.savedId = savedId;
    if (preview) previews.set(entry.key, preview);
    setAddress(entry, replace ? 'replaceState' : 'pushState');
    render(entry, {top});
  }

  function routeExists(entry) {
    if (!entry) return false;
    const route = entry.route;
    if (route.view === 'editor') {
      return !!PL.getDraft(route.id) || !!(route.creating && (!entry.snapshot?.draftStarted || entry.snapshot.draftPending));
    }
    if (route.view === 'player') return route.preview ? previews.get(entry.key)?.id === route.id : !!PL.getPlay(route.id);
    return route.view !== 'missing';
  }

  function parentLabel(entry, source) {
    const view = source.route.view;
    if (view === 'personal') return '返回我的战术';
    if (view === 'teaching') return '返回教学库';
    if (view === 'legend') return '返回场上标识';
    if (view === 'agent' || view === 'generate') return '返回战术 Agent';
    if (view === 'editor') return '返回画板';
    if (view === 'player' && entry.route.view === 'player' && !entry.route.preview) return '返回上一战术';
    return PL.getPlay(source.route.id)?.side === 'personal' && source.route.id !== 'action-lab' ? '返回战术回放' : '返回教学回放';
  }

  function backTarget(entry) {
    const {route} = entry;
    const source = navigation.entries[entry.from];
    const play = route.view === 'player' && !route.preview ? PL.getPlay(route.id) : null;
    const previewValid = !route.preview || previews.get(entry.key)?.id === route.id || !!PL.getDraft(route.id);
    if (previewValid && routeExists(source) && source.index === entry.index - 1 &&
        (!route.preview || (source.route.view === 'editor' && source.route.id === route.id))) {
      return {entry:source, label:parentLabel(entry,source)};
    }
    if (route.preview && route.view === 'player') {
      return PL.getDraft(route.id) ? {hash:PL.href('editor',{id:route.id}),label:'返回画板'} : null;
    }
    if (route.view === 'agent') return {hash:'#personal',label:'返回我的战术'};
    if (route.view === 'legend' || (play && (play.side !== 'personal' || play.id === 'action-lab'))) {
      return {hash:PL.href('teaching',{side:play?.side === 'defense' ? 'defense' : 'offense'}),label:'返回教学库'};
    }
    if ((route.view === 'editor' && routeExists(entry)) || play) return {hash:'#personal',label:'返回我的战术'};
    return null;
  }

  PL.pageLifecycle = methods => { lifecycle = methods; };

  PL.go = (view, params = {}, options = {}) => {
    const hash = PL.href(view, params);
    const save = options.savedId || (view === 'personal' && params.saved);
    const same = hash === current.hash || (view === 'personal' && current.route.view === 'personal');
    if (same && !options.refresh && !save) {
      if (view === 'personal') window.scrollTo(0,0);
      return;
    }
    requestNavigation(() => {
      if (same && !save) {
        capture();
        render(current, {top:view === 'personal'});
        return;
      }
      const entry = newEntry(save ? '#personal' : hash, current.index + 1, current.key);
      jumpTo(entry, {...options, savedId:save, top:view === 'personal'});
    }, options.bypass);
  };

  PL.back = trigger => {
    const target = backTarget(current) || {hash:'#personal'};
    requestNavigation(() => {
      if (target.entry) {
        capture(trigger);
        moveHistory(-1, target.entry, () => render(target.entry));
      } else {
        jumpTo(newEntry(target.hash,current.index), {replace:true, trigger, top:target.hash === '#personal'});
      }
    });
  };

  function handleHistory() {
    const known = entryAtAddress();
    if (traversal) {
      if (known?.key !== traversal.target.key) return;
      const {done} = traversal;
      traversal = null;
      done();
      return;
    }
    if (known?.key === current.key) return;
    const source = current;
    const target = known || newEntry(location.hash, source.index + 1);
    const delta = target.index - source.index;
    if (!known) setAddress(target);
    capture();
    let checking = true;
    let accepted = false;
    let restored = false;
    const proceed = () => {
      accepted = true;
      if (!checking && restored) moveHistory(delta, target, () => render(target));
    };
    requestNavigation(proceed);
    checking = false;
    if (accepted || !delta) {
      if (accepted) render(target);
      return;
    }
    moveHistory(-delta, source, () => {
      restored = true;
      if (accepted) moveHistory(delta, target, () => render(target));
    });
  }

  PL.modal = ({title,body,actions='',className='',trigger}) => {
    PL.closeModal();
    const previous = trigger || document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'ui-dialog '+className;
    dialog.innerHTML = `<div class="dialog-head"><h2 id="modal-title">${e(title)}</h2><button class="icon-btn" type="button" data-close-dialog aria-label="关闭">${i('close')}</button></div>
      <div class="dialog-body">${body}</div>${actions?`<div class="dialog-actions">${actions}</div>`:''}`;
    dialog.setAttribute('aria-labelledby','modal-title');
    overlay.append(dialog);
    activeModal = dialog;
    dialog.addEventListener('close', () => {
      if (activeModal === dialog) activeModal = null;
      dialog.remove();
      if (previous?.isConnected) previous.focus({preventScroll:true});
    });
    dialog.addEventListener('click', event => {
      if (event.target === dialog || event.target.closest('[data-close-dialog]')) dialog.close();
    });
    dialog.showModal();
    return dialog;
  };

  PL.closeModal = () => activeModal?.close();
  let toastTimeout;
  PL.toast = message => {
    const surface = document.getElementById('toast');
    surface.innerHTML = `<span>${i('check',16)} ${e(message)}</span>`;
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {surface.innerHTML='';}, 3200);
  };

  const logo = `<span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><path d="M6 12.5h11.5a4.4 4.4 0 0 1 0 8.8H13M13 26.5V12.5M19 7h7v7" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><path d="m19 14 7-7" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/></svg></span>`;
  function header(route) {
    const player = route.view === 'player' && (route.preview ? PL.getPreview() : PL.getPlay(route.id));
    const active = route.view === 'teaching' || route.view === 'legend' || (player && (player.side !== 'personal' || player.id === 'action-lab')) ? 'teaching' :
      route.view === 'agent' ? 'agent' : 'personal';
    masthead.innerHTML = `<div class="topbar"><div class="topbar-inner">
      <a class="brand" href="#personal" data-route="personal" aria-label="Playlines 首页">${logo}${prefix ? '<small class="experiment-badge">实验版</small>' : ''}<span>Playlines<span class="brand-period">.</span></span></a>
      <nav class="main-nav" aria-label="工作区">
        <a class="${active==='personal'?'active':''}" href="#personal" data-route="personal" data-nav-home${route.view==='personal'?' aria-current="page"':''}>首页</a>
        <a class="${active==='teaching'?'active':''}" href="#teaching" data-route="teaching"${route.view==='teaching'?' aria-current="page"':''}>教学库</a>
      </nav>
      <div class="top-actions">
        <a class="btn agent-entry-button${active==='agent'?' is-active':''}" data-route="agent" href="#agent"${active==='agent'?' aria-current="page"':''}>${i('chat',16)}<span>战术 Agent</span></a>
        <a class="btn primary top-new" data-route="editor" href="#editor?id=new" title="新建战术">${i('plus',17)}<span>新建战术</span></a>
      </div>
    </div></div>`;
  }

  function detailNavigation(entry) {
    const target = backTarget(entry);
    const {view} = entry.route;
    const alias = view === 'player' ? ' data-command="back"' : view === 'editor' ? ' data-ed="back"' : '';
    return `<nav class="page-navigation" aria-label="页面导航">${target ?
      `<button type="button" class="page-back" data-nav-back${alias}>${i('arrow-left',17)}<span>${e(target.label)}</span></button>` : ''}
      <a class="page-home" data-nav-home data-route="personal" href="#personal">首页</a></nav>`;
  }

  function pageScroller() {
    const details = root.querySelector('.page-scroll');
    return details && getComputedStyle(details).overflowY === 'auto' ? details : document.scrollingElement;
  }

  function restorePosition(entry, top) {
    const remembered = top ? null : entry.position;
    const anchor = remembered?.anchor && [...document.querySelectorAll(remembered.anchor)].find(node => node.getClientRects().length);
    const rotated = remembered && (remembered.width !== innerWidth || remembered.height !== innerHeight);
    const scroller = pageScroller();
    // Safari can retain the list's document offset when its toolbar changes size.
    if (scroller !== document.scrollingElement) window.scrollTo(0,0);
    const limit = Math.max(0,scroller.scrollHeight - scroller.clientHeight);
    let y = remembered?.y || 0;
    if (rotated && anchor && Number.isFinite(remembered.offset)) {
      const headerHeight = root.querySelector('.page-navigation')?.offsetHeight || 0;
      const offset = Math.max(headerHeight + 6,Math.min(remembered.offset,innerHeight - Math.min(anchor.offsetHeight,80)));
      y = scroller.scrollTop + anchor.getBoundingClientRect().top - offset;
    }
    const fallback = root.querySelector('.library-heading h2') || root.querySelector('h1');
    scroller.scrollTo(remembered?.x || 0,Math.min(limit,Math.max(0,y)));
    if (remembered?.anchor && (anchor || fallback)) {
      const focus = anchor || fallback;
      if (!anchor) focus.tabIndex = -1;
      focus.focus({preventScroll:true});
    }
  }

  function render(entry, {top = false, reload = false} = {}) {
    lifecycle?.dispose?.();
    lifecycle = null;
    PL.closeModal();
    current = entry;
    const {route, snapshot} = entry;
    header(route);
    const details = !['personal','teaching'].includes(route.view);
    document.body.classList.toggle('has-page-navigation',details);
    root.className = `app-main view-${route.view}${details ? ' app-detail' : ''}`;
    const mobileNew = (['legend','agent'].includes(route.view) || (route.view === 'player' && !route.preview)) && routeExists(entry)
      ? '<div class="page-mobile-tools"><a class="btn" data-route="editor" href="#editor?id=new">新建战术</a></div>' : '';
    root.innerHTML = details ? `${detailNavigation(entry)}<div class="page-scroll"><div class="page-content"></div>${mobileNew}</div>` : '';
    const surface = details ? root.querySelector('.page-content') : root;
    let dispose;
    switch (route.view) {
      case 'personal':
      case 'teaching': renderLibrary(surface, entry); break;
      case 'agent': dispose = PL.renderTacticAgent?.(surface,{snapshot}); break;
      case 'legend': dispose = PL.renderLegend?.(surface,{snapshot}); break;
      case 'editor':
        if (routeExists(entry)) {
          if (supportedAnimation(PL.getDraft(route.id))) dispose = PL.renderEditor?.(surface,{...route,snapshot,reload});
          else renderUnsupportedVersion(surface);
        }
        break;
      case 'player': {
        const play = route.preview ? PL.getPreview() : PL.getPlay(route.id);
        if (play?.id === route.id) {
          if (supportedAnimation(play)) dispose = PL.renderPlayer?.(surface,play,{...route,snapshot,preview:!!route.preview});
          else renderUnsupportedVersion(surface);
        }
        break;
      }
    }
    if (typeof dispose === 'function' && !lifecycle?.dispose) lifecycle = {...lifecycle,dispose};
    if (!surface.innerHTML.trim()) {
      const message = route.view === 'missing' ? '找不到页面' : route.preview ? '草稿预览已结束' : '找不到这套战术';
      surface.innerHTML = `<section class="not-found"><h1>${message}</h1></section>`;
    }
    restorePosition(entry,top);
    if (entry.savedId) {
      const saved = root.querySelector(`.card-open[href="${CSS.escape(PL.href('player',{id:entry.savedId}))}"]`);
      saved?.scrollIntoView({block:'nearest'});
      saved?.focus({preventScroll:true});
      delete entry.savedId;
    }
    remember();
  }

  function labelOption(value, text, current) {
    return `<option value="${e(value)}"${value===current?' selected':''}>${e(text)}</option>`;
  }
  function filterSelect(name, label, values, value) {
    return `<label class="filter-field"><span class="sr-only">${e(label)}</span><select data-field="${name}">
      ${labelOption('',label,value)}${values.map(x=>labelOption(x,x,value)).join('')}</select>${i('chevron-down',14)}</label>`;
  }
  const statusFor = record => record.formal ? (record.draft ? '有更新草稿' : '已保存') : '草稿';

  function cardCourt(play, teaching) {
    const frames = play.frames?.length ? play.frames : play.scenarios?.[0]?.frames || [];
    const frame = teaching ? frames[play.thumbnailFrame] || frames[1] || frames[0] :
      frames.find(f=>f.actions?.some(a=>a.kind==='screen')) || frames[1] || frames[0];
    return frame && supportedAnimation(play) ? PL.court(frame,play.animationVersion
      ? {...play,filter:'all',diagramTime:frame.t}
      : {court:play.court,direction:play.direction,filter:play.side==='personal'?'all':play.side}) : '';
  }
  function renderUnsupportedVersion(container) {
    container.innerHTML = '<section class="not-found"><h1>战术版本暂不可读取</h1><p>请使用支持该动画版本的 Playlines 打开。浏览器中的原始记录已保留。</p></section>';
  }
  const dateText = time => time ? new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',timeZone:'Asia/Shanghai'}).format(time) : '刚刚';
  function card(play, record, teaching) {
    const status = record ? statusFor(record) : '';
    const destination = teaching || record.formal ? 'player' : 'editor';
    const href = PL.href(destination,{id:play.id});
    const tags = (play.tags || []).slice(0,2);
    const frameCount = (play.frames?.length || play.scenarios?.[0]?.frames?.length) || 0;
    const description = play.description || (status==='草稿' ? '继续布置站位和关键帧。' : '');
    const competition = teaching && play.caseRef ? play.game?.competition : '';
    const { aspectRatio } = PL.courtGeometry(play.court, play.direction);
    return `<article class="tactic-card"${teaching && play.caseRef ? ` data-case-id="${e(play.id)}"` : ''}>
      <a href="${href}" data-route="${destination}" class="card-open" aria-label="${e(play.title)}，${teaching?'查看演示':status==='草稿'?'继续编辑':'打开回放'}">
        <div class="card-court" style="--card-court-ratio:${aspectRatio}">${cardCourt(play,teaching)}</div>
        <div class="card-content">
        <div class="card-labels"><span class="card-category">${e((teaching ? play.family : null) || play.category || (play.court==='full'?'全场':'半场'))}</span>
          ${teaching?`<span class="source-label">${e(play.source || '基础示范')}</span>`:`<span class="status-chip ${status==='已保存'?'saved':status==='草稿'?'draft':'updated'}"><span></span>${status}</span>`}</div>
          <h3>${teaching && play.displayNumber ? e(play.displayNumber)+' · ' : ''}${e(play.title || '未命名战术')}</h3>
          ${competition ? `<p class="card-match">${e(competition)}</p>` : ''}
          ${description?`<p class="card-desc">${e(description)}</p>`:''}
          ${tags.length?`<div class="card-tags">${tags.map(tag=>`<span>${e(tag)}</span>`).join('')}</div>`:''}
        </div>
        <div class="card-foot"><span>${i('court',15)} ${play.court==='full'?'全场':'半场'} <span class="middle-dot">·</span> ${frameCount} 帧</span>
          ${teaching?`<span class="card-link">查看演示 ${i('chevron-right',14)}</span>`:`<span class="card-date">${dateText(record.date)}编辑</span>`}</div>
      </a>
      ${record?`<button type="button" class="icon-btn card-menu" data-menu="${e(play.id)}" title="管理战术" aria-label="管理 ${e(play.title)}" aria-expanded="false">${i('more')}</button>`:''}
    </article>`;
  }

  function hero(heading,subheading,button,teaching) {
    const example = PL.currentLesson(teaching ? 'defense' : 'roll');
    const frames = example?.scenarios?.[0]?.frames || example?.frames || [];
    const frame = frames[2] || frames[1] || frames[0];
    return `<section class="library-hero ${teaching?'hero-teaching':''}">
      <div class="hero-copy"><h1>${heading}</h1><p>${subheading}</p>${button}</div>
      <div class="hero-art" aria-hidden="true">${frame?PL.court(frame,{court:example.court,direction:example.direction,theme:'dark',filter:teaching?'defense':'offense',showBall:false}):''}</div>
    </section>`;
  }

  function renderLibrary(container, entry) {
    const {route} = entry;
    const teaching = route.view === 'teaching';
    const explicitSide = teaching && ['offense','defense'].includes(route.side);
    const prefs = {...listDefaults[route.view],...(entry.snapshot?.prefs ?? (explicitSide ? {side:route.side} : navigation.latestLists[route.view]))};
    if (entry.savedId || route.saved) Object.assign(prefs,listDefaults.personal);
    const records = loadRecords().slice().sort((a,b)=>(b.date||0)-(a.date||0));
    const entries = teaching ? (PL.teaching || []).map(play=>({play,record:null})) :
      records.map(record=>({play:record.formal || record.draft,record})).filter(x=>x.play);
    const valuesCategory = [...new Set([...entries.map(({play})=>play.category).filter(Boolean),...(!teaching?categories:[])])];
    const valuesTag = [...new Set(entries.flatMap(({play})=>play.tags || []))];
    const local = prefs;
    let popover;
    const heading = teaching?'教学库':'我的战术';
    const welcome = teaching ? '按回合学习半场进攻与防守，逐段核对站位和球权。' : '布置十人、编排跑位，保存每一次战术推演。';
    const callToAction = teaching
      ? `<a class="btn hero-btn" data-route="player" href="${PL.href('player',{id:PL.currentLesson('roll')?.id})}">播放挡拆顺下 ${i('play',16)}</a>`
      : '<a class="btn hero-btn" data-route="editor" href="#editor?id=new">'+i('plus',17)+' 开始画战术</a>';
    container.innerHTML = `<div class="library-wrap">
      ${hero(heading,welcome,callToAction,teaching)}
      <section class="library-body" aria-label="${heading}列表">
        <div class="library-heading"><h2>${teaching?'教学示范':'战术列表'}</h2>
        <div class="library-links"><a class="inline-link" href="${teaching?'#legend':'#teaching'}" data-route="${teaching?'legend':'teaching'}">${i(teaching?'layers':'book',16)} ${teaching?'动作图例':'浏览教学库'} ${i('chevron-right',14)}</a>
        ${teaching?'<a class="inline-link" href="#player?id=action-lab" data-route="player">动作图形练习</a><a class="inline-link" data-reference="core" href="./core-actions.html">核心动作教学库</a><a class="inline-link" data-reference="calibration" href="./action-calibration.html">动作校准示意</a>':''}</div></div>
        <div id="library-controls"></div>
        <div class="list-meta" id="list-meta"></div>
        <div id="library-results"></div>
      </section></div>`;
    const controls = container.querySelector('#library-controls');
    const meta = container.querySelector('#list-meta');
    const results = container.querySelector('#library-results');

    function renderControls() {
      const tabs = teaching ? [['offense','进攻教学'],['defense','防守教学']] : [['','全部战术'],['draft','草稿'],['saved','已保存']];
      const name = teaching?'side':'status';
      const candidates = teaching? entries.filter(({play})=>play.side===local.side) : entries;
      const sideCats = teaching ? [...new Set(candidates.map(({play})=>play.family || play.category).filter(Boolean))] : valuesCategory;
      const sideTags = teaching ? [...new Set(candidates.flatMap(({play})=>play.tags||[]))] : valuesTag;
      controls.innerHTML = `<div class="library-tabs" role="group" aria-label="${teaching?'教学侧重点':'战术状态'}">
        ${tabs.map(([val,label])=>`<button type="button" class="${local[name]===val?'selected':''}" data-tab="${val}" aria-pressed="${local[name]===val}">${label}</button>`).join('')}</div>
        <div class="filterbar">
          <label class="search-field">${i('search',18)}<span class="sr-only">搜索</span>
          <input type="search" data-field="q" value="${e(local.q)}" placeholder="${teaching?'搜索战术、动作或球队':'搜索我的战术'}" autocomplete="off"></label>
          ${filterSelect('category',teaching?'全部战术家族':'全部分类',sideCats,local.category)}
          ${teaching?filterSelect('source','全部来源',teachingSources,local.source):''}
          ${filterSelect('tag','全部标签',sideTags,local.tag)}
          <button type="button" class="btn ghost clear-filters" data-clear>清除筛选</button>
        </div>`;
    }

    function updateResults() {
      popover?.remove();
      popover = null;
      const q = local.q.trim().toLowerCase();
      const data = entries.filter(({play,record}) => {
        if (teaching && (play.side!==local.side || (local.source && play.source!==local.source))) return false;
        if (!teaching && ((local.status==='draft' && !record.draft) || (local.status==='saved' && !record.formal))) return false;
        const game = play.game;
        const searchTerms = teaching
          ? [play.title,play.displayNumber,play.category,play.family,play.description,play.league,game?.competition,game?.team,game?.opponent,
            ...(game?.aliases||[]),...(play.tags||[]),...(play.aliases||[]),...(play.keywords||[])]
          : [play.title];
        const name = searchTerms.join(' ').toLowerCase();
        return (!q || name.includes(q) || (q==='pick and roll' && play.id==='roll')) &&
          (!local.category || (teaching ? play.family || play.category : play.category)===local.category) && (!local.tag || play.tags?.includes(local.tag));
      });
      const clear = controls.querySelector('[data-clear]');
      clear.disabled = !(q || local.category || local.tag || (teaching && local.source));
      meta.innerHTML = `<span>共 <strong>${data.length}</strong> ${teaching?'节示范':'套战术'}</span>${!teaching&&data.length?`<span>${i('clock',15)} 按最近编辑排序</span>`:''}`;
      if (data.length) {
        results.innerHTML = `<div class="card-grid">${data.map(({play,record})=>card(play,record,teaching)).join('')}</div>`;
      } else if (!teaching && entries.length===0) {
        results.innerHTML = `<div class="empty-state"><span class="empty-icon">${i('court',29)}</span><h3>还没有个人战术</h3>
          <p>从一张球场开始，布置你的第一套战术。</p>
          <div class="empty-actions"><a class="btn primary" data-route="editor" href="#editor?id=new">${i('plus',17)} 开始画战术</a>
          <button class="btn" type="button" data-copy-example>添加挡拆示例</button></div></div>`;
      } else {
        const nba = teaching && local.source==='NBA 案例' && !q && !local.category && !local.tag;
        results.innerHTML = `<div class="empty-state"><span class="empty-icon">${i(nba?'film':'search',28)}</span>
          <h3>${nba?'暂无 NBA 案例':'没有符合条件的战术'}</h3>
          <p>${nba?'可切换到基础示范继续浏览。':'可以清除关键词和筛选，或切换当前分类。'}</p>
          <button class="btn" type="button" data-empty-clear>${nba?'查看基础示范':'清除筛选'}</button></div>`;
      }
    }

    function clearFilters() {
      Object.assign(local,{q:'',category:'',tag:'',source:''});
      renderControls();
      updateResults();
    }
    controls.addEventListener('input',event=>{
      if (event.target.matches('input[data-field]')) {
        local.q=event.target.value;
        updateResults();
      }
    });
    controls.addEventListener('change',event=>{
      const field = event.target.closest('select[data-field]');
      if (!field) return;
      local[field.dataset.field]=field.value;
      updateResults();
    });
    controls.addEventListener('click',event=>{
      const tab = event.target.closest('[data-tab]');
      if (tab) {
        local[teaching?'side':'status']=tab.dataset.tab;
        if (teaching) Object.assign(local,{category:'',tag:''});
        renderControls();
        updateResults();
        controls.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
      }
      if(event.target.closest('[data-clear]')) clearFilters();
    });
    results.addEventListener('click',event=>{
      if (event.target.closest('[data-empty-clear]')) clearFilters();
      if (event.target.closest('[data-copy-example]')) copyTeamExample();
      const button = event.target.closest('[data-menu]');
      if (!button) return;
      event.stopPropagation();
      const existing = popover?.dataset.id === button.dataset.menu;
      closeMenu();
      if (existing) return;
      const id = button.dataset.menu;
      const rec = records.find(r=>r.id===id);
      if (!rec) return;
      popover = document.createElement('div');
      popover.className = 'action-menu';
      popover.dataset.id = id;
      popover.setAttribute('role','menu');
      popover.innerHTML = [
        ['edit','pencil','继续编辑'],['copy','copy','复制'],['rename','edit','重命名'],['delete','trash','删除']
      ].map(([action,icon,label])=>`<button role="menuitem" type="button" data-action="${action}">${i(icon,16)} ${label}</button>`).join('');
      button.parentElement.append(popover);
      button.setAttribute('aria-expanded','true');
      popover.querySelector('button')?.focus();
      popover.addEventListener('click',e=>{
        const action = e.target.closest('[data-action]')?.dataset.action;
        if (!action) return;
        closeMenu();
        manageRecord(action,id,button);
      });
    });

    function closeMenu() {
      popover?.parentElement.querySelector('[data-menu]')?.setAttribute('aria-expanded','false');
      popover?.remove();
      popover=null;
    }
    function closeOnOutside(event) {
      if (popover && !event.target.closest('.action-menu')) closeMenu();
    }
    function closeOnEscape(event) {
      if (event.key==='Escape' && popover) {
        const button = popover.parentElement.querySelector('[data-menu]');
        closeMenu();
        button?.focus();
      }
    }
    renderControls();
    updateResults();
    document.addEventListener('click',closeOnOutside);
    document.addEventListener('keydown',closeOnEscape);
    PL.pageLifecycle({snapshot:()=>({prefs:{...prefs}}),dispose:()=>{
      document.removeEventListener('click',closeOnOutside);
      document.removeEventListener('keydown',closeOnEscape);
    }});
  }

  function manageRecord(action,id,trigger) {
    const records = clone(loadRecords());
    const row = records.find(r=>r.id===id);
    const current = row?.formal || row?.draft;
    if (!current) return;
    if (action==='edit') return PL.go('editor',{id},{trigger});
    if (action==='copy') {
      try {
        PL.saveDraft({...clone(row.draft || current), id:PL.newId(), title:`${current.title}（副本）`});
        PL.toast('副本已添加，可单独编辑');
        PL.go('personal',{},{refresh:true});
      } catch { PL.toast('浏览器存储不可用，复制未完成'); }
      return;
    }
    if (action==='rename') {
      const dialog = PL.modal({
        title:'重命名战术',
        trigger,
        body:`<form id="rename-form"><label class="dialog-field">战术名称<input required maxlength="80" name="title" value="${e(current.title)}" autofocus></label><p class="form-error" hidden>请输入战术名称。</p></form>`,
        actions:'<button type="button" class="btn" data-close-dialog>取消</button><button class="btn primary" form="rename-form" type="submit">保存名称</button>'
      });
      dialog.querySelector('form').addEventListener('submit',event=>{
        event.preventDefault();
        const title = new FormData(event.target).get('title').trim();
        if (!title) {dialog.querySelector('.form-error').hidden=false;return;}
        try {
          const liveRecords = editableRecords();
          const live = unchangedRecord(liveRecords,row);
          if (!supportedAnimation(live.draft || live.formal)) {
            throw recordError('请在支持该版本的 Playlines 修改名称。','PLAYLINES_VERSION');
          }
          if (live.formal) live.formal.title=title;
          if (live.draft) live.draft.title=title;
          live.date=Math.max(Date.now(),(Number(live.date)||0)+1);
          putRecords(liveRecords); PL.toast('战术已重命名'); PL.go('personal',{},{refresh:true});
        } catch (error) {
          PL.toast(error.code ? error.message : '浏览器存储不可用，重命名未完成');
        }
      });
      return;
    }
    if (action==='delete') {
      const dialog = PL.modal({
        title:'删除战术',
        trigger,
        body:`<p>确定删除 <strong>「${e(current.title)}」</strong>？它的正式战术和草稿都会被移除。</p>`,
        actions:'<button class="btn" type="button" data-close-dialog autofocus>取消</button><button class="btn danger" type="button" data-delete>删除战术</button>'
      });
      dialog.querySelector('[data-delete]').addEventListener('click',()=>{
        try {
          const liveRecords=editableRecords();
          unchangedRecord(liveRecords,row);
          putRecords(liveRecords.filter(r=>r.id!==id));PL.toast('战术已删除');PL.go('personal',{},{refresh:true});
        } catch (error) {
          PL.toast(error.code ? error.message : '浏览器存储不可用，删除未完成');
        }
      });
    }
  }

  document.addEventListener('click',event=>{
    const back = event.target.closest('[data-nav-back]');
    if (back) { PL.back(back); return; }
    const reference = event.target.closest('a[data-reference]');
    if (reference && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      capture(reference);
      try { sessionStorage.setItem(PL.storageKey('playlines-reference'), JSON.stringify({target:reference.href, originKey:window.navigation?.currentEntry?.key, at:Date.now()})); } catch {}
      return;
    }
    const link=event.target.closest('a[data-route]');
    if (!link || event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
    const href=link.getAttribute('href');
    if(!href?.startsWith('#')) return;
    const [name,query='']=href.slice(1).split('?');
    if(!validViews.has(name)) return;
    event.preventDefault();
    PL.go(name,Object.fromEntries(new URLSearchParams(query)),{trigger:link});
  });
  // Migrate only real, unedited output. A linked draft may already have been deleted.
  function migrateLastResult() {
    const key = PL.storageKey('playlines-creator-v1');
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const {result} = JSON.parse(raw);
      if (!result) return;
      if (result.source === 'ai' && !result.draftId) {
        const {play,prompt,source} = result;
        if (!play?.frames?.length || !play.frames.every(frame => Array.isArray(frame.players))) return;
        const records = editableRecords();
        if (!records.some(row => row.importedCreatorResult)) {
          const id = PL.newId();
          const draft = {...play, id, side:'personal', generation:{prompt,source}};
          putRecords([...records,{id,draft,formal:null,date:Date.now(),importedCreatorResult:true}]);
        }
      }
      if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
    } catch { /* Keep the original until storage is writable. */ }
  }

  PL.start = () => {
    migrateLastResult();
    history.scrollRestoration = 'manual';
    try { navigation = JSON.parse(sessionStorage.getItem(navStorageKey)); } catch {}
    let entry = navigation?.entries && entryAtAddress();
    if (!entry) {
      navigation = {session:PL.newId(),entries:{},latestLists:{}};
      entry = newEntry(location.hash,0);
      setAddress(entry);
    }
    render(entry,{reload:true});
    window.addEventListener('popstate',handleHistory);
    window.addEventListener('hashchange',handleHistory);
    window.addEventListener('pagehide',()=>capture());
    window.addEventListener('beforeunload',event=>{
      if (!lifecycle?.refresh?.()) return;
      event.preventDefault();
      event.returnValue = '';
    });
    document.querySelector('.skip-link').addEventListener('click',event=>{event.preventDefault();root.focus();});
  };
})();
