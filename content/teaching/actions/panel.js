(() => {
  const PL = window.PL;
  const $ = id => document.getElementById(id);
  const data = JSON.parse($('payload').textContent);
  const node = (tag, caption, attributes = {}) => {
    const item = document.createElement(tag);
    item.textContent = caption;
    for (const [name, value] of Object.entries(attributes)) item.setAttribute(name, value);
    return item;
  };
  const sourceLink = key => {
    const [label, url] = data.sources[key];
    return node('a',label,{href:url,target:'_blank',rel:'noopener noreferrer'});
  };
  const grouped = modes => Object.groupBy(modes, item => item.category);
  const entries = [...data.review, ...data.current, ...data.reference];
  const modes = data.revision ? [['review','10 套专项复核',data.review]] : data.review.length ? [
    ['review','重点复核',data.review],['current','完整现状目录',data.current],['reference','核心动作校准',data.reference],
  ] : [['reference','核心动作校准',data.reference]];
  const getMode = id => modes.find(([, , items]) => items.some(item => item.id === id)) || modes[0];
  let current, timeline, first, last, time, selectedMode, activePhase, phaseIndex, animation = 0, tickAt;
  let reviews;
  try { reviews = JSON.parse(localStorage.getItem(data.storageKey) || '{}'); } catch { reviews = {}; }
  const readSpeed = () => Number($('speed').value);
  const asTimer = value => value.toFixed(3).replace(/0$/, '').replace(/0$/, '');

  $('intro').textContent = data.intro;
  $('scope').innerHTML = data.scope;
  $('source-list').replaceChildren(...Object.keys(data.sources).map(key => {
    const item = node('li','');
    item.append(sourceLink(key));
    return item;
  }));
  if (modes.length > 1) $('modes').replaceChildren(...modes.map(([mode,label]) => node('a',label,{href:'#'+mode})));

  function draw() {
    const snapshot = timeline.at(time);
    let frame = snapshot.frame;
    const isReference = current.id.startsWith('CT-');
    if (isReference && !snapshot.atNode) {
      const previous = current.play.frames[snapshot.index - 1];
      frame = {...frame,marks:frame.marks && previous?.marks,guide:previous?.guide};
    }
    const filter = isReference || $('both').checked || !['offense','defense'].includes(current.play.side) ? 'all' : current.play.side;
    if (!isReference && $('both').checked) {
      const visible = new Set(frame.actions.map(action=>[action.kind,action.player,JSON.stringify(action.points)].join(':')));
      frame = {...frame,actions:frame.actions.concat((frame.motionActions || []).filter(action=>
        !visible.has([action.kind,action.player,JSON.stringify(action.points)].join(':'))))};
    }
    const render = isReference ? PL.referenceCourt : PL.court;
    const roles = activePhase && !$('all-players').checked ? activePhase.roles : [];
    $('court').innerHTML = current.phases ? PL.reviewCourt(frame,current.play,time,roles) :
      render(frame, {court:current.play.court, direction:current.play.direction, filter});
    $('seek').value = time;
    $('stamp').textContent = asTimer(time) + ' / ' + asTimer(last) + ' s';
    $('seek').setAttribute('aria-valuetext',asTimer(time) + ' 秒');
    const clock = timeline.clockAt(time);
    const side = frame.ball?.[0] === 'd' ? '守 ' : '攻 ';
    const possession = frame.ball ? side + frame.ball.slice(1) + ' 持球' : frame.flying ? '球在空中' : '无持球';
    $('state').textContent = clock == null ? possession : possession + ' · 进攻钟 ' + clock.toFixed(1) + ' s';
    const title = 'F' + String(snapshot.index + 1).padStart(2,'0') + ' · ' + frame.title;
    $('frame-title').textContent = current.phases && !snapshot.atNode ? '过渡至 ' + title : title;
    $('note').textContent = !activePhase && (!current.phases || snapshot.atNode) ? frame.note || '' : '';
    $('prev').disabled = time <= first;
    $('next').disabled = time >= last;
    for (const button of $('frames').children) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.index) === snapshot.index));
    }
  }

  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
    tickAt = null;
    $('toggle').classList.remove('playing');
    $('toggle').textContent = time >= last && last > first ? '重播' : '播放';
  }
  function seek(value) {
    stop();
    time = Math.min(last, Math.max(first, value));
    draw();
    stop();
  }
  function tick(stamp) {
    if (tickAt != null) time = Math.min(last, time + (stamp - tickAt) * readSpeed() / 1000);
    tickAt = stamp;
    draw();
    if (time >= last) stop();
    else animation = requestAnimationFrame(tick);
  }
  $('toggle').addEventListener('click', () => {
    if (animation) return stop();
    if (time >= last) time = first;
    draw();
    $('toggle').classList.add('playing');
    $('toggle').textContent = '暂停';
    animation = requestAnimationFrame(tick);
  });
  $('prev').addEventListener('click', () => seek(Math.round((time - .1) * 1000) / 1000));
  $('next').addEventListener('click', () => seek(Math.round((time + .1) * 1000) / 1000));
  $('seek').addEventListener('input', () => seek(Number($('seek').value)));
  $('both').addEventListener('change', draw);
  $('all-players').addEventListener('change', draw);

  function download(content, mime, filename) {
    const url = URL.createObjectURL(new Blob([content],{type:mime}));
    node('a','',{href:url,download:filename}).click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  }

  if (data.revision) {
    try {
      const prior = JSON.parse(localStorage.getItem('playlines-action-review-v1-' + data.baseline) || '{}');
      const exportPrior = $('export-prior-review');
      exportPrior.hidden = Object.keys(prior).length === 0;
      exportPrior.addEventListener('click',()=>download(JSON.stringify({baseline:data.baseline,reviews:prior},null,2),
        'application/json','playlines-prior-action-review.json'));
    } catch {}
  }

  function showStills(item, from, to) {
    const hasStills = item.phases || item.id.startsWith('CT-');
    $('reference-frames').hidden = !hasStills;
    $('still-grid').replaceChildren(...(hasStills ? item.play.frames.slice(from,to+1).map((frame,offset)=>{
      const index = from + offset;
      const button = node('button','',{type:'button'});
      button.innerHTML = item.phases ? PL.reviewCourt(frame,item.play,timeline.times[index],activePhase?.roles) :
        PL.referenceCourt(frame,item.play);
      button.append(node('span','F'+String(index+1).padStart(2,'0')+' · '+frame.title));
      button.addEventListener('click',()=>seek(timeline.times[index]));
      return button;
    }) : []));
  }

  const phaseId = index => String(index+1).padStart(2,'0');
  const reviewKey = () => activePhase ? current.id + '/' + phaseId(phaseIndex) : current.id;

  function show(item, index) {
    stop();
    const same = item.id === current?.id;
    current = item;
    activePhase = item.phases?.[index];
    phaseIndex = index;
    const play = item.play;
    timeline = PL.makeTimeline(play);
    $('court').style.aspectRatio = PL.courtGeometry(play.court,play.direction).aspectRatio;
    const from = activePhase?.first ?? item.first ?? 0;
    const to = activePhase?.last ?? item.last ?? timeline.times.length - 1;
    first = timeline.times[from];
    last = timeline.times[to];
    time = first;
    $('seek').min = first;
    $('seek').max = last;
    $('toggle').disabled = $('seek').disabled = last === first;
    $('entry').value = item.id;
    $('heading').textContent = item.title;
    $('source').textContent = item.id + ' · ' + item.label;
    $('orientation').textContent = (play.court === 'full' ? '全场' : '半场') +
      (play.direction === 'left' ? ' · 向左攻 · 进攻右侧在画面上方' : ' · 向右攻 · 进攻右侧在画面下方');
    $('route-label').hidden = Boolean(item.phases) || item.id.startsWith('CT-');
    $('focus-label').hidden = !activePhase;
    $('all-players').checked = false;
    if (!same) $('speed').value = item.id.startsWith('CT-') ? '1' : '0.5';
    $('role-legend').textContent = item.phases ? '红色进攻，蓝色防守，金环是持球人。' : '橙色进攻，绿色防守，金色外圈表示持球。';
    $('check').textContent = activePhase?.test || item.test || '选择一个子动作，核对对应的站位、掩护、跑位或球权。';
    const phaseButtons = $('phases');
    phaseButtons.hidden = !item.phases;
    phaseButtons.replaceChildren(...(item.phases ? ['完整回合',...item.phases.map(phase=>phase.title)].map((title,offset)=>{
      const part = offset-1;
      const button = node('button',title,{type:'button','aria-pressed':String(part<0 ? !activePhase : index===part)});
      button.addEventListener('click',()=>{
        location.hash = item.id + (part<0 ? '' : '/' + phaseId(part));
      });
      return button;
    }) : []));
    $('refs').replaceChildren();
    if (item.refs?.length) {
      $('refs').append('对照示意 ');
      for (const ref of item.refs) $('refs').append(node('a',ref,{href:'#'+ref}),' ');
    }
    if (item.source?.length) {
      $('refs').append('定义出处 ');
      for (const key of item.source) $('refs').append(sourceLink(key),' ');
    }
    $('review-box').hidden = !data.review.length || item.id.startsWith('CT-');
    $('verdict').value = reviews[reviewKey()]?.verdict || '';
    $('review-note').value = reviews[reviewKey()]?.note || '';
    $('review-save').textContent = '';
    $('frames').replaceChildren(...timeline.times.slice(from,to+1).map((value,offset) => {
      const index = from + offset;
      const button = node('button', 'F' + String(index + 1).padStart(2,'0') + ' · ' + asTimer(value),
        {type:'button','data-index':index,title:play.frames[index].title});
      button.addEventListener('click', () => seek(value));
      return button;
    }));
    showStills(item,from,to);
    for (const tile of $('catalog').querySelectorAll('.tile')) tile.setAttribute('aria-current', String(tile.hash === '#'+item.id));
    draw();
  }
  function renderCatalog(mode) {
    const [,title,items] = mode;
    $('catalog').replaceChildren(node('h2',title));
    const options = [];
    for (const [category,members] of Object.entries(grouped(items))) {
      const group = node('optgroup','',{label:category});
      const categorySection = node('section','',{class:'category'});
      categorySection.append(node('h3',category));
      const grid = node('div','',{class:'grid'});
      for (const item of members) {
        group.append(node('option',item.id + ' · ' + item.title,{value:item.id}));
        const tile = node('a','',{class:'tile',href:'#'+item.id});
        if (item.id.startsWith('CT-')) {
          const frame = item.play.frames[item.focus];
          tile.innerHTML = PL.referenceCourt(frame,item.play);
        }
        if (item.phases) {
          const time = PL.makeTimeline(item.play).times[item.focus];
          tile.innerHTML = PL.reviewCourt(item.play.frames[item.focus],item.play,time);
        }
        tile.append(node('strong',item.title),node('small',item.id + ' · ' + item.label));
        grid.append(tile);
      }
      options.push(group);
      categorySection.append(grid);
      $('catalog').append(categorySection);
    }
    $('entry').replaceChildren(...options);
  }
  function navigate() {
    const hash = location.hash.slice(1);
    if (hash === 'catalog' && selectedMode) return;
    const [id,phase] = hash.split('/');
    const item = entries.find(entry => entry.id === id);
    const mode = modes.find(([key]) => key === hash) || getMode(item?.id);
    if (selectedMode !== mode) renderCatalog(mode);
    selectedMode = mode;
    show(item || mode[2][0],Number(phase)-1);
    if (hash === 'catalog') $('catalog').scrollIntoView();
    else if (hash) $('viewer').scrollIntoView({block:'start'});
  }
  function saveReview() {
    reviews[reviewKey()] = {title:current.title,...(activePhase ? {phase:activePhase.title} : {}),
      verdict:$('verdict').value,note:$('review-note').value};
    try {
      localStorage.setItem(data.storageKey,JSON.stringify(reviews));
      $('review-save').textContent = '已保存在当前浏览器';
    } catch { $('review-save').textContent = '可用导出保留本次备注'; }
  }
  $('verdict').addEventListener('change',saveReview);
  $('review-note').addEventListener('input',saveReview);
  $('export-review').addEventListener('click',() => {
    saveReview();
    download(JSON.stringify({baseline:data.baseline,revision:data.revision,reviews},null,2),'application/json','playlines-action-review.json');
  });
  $('download-still').addEventListener('click',()=>{
    const index = timeline.at(time).index;
    const frame = current.play.frames[index];
    const svg = current.phases ? PL.reviewCourt(frame,current.play,timeline.times[index],activePhase?.roles,22) :
      PL.referenceCourt(frame,current.play,22);
    download(svg,'image/svg+xml',current.id+'-F'+String(index+1).padStart(2,'0')+'.svg');
  });
  $('entry').addEventListener('change', () => { location.hash = $('entry').value; });
  window.addEventListener('hashchange',navigate);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  navigate();
})();
