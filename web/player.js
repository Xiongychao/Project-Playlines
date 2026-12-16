(() => {
  'use strict';

  const PL = window.PL;
  const storageKey = PL.storageKey ?? (key => key);
  const steps = [0.1, 0.2, 0.3, 0.5, 0.8, 1];
  const tabLabels = { play: '回放', images: '图片', steps: '步骤', text: '文字' };
  const tolerance = 0.0005;
  const emptyFrame = { title: '起始站位', players: [], actions: [], ball: null };
  const esc = (value) => PL.escape(value ?? '');
  const icon = (name) => PL.icon(name, 16) || '';
  const displayTime = (value) => Number(value).toFixed(1);
  const shotClockLabel = (seconds) => seconds == null ? '' : `进攻钟 ${displayTime(seconds)} 秒`;
  const areaLabel = (play) => play.court === 'full' ? '全场' : '半场';
  const sideLabel = { personal: '个人战术', offense: '进攻教学', defense: '防守教学' };

  function ballName(id) {
    if (!id) return '无持球';
    return `${id[0] === 'o' ? '进攻' : '防守'} ${id.slice(1)} 号持球`;
  }

  function actionsOf(frame) {
    return (frame.actions || []).filter((action) => action.confirmed !== false &&
      !['candidate', 'review'].includes(action.status));
  }

  function activeActions(frame, filter) {
    const actions = actionsOf(frame);
    const event = PL.transitionEvent(frame);
    const current = event
      ? actions.filter(action => !PL.isBallRouteAction(action)).concat(PL.eventAction(event))
      : actions;
    return current.filter((action) => filter === 'all' || PL.actionTeam(action) === filter);
  }

  function frameTitle(frame, index) {
    return frame.title || (index === 0 ? '起始站位' : `第 ${index + 1} 帧`);
  }

  function frameMeta(index, timing, alwaysShowTime = false) {
    const showTime = alwaysShowTime || timing.mode !== 'auto';
    return `第 ${index + 1} 帧${showTime ? ` · ${displayTime(timing.times[index])} 秒` : ''}`;
  }


  PL.makeTimeline = (play, sourceFrames = play.frames) => window.PlaylinesTimeline.createTimeline(play, sourceFrames);
  PL.animationVersion = 'half-court-v1';
  PL.playbackSpeeds = Object.freeze([0.2, 0.5, 1, 1.2, 1.5, 2]);

  function loadSettings(id) {
    try {
      const settings = JSON.parse(localStorage.getItem(storageKey(`playlines.player.${id}`)));
      if (settings && typeof settings === 'object') return settings;
      return { step: Number(localStorage.getItem(storageKey(`playlines.player.step.${id}`))) };
    } catch { return {}; }
  }

  function saveSettings(id, settings) {
    try { localStorage.setItem(storageKey(`playlines.player.${id}`), JSON.stringify(settings)); } catch {}
  }

  function safeLink(value) {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
    } catch {}
    return '';
  }

  function referenceLink(url, label) {
    const href = safeLink(url);
    return href ? `<a class="pl-reference" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label || '查看比赛来源')} ${icon('external')}</a>` : '';
  }

  function caseDetails(play) {
    const game = play.caseRef?.game || (play.caseRef && play.game);
    if (!game) return null;
    const label = play.side === 'personal' || !play.side ? '案例出处' : '实战案例出处';
    const lesson = game.reconstruction || '';
    const matchup = [game.team, game.opponent].filter(Boolean).join(' 对 ');
    const fields = [
      ['赛事', [game.date, game.competition].filter(Boolean).join(' · ')],
      ['双方', matchup], ['比赛定位', game.locator], ['来源可证实', game.evidence], ['复原边界', game.designNotes],
    ].filter(([, value]) => value);
    const sources = (game.sources || []).filter(source => safeLink(source.url));
    return { label, lesson, fields, sources };
  }

  function caseMarkup(details) {
    if (!details) return '';
    const { label, lesson, fields, sources } = details;
    return `<details class="pl-case-source" data-ui="case-source"><summary><strong>${esc(label)}</strong>
      ${lesson ? `<span>${esc(lesson)}</span>` : ''}</summary>
      <dl>${fields.map(([name, value]) => `<div><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
      ${sources.length ? `<ul>${sources.map(source => `<li>${referenceLink(source.url, source.label)}</li>`).join('')}</ul>` : ''}
    </details>`;
  }

  function chooseText(frame, previous, filter, index, timing) {
    const actions = activeActions(frame, filter).map((action) => action.label).filter(Boolean);
    const note = frame.note?.trim();
    const ball = frame.ball === previous?.ball ? ballName(frame.ball) : [previous ? ballName(previous.ball) : '', ballName(frame.ball)].filter(Boolean).join(' → ');
    return {
      title: frameTitle(frame, index),
      meta: frameMeta(index, timing),
      action: actions.join('；'),
      note: note || '',
      trigger: frame.trigger?.trim() || '',
      teaching: frame.teaching?.trim() || '',
      ball,
    };
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function crc32(bytes) {
    let crc = -1;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    return (crc ^ -1) >>> 0;
  }

  // A stored ZIP keeps the PNG data untouched and enables one-click export offline.
  function zipFrames(entries) {
    const fileParts = [];
    const centralParts = [];
    let fileBytes = 0;
    let centralBytes = 0;
    for (const [filename, data] of entries) {
      const name = new TextEncoder().encode(filename);
      const checksum = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint32(14, checksum, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);
      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true);
      central.setUint16(6, 20, true);
      central.setUint32(16, checksum, true);
      central.setUint32(20, data.length, true);
      central.setUint32(24, data.length, true);
      central.setUint16(28, name.length, true);
      central.setUint32(42, fileBytes, true);
      fileParts.push(local.buffer, name, data);
      centralParts.push(central.buffer, name);
      fileBytes += local.byteLength + name.length + data.length;
      centralBytes += central.byteLength + name.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, centralBytes, true);
    end.setUint32(16, fileBytes, true);
    return new Blob([...fileParts, ...centralParts, end.buffer], { type: 'application/zip' });
  }

  function plainCopy(text) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    return fallbackCopy(text);
  }

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const okay = document.execCommand('copy');
    area.remove();
    if (!okay) return Promise.reject(new Error('Copy unavailable'));
    return Promise.resolve();
  }

  PL.renderPlayer = function renderPlayer(root, play, route) {
    const preview = route.preview;
    const versioned = play.animationVersion === PL.animationVersion;
    const phases = versioned ? (play.phases || []) : [];
    const comparison = versioned ? play.comparison : null;
    const speeds = versioned ? PL.playbackSpeeds : [0.5, 1, 1.5];
    const scenarios = play.scenarios || [];
    const isPersonal = play.side === 'personal' || !play.side;
    const source = caseDetails(play);
    const branches = (isPersonal || play.side === 'defense') && scenarios.length > 0;
    const roleFilter = isPersonal || versioned ? 'all' : play.side;
    const optionsForFilter = [
      ['all', '全部'], ['offense', '只看进攻线路'], ['defense', '只看防守线路'],
    ];
    const saved = loadSettings(play.id);
    const settings = route.snapshot ?? saved;
    const requestedTab = route.snapshot?.tab ?? route.tab;
    const requestedScenario = route.snapshot
      ? settings.scenario
      : route.scenario ?? (preview || route.restart === '1' ? null : saved.scenario);
    const previewSpeed = preview ? Number(route.speed) : NaN;
    const previewActors = preview && typeof route.actors === 'string'
      ? [...new Set(route.actors.split(',').filter(id => /^[od][1-5]$/.test(id)))] : [];
    const keepClip = (!preview || route.snapshot) && route.restart !== '1';
    const state = {
      tab: (isPersonal || versioned) && !preview && Object.hasOwn(tabLabels, requestedTab) ? requestedTab : 'play',
      scenario: scenarios.find((scenario) => scenario.id === requestedScenario)?.id ?? scenarios[0]?.id,
      filter: isPersonal && optionsForFilter.some(([filter]) => filter === settings.filter) ? settings.filter : roleFilter,
      step: versioned ? 0.1 : steps.includes(settings.step) ? settings.step : 0.5,
      mode: settings.mode === 'frames' ? 'frames' : 'time',
      speed: speeds.includes(previewSpeed) ? previewSpeed : speeds.includes(settings.speed) ? settings.speed : 1,
      t: 0,
      playing: false,
      showBall: previewActors.length > 0 || (settings.showBall ?? versioned),
      showRoutes: previewActors.length > 0 || settings.showRoutes !== false,
      focusRoles: previewActors.length > 0 || Boolean(settings.focusRoles),
      phase: keepClip && phases[settings.phase] ? settings.phase : -1,
      compare: Boolean(keepClip && comparison && settings.compare),
      notes: settings.notes === true,
      present: false,
      modal: null,
      modalIndex: 0,
      exporting: false,
    };

    let frames, timing, animation, tickBefore, refs;
    let statusKey = '';
    let viewRoot, subhead;
    let nativePresentation = false;
    let imageTrigger;
    const currentScenario = () => scenarios.find((scenario) => scenario.id === state.scenario);
    const activePhase = () => phases[state.phase];
    const lowerBound = () => timing.times[activePhase()?.first] ?? 0;
    const upperBound = () => timing.times[activePhase()?.last] ?? timing.duration;
    const boundTime = time => Math.max(lowerBound(), Math.min(upperBound(), time));
    const displayProgress = value => versioned ? Number(value).toFixed(3) : displayTime(value);
    const rangeValue = value => versioned ? Number(value.toFixed(3)) : value;
    const phaseForTime = time => activePhase() || phases.find(phase => time <= timing.times[phase.last] + 1e-9);

    function populateFrames() {
      frames = currentScenario()?.frames || play.frames || [];
      if (!frames.length) frames = [emptyFrame];
      if (state.compare && comparison && phases[comparison.phase]) {
        const index = phases[comparison.phase].last;
        frames = frames.map((frame, position) => position === index ? comparison.frame : frame);
      }
      timing = PL.makeTimeline(play, frames);
    }

    populateFrames();
    if (route.snapshot && Number.isFinite(settings.t)) {
      state.t = boundTime(settings.t);
    } else if (route.frameIndex != null && timing.times[Number(route.frameIndex)] != null) {
      state.t = timing.times[Number(route.frameIndex)];
    } else if (!preview && route.restart !== '1' && (!route.scenario || route.scenario === saved.scenario)) {
      state.t = Number.isFinite(saved.t) ? boundTime(saved.t) : lowerBound();
    }
    if (route.at != null && route.at !== '' && Number.isFinite(Number(route.at))) state.t = boundTime(Number(route.at));

    function snapshot() {
      const { tab, scenario, t, filter, step, mode, speed, showBall, notes, showRoutes, focusRoles, phase, compare } = state;
      return { tab, scenario, t, filter, step, mode, speed, showBall, notes, ...(versioned && { showRoutes, focusRoles, phase, compare }) };
    }

    function rememberPlayback() {
      if (preview && (previewActors.length || Number.isFinite(previewSpeed))) return;
      const { tab, ...settings } = snapshot();
      if (preview) {
        const { scenario, t } = loadSettings(play.id);
        Object.assign(settings, { scenario, t });
      }
      saveSettings(play.id, settings);
    }

    function courtOptions(filter = state.filter) {
      const source = versioned ? { ...play, ...currentScenario() } : {};
      return { ...source, court: play.court, direction: play.direction, filter, showBall: state.showBall };
    }

    function draw(frame, opts = {}) {
      return PL.court({ ...frame, actions: actionsOf(frame) }, { ...courtOptions(), ...opts });
    }

    function frameAt(index) {
      return versioned ? timing.at(timing.times[index]).frame : frames[index];
    }

    function representativeTime(phase) {
      const start = timing.times[phase.first];
      const end = timing.times[phase.last];
      const explicit = phase.representativeAt;
      return Number.isFinite(explicit) && explicit >= start && explicit <= end ? explicit : (start + end) / 2;
    }

    function button(label, command, options = {}) {
      const { glyph, extra = '', primary, pressed, disabled } = options;
      return `<button type="button" class="pl-button ${primary ? 'pl-button-primary' : ''} ${extra}" data-command="${command}"${pressed != null ? ` aria-pressed="${pressed}"` : ''}${disabled ? ' disabled' : ''}>${glyph ? icon(glyph) : ''}${esc(label)}</button>`;
    }

    function group(label, command, options, selected) {
      return `<div class="pl-group"><span>${esc(label)}</span><div class="pl-segments" role="group" aria-label="${esc(label)}">${options.map(([key, name]) => `<button type="button" data-command="${command}" data-value="${esc(key)}" aria-pressed="${key === selected}">${esc(name)}</button>`).join('')}</div></div>`;
    }

    function subHeader() {
      if (!branches && (!isPersonal || state.tab !== 'play')) return '';
      return `<div class="pl-view-head">
        ${branches ? group(play.id === 'action-lab' ? '动作示例' : '防守情景', 'scenario', scenarios.map(({ id, name }) => [id, name]), state.scenario) : ''}
        ${isPersonal && state.tab === 'play' ? group('线路视图', 'filter', optionsForFilter, state.filter) : ''}
      </div>`;
    }

    function placeSubHeader() {
      if (state.present) refs.settings.append(subhead);
      else viewRoot.querySelector('[data-ui="view"]').before(subhead);
    }

    function renderPresentControl() {
      viewRoot.querySelector('[data-ui="present-toggle"]').innerHTML = state.tab === 'play' ? button(state.present ? '退出演示' : '演示模式', 'present', { glyph: state.present ? 'minimize' : 'maximize', pressed: state.present }) : '';
    }

    function renderPage() {
      const { aspectRatio } = PL.courtGeometry(play.court, play.direction);
      root.innerHTML = `<article class="pl-page${state.present ? ' pl-present' : ''}"${versioned ? ' data-animation-version="half-court-v1"' : ''} style="--court-ratio: ${aspectRatio}" aria-label="战术播放器">
        <header class="pl-head">
          <div>
            <div class="pl-crumb">${esc(preview ? '草稿预览' : sideLabel[play.side] || '正式战术')}</div>
            <h1>${esc(play.title || '未命名战术')}</h1>
            <p>${esc([play.category, areaLabel(play), '五对五', preview ? '草稿预览' : isPersonal ? '正式版本' : play.source].filter(Boolean).join(' · '))}</p>
            ${source ? '' : referenceLink(play.referenceUrl, play.referenceLabel)}
          </div>
          <div class="pl-head-actions">
            <div class="pl-actions-extra">
              ${!preview && isPersonal && play.id !== 'action-lab' ? button('继续编辑', 'edit', { glyph: 'edit' }) : !isPersonal ? button(versioned ? '用此战术新建' : '复制到我的战术', 'copy', { glyph: 'copy' }) : ''}
              ${!isPersonal ? button('保存当前画面', 'export-current', { glyph: 'download' }) : ''}
              ${versioned ? button('下载 HTML', 'export-html', { glyph: 'download' }) : ''}
            </div>
            <span data-ui="present-toggle"></span>
          </div>
        </header>
        ${caseMarkup(source)}
        ${(isPersonal || versioned) && !preview ? `<div class="pl-tabs" role="tablist" aria-label="战术版本">${Object.entries(tabLabels).map(([key, label]) => `<button class="pl-tab" type="button" role="tab" aria-selected="${state.tab === key}" data-command="tab" data-value="${key}">${label}</button>`).join('')}</div>` : ''}
        <div data-ui="subhead"></div>
        <div data-ui="view" role="tabpanel"></div>
        <dialog class="pl-lightbox" aria-label="关键帧图片预览"></dialog>
      </article>`;
      viewRoot = root.querySelector('.pl-page');
      subhead = viewRoot.querySelector('[data-ui="subhead"]');
      renderBody();
    }

    function renderBody() {
      const view = viewRoot.querySelector('[data-ui="view"]');
      view.before(subhead);
      renderPresentControl();
      viewRoot.querySelectorAll('[role="tab"]').forEach((node) => node.setAttribute('aria-selected', String(node.dataset.value === state.tab)));
      subhead.innerHTML = subHeader();
      refs = {};
      statusKey = '';

      if (state.tab === 'play') {
        view.innerHTML = playerMarkup();
        view.querySelectorAll('[data-ui]').forEach((node) => { refs[node.dataset.ui] = node; });
        placeSubHeader();
        refreshPlayer();
        return;
      }
      view.innerHTML = state.tab === 'images' ? imagesMarkup() : state.tab === 'steps' ? stepsMarkup() : textMarkup();
    }

    function playerMarkup() {
      return `<div class="pl-workspace">
        <div class="pl-stage">
          <div class="pl-stage-main">
            <div class="pl-stage-head">
              <div class="pl-stage-title">
                <span class="pl-frame-indicator" data-ui="frame-number"></span>
                <strong data-ui="frame-title"></strong>
              </div>
              <div class="pl-stage-options">
                ${button('显示球', 'ball', { pressed: state.showBall, extra: 'pl-quiet-button' })}
                ${button('边注', 'notes', { pressed: state.notes, extra: 'pl-quiet-button' })}
                ${versioned ? button('显示路线', 'routes', { pressed: state.showRoutes, extra: 'pl-quiet-button' }) : ''}
                ${phases.length || previewActors.length ? button('突出相关球员', 'focus-roles', { pressed: state.focusRoles, extra: 'pl-quiet-button' }) : ''}
              </div>
            </div>
            <div class="pl-board" data-ui="board" aria-label="篮球战术球场"></div>
            <div class="pl-board-note" data-ui="notes" ${state.notes ? '' : 'hidden'}></div>
          </div>
          <div class="pl-controls">
            <div class="pl-scrub-meta"><label for="pl-time-range">演示进度</label><output for="pl-time-range" data-ui="progress"></output><span class="pl-clock" data-ui="clock" hidden></span></div>
            <input class="pl-range" id="pl-time-range" data-ui="range" type="range" min="${rangeValue(lowerBound())}" max="${rangeValue(upperBound())}" step="0.001" value="${rangeValue(state.t)}" ${upperBound() > lowerBound() ? '' : 'disabled'}>
            <div class="pl-control-row">
              <div class="pl-steppers">
                ${button(state.mode === 'frames' ? '上一关键帧' : '上一步', 'back-step', { glyph: 'skipBack' })}
                ${button('播放', 'play', { glyph: 'play', primary: true })}
                ${button(state.mode === 'frames' ? '下一关键帧' : '下一步', 'next-step', { glyph: 'skipForward' })}
              </div>
              <div class="pl-extra-controls">${group('倍速', 'speed', speeds.map(speed => [speed, `${speed}×`]), state.speed)}</div>
            </div>
            <div class="pl-step-options">
              ${group('定位方式', 'mode', [['time', '按时间'], ['frames', '按关键帧']], state.mode)}
              <label class="pl-select-label" data-ui="step-label"${state.mode === 'frames' || versioned ? ' hidden' : ''}>
                <span class="pl-control-label">步进</span>
                <select data-ui="step-select" aria-label="精细步长">
                  ${steps.map((step) => `<option value="${step}" ${state.step === step ? 'selected' : ''}>${step} 秒</option>`).join('')}
                </select>
              </label>
            </div>
            <div class="pl-presentation-settings" data-ui="settings"></div>
          </div>
        </div>
        <aside class="pl-rail" aria-label="战术讲解与关键帧">
          <section class="pl-legend" aria-label="球员图例与球权">
            <span><i class="pl-marker off" aria-hidden="true"></i>进攻 1–5</span>
            <span><i class="pl-marker def" aria-hidden="true"></i>防守 1–5</span>
            <span class="pl-ball-state" data-ui="ball-state"></span>
          </section>
          <section class="pl-commentary">
            <div class="pl-commentary-head"><h2 class="pl-section-heading">当前讲解</h2><span data-ui="frame-status"></span></div>
            <h3 data-ui="comment-title"></h3><p class="pl-commentary-action" data-ui="comment-action"></p><p data-ui="comment-note"></p>
            <div class="pl-trigger" data-ui="trigger" hidden><h4>触发与对位</h4><p data-ui="comment-trigger"></p></div>
            <div class="pl-trigger" data-ui="teaching-note" hidden><h4>教学补画</h4><p data-ui="comment-teaching"></p></div>
            ${phases.length ? '<div class="pl-trigger"><h4>如何判断</h4><p data-ui="phase-test"></p></div>' : ''}
          </section>
          ${phases.length ? phaseMarkup() : ''}
          <section class="pl-rail-frames">
            <div class="pl-rail-head"><h2 class="pl-section-heading">关键帧</h2><span class="pl-frame-indicator">${frames.length} 帧</span></div>
            <ol class="pl-frame-list">
              ${frames.map((frame, index) => `<li><button type="button" data-command="jump" data-index="${index}"><span class="pl-step-no">${String(index + 1).padStart(2, '0')}</span><span class="pl-frame-name">${esc(frameTitle(frame, index))}</span><span class="pl-frame-t">${displayProgress(timing.times[index])} 秒</span></button></li>`).join('')}
            </ol>
          </section>
          ${play.related ? `<section class="pl-related"><p>同一战术家族</p><button type="button" data-command="related">${esc(PL.getPlay(play.related)?.title || '查看相关教学')} ${icon('external')}</button></section>` : ''}
        </aside>
      </div>`;
    }

    function phaseMarkup() {
      const controls = button('完整回合', 'whole-play', { pressed: state.phase < 0 })
        + (comparison ? button(state.compare ? '返回原回合' : '对照绕后（教学变体）', 'compare-phase', { pressed: state.compare }) : '')
        + (activePhase() ? button('保存本段代表图', 'export-selected-phase', { glyph:'download' }) : '');
      const rows = phases.map((phase, index) =>
        `<li><button type="button" data-command="phase" data-index="${index}" aria-pressed="${state.phase === index && !state.compare}">
          <span class="pl-step-no">${String(index + 1).padStart(2, '0')}</span>
          <span class="pl-frame-name">${esc(phase.title)}</span>
          <span class="pl-frame-t">${phase.first === phase.last ? '定格' : `${displayTime(timing.times[phase.last] - timing.times[phase.first])} 秒`}</span>
        </button></li>`).join('');
      return `<section class="pl-rail-frames"><div class="pl-rail-head"><h2 class="pl-section-heading">分段讲解</h2></div>
        <div class="pl-phase-actions">${controls}</div><ol class="pl-frame-list">${rows}</ol></section>`;
    }

    function syncPlayControls() {
      const backStep = viewRoot.querySelector('[data-command="back-step"]');
      const nextStep = viewRoot.querySelector('[data-command="next-step"]');
      const playButton = viewRoot.querySelector('[data-command="play"]');
      const ended = state.t >= upperBound() - tolerance;
      const playable = upperBound() > lowerBound();
      backStep.disabled = state.t <= lowerBound() + tolerance;
      nextStep.disabled = ended;
      playButton.disabled = !playable;
      const label = state.playing ? '暂停' : ended && playable ? '重播' : state.t === lowerBound() ? '播放' : '继续';
      if (playButton.dataset.label !== label) {
        playButton.dataset.label = label;
        playButton.innerHTML = `${icon(state.playing ? 'pause' : label === '重播' ? 'replay' : 'play')}${label}`;
      }
    }

    function refreshPlayer() {
      if (!refs.board) return;
      const { frame, index, atNode } = timing.at(state.t);
      const clock = shotClockLabel(timing.clockAt(state.t));
      const phase = phaseForTime(state.t);
      const clearClipStart = state.phase >= 0 && state.t <= lowerBound() + 1e-9;
      refs.board.innerHTML = draw(frame, { notes: state.notes,
        routes: state.showRoutes && !clearClipStart,
        focusRoles: state.focusRoles ? (previewActors.length ? previewActors : phase?.roles) : undefined });
      refs.progress.textContent = `${displayProgress(state.t)} / ${displayProgress(upperBound())} 秒`;
      refs.range.value = rangeValue(state.t);
      refs.range.setAttribute('aria-valuetext', `已播放 ${displayTime(state.t)} 秒，共 ${displayTime(timing.duration)} 秒`);
      refs.clock.hidden = !clock;
      if (clock) refs.clock.textContent = clock;
      refs['ball-state'].textContent = frame.flying ? '球在飞行' : ballName(frame.ball);
      syncPlayControls();

      const status = `${index}:${atNode}:${state.filter}:${state.notes}:${phase?.id ?? phase?.title}`;
      if (statusKey === status) return;
      statusKey = status;
      const details = chooseText(frame, frames[index - 1], state.filter, index, timing);
      refs['frame-number'].textContent = atNode ? `第 ${index + 1} 帧` : '进行中';
      refs['frame-title'].textContent = details.title;
      refs['frame-status'].textContent = atNode ? `第 ${index + 1} 帧` : `第 ${index} → ${index + 1} 帧`;
      refs['comment-title'].textContent = phase ? (state.compare ? comparison.title : phase.title) : details.title;
      refs['comment-action'].textContent = details.action;
      refs['comment-note'].textContent = details.note || (details.action ? '' : '查看两队站位与当前球权。');
      refs.trigger.hidden = !details.trigger;
      refs['comment-trigger'].textContent = details.trigger;
      refs['teaching-note'].hidden = !details.teaching || details.teaching === phase?.test;
      refs['comment-teaching'].textContent = details.teaching;
      if (refs['phase-test']) refs['phase-test'].textContent = state.compare ? comparison.test : phase?.test ?? '';
      refs.notes.hidden = !state.notes;
      refs.notes.textContent = [details.action, details.note, details.trigger ? `触发与对位 · ${details.trigger}` : '',
        details.teaching ? `教学补画 · ${details.teaching}` : ''].filter(Boolean).join('。') || '场外边注 · 识别两队队员、站位与持球外环。';
      viewRoot.querySelectorAll('.pl-frame-list button').forEach((node) => {
        if (Number(node.dataset.index) === index) node.setAttribute('aria-current', 'step');
        else node.removeAttribute('aria-current');
      });
    }

    function stop() {
      cancelAnimationFrame(animation);
      state.playing = false;
      tickBefore = null;
    }

    function seek(time) {
      stop();
      state.t = boundTime(time);
      refreshPlayer();
    }

    function run(timestamp) {
      if (!state.playing) return;
      if (versioned && (document.hidden || !document.hasFocus())) {
        seek(state.t);
        rememberPlayback();
        return;
      }
      if (tickBefore !== null) state.t = Math.min(upperBound(), state.t + (timestamp - tickBefore) / 1000 * state.speed);
      tickBefore = timestamp;
      if (state.t >= upperBound() - tolerance) {
        state.t = upperBound();
        stop();
      } else {
        animation = requestAnimationFrame(run);
      }
      refreshPlayer();
    }

    function togglePlay() {
      if (upperBound() <= lowerBound()) return;
      if (state.playing) {
        seek(state.t);
        return;
      }
      if (state.t >= upperBound() - tolerance) state.t = lowerBound();
      state.playing = true;
      tickBefore = null;
      animation = requestAnimationFrame(run);
      refreshPlayer();
    }

    function selectPhase(index, compare = false) {
      stop();
      state.phase = index;
      state.compare = compare;
      populateFrames();
      state.t = lowerBound();
      renderBody();
      const stage = refs.board.closest('.pl-stage');
      const bounds = stage.getBoundingClientRect();
      if (bounds.top < 0 || bounds.top >= innerHeight) stage.scrollIntoView({ block:'start' });
      if (lowerBound() < upperBound()) togglePlay();
    }

    function moveStep(direction) {
      if (state.mode === 'frames') {
        const target = direction > 0
          ? timing.times.find((time) => time > state.t + tolerance)
          : timing.times.findLast((time) => time < state.t - tolerance);
        seek(target ?? state.t);
        return;
      }
      seek(Math.round((state.t + direction * state.step) * 1e6) / 1e6);
    }

    function imagesMarkup() {
      const representatives = phases.length ? `<section class="pl-phase-gallery">
        <h3>分段代表图</h3><div class="pl-gallery">${phases.map((phase,index) => {
          const time = representativeTime(phase);
          const { frame } = timing.at(time);
          return `<article class="pl-preview-card">
            <button type="button" class="pl-image-court" data-command="phase-still" data-index="${index}"
              aria-label="查看第 ${index+1} 段 ${esc(phase.title)}">${draw(frame,{ focusRoles:phase.roles })}</button>
            <div class="pl-card-body"><span class="pl-frame-indicator">第 ${index+1} 段 · ${displayProgress(time)} 秒</span>
              <h3>${esc(phase.title)}</h3><p>${esc(phase.test)}</p>
              <button type="button" class="pl-button" data-command="export-phase" data-index="${index}">${icon('download')}保存 PNG</button>
            </div>
          </article>`;
        }).join('')}</div>
      </section>` : '';
      return `<div class="pl-output-head">
        <div><h2>图片版</h2><p>查看关键帧，或保存为纯图 PNG。</p></div>
        <div class="pl-group">${button('查看组图', 'image-group', { glyph: 'grid' })}${button('下载全部帧', 'export-all', { glyph: 'download', primary: true, disabled: state.exporting })}</div>
      </div>${representatives}
      <div class="pl-gallery">${frames.map((frame, index) => `<article class="pl-preview-card">
        <button type="button" class="pl-image-court" aria-label="放大第 ${index + 1} 帧" data-command="image-open" data-index="${index}">${draw(frameAt(index), { showBall: false })}</button>
        <div class="pl-card-body">
          <span class="pl-frame-indicator">${frameMeta(index, timing, true)}</span>
          <h3>${esc(frameTitle(frame, index))}</h3>
          ${frame.note ? `<p>${esc(frame.note)}</p>` : ''}
          <div class="pl-card-actions">
            <button type="button" class="pl-button" data-command="image-open" data-index="${index}">${icon('maximize')}放大</button>
            <button type="button" class="pl-button" data-command="export-one" data-index="${index}">${icon('download')}保存 PNG</button>
          </div>
        </div>
      </article>`).join('')}</div>`;
    }

    function stepsMarkup() {
      return `<div class="pl-output-head"><div><h2>步骤版</h2><p>依关键帧讲解行动与球权变化。</p></div></div>
      <div class="pl-step-board">${frames.map((frame, index) => {
        const details = chooseText(frame, frames[index - 1], state.filter, index, timing);
        return `<article class="pl-steps-card">
          <div class="pl-steps-court">${draw(frameAt(index), { showBall: false })}</div>
          <div class="pl-step-text">
            <span class="pl-frame-indicator">${esc(details.meta)}</span>
            <h3>${esc(details.title)}</h3>
            ${details.action ? `<p>${esc(details.action)}</p>` : ''}
            <p class="pl-step-ball">球权 · ${esc(details.ball)}</p>
            ${details.note ? `<p>${esc(details.note)}</p>` : ''}
            ${details.trigger ? `<p>触发与对位 · ${esc(details.trigger)}</p>` : ''}
            ${details.teaching ? `<p>教学补画 · ${esc(details.teaching)}</p>` : ''}
            <div class="pl-card-actions"><button type="button" class="pl-button" data-command="jump" data-index="${index}">${icon('play')}看这一帧</button></div>
          </div>
        </article>`;
      }).join('')}</div>`;
    }

    function textItems() {
      return frames.map((frame, index) => ({
        ...chooseText(frame, frames[index - 1], state.filter, index, timing),
        clock: shotClockLabel(timing.clockAt(timing.times[index])),
      }));
    }

    function openingText() {
      const frame = frames[0];
      return [`开场布阵 · ${areaLabel(play)}五对五。`, frame.players.length === 10 ? '两队各按 1–5 号布阵。' : '', `${ballName(frame.ball)}。`].filter(Boolean).join('');
    }

    function textMarkup() {
      return `<div class="pl-output-head">
        <div><h2>文字版</h2><p>按关键帧整理已确认动作与讲解。</p></div>
        ${button('复制文字', 'copy-text', { glyph: 'copy', primary: true })}
      </div>
      <div class="pl-textboard">
        <h3>${esc(play.title || '未命名战术')}${currentScenario() ? ` · ${esc(currentScenario().name)}` : ''}</h3>
        <p>${esc(openingText())}</p>
        <ol>${textItems().map((item) => `<li><strong>${esc(item.meta)} · ${esc(item.title)}</strong>${item.clock ? `<p data-ui="text-clock">${esc(item.clock)}</p>` : ''}${item.action ? `<p>${esc(item.action)}</p>` : ''}<p>球权 · ${esc(item.ball)}</p>${item.note ? `<p>${esc(item.note)}</p>` : ''}${item.trigger ? `<p>触发与对位 · ${esc(item.trigger)}</p>` : ''}${item.teaching ? `<p>教学补画 · ${esc(item.teaching)}</p>` : ''}</li>`).join('')}</ol>
      </div>`;
    }

    function textForClipboard() {
      const scenario = currentScenario()?.name;
      const lines = textItems().map((item) => [`${item.meta} · ${item.title}`, item.clock, item.action, `球权 · ${item.ball}`, item.note,
        item.trigger ? `触发与对位 · ${item.trigger}` : '',
        item.teaching ? `教学补画 · ${item.teaching}` : ''].filter(Boolean).join('\n'));
      const provenance = source ? [source.label, source.lesson, ...source.fields.map(([label, value]) => `${label} · ${value}`),
        ...source.sources.map(({ label, url }) => `${label || '来源'} · ${safeLink(url)}`)].filter(Boolean).join('\n') : '';
      return [`${play.title || '未命名战术'}${scenario ? ` · ${scenario}` : ''}`, openingText(), provenance, ...lines].filter(Boolean).join('\n\n');
    }

    function openImage(index, groupMode = false, trigger) {
      const dialog = viewRoot.querySelector('dialog');
      const focusCommand = dialog.open ? document.activeElement?.dataset.command : 'image-close';
      if (!dialog.open) imageTrigger = trigger;
      state.modal = groupMode ? 'group' : 'single';
      state.modalIndex = index;
      const frame = frames[index];
      dialog.innerHTML = `<div class="pl-lightbox-head">
        <div><span class="pl-frame-indicator">${groupMode ? '组图预览 · ' : ''}${frameMeta(index, timing, true)}</span><h2>${esc(frameTitle(frame, index))}</h2></div>
        ${button('关闭', 'image-close', { glyph: 'x' })}
      </div>
      <div class="pl-lightbox-image">${draw(frameAt(index), { showBall: false })}</div>
      <div class="pl-lightbox-foot">
        <div class="pl-group">
          ${button('上一张', 'image-prev', { disabled: index === 0 })}
          <span>${index + 1} / ${frames.length}</span>
          ${button('下一张', 'image-next', { disabled: index === frames.length - 1 })}
        </div>
        <div class="pl-group">
          ${groupMode ? button('下载全部帧', 'export-all', { glyph: 'download', disabled: state.exporting }) : ''}
          <button type="button" class="pl-button pl-button-primary" data-command="export-one" data-index="${index}">${icon('download')}保存纯图 PNG</button>
        </div>
      </div>`;
      if (!dialog.open) dialog.showModal();
      const control = [...dialog.querySelectorAll('button:not(:disabled)')].find((node) => node.dataset.command === focusCommand);
      (control || dialog.querySelector('[data-command="image-close"]'))?.focus({ preventScroll: true });
    }

    function imageClosed(event) {
      if (event.currentTarget.open) return;
      const trigger = imageTrigger;
      imageTrigger = null;
      state.modal = null;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    }

    async function singleExport(frame, suffix, buttonNode) {
      if (!frame) return;
      if (!canExport()) return;
      buttonNode.disabled = true;
      try {
        await PL.downloadCourt({ ...frame, actions: actionsOf(frame) },
          { ...courtOptions(), showBall: versioned && state.showBall }, `${play.title || '战术'}-${suffix}.png`);
        PL.toast('已生成纯图 PNG');
      } catch {
        PL.toast('生成图片失败，请重试');
      } finally {
        buttonNode.disabled = false;
      }
    }

    async function groupExport() {
      if (state.exporting || !canExport()) return;
      state.exporting = true;
      const buttons = viewRoot.querySelectorAll('[data-command="export-all"]');
      buttons.forEach((node) => { node.disabled = true; });
      try {
        const opts = { ...courtOptions(), showBall: versioned && state.showBall };
        const entries = await Promise.all(frames.map(async (_, index) => {
          const frame = frameAt(index);
          const png = await PL.courtPng({ ...frame, actions: actionsOf(frame) }, opts);
          return [`frame-${String(index + 1).padStart(2, '0')}.png`, new Uint8Array(await png.arrayBuffer())];
        }));
        download(zipFrames(entries), `${play.title || '战术'}-关键帧.zip`);
        PL.toast(`已生成 ${entries.length} 张关键帧图片`);
      } catch {
        PL.toast('生成组图失败，请重试');
      } finally {
        state.exporting = false;
        viewRoot.querySelectorAll('[data-command="export-all"]').forEach((node) => { node.disabled = false; });
      }
    }

    function exportPlay() {
      return { ...play, ...currentScenario(), id: play.id, title: play.title, frames,
        ...(state.compare && { comparison: undefined }), scenarios: undefined };
    }

    function canExport() {
      if (!versioned) return true;
      const option = { stage: 'export' };
      const checked = PL.validateAnimation?.(play, option);
      const projected = checked?.passed && PL.validateAnimation?.(exportPlay(), option);
      if (projected?.passed) return true;
      PL.toast('请先处理本战术的待修或待确认问题。');
      return false;
    }

    async function portableExport(buttonNode) {
      if (!canExport()) return;
      buttonNode.disabled = true;
      try {
        const html = await PL.compilePortable({ play: exportPlay(), source: isPersonal ? 'personal' : 'teaching' });
        PL.downloadPortable(html, play.title);
      } catch {
        PL.toast('未能下载战术回放，请重试。');
      } finally {
        buttonNode.disabled = false;
      }
    }

    function focusPresentControl() {
      viewRoot.querySelector('[data-command="present"]')?.focus({ preventScroll: true });
    }

    function updatePresentation(present) {
      state.present = present;
      viewRoot.classList.toggle('pl-present', present);
      placeSubHeader();
      const controls = viewRoot.querySelector('.pl-controls');
      if (controls) controls.scrollTop = 0;
      renderPresentControl();
      focusPresentControl();
    }

    async function exitNativePresentation() {
      if (document.fullscreenElement !== viewRoot) return;
      try {
        await document.exitFullscreen();
      } catch {}
    }

    async function enterNativePresentation() {
      try {
        await viewRoot.requestFullscreen?.();
        if (!state.present) await exitNativePresentation();
      } catch {}
    }

    function togglePresentation() {
      updatePresentation(!state.present);
      if (state.present) void enterNativePresentation();
      else void exitNativePresentation();
    }

    function fullscreenChanged() {
      const wasNative = nativePresentation;
      nativePresentation = document.fullscreenElement === viewRoot;
      if (nativePresentation && !state.present) void exitNativePresentation();
      if (wasNative && !nativePresentation) {
        if (state.present) updatePresentation(false);
        else focusPresentControl();
      }
    }

    function click(event) {
      const node = event.target.closest('button[data-command]');
      if (!node || !root.contains(node)) return;
      const { command, value, index } = node.dataset;
      switch (command) {
        case 'edit': PL.go('editor', { id: play.id }, { trigger: node }); break;
        case 'copy': PL.copyLesson(play, state.compare ? comparison.id : state.scenario, { trigger: node }); break;
        case 'related': PL.go('player', { id: play.related, restart: '1' }, { trigger: node }); break;
        case 'present': togglePresentation(); break;
        case 'play': togglePlay(); break;
        case 'whole-play': selectPhase(-1); break;
        case 'phase': selectPhase(Number(index)); break;
        case 'phase-still': {
          const phaseIndex = Number(index);
          const phase = phases[phaseIndex];
          state.tab = 'play';
          selectPhase(phaseIndex);
          seek(representativeTime(phase));
          break;
        }
        case 'compare-phase': selectPhase(comparison.phase, !state.compare); break;
        case 'back-step': moveStep(-1); break;
        case 'next-step': moveStep(1); break;
        case 'mode':
          state.mode = value;
          renderBody();
          viewRoot.querySelector(`[data-command="mode"][data-value="${value}"]`)?.focus({ preventScroll: true });
          break;
        case 'speed':
          if (state.playing && versioned && tickBefore !== null) {
            const now = performance.now();
            state.t = boundTime(state.t + (now - tickBefore) / 1000 * state.speed);
            tickBefore = now;
          }
          state.speed = Number(value);
          viewRoot.querySelectorAll('[data-command="speed"]').forEach((option) => option.setAttribute('aria-pressed', String(option.dataset.value === value)));
          break;
        case 'ball':
          state.showBall = !state.showBall;
          node.setAttribute('aria-pressed', String(state.showBall));
          refreshPlayer();
          break;
        case 'notes':
          state.notes = !state.notes;
          node.setAttribute('aria-pressed', String(state.notes));
          refreshPlayer();
          break;
        case 'routes':
          state.showRoutes = !state.showRoutes;
          node.setAttribute('aria-pressed', String(state.showRoutes));
          refreshPlayer();
          break;
        case 'focus-roles':
          state.focusRoles = !state.focusRoles;
          node.setAttribute('aria-pressed', String(state.focusRoles));
          refreshPlayer();
          break;
        case 'filter':
          state.filter = value;
          viewRoot.querySelectorAll('[data-command="filter"]').forEach((option) => option.setAttribute('aria-pressed', String(option.dataset.value === value)));
          refreshPlayer();
          break;
        case 'scenario':
          if (state.scenario === value) break;
          stop();
          state.scenario = value;
          state.phase = -1;
          state.compare = false;
          state.t = 0;
          populateFrames();
          renderBody();
          viewRoot.querySelector(`[data-command="scenario"][data-value="${CSS.escape(value)}"]`)?.focus({ preventScroll: true });
          break;
        case 'tab':
          if (state.tab === value) break;
          stop();
          state.tab = value;
          renderBody();
          break;
        case 'jump':
          if (versioned && (timing.times[Number(index)] < lowerBound() || timing.times[Number(index)] > upperBound())) {
            state.phase = -1;
            if (state.compare) {
              state.compare = false;
              populateFrames();
            }
            renderBody();
          }
          if (state.tab !== 'play') {
            state.tab = 'play';
            renderBody();
            window.scrollTo(0, 0);
          }
          if (timing.times[Number(index)] != null) seek(timing.times[Number(index)]);
          break;
        case 'image-open': openImage(Number(index), false, node); break;
        case 'image-group': openImage(0, true, node); break;
        case 'image-prev': openImage(Math.max(0, state.modalIndex - 1), state.modal === 'group'); break;
        case 'image-next': openImage(Math.min(frames.length - 1, state.modalIndex + 1), state.modal === 'group'); break;
        case 'image-close': viewRoot.querySelector('dialog').close(); break;
        case 'export-current':
          seek(state.t);
          singleExport(timing.at(state.t).frame, `${displayTime(state.t)}s`, node);
          break;
        case 'export-one': singleExport(frameAt(Number(index)), String(Number(index) + 1).padStart(2, '0'), node); break;
        case 'export-selected-phase':
        case 'export-phase': {
          const phaseIndex = command === 'export-selected-phase' ? state.phase : Number(index);
          const phase = phases[phaseIndex];
          if (!phase) break;
          const time = representativeTime(phase);
          const { frame } = timing.at(time);
          singleExport(frame, `段${String(phaseIndex+1).padStart(2,'0')}-${displayProgress(time)}s`, node);
          break;
        }
        case 'export-all': groupExport(); break;
        case 'export-html': void portableExport(node); break;
        case 'copy-text': plainCopy(textForClipboard()).then(() => PL.toast('已复制战术文字'), () => PL.toast('复制失败，请手动选择文字')); break;
      }
    }

    function input(event) {
      if (event.target.dataset.ui === 'range') seek(Number(event.target.value));
    }

    function change(event) {
      if (event.target.dataset.ui !== 'step-select') return;
      state.step = Number(event.target.value);
      rememberPlayback();
    }

    function keydown(event) {
      if (event.key === 'Escape' && state.present && !viewRoot.querySelector('dialog').open) {
        event.preventDefault();
        togglePresentation();
        return;
      }
      if (event.target.closest?.('input, select, textarea, button, dialog, [contenteditable]')) return;
      if (state.tab !== 'play' || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === ' ' || event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        if (event.key === ' ') togglePlay();
        else moveStep(event.key === 'ArrowLeft' ? -1 : 1);
      }
    }

    function pauseForBackground(event) {
      if ((event.type === 'blur' || document.hidden) && state.playing) {
        seek(state.t);
        rememberPlayback();
      }
    }

    renderPage();
    const lightbox = viewRoot.querySelector('dialog');
    lightbox.addEventListener('close', imageClosed);
    root.addEventListener('click', click);
    root.addEventListener('input', input);
    root.addEventListener('change', change);
    document.addEventListener('keydown', keydown);
    document.addEventListener('fullscreenchange', fullscreenChanged);
    if (versioned) {
      document.addEventListener('visibilitychange', pauseForBackground);
      window.addEventListener('blur', pauseForBackground);
    }
    window.addEventListener('pagehide', rememberPlayback);

    function dispose() {
      rememberPlayback();
      stop();
      state.present = false;
      lightbox.removeEventListener('close', imageClosed);
      if (lightbox.open) lightbox.close();
      imageTrigger = null;
      root.removeEventListener('click', click);
      root.removeEventListener('input', input);
      root.removeEventListener('change', change);
      document.removeEventListener('keydown', keydown);
      document.removeEventListener('fullscreenchange', fullscreenChanged);
      if (versioned) {
        document.removeEventListener('visibilitychange', pauseForBackground);
        window.removeEventListener('blur', pauseForBackground);
      }
      window.removeEventListener('pagehide', rememberPlayback);
      void exitNativePresentation();
    }

    PL.pageLifecycle({ snapshot, refresh: rememberPlayback, dispose });
  };
})();
