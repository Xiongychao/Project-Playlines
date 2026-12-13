(() => {
  const PL = window.PL;
  const tactics = JSON.parse(document.getElementById('payload').textContent);
  const el = (tag, text = '', attributes = {}) => {
    const element = document.createElement(tag);
    element.textContent = text;
    for (const [name,value] of Object.entries(attributes)) element.setAttribute(name,value);
    return element;
  };
  let active = null;

  function actionCard(tactic, timeline, action, index) {
    const clipId = tactic.id + '-' + String(index + 1).padStart(2, '0');
    const card = el('article','',{class:'clip',id:clipId,'aria-labelledby':clipId+'-title'});
    const heading = el('h3','',{id:clipId+'-title'});
    heading.append(el('span',String(index + 1).padStart(2,'0')),action.title);
    const board = el('div','',{class:'board'});
    const play = el('button','播放',{type:'button','aria-label':'播放 · '+action.title});
    const speed = el('select','',{'aria-label':'播放倍速 · '+action.title});
    for (const value of [0.2,0.5,1,2]) speed.append(el('option',value+'×',{value}));
    speed.value = '0.5';

    const start = timeline.times[action.first];
    const end = timeline.times[action.last];
    const still = start === end;
    const range = el('input','',{class:'scrub',type:'range',min:0,max:end-start,step:'.001','aria-label':'片段进度 · '+action.title});
    if (still) range.hidden = range.disabled = true;
    const clock = el('output','',{class:'clock'});
    const controls = el('div','',{class:'controls'});
    controls.append(play,speed,clock);
    if (still) speed.hidden = true;
    card.append(heading,el('p',action.test),controls,board,range);
    let time = start;
    let animation = 0;
    let previousTick;

    function draw() {
      board.innerHTML = PL.reviewCourt(timeline.at(time).frame,tactic.play,time,action.roles);
      range.value = time-start;
      clock.textContent = still ? '静态站位' : (time-start).toFixed(2)+' / '+(end-start).toFixed(2)+' 秒';
    }

    function label(state) {
      play.textContent = state;
      play.setAttribute('aria-label',state+' · '+action.title);
      play.dataset.playing = String(state === '暂停');
    }

    function stop(state = '继续') {
      cancelAnimationFrame(animation);
      animation = 0;
      previousTick = undefined;
      if (active === stop) active = null;
      label(state);
    }

    function tick(now) {
      if (previousTick === undefined) previousTick = now;
      if (still) {
        if (now-previousTick>=1000) return stop('重播');
      } else {
        time = Math.min(end,time+(now-previousTick)/1000*Number(speed.value));
        previousTick = now;
        draw();
        if (time>=end) return stop('重播');
      }
      animation = requestAnimationFrame(tick);
    }

    play.addEventListener('click',()=>{
      if (animation) return stop(still ? '播放' : '继续');
      if (active) active();
      if (time>=end) time = start;
      active = stop;
      label('暂停');
      draw();
      animation = requestAnimationFrame(tick);
    });

    range.addEventListener('input',()=>{
      stop();
      time = Math.min(end,start+Number(range.value));
      draw();
      if (time>=end) label('重播');
    });

    draw();
    return card;
  }

  const list = document.getElementById('tactic-list');
  const content = document.getElementById('tactics');
  for (const tactic of tactics) {
    const row = el('li');
    const link = el('a','',{href:'#'+tactic.id});
    link.append(el('span',tactic.id,{class:'code'}),tactic.title);
    row.append(link);
    list.append(row);

    const section = el('section','',{class:'tactic',id:tactic.id,'aria-labelledby':tactic.id+'-title'});
    const header = el('div','',{class:'tactic-head'});
    const title = el('div');
    const origin = tactic.origin;
    const source = origin.id ? '原教学卡 ' + origin.id + '「' + origin.title + '」 · 专项教学示意' :
      '原教学战术「' + origin.title + '」 · 复核修订';
    title.append(el('h2',tactic.id+'　'+tactic.title,{id:tactic.id+'-title'}),
      el('p',source+' · '+tactic.phases.length+' 个动作',{class:'byline'}));
    header.append(title,el('a','返回目录',{href:'#index'}));
    const timeline = PL.makeTimeline(tactic.play);
    const clips = el('div','',{class:'clips'});
    clips.append(...tactic.phases.map((phase,index)=>actionCard(tactic,timeline,phase,index)));
    section.append(header,clips);
    content.append(section);
  }

  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && active) active();
  });
})();
