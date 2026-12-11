(() => {
  const element = (id) => document.getElementById(id);
  const data = element('play-data').textContent;
  if (data === '__PLAYLINES_PAYLOAD__') return;
  const { play, source } = JSON.parse(data);
  const timeline = PL.makeTimeline(play);
  const limit = timeline.duration;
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
  document.title = `${play.title} · Playlines`;
  document.querySelector('header').hidden = window.self !== window.top;
  element('title').textContent = play.title;
  element('description').textContent = play.description;
  element('source').textContent = source === 'ai' ? 'AI 生成的战术应用' : '离线示例 · 预制战术';
  range.max = limit;

  function seek(position) {
    time = Math.max(0, Math.min(limit, position));
    const { frame, index } = timeline.at(time);
    court.innerHTML = PL.court(frame, { court: play.court, direction: play.direction });
    element('frame-title').textContent = frame.title;
    element('frame-note').textContent = frame.note;
    element('possession').textContent = frame.ball
      ? `${frame.ball[0] === 'o' ? '进攻' : '防守'} ${frame.ball[1]} 号持球` : '无持球';
    element('clock').textContent = `${time.toFixed(1)} / ${limit.toFixed(1)} s`;
    range.value = time;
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
    if (previousTick) seek(time + Math.min(.1, (now - previousTick) / 1000));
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
