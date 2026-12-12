(() => {
  'use strict';

  const PL = window.PL;
  const storageKey = 'playlines-tactic-agent-v1';
  const inputLimit = 1400;
  const esc = value => PL.escape(value ?? '');
  const seconds = value => Number(value).toFixed(1);
  const requestId = () => globalThis.crypto?.randomUUID?.() || PL.newId();
  const actionNames = { screen:'掩护', dribble:'运球', pass:'传球', shot:'投篮', pullup:'急停投篮', roll:'顺下', run:'跑位', rebound:'抢篮板', pop:'外弹', baseline:'溜底线', stepback:'后撤步', defend:'防守调整' };
  const finishNames = { layup:'上篮', three:'投三分', midrange:'投中距离', dunk:'扣篮' };
  const toolNames = { record_intent:'整理教练要求', ask_coach:'向教练提问', search_openings:'检索教学开场', read_revision:'读取版本和锚点', check_tactic:'检查战术' };
  const stageNames = { request:'请求', intent:'理解要求', question:'澄清', clarify:'澄清', opening:'查找开场', revision:'读取版本', source:'读取版本', draft:'编排', check:'校验', model:'模型', deadline:'超时', quota:'用量', configuration:'模型配置', session:'会话' };
  const toolStatus = { passed:'通过', failed:'失败', rejected:'已拒绝' };
  let memory;

  function fresh() {
    return { sessionId:requestId(), stateRevision:0, stateToken:null, messages:[], input:'', question:null, requirements:null,
      current:null, previous:null, versions:[], trace:null, draftIds:{}, view:{ versionId:null, frameId:null, t:0 }, pending:null,
      canceledRequestId:null, notice:null };
  }

  function read(json) {
    try {
      const value = JSON.parse(json);
      if (value?.sessionId && Number.isInteger(value.stateRevision) && value.view && Array.isArray(value.messages)) return value;
    } catch {}
    return null;
  }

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

  function playedOutcome(play) {
    const actions = play.frames.flatMap(frame => frame.actions || []);
    const passes = actions.filter(action => action.kind === 'pass').map(action => `${playerName(action.target)}接球`).filter(s => s !== '接球');
    const shots = actions.filter(action => ['shot','pullup'].includes(action.kind)).map(action => actionText(action));
    return [...new Set([...passes, ...shots])].join(' · ');
  }

  function isVersion(data) {
    return Boolean(data?.id && data.play?.frames?.length);
  }

  PL.renderTacticAgent = host => {
    let state;
    let writable = true;
    try { state = memory || read(localStorage.getItem(storageKey)); } catch { writable = false; }
    state ||= memory || fresh();
    let active = null;
    let animation = 0;
    let lastTick;
    let playing = false;
    let timeline = null;
    let disposed = false;
    let documentLeaving = false;
    let basisOpen = false;

    host.innerHTML = `<article class="agent-page" aria-label="教练战术 Agent">
      <header class="agent-head"><div><h1>教练战术 Agent</h1><p>用文字编排五对五战术，选定关键帧后可以继续修改。</p></div>
        <button type="button" class="btn ghost" data-agent-action="reset">新会话</button></header>
      <div class="agent-workbench">
        <section class="agent-panel panel" aria-labelledby="agent-conversation">
          <div class="agent-panel-head"><h2 id="agent-conversation">和 Agent 对话</h2></div>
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
        <section class="agent-panel panel" aria-labelledby="agent-results">
          <div class="agent-panel-head"><h2 id="agent-results">战术回放</h2></div>
          <div data-agent="replay"></div>
          <details class="agent-basis" data-agent="basis" hidden><summary>生成依据</summary><div data-agent="basis-detail"></div></details>
        </section>
      </div>
    </article>`;
    const part = name => host.querySelector(`[data-agent="${name}"]`);
    const form = host.querySelector('.agent-composer');
    const input = part('input');
    const stopControl = host.querySelector('[data-agent-action="stop"]');
    const versions = () => [state.current, state.previous, ...(state.versions || [])].filter((version, index, all) =>
      isVersion(version) && all.findIndex(item => item?.id === version.id) === index);
    const selectedVersion = () => versions().find(version => version.id === state.view.versionId) || state.current;
    const selectedFrame = () => selectedVersion()?.play.frames.find(frame => frame.id === state.view.frameId);

    function persist() {
      memory = state;
      try {
        localStorage.setItem(storageKey, JSON.stringify(state));
        writable = true;
      } catch { writable = false; }
      part('storage').hidden = writable;
    }

    function status(message, tone = 'info', retry = false, issues = []) {
      state.notice = message ? { message, tone, retry, issues } : null;
      renderStatus();
    }

    function renderStatus() {
      const element = part('status');
      const notice = state.notice;
      element.dataset.tone = notice?.tone || 'info';
      const issues = Array.isArray(notice?.issues) ? notice.issues : [];
      const value = field => field == null ? '缺少' : typeof field === 'object' ? JSON.stringify(field) : field;
      element.innerHTML = notice ? `<p>${esc(notice.message)}</p>${issues.length ? `<ul>${issues.slice(0,6).map(issue =>
        `<li>${esc([issue.rule, issue.frameId, `预期 ${value(issue.expected)}`, `实际 ${value(issue.actual)}`].filter(Boolean).join(' · '))}</li>`).join('')}</ul>` : ''}${notice.retry ? '<div class="agent-row"><button class="btn" type="button" data-agent-action="retry">重试</button></div>' : ''}` : '';
      stopControl.hidden = !active || active.action === 'cancel_question';
      part('send').disabled = Boolean(active);
      form.setAttribute('aria-busy', String(Boolean(active)));
    }

    function renderAnchor() {
      const frame = selectedFrame();
      part('anchor-selection').innerHTML = frame ? `<div class="agent-anchor-selection agent-row" data-frame-id="${esc(frame.id)}">
        <span>续编锚点 · ${esc(frame.title)}</span><button type="button" class="btn ghost" data-agent-action="clear-anchor">取消锚点</button></div>` : '';
    }

    function renderConversation() {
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
      const geometry = requirement?.geometry || [];
      const tools = trace?.tools || [];
      const questionId = fromTurn && state.question?.id;
      const versionId = version?.id;
      const box = part('basis');
      box.hidden = !confirmed.length && !assumptions.length && !geometry.length && !tools.length;
      box.open = basisOpen;
      const list = values => `<ul>${values.map(value => `<li>${esc(value)}</li>`).join('')}</ul>`;
      part('basis-detail').innerHTML = `${confirmed.length ? `<h3>已确认要求</h3>${list(confirmed)}` : ''}
        ${assumptions.length ? `<h3>采用的假设</h3>${list(assumptions.map(item => typeof item === 'string' ? item : item.text ?? item.value))}` : ''}
        ${geometry.length ? `<h3>待逐帧核对的位置要求</h3>${list(geometry)}` : ''}
        ${tools.length ? `<h3>${fromTurn ? '本轮工具记录' : '所选版本的工具记录'}</h3><p>${esc([Number.isFinite(trace.durationMs) && `用时 ${trace.durationMs} 毫秒`, trace.repairs > 0 && `修稿 ${trace.repairs} 次`].filter(Boolean).join(' · '))}</p>
        ${questionId ? `<p>问题 <code>${esc(questionId)}</code></p>` : versionId ? `<p>版本 <code>${esc(versionId)}</code></p>` : ''}
        <ol>${tools.map(tool => `<li><strong>${esc(toolNames[tool.name] || tool.name)}</strong> <code>${esc(tool.name)}</code>
          <small>${esc([stageNames[tool.phase] || tool.phase, toolStatus[tool.status] || tool.status, Number.isFinite(tool.durationMs) && `${tool.durationMs} 毫秒`].filter(Boolean).join(' · '))}</small>
          ${Array.isArray(tool.matches) ? `<p>${tool.matches.length ? tool.matches.map(match => esc([match.title,match.sourceVersion].filter(Boolean).join(' · '))).join('、') : '未找到匹配的教学开场'}</p>` : ''}
          ${tool.rules?.length ? `<p>${esc(tool.rules.join('、'))}</p>` : ''}${tool.frameId ? `<p>锚点 <code>${esc(tool.frameId)}</code></p>` : ''}
          ${tool.candidateId ? `<p>候选 <code>${esc(tool.candidateId)}</code></p>` : ''}</li>`).join('')}</ol>` : ''}`;
    }

    function paint() {
      const version = selectedVersion();
      if (!version || !timeline) return;
      const { frame, index } = timeline.at(state.view.t);
      part('board').innerHTML = PL.court(frame, { court:version.play.court, direction:version.play.direction, showBall:true });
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
      if (lastTick != null) seek(state.view.t + (now - lastTick) / 1000, true);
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
      if (!version) {
        panel.innerHTML = '<div class="agent-empty">通过校验的版本会显示在这里。</div>';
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
      <p class="agent-version-meta">${esc(courtName(play))} · ${play.frames.length} 帧</p>
      <div class="agent-replay-body"><div class="agent-board" data-agent="board" role="img" aria-label="战术球场" style="--agent-court-ratio:${aspectRatio}"></div>
        <div class="agent-transport">
          <label><span class="sr-only">演示进度</span><input type="range" min="0" step="0.001" max="${timeline.duration}" data-agent="range"><output data-agent="time"></output></label>
          <div class="agent-row"><button type="button" class="btn" data-agent="previous-step" data-agent-action="step-back">后退 0.1 秒</button>
            <button type="button" class="btn primary" data-agent="play" data-agent-action="play">播放</button>
            <button type="button" class="btn" data-agent="next-step" data-agent-action="step-forward">前进 0.1 秒</button></div>
          <div class="agent-row agent-frame-buttons" data-agent="frames" role="group" aria-label="关键帧">${play.frames.map((frame, index) =>
        `<button type="button" class="btn" data-agent-action="frame" data-value="${esc(frame.id)}">${index + 1} · ${esc(frame.title || '关键帧')}</button>`).join('')}</div>
          <div class="agent-commentary"><h3 data-agent="frame-title"></h3><p data-agent="possession"></p><p data-agent="note"></p></div>
        </div></div>
      <div class="agent-row agent-replay-actions">${hasAnchor ? '<button type="button" class="btn" data-agent-action="comparison">回到对照锚点</button>' : ''}
        <button type="button" class="btn" data-agent-action="revise">从这帧续编</button>
        <button type="button" class="btn primary" data-agent-action="edit" data-agent-edit>在画板中编辑</button></div>`;
      panel.dataset.versionId = version.id;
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

    function openEditor(trigger) {
      const version = selectedVersion();
      if (!version) return;
      let id = state.draftIds[version.id];
      try {
        if (!id || !PL.getDraft(id)) {
          id = PL.newId();
          PL.saveDraft({ ...PL.clone(version.play), id, side:'personal' });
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
        const stage = stageNames[data.stage] || data.stage;
        status([stage, data.error || '本轮未完成，请修改指令后重试。'].filter(Boolean).join(' · '), 'error', Boolean(request.input), data.issues);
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
      status('已停止本轮，输入和可播版本已保留。', 'info', Boolean(state.input.trim()));
      renderConversation();
      persist();
    }

    function newSession() {
      const reset = () => {
        cancelActive();
        pause();
        state = fresh();
        basisOpen = false;
        renderConversation();
        renderReplay();
        persist();
        input.focus();
      };
      if (!state.messages.length && !state.current && !state.question && !active && !state.input.trim()) return reset();
      const dialog = PL.modal({ title:'开始新会话', body:'<p>重置当前对话、问题和对照版本。已保存到个人库的战术会保留。</p>',
        actions:'<button class="btn" type="button" data-close-dialog autofocus>取消</button><button class="btn primary" type="button" data-agent-reset>开始新会话</button>' });
      dialog.querySelector('[data-agent-reset]').addEventListener('click', () => { dialog.close(); reset(); });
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
        case 'reset': newSession(); break;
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
        case 'edit': openEditor(control); break;
      }
    }

    function storageChanged(event) {
      if (event.key !== storageKey) return;
      const next = read(event.newValue);
      if (!next || next.sessionId === state.sessionId && next.stateRevision <= state.stateRevision) return;
      active?.controller.abort();
      active = null;
      pause();
      state = next;
      memory = state;
      renderConversation();
      renderReplay();
    }

    function recoverInterrupted() {
      if (!state.pending) return;
      state.canceledRequestId = state.pending.requestId;
      state.pending = null;
      state.notice = { message:'此前的请求已中断。输入和成功结果已恢复，可以手动重试。', tone:'info', retry:Boolean(state.input.trim()) };
      persist();
    }

    function markDocumentLeaving() { documentLeaving = true; }

    function resumePage(event) {
      if (!event.persisted) return;
      documentLeaving = false;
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
    part('storage').hidden = writable;
    renderConversation();
    renderReplay();
    PL.pageLifecycle({ dispose() {
      disposed = true;
      cancelActive();
      pause();
      persist();
      window.removeEventListener('beforeunload',markDocumentLeaving);
      window.removeEventListener('pagehide',persist);
      window.removeEventListener('pageshow',resumePage);
      window.removeEventListener('storage',storageChanged);
    } });
  };
})();
