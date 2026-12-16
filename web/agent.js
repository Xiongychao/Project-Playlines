(() => {
  'use strict';

  const PL = window.PL;
  const legacyStorageKey = PL.storageKey('playlines-tactic-agent-v1');
  const sessionPrefix = PL.storageKey('playlines-tactic-agent-session:');
  const inputLimit = 1400;
  const esc = value => PL.escape(value ?? '');
  const seconds = value => Number(value).toFixed(1);
  const requestId = () => globalThis.crypto?.randomUUID?.() || PL.newId();
  const actionNames = { screen:'掩护', dribble:'运球', pass:'传球', shot:'投篮', pullup:'急停投篮', roll:'顺下', run:'跑位', rebound:'抢篮板', pop:'外弹', baseline:'溜底线', stepback:'后撤步', defend:'防守调整' };
  const finishNames = { layup:'上篮', three:'投三分', midrange:'投中距离', dunk:'扣篮' };
  const toolNames = { record_intent:'整理教练要求', ask_coach:'向教练提问', search_openings:'检索教学开场', read_revision:'读取版本和锚点', check_tactic:'检查战术',
    search_knowledge:'核对战术术语', inspect_court:'查看场上状态', create_action:'编排战术动作',
    update_action:'调整动作', simulate:'模拟跑位', preview:'预览关键时刻' };
  const stageNames = { request:'请求', intent:'理解要求', question:'澄清', clarify:'澄清', opening:'查找开场', revision:'读取版本', source:'读取版本', draft:'编排', knowledge:'核对术语', inspect:'查看球场', plan:'编排', simulate:'模拟', preview:'预览', repair:'修稿', check:'校验', model:'模型', deadline:'超时', quota:'用量', configuration:'模型配置', session:'会话' };
  const toolStatus = { passed:'通过', ok:'通过', failed:'失败', rejected:'已拒绝' };
  const memory = new Map();
  const sessionKey = id => sessionPrefix + id;

  function fresh() {
    return { sessionId:requestId(), stateRevision:0, stateToken:null, messages:[], input:'', question:null, requirements:null,
      current:null, previous:null, versions:[], trace:null, draftIds:{}, view:{ versionId:null, frameId:null, t:0 }, pending:null,
      canceledRequestId:null, notice:null, updatedAt:0 };
  }

  function read(json) {
    try {
      const value = JSON.parse(json);
      if (value?.closed === true) return value;
      if (value?.sessionId && Number.isInteger(value.stateRevision) && value.view && Array.isArray(value.messages)) {
        return { ...value, draftIds:value.draftIds || {}, input:typeof value.input === 'string' ? value.input : '' };
      }
    } catch {}
    return null;
  }

  const hasContent = state => Boolean(state?.messages?.length || state?.question || state?.current || state?.input?.trim());
  const hasFormal = state => PL.hasFormalAgentSession?.(state.sessionId) ||
    Object.values(state.draftIds || {}).some(id => Boolean(PL.getPlay(id)));

  function closeSession(id) {
    const closed = { closed:true };
    memory.set(id, closed);
    try { localStorage.setItem(sessionKey(id), JSON.stringify(closed)); }
    catch { try { localStorage.removeItem(sessionKey(id)); } catch {} }
  }

  function readSession(id) {
    if (!id) return null;
    const fallback = memory.get(id);
    let stored;
    try { stored = read(localStorage.getItem(sessionKey(id))); } catch {}
    if (stored?.closed || fallback?.closed) return null;
    const state = fallback && (!stored || fallback.stateRevision >= stored.stateRevision) ? fallback : stored;
    return state?.sessionId === id ? state : null;
  }

  function loadSession(id) {
    const state = readSession(id);
    if (state && hasFormal(state)) { closeSession(id); return null; }
    return state;
  }

  function migrateLegacy() {
    let old;
    try {
      old = read(localStorage.getItem(legacyStorageKey));
      if (!old?.sessionId) return;
      if (hasContent(old) && localStorage.getItem(sessionKey(old.sessionId)) === null) {
        if (hasFormal(old)) closeSession(old.sessionId);
        else localStorage.setItem(sessionKey(old.sessionId), JSON.stringify(old));
      }
      localStorage.removeItem(legacyStorageKey);
    } catch {
      if (hasContent(old) && !memory.has(old.sessionId)) memory.set(old.sessionId, old);
    }
  }

  function sessionIds() {
    const ids = new Set(memory.keys());
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(sessionPrefix)) ids.add(key.slice(sessionPrefix.length));
      }
    } catch {}
    return ids;
  }

  function historySessions() {
    return Array.from(sessionIds(), loadSession).filter(hasContent)
      .sort((a,b)=>(b.updatedAt || 0)-(a.updatedAt || 0));
  }

  PL.completeAgentSession = (playId, agentSessionId) => {
    if (agentSessionId) { closeSession(agentSessionId); return; }
    migrateLegacy();
    for (const id of sessionIds()) {
      const state = readSession(id);
      if (state && Object.values(state.draftIds).includes(playId)) closeSession(id);
    }
  };

  const playerName = id => /^[od][1-5]$/.test(id || '') ? `${id[0] === 'o' ? '进攻' : '防守'} ${id[1]} 号` : '';
  const courtName = play => [play.court === 'full' ? '全场' : play.court === 'half' ? '半场' : '',
    play.direction === 'left' ? '进攻左篮' : play.direction === 'right' ? '进攻右篮' : ''].filter(Boolean).join(' · ');

  function actionText(action) {
    if (typeof action === 'string') return actionNames[action] || action;
    if (!action) return '';
    const actor = playerName(action.player ?? action.actor ?? action.from);
    const target = playerName(action.target ?? action.receiver ?? action.beneficiary ?? action.to);
    const kind = finishNames[action.finish] || actionNames[action.kind] || finishNames[action.kind] || action.kind;
    if (action.kind === 'screen' && actor && target) return `${actor}给${target}掩护`;
    if (action.kind === 'pass' && actor && target) return `${actor}传给${target}`;
    return [actor, kind, target].filter(Boolean).join(' ');
  }

  function describeRequirements(data) {
    if (!data) return [];
    const order = (data.actionOrder || []).map(actionText).filter(Boolean);
    return [courtName(data), data.openingBall && `${playerName(data.openingBall)}开场持球`, ...(data.requiredActions || []).map(actionText),
      ...(data.forbiddenActions || []).map(action => `禁止 ${actionText(action)}`),
      order.length && `顺序 ${order.join(' → ')}`].filter(Boolean);
  }

  function explainFailure(issue) {
    const rule = issue?.code || issue?.rule || '';
    const actual = issue?.actual;
    const receiver = playerName(actual?.receiver);
    const hints = {
      'geometry.elevator-crossing': `未能确认${receiver}从两位掩护人之间穿出。`,
      'geometry.elevator-actors': '实际参与关门的球员与指定的掩护人不一致。',
      'geometry.elevator-closure': '掩护人的关门时机或间距不合适。',
      'geometry.elevator-gate': '穿门、合拢和接球没有连成完整配合。',
      'geometry.elevator-defense': '掩护人未能挡住追防球员。',
      'geometry.three-point-release': '未能确认投手在三分线外出手。',
      'geometry.layup-release': '出手位置离篮筐太远，无法完成上篮。',
      'defense.trap_pressure': '两名防守球员没能同时包夹持球人。',
      'constraint.opening-ball': '开场持球人和你的要求不一致。',
      'constraint.order': '关键动作的先后顺序和你的要求不一致。',
      'constraint.required': '回放中缺少你指定的动作。',
      'constraint.forbidden': '回放中出现了你要求避免的动作。'
    };
    if (Object.hasOwn(hints,rule)) return hints[rule];
    if (/^ball[.]/u.test(rule)) return '攻防转换时的球权没有衔接好。';
    if (/^opening[.]/u.test(rule)) return '开场站位没有形成足够的进攻空间。';
    return '';
  }

  function failureText(data, hasVersion) {
    const where = stageNames[data.stage] || '生成';
    const issue = data.issues?.[0];
    const reason = explainFailure(issue);
    if (!reason && !issue && data.code !== 'DRAFT_CHECK_FAILED') return [where,data.error || '本轮未完成，请重试。'].join(' · ');
    const kept = hasVersion ? '原指令和上一版回放已保留。' : '原指令已保留。';
    return where + ' · ' + (reason || '本次生成的战术未通过校验。') + kept + '可以直接重试。';
  }

  function diagnosticDetails(notice,trace) {
    const issues = Array.isArray(notice?.issues) ? notice.issues : [];
    if (!notice?.diagnostic && !issues.length) return '';
    const value = data => data == null ? '缺少' : typeof data === 'object' ? JSON.stringify(data) : data;
    const tools = (trace?.tools || []).map(tool => [toolNames[tool.name] || tool.name,toolStatus[tool.status] || tool.status,tool.code].filter(Boolean).join(' · '));
    return `<details class="agent-diagnostics" data-agent="diagnostics"><summary>查看诊断详情${issues.length ? '（' + issues.length + '）' : ''}</summary>
      ${notice.diagnostic ? `<div>${esc([notice.diagnostic.code,notice.diagnostic.error].filter(Boolean).join(' · '))}</div>` : ''}
      ${issues.length ? `<ul>${issues.map(issue => `<li><strong>${esc([issue.rule,issue.code,issue.message,issue.frameId,
        issue.actors?.map(playerName).join('、'),Number.isFinite(issue.timeMs) ? seconds(issue.timeMs/1000)+' 秒' : ''].filter(Boolean).join(' · '))}</strong>
        <div>预期 ${esc(value(issue.expected))}</div><div>实际 ${esc(value(issue.actual))}</div>
        ${issue.hint ? `<div>${esc(issue.hint)}</div>` : ''}
        <details><summary>完整检查记录</summary><pre>${esc(JSON.stringify(issue,null,2))}</pre></details></li>`).join('')}</ul>` : ''}
      ${tools.length ? `<h3>本轮工具记录</h3><ol>${tools.map(text=>`<li>${esc(text)}</li>`).join('')}</ol>` : ''}</details>`;
  }

  function openingEvidence(trace) {
    const check = trace?.checks?.find(item=>item.rule === 'opening.shape' && item.actual);
    if (!check) return '';
    const {holder,rimDistance,support = [],duels = []} = check.actual;
    const meters = n => Number.isFinite(n) ? n.toFixed(2) + ' 米' : '未测量';
    const players = support.map(p=>`${playerName(p.player)}距篮筐 ${meters(p.rimDistance)}，距最近队友 ${meters(p.nearest)}`);
    const matchups = duels.map(d=>`${playerName(d.defender)}与${playerName(d.attacker)}相距 ${meters(d.distance)}`);
    return `<section class="agent-measurements" data-agent="opening-evidence"><h3>开场实测${check.frameId ? ' · ' + esc(check.frameId) : ''}</h3>
      <strong>${esc(playerName(holder))}持球，距篮筐 ${meters(rimDistance)}</strong>
      ${players.length ? `<h4>接应站位</h4><ul>${players.map(text=>`<li>${esc(text)}</li>`).join('')}</ul>` : ''}
      ${matchups.length ? `<h4>防守对位</h4><ul>${matchups.map(text=>`<li>${esc(text)}</li>`).join('')}</ul>` : ''}</section>`;
  }

  function playedOutcome(play) {
    const actions = play.frames.flatMap(frame => frame.actions || []);
    const passes = actions.filter(action => action.kind === 'pass').map(action => `${playerName(action.target)}接球`).filter(s => s !== '接球');
    const shots = actions.filter(action => ['shot','pullup'].includes(action.kind)).map(action => actionText(action));
    return [...new Set([...passes, ...shots])].join(' · ');
  }

  function isVersion(data) {
    return Boolean(data?.id && data.play?.frames?.length);
  }

  PL.renderTacticAgent = (host, {snapshot} = {}) => {
    migrateLegacy();
    let state = loadSession(snapshot?.sessionId) || fresh();
    let resumed = Boolean(snapshot?.resumed && state.sessionId === snapshot?.sessionId);
    let writable = true;
    let active = null;
    let animation = 0;
    let lastTick;
    let playing = false;
    let timeline = null;
    let disposed = false;
    let documentLeaving = false;
    let basisOpen = false;
    let historyDialog;

    host.innerHTML = `<article class="agent-page" aria-label="教练战术 Agent">
      <header class="agent-head"><div><h1>教练战术 Agent</h1><p>用文字编排五对五战术，选定关键帧后可以继续修改。</p></div>
        <div class="agent-head-actions">
          <button type="button" class="btn" data-agent-action="history" aria-haspopup="dialog">${PL.icon('clock',16)}历史会话</button>
          <button type="button" class="btn" data-agent-action="reset">${PL.icon('plus',16)}新会话</button>
        </div></header>
      <div class="agent-workbench">
        <section class="agent-panel panel" aria-labelledby="agent-conversation">
          <div class="agent-panel-head"><h2 id="agent-conversation" data-agent="conversation-title">新会话</h2>
            <button class="btn ghost" type="button" data-agent-action="delete" hidden>${PL.icon('trash',16)}删除会话</button></div>
          <ol class="agent-thread" data-agent="messages" aria-label="对话记录"></ol>
          <div data-agent="question"></div>
          <form class="agent-composer">
            <div data-agent="anchor-selection"></div>
            <label for="tactic-instruction" data-agent="input-label">你的战术指令</label>
            <textarea id="tactic-instruction" data-agent="input" maxlength="${inputLimit}" rows="4"></textarea>
            <div class="agent-row"><button class="btn primary" type="submit" data-agent="send">发送</button>
              <button class="btn" type="button" data-agent-action="stop" hidden>停止本轮</button></div>
          </form>
          <div class="agent-status" data-agent="status" role="status" aria-live="polite"></div>
          <p class="agent-storage" data-agent="storage" role="status" hidden>浏览器未能保存当前会话。结果仍可在本页查看，刷新可能丢失。</p>
        </section>
        <section class="agent-panel panel" data-agent="result-panel" aria-labelledby="agent-results" hidden>
          <div class="agent-panel-head"><h2 id="agent-results">战术回放</h2></div>
          <div data-agent="replay"></div>
          <details class="agent-basis" data-agent="basis" hidden><summary>生成依据</summary><div data-agent="basis-detail"></div></details>
        </section>
      </div>
    </article>`;
    const part = name => host.querySelector(`[data-agent="${name}"]`);
    const form = host.querySelector('.agent-composer');
    const input = part('input');
    const workspace = host.querySelector('.agent-page');
    const stopControl = host.querySelector('[data-agent-action="stop"]');
    const deleteControl = host.querySelector('[data-agent-action="delete"]');
    const versions = () => [state.current, state.previous, ...(state.versions || [])].filter((version, index, all) =>
      isVersion(version) && all.findIndex(item => item?.id === version.id) === index);
    const selectedVersion = () => versions().find(version => version.id === state.view.versionId) || state.current;
    const selectedFrame = () => selectedVersion()?.play.frames.find(frame => frame.id === state.view.frameId);

    function persist() {
      deleteControl.hidden = !hasContent(state);
      if (!hasContent(state)) return;
      try {
        const key = sessionKey(state.sessionId);
        const stored = read(localStorage.getItem(key));
        if (stored?.closed || memory.get(state.sessionId)?.closed) return;
        if (hasFormal(state)) { closeSession(state.sessionId); return; }
        if (stored?.stateRevision > state.stateRevision) return;
        state.updatedAt = Date.now();
        localStorage.setItem(key, JSON.stringify(state));
        memory.delete(state.sessionId);
        writable = true;
      } catch {
        if (!memory.get(state.sessionId)?.closed) memory.set(state.sessionId, state);
        writable = false;
      }
      part('storage').hidden = writable;
    }

    function status(message, tone = 'info', retry = false, issues = [], diagnostic) {
      state.notice = message ? { message, tone, retry, issues, diagnostic } : null;
      renderStatus();
    }

    function renderStatus() {
      const element = part('status');
      const notice = state.notice;
      element.dataset.tone = notice?.tone || 'info';
      element.innerHTML = notice ? `<p>${esc(notice.message)}</p>
        ${notice.retry ? '<div class="agent-row"><button class="btn" type="button" data-agent-action="retry">重试</button></div>' : ''}
        ${diagnosticDetails(notice,state.trace)}` : '';
      stopControl.hidden = !active || active.action === 'cancel_question';
      const save = host.querySelector('[data-agent-action="save"]');
      if (save) save.disabled = Boolean(active);
      part('send').disabled = Boolean(active);
      part('send').textContent = active ? '处理中…' : '发送';
      form.setAttribute('aria-busy', String(Boolean(active)));
    }

    function renderAnchor() {
      const frame = selectedFrame();
      part('anchor-selection').innerHTML = frame ? `<div class="agent-anchor-selection agent-row" data-frame-id="${esc(frame.id)}">
        <span>续编锚点 · ${esc(frame.title)}</span><button type="button" class="btn ghost" data-agent-action="clear-anchor">取消锚点</button></div>` : '';
    }

    function renderConversation() {
      deleteControl.hidden = !hasContent(state);
      workspace.dataset.agentSession = state.sessionId;
      part('conversation-title').textContent = resumed ? '继续会话' :
        state.messages.length || state.question || state.current ? '当前会话' : '新会话';
      const thread = part('messages');
      thread.innerHTML = state.messages.map(message => `<li class="agent-message${message.role === 'user' ? ' is-coach' : ''}"><b>${message.role === 'user' ? '教练' : 'Agent'}</b><p>${esc(message.text)}</p></li>`).join('');
      thread.scrollTop = thread.scrollHeight;
      const question = state.question;
      part('question').innerHTML = question ? `<section class="agent-question" data-question-id="${esc(question.id)}" aria-labelledby="agent-question-title">
        <h3 id="agent-question-title">等待教练确认</h3><p>${esc(question.text)}</p>
        ${question.detail && question.detail !== question.text ? `<p>${esc(question.detail)}</p>` : ''}
        <div class="agent-row">${question.choices.map((choice, index) => `<button type="button" class="btn" data-agent-action="answer" data-value="${index}"${active ? ' disabled' : ''}>${esc(choice)}</button>`).join('')}</div>
        <button type="button" class="btn ghost" data-agent-action="cancel-question"${active ? ' disabled' : ''}>取消问题</button></section>` : '';
      part('input-label').textContent = question ? '自由文字答复' : '你的战术指令';
      input.placeholder = question ? '也可以用自己的话回答。' : '例如：半场高位挡拆，5 号给 1 号掩护，1 号传给顺下的 5 号上篮。';
      if (input.value !== state.input) input.value = state.input;
      renderAnchor();
      renderStatus();
    }

    function renderBasis() {
      const version = selectedVersion();
      const fromTurn = Boolean(state.trace) && (!version || version.id === state.current?.id);
      const trace = fromTurn ? state.trace : version?.trace;
      const requirement = (fromTurn || !version ? state.requirements : version.requirements) || state.requirements;
      const confirmed = describeRequirements(requirement);
      const assumptions = requirement?.assumptions || [];
      const geometry = (requirement?.geometry || []).map(value => value === 'forbid_gap_then_close'
        ? '禁止穿门后合拢' : String(value).replace(/^[od][1-5](?=往[左右]突破)/u,playerName));
      const measured = openingEvidence(trace);
      const tools = trace?.tools || [];
      const questionId = fromTurn && state.question?.id;
      const versionId = version?.id;
      const box = part('basis');
      box.hidden = !confirmed.length && !assumptions.length && !geometry.length && !tools.length && !measured;
      box.open = basisOpen;
      const list = values => `<ul>${values.map(value => `<li>${esc(value)}</li>`).join('')}</ul>`;
      part('basis-detail').innerHTML = `${confirmed.length ? `<h3>已确认要求</h3>${list(confirmed)}` : ''}
        ${assumptions.length ? `<h3>采用的假设</h3>${list(assumptions.map(item => typeof item === 'string' ? item : item.text ?? item.value))}` : ''}
        ${geometry.length ? `<h3>待逐帧核对的位置要求</h3>${list(geometry)}` : ''}
        ${measured}
        ${tools.length ? `<h3>${fromTurn ? '本轮工具记录' : '所选版本的工具记录'}</h3><p>${esc([Number.isFinite(trace.durationMs) && `用时 ${trace.durationMs} 毫秒`, trace.repairs > 0 && `修稿 ${trace.repairs} 次`].filter(Boolean).join(' · '))}</p>
        ${questionId ? `<p>问题 <code>${esc(questionId)}</code></p>` : versionId ? `<p>版本 <code>${esc(versionId)}</code></p>` : ''}
        <ol>${tools.map(tool => `<li><strong>${esc(toolNames[tool.name] || tool.name)}</strong> <code>${esc(tool.name)}</code>
          <small>${esc([stageNames[tool.phase] || tool.phase, toolStatus[tool.status] || tool.status, Number.isFinite(tool.durationMs) && `${tool.durationMs} 毫秒`].filter(Boolean).join(' · '))}</small>
          ${Array.isArray(tool.matches) ? `<p>${tool.matches.length ? tool.matches.map(match => esc([match.title || match.term || match.id,match.sourceVersion || match.source].filter(Boolean).join(' · '))).join('、') : tool.name === 'search_knowledge' ? '未找到匹配的术语' : '未找到匹配的教学开场'}</p>` : ''}
          ${tool.rules?.length ? `<p>${esc(tool.rules.join('、'))}</p>` : ''}${tool.frameId ? `<p>锚点 <code>${esc(tool.frameId)}</code></p>` : ''}
          ${tool.candidateId ? `<p>候选 <code>${esc(tool.candidateId)}</code></p>` : ''}</li>`).join('')}</ol>` : ''}`;
    }

    function paint() {
      const version = selectedVersion();
      if (!version || !timeline) return;
      const { frame, index } = timeline.at(state.view.t);
      part('board').innerHTML = PL.court(frame, { ...version.play, showBall:true });
      part('range').value = state.view.t;
      part('time').textContent = `${seconds(state.view.t)} / ${seconds(timeline.duration)} 秒`;
      part('frame-title').textContent = frame.title || `第 ${index + 1} 帧`;
      part('note').textContent = frame.note || '';
      part('possession').textContent = frame.flying ? '球在飞行' : frame.ball ? `${playerName(frame.ball)}持球` : '无持球';
      const play = part('play');
      const label = playing ? '暂停' : state.view.t >= timeline.duration ? '重播' : state.view.t > 0 ? '继续' : '播放';
      if (play.textContent !== label) play.textContent = label;
      part('previous-step').disabled = state.view.t <= 0;
      part('next-step').disabled = state.view.t >= timeline.duration;
      part('frames').querySelectorAll('button').forEach((button, position) => {
        if (index === position) button.setAttribute('aria-current','step');
        else button.removeAttribute('aria-current');
        button.setAttribute('aria-pressed', String(button.dataset.value === state.view.frameId));
      });
    }

    function pause() {
      playing = false;
      cancelAnimationFrame(animation);
      lastTick = undefined;
    }

    function seek(value, keepPlaying = false) {
      if (!timeline) return;
      if (!keepPlaying) pause();
      state.view.t = Math.max(0, Math.min(timeline.duration, value));
      paint();
      if (!keepPlaying) persist();
    }

    function animate(now) {
      if (!playing) return;
      if (lastTick != null) seek(state.view.t + (now - lastTick) / 1000 * (state.view.speed || 1), true);
      lastTick = now;
      if (state.view.t < timeline.duration) animation = requestAnimationFrame(animate);
      else { pause(); paint(); persist(); }
    }

    function togglePlayback() {
      if (playing) { pause(); paint(); persist(); return; }
      if (state.view.t >= timeline.duration) state.view.t = 0;
      playing = true;
      paint();
      animation = requestAnimationFrame(animate);
    }

    function comparisonFrame() {
      const { current } = state;
      return current?.anchorFrameId && state.previous?.play.frames.some(frame => frame.id === current.anchorFrameId)
        ? current.anchorFrameId : null;
    }

    function renderReplay() {
      const panel = part('replay');
      const version = selectedVersion();
      part('result-panel').hidden = !version;
      workspace.classList.toggle('has-result',Boolean(version));
      if (!version) {
        panel.replaceChildren();
        delete panel.dataset.versionId;
        timeline = null;
        renderBasis();
        return;
      }
      const { play } = version;
      const anchorId = comparisonFrame();
      const hasAnchor = anchorId && play.frames.some(frame => frame.id === anchorId);
      const { aspectRatio } = PL.courtGeometry(play.court, play.direction);
      timeline = PL.makeTimeline(play);
      state.view.t = Math.min(timeline.duration, Math.max(0, state.view.t));
      panel.innerHTML = `<div class="agent-versions" role="group" aria-label="对照版本">${versions().map(item => {
        const label = item.id === state.current.id ? '当前版本' : item.id === state.previous?.id ? '上一版本' : '历史版本';
        return `<button type="button" class="btn" data-agent-action="version" data-value="${esc(item.id)}" aria-pressed="${item.id === version.id}"><b>${label} · ${esc(item.play.title)}</b><small>${esc(playedOutcome(item.play))}</small></button>`;
      }).join('')}</div>
      <div class="agent-row agent-version-info">
        <div class="agent-version-meta">
          <p>${esc(courtName(play))} · ${play.frames.length} 帧</p>
          <p id="agent-save-hint">只保存所选版本，保存后结束会话。</p>
        </div>
        <div class="agent-row agent-version-actions">
          <button type="button" class="btn primary" data-agent-action="save" aria-describedby="agent-save-hint"${active?' disabled':''}>${PL.icon('save',16)}<span>保存到我的战术</span></button>
          <button type="button" class="btn" data-agent-action="download">${PL.icon('download',16)}<span>下载 HTML</span></button>
        </div>
      </div>
      <p class="agent-action-status" data-agent="save-status" role="alert"></p>
      <p class="agent-action-status" data-agent="download-status" role="status"></p>
      <div class="agent-replay-body"><div class="agent-board" data-agent="board" role="img" aria-label="战术球场" style="--agent-court-ratio:${aspectRatio}"></div>
        <div class="agent-transport">
          <label><span class="sr-only">演示进度</span><input type="range" min="0" step="0.001" max="${timeline.duration}" data-agent="range"><output data-agent="time"></output></label>
          <div class="agent-row"><button type="button" class="btn" data-agent="previous-step" data-agent-action="step-back">后退 0.1 秒</button>
            <button type="button" class="btn primary" data-agent="play" data-agent-action="play">播放</button>
            <button type="button" class="btn" data-agent="next-step" data-agent-action="step-forward">前进 0.1 秒</button></div>
          ${play.animationVersion ? `<label>速度 <select data-agent="speed">${[.2,.5,1,1.2,1.5,2].map(value =>
            `<option value="${value}" ${(state.view.speed || 1)===value?'selected':''}>${value}×</option>`).join('')}</select></label>` : ''}
          <div class="agent-row agent-frame-buttons" data-agent="frames" role="group" aria-label="关键帧">${play.frames.map((frame, index) =>
        `<button type="button" class="btn" data-agent-action="frame" data-value="${esc(frame.id)}">${index + 1} · ${esc(frame.title || '关键帧')}</button>`).join('')}</div>
          <div class="agent-commentary"><h3 data-agent="frame-title"></h3><p data-agent="possession"></p><p data-agent="note"></p></div>
        </div></div>
      <div class="agent-row agent-replay-actions">${hasAnchor ? '<button type="button" class="btn" data-agent-action="comparison">回到对照锚点</button>' : ''}
        <button type="button" class="btn" data-agent-action="revise">从这帧续编</button>
        <button type="button" class="btn primary" data-agent-action="edit" data-agent-edit>在画板中编辑</button></div>`;
      panel.dataset.versionId = version.id;
      part('speed')?.addEventListener('change',({currentTarget})=>{
        state.view.speed=Number(currentTarget.value);
        lastTick=undefined;
        persist();
      });
      paint();
      renderBasis();
    }

    function chooseFrame(id) {
      const index = selectedVersion().play.frames.findIndex(frame => frame.id === id);
      if (index < 0) return;
      state.view.frameId = id;
      seek(timeline.times[index]);
      renderAnchor();
    }

    function chooseVersion(id) {
      const version = versions().find(item => item.id === id);
      if (!version || state.view.versionId === id) return;
      pause();
      state.view = { versionId:id, frameId:null, t:0 };
      renderReplay();
      const anchor = comparisonFrame();
      if (anchor && version.play.frames.some(frame => frame.id === anchor)) chooseFrame(anchor);
      else { renderAnchor(); persist(); }
      part('replay').querySelector(`[data-agent-action="version"][data-value="${CSS.escape(id)}"]`)?.focus({ preventScroll:true });
    }

    async function downloadVersion(button) {
      const version = selectedVersion();
      if (!version || button.disabled || disposed || documentLeaving) return;
      const notice = part('download-status');
      const label = button.querySelector('span');
      // Switching versions/sessions replaces the controls, even if the user switches back.
      let canceled = false;
      const cancel = () => { canceled = true; };
      const current = () => !disposed && !documentLeaving && !canceled &&
        button.isConnected && selectedVersion() === version;
      window.addEventListener('pagehide', cancel);
      notice.textContent = '';
      button.disabled = true;
      button.setAttribute('aria-busy','true');
      label.textContent = '准备中…';
      try {
        // Keep the conversation, signed state and model trace outside the portable file.
        const play = PL.clone(version.play);
        if (!PL.validateAnimation(play,{stage:'export'}).passed) {
          notice.textContent = '请先处理战术中待修或待确认的问题，再下载 HTML。';
          return;
        }
        const html = await PL.compilePortable({play,source:'ai'});
        if (current()) PL.downloadPortable(html, play.title || '战术回放');
      } catch {
        if (current()) notice.textContent = '未能下载 HTML，请重试。';
      } finally {
        window.removeEventListener('pagehide', cancel);
        button.disabled = false;
        button.removeAttribute('aria-busy');
        label.textContent = '下载 HTML';
      }
    }

    function saveVersion(button) {
      const version = selectedVersion();
      if (!version || active || disposed || documentLeaving || button.disabled || !button.isConnected) return;
      const notice = part('save-status');
      const { sessionId } = state;
      // The board may contain unsaved edits, even for this exact version.
      const play = { ...PL.clone(version.play), id:PL.newId(), side:'personal' };
      play.title = play.title?.trim() || '未命名战术';
      play.category ||= '其他';
      play.tags ??= [];
      try {
        const stored = read(localStorage.getItem(sessionKey(sessionId)));
        if (stored?.closed || memory.get(sessionId)?.closed || stored?.stateRevision > state.stateRevision) {
          notice.textContent = '其他页面已更新或结束会话，请刷新后查看。';
          return;
        }
        const issue = PL.saveIssue(play);
        if (issue) {
          notice.textContent = '未能保存。' + issue.message;
          return;
        }
        button.disabled = true;
        PL.saveFormal(play,{agentSessionId:sessionId,expectedRevision:null});
      } catch (error) {
        button.disabled = false;
        notice.textContent = error.code === 'PLAYLINES_STORAGE_CONFLICT' ? error.message
          : error.code === 'PLAYLINES_VALIDATION' || error.code === 'PLAYLINES_VERSION'
            ? '未能保存。' + error.message + ' 请在画板中核对。'
            : '未能保存到我的战术。当前会话和回放已保留，请检查浏览器存储空间后重试。';
        return;
      }
      PL.toast('已保存到我的战术');
      PL.go('personal',{}, {savedId:play.id,bypass:true});
    }

    function openEditor(trigger) {
      const version = selectedVersion();
      if (!version) return;
      let id = state.draftIds[version.id];
      try {
        if (!id || !PL.getDraft(id)) {
          id = PL.newId();
          PL.saveDraft({ ...PL.clone(version.play), id, side:'personal' },{ agentSessionId:state.sessionId });
          state.draftIds[version.id] = id;
          persist();
        }
        PL.go('editor',{ id },{ trigger });
      } catch { status('画板草稿未能保存。当前回放仍可查看，请重试。', 'error'); }
    }

    function commit(data, request) {
      const accepted = ['ready','awaiting_coach','canceled'].includes(data.status);
      if (data.sessionId !== request.sessionId || data.requestId !== request.requestId ||
        !Number.isInteger(data.stateRevision) || data.stateRevision < request.stateRevision ||
        (accepted && (data.stateRevision <= request.stateRevision || typeof data.stateToken !== 'string'))) {
        status('收到的响应与当前会话不一致。请重试当前指令。', 'error', true);
        return;
      }
      if ((!accepted && data.status !== 'failed') ||
        (data.status === 'ready' && !isVersion(data.version)) ||
        (data.status === 'awaiting_coach' && (!data.question?.id || !Array.isArray(data.question.choices)))) {
        status('服务未返回可识别的战术状态。请重试。', 'error', true);
        return;
      }
      state.stateRevision = data.stateRevision;
      if (typeof data.stateToken === 'string') state.stateToken = data.stateToken;
      if ('requirements' in data) state.requirements = data.requirements;
      if ('trace' in data) state.trace = data.trace;
      if (Array.isArray(data.messages)) state.messages = data.messages.filter(item => typeof item.text === 'string');
      else if (request.input && data.status !== 'failed') {
        state.messages = [...state.messages, { id:request.requestId, role:'user', text:request.input }];
      }
      if (accepted) state.canceledRequestId = null;
      if (data.status === 'awaiting_coach') {
        state.question = data.question;
        status('已整理本轮要求，等待教练确认。');
      } else if (data.status === 'ready') {
        const former = state.current;
        pause();
        state.current = data.version;
        state.previous = data.previous ?? former;
        state.versions = Array.isArray(data.versions) ? data.versions.filter(isVersion) : [];
        state.question = null;
        state.view = { versionId:data.version.id, frameId:null, t:0 };
        status('校验通过，已打开新版本。');
        renderReplay();
      } else if (data.status === 'canceled') {
        state.question = null;
        status('问题已取消，可以输入新指令。');
      } else {
        if ('question' in data) state.question = data.question;
        const message = failureText(data,Boolean(state.current));
        status(message,'error',Boolean(request.input),data.issues,{code:data.code,error:data.error});
      }
      if (accepted && request.action !== 'cancel_question' && state.input.trim() === request.input) state.input = '';
    }

    async function send(raw, action) {
      if (active) return;
      const text = raw.trim();
      if (!text && action !== 'cancel_question') { status('请输入战术指令或答复。', 'error'); return; }
      const selection = selectedFrame() ? { versionId:selectedVersion().id, frameId:selectedFrame().id } : undefined;
      const controller = new AbortController();
      const request = { sessionId:state.sessionId, stateRevision:state.stateRevision, requestId:requestId(), input:text,
        questionId:state.question?.id, selection, stateToken:state.stateToken || undefined,
        canceledRequestId:state.canceledRequestId || undefined, action };
      active = { ...request, controller };
      if (action !== 'cancel_question') state.input = raw;
      state.pending = { requestId:request.requestId, input:raw, action };
      state.trace = null;
      status(action === 'cancel_question' ? '正在取消问题…' : `正在处理「${text}」`);
      renderConversation();
      renderBasis();
      persist();
      try {
        const response = await fetch('./api/tactic-agent',{ method:'POST', headers:{ 'content-type':'application/json' },
          body:JSON.stringify(request), signal:controller.signal });
        const data = await response.json();
        if (disposed || documentLeaving || active?.requestId !== request.requestId || state.sessionId !== request.sessionId) return;
        if (!response.ok && (data.requestId !== request.requestId || data.sessionId !== request.sessionId)) {
          status(data.error || (response.status === 429 ? '生成请求过多，请稍后重试。' : '生成服务暂时不可用，请重试。'), 'error', Boolean(text));
        } else commit(data, request);
      } catch {
        if (!disposed && !documentLeaving && active?.requestId === request.requestId) status('网络未能完成本轮请求。原版本仍可播放，请重试。', 'error', Boolean(text));
      } finally {
        if (!disposed && !documentLeaving && active?.requestId === request.requestId) {
          active = null;
          state.pending = null;
          renderConversation();
          renderBasis();
          persist();
        }
      }
    }

    function cancelActive() {
      if (!active) return;
      const request = active;
      active = null;
      state.pending = null;
      state.canceledRequestId = request.requestId;
      request.controller.abort();
      // Cancellation is an acknowledgement without a revision increase. Never commit it as a turn.
      // Also send the canceled ID with the next turn in case this notification is lost.
      const {sessionId,stateRevision,stateToken} = request;
      void fetch('./api/tactic-agent',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({sessionId,stateRevision,stateToken,requestId:requestId(),
          action:'cancel_request',canceledRequestId:request.requestId})}).catch(()=>{});
      status('已停止本轮，输入和可播版本已保留。', 'info', Boolean(state.input.trim()));
      renderConversation();
      persist();
    }

    function switchSession(next, fromHistory, focus = true, keep = true) {
      if (keep) {
        cancelActive();
        persist();
      } else {
        active?.controller.abort();
        active = null;
      }
      pause();
      state = next;
      resumed = fromHistory;
      basisOpen = false;
      writable = !memory.has(state.sessionId);
      part('storage').hidden = writable;
      recoverInterrupted();
      renderConversation();
      renderReplay();
      if (focus) input.focus();
    }

    function confirmDelete(item, trigger, inHistory = false) {
      const id = item.sessionId;
      const revision = item.stateRevision;
      const label = item.current?.play.title || item.messages.find(m => m.role === 'user')?.text || item.input || '本次会话';
      const dialog = PL.modal({
        title:item.current ? '删除这套战术和会话？' : '删除这条会话？',
        body:`<p>将删除「${esc(label.slice(0,80))}」的对话和全部生成版本，删除后无法恢复。已存入「我的战术」的草稿、正式作品和已下载的文件都会保留。</p><p role="alert"></p>`,
        actions:'<button type="button" class="btn" data-close-dialog autofocus>取消</button><button class="btn danger" type="button" data-delete-session>确认删除</button>',
        trigger
      });
      dialog.addEventListener('close', () => {
        if (!disposed && inHistory && trigger.isConnected && !historyDialog?.open && !document.querySelector('dialog[open]')) showHistory(trigger);
      },{once:true});
      dialog.querySelector('[data-delete-session]').addEventListener('click', () => {
        try {
          const live = read(localStorage.getItem(sessionKey(id)));
          if (live?.stateRevision > revision || item.stateRevision > revision) {
            dialog.querySelector('[role="alert"]').textContent = '另一标签页已更新此会话，请重新打开后确认。';
            return;
          }
          // A small tombstone also guards against stale snapshots from another tab.
          if (live) localStorage.setItem(sessionKey(id), JSON.stringify({closed:true}));
        } catch {
          dialog.querySelector('[role="alert"]').textContent = '浏览器存储不可用，删除失败。请重试。';
          return;
        }
        memory.set(id,{closed:true});
        if (id === state.sessionId) {
          cancelActive();
          switchSession(fresh(),false,false,false);
        }
        dialog.close();
        PL.toast('会话已删除');
      });
    }

    function showHistory(trigger) {
      const entries = historySessions().filter(item=>item.sessionId !== state.sessionId);
      const date = new Intl.DateTimeFormat('zh-CN',{ month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit' });
      const title = item => (item.messages.find(message=>message.role === 'user')?.text || item.input ||
        item.current?.play.title || item.question?.text || '战术会话').trim();
      const badge = item => item.question ? '待答复' :
        item.current ? '待保存战术' : item.messages.length ? '对话进行中' : '未发送草稿';
      const list = entries.length ? `<ul class="agent-history-list">${entries.map(item => `<li>
        <button class="agent-history-item" type="button" data-agent-history="${esc(item.sessionId)}">
          <strong>${esc(title(item))}</strong>
          <span>${esc(badge(item))}${item.updatedAt ? ' · ' + esc(date.format(item.updatedAt)) : ''}</span>
        </button>
        <button class="btn ghost" type="button" data-delete-history="${esc(item.sessionId)}" aria-label="删除会话 ${esc(title(item).slice(0,40))}">${PL.icon('trash',16)}删除</button></li>`).join('')}</ul>` : '<p>暂无可继续的会话。</p>';
      const dialog = PL.modal({ title:'历史会话', body:list, trigger, className:'agent-history-dialog' });
      historyDialog = dialog;
      dialog.addEventListener('click', event => {
        const remove = event.target.closest('[data-delete-history]');
        if (remove) {
          const item = entries.find(session=>session.sessionId === remove.dataset.deleteHistory);
          if (item) confirmDelete(item,trigger,true);
          return;
        }
        const row = event.target.closest('[data-agent-history]');
        if (!row) return;
        dialog.addEventListener('close',()=>{
          if (disposed) return;
          const selected = loadSession(row.dataset.agentHistory);
          if (!selected) { PL.toast('此会话已结束。已保存的战术可在「我的战术」查看。'); return; }
          if (selected.sessionId === state.sessionId) input.focus();
          else switchSession(selected,true);
        },{ once:true });
        dialog.close();
      });
    }

    function answerQuestion(choice) {
      if (choice === '选择版本及关键帧' || choice === '改选更早的关键帧') {
        const button = part('frames')?.querySelector('button');
        if (button) {
          button.scrollIntoView({ block:'center' });
          button.focus({ preventScroll:true });
          status('选择关键帧，再告诉 Agent 希望怎样续编。');
        } else status('当前没有可选版本，可以选择从头新建。');
      } else if (choice != null) void send(choice);
    }

    function onClick(event) {
      const control = event.target.closest('[data-agent-action]');
      if (!control) return;
      const value = control.dataset.value;
      switch (control.dataset.agentAction) {
        case 'reset': switchSession(fresh(),false); break;
        case 'history': showHistory(control); break;
        case 'delete': confirmDelete(state,control); break;
        case 'answer': answerQuestion(state.question?.choices[value]); break;
        case 'cancel-question': void send('', 'cancel_question'); break;
        case 'stop': cancelActive(); break;
        case 'retry': void send(state.input); break;
        case 'clear-anchor': state.view.frameId = null; renderAnchor(); paint(); persist(); break;
        case 'version': chooseVersion(value); break;
        case 'frame': chooseFrame(value); break;
        case 'comparison': chooseFrame(comparisonFrame()); break;
        case 'step-back': seek(Math.round((state.view.t - .1) * 1000) / 1000); break;
        case 'step-forward': seek(Math.round((state.view.t + .1) * 1000) / 1000); break;
        case 'play': togglePlayback(); break;
        case 'revise':
          chooseFrame(selectedVersion().play.frames[timeline.at(state.view.t).index].id);
          input.focus();
          break;
        case 'save': saveVersion(control); break;
        case 'download': void downloadVersion(control); break;
        case 'edit': openEditor(control); break;
      }
    }

    function storageChanged(event) {
      if (!event.key?.startsWith(sessionPrefix)) return;
      const next = read(event.newValue);
      if (next?.closed && historyDialog?.open) {
        const id = event.key.slice(sessionPrefix.length);
        historyDialog.querySelector(`[data-agent-history="${CSS.escape(id)}"]`)?.closest('li')?.remove();
        if (!historyDialog.querySelector('[data-agent-history]')) {
          historyDialog.querySelector('.dialog-body').innerHTML = '<p>暂无可继续的会话。</p>';
        }
      }
      if (event.key !== sessionKey(state.sessionId)) return;
      if (next?.closed || (!next && hasFormal(state))) {
        memory.set(state.sessionId,{ closed:true });
        switchSession(fresh(),false,false,false);
      } else if (next?.sessionId === state.sessionId && next.stateRevision > state.stateRevision) {
        memory.delete(next.sessionId);
        switchSession(next,resumed,false,false);
      }
    }

    function recoverInterrupted() {
      if (!state.pending) return;
      state.canceledRequestId = state.pending.requestId;
      state.pending = null;
      state.notice = { message:'此前的请求已中断。输入和成功结果已恢复，可以手动重试。', tone:'info', retry:Boolean(state.input.trim()) };
      persist();
    }

    function markDocumentLeaving() { documentLeaving = true; }
    function pauseHidden() {
      if (playing && (document.hidden || !document.hasFocus())) { pause(); paint(); persist(); }
    }

    function resumePage(event) {
      if (!event.persisted) return;
      documentLeaving = false;
      try {
        if (read(localStorage.getItem(sessionKey(state.sessionId)))?.closed || hasFormal(state)) {
          switchSession(fresh(),false,false,false);
          return;
        }
      } catch { /* Keep in-memory work accessible if browser storage is unavailable. */ }
      active?.controller.abort();
      active = null;
      recoverInterrupted();
      renderConversation();
    }

    recoverInterrupted();
    form.addEventListener('submit', event => { event.preventDefault(); void send(input.value); });
    input.addEventListener('input', () => { state.input = input.value; persist(); });
    host.addEventListener('input', event => { if (event.target.dataset.agent === 'range') seek(Number(event.target.value)); });
    host.addEventListener('click', onClick);
    part('basis').addEventListener('toggle',event => { basisOpen = event.currentTarget.open; });
    window.addEventListener('beforeunload', markDocumentLeaving);
    window.addEventListener('pagehide', persist);
    window.addEventListener('pageshow', resumePage);
    window.addEventListener('storage', storageChanged);
    document.addEventListener('visibilitychange',pauseHidden);
    window.addEventListener('blur',pauseHidden);
    part('storage').hidden = writable;
    renderConversation();
    renderReplay();
    PL.pageLifecycle({ snapshot:()=>({sessionId:state.sessionId,resumed}), leave(proceed,cancel) {
      if (!active) return proceed();
      const dialog = PL.modal({
        title:'战术仍在生成',
        body:'<p>离开会停止本轮生成。已输入的需求和之前的版本会保留在历史会话中。</p>',
        actions:'<button type="button" class="btn" data-keep-generating autofocus>继续等待</button><button type="button" class="btn primary" data-stop-generating>停止生成并离开</button>'
      });
      dialog.addEventListener('close',cancel,{once:true});
      dialog.querySelector('[data-keep-generating]').addEventListener('click',()=>{ cancel(); dialog.close(); });
      dialog.querySelector('[data-stop-generating]').addEventListener('click',()=>{
        dialog.close();
        cancelActive();
        proceed();
      });
    }, dispose() {
      disposed = true;
      cancelActive();
      pause();
      persist();
      window.removeEventListener('beforeunload',markDocumentLeaving);
      window.removeEventListener('pagehide',persist);
      window.removeEventListener('pageshow',resumePage);
      window.removeEventListener('storage',storageChanged);
      document.removeEventListener('visibilitychange',pauseHidden);
      window.removeEventListener('blur',pauseHidden);
    } });
  };
})();
