(() => {
  const element = (id) => document.getElementById(id);
  const data = element('play-data').textContent;
  if (data === '__PLAYLINES_PAYLOAD__') return;
  const { play, source } = JSON.parse(data);
  const versioned = play.animationVersion === PL.animationVersion;
  const timeline = PL.makeTimeline(play);
  const limit = timeline.duration;
  const rangeValue = value => versioned ? Number(value.toFixed(3)) : value;
  const timeText = value => value.toFixed(versioned ? 3 : 1);
  const court = element('court');
  court.style.setProperty('--court-aspect-ratio', PL.courtGeometry(play.court, play.direction).aspectRatio);
  const toggle = element('toggle');
  const range = element('time');
  const buttons = play.frames.map((frame, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${index + 1} · ${frame.title}`;
    button.addEventListener('click', () => {
      pause();
      seek(timeline.times[index]);
      pause();
    });
    element('frames').append(button);
    return button;
  });
  let time = 0;
  let previousTick = 0;
  let animation = 0;
  let speed = 1;
  document.title = `${play.title} · Playlines`;
  document.querySelector('header').hidden = window.self !== window.top;
  element('title').textContent = play.title;
  element('description').textContent = play.description;
  const labels = { ai: 'AI 生成的战术应用', personal: '个人战术回放', teaching: '教学战术回放' };
  element('source').textContent = labels[source] || '离线示例 · 预制战术';
  range.max = rangeValue(limit);
  toggle.disabled = !limit;
  if (versioned) {
    element('ready').classList.add('portable-versioned');
    element('speed-control').hidden = false;
    for (const rate of PL.playbackSpeeds) element('speed').append(new Option(`${rate}×`, rate, rate === 1, rate === 1));
    element('speed').addEventListener('change', event => {
      if (animation && previousTick) {
        const now = performance.now();
        seek(time + (now - previousTick) / 1000 * speed);
        previousTick = now;
      }
      speed = Number(event.target.value);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) pause();
    });
    window.addEventListener('blur', () => {
      if (animation) pause();
    });
  }

  function seek(position) {
    time = Math.max(0, Math.min(limit, position));
    const { frame, index } = timeline.at(time);
    court.innerHTML = PL.court(frame, { ...(versioned ? play : {}), court: play.court, direction: play.direction, ...(versioned && { showBall: true }) });
    element('frame-title').textContent = frame.title;
    element('frame-note').textContent = frame.note;
    element('possession').textContent = versioned && frame.flying ? '球在飞行' : frame.ball
      ? `${frame.ball[0] === 'o' ? '进攻' : '防守'} ${frame.ball[1]} 号持球` : '无持球';
    element('clock').textContent = `${timeText(time)} / ${timeText(limit)} s`;
    range.value = rangeValue(time);
    element('prev').disabled = time === 0;
    element('next').disabled = time === limit;
    buttons.forEach((button, frameIndex) => button.setAttribute('aria-pressed', String(index === frameIndex)));
  }

  function pause() {
    if (animation) cancelAnimationFrame(animation);
    animation = 0;
    previousTick = 0;
    toggle.textContent = time === limit ? '重播' : '播放';
  }

  function tick(now) {
    if (versioned && (document.hidden || !document.hasFocus())) return pause();
    if (previousTick) {
      const elapsed = (now - previousTick) / 1000;
      seek(time + (versioned ? elapsed * speed : Math.min(.1, elapsed)));
    }
    if (time === limit) return pause();
    previousTick = now;
    animation = requestAnimationFrame(tick);
  }

  toggle.addEventListener('click', () => {
    if (animation) return pause();
    if (time === limit) seek(0);
    toggle.textContent = '暂停';
    animation = requestAnimationFrame(tick);
  });
  range.addEventListener('input', () => {
    pause();
    seek(Number(range.value));
    pause();
  });
  for (const [id, step] of [['prev', -.1], ['next', .1]]) {
    element(id).addEventListener('click', () => {
      pause();
      seek(Math.round((time + step) * 1000) / 1000);
      pause();
    });
  }
  seek(0);
  element('ready').hidden = false;
})();
