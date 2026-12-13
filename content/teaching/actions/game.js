(() => {
  const PL=window.PL;
  const $=id=>document.getElementById(id);
  const list=JSON.parse($('payload').textContent);
  const node=(tag,text,classes)=>{
    const n=document.createElement(tag);
    if (text!=null) n.textContent=text;
    if (classes) n.className=classes;
    return n;
  };
  const pad=n=>String(n).padStart(2,'0');
  const legacyKey='playlines-game-review-2026-12-v1';
  const key='playlines-game-review-2026-12-v2';
  const total=list.reduce((n,item)=>n+item.phases.length,0);
  // Reusing a slot must never attach its previous feedback to a different play.
  // Leave the original browser store intact for copies of the old HTML.
  const records={}, archived=Object.create(null);
  function archive(id,record){
    // Preserve the original key for older exports, even across repeated replacements.
    let target=id;
    for(let n=2;Object.hasOwn(archived,target);n++) target=id+'#'+n;
    archived[target]=record;
  }
  try {
    const saved=JSON.parse(localStorage.getItem(key));
    const prior=saved?.records ?? JSON.parse(localStorage.getItem(legacyKey)) ?? {};
    Object.assign(archived,saved?.archived);
    for(const [id,record] of Object.entries(prior)){
      const [slot,number,variant]=id.split('/');
      const item=list.find(p=>p.id===slot);
      // Legacy records have no origin. The replaced slots have all changed since v1.
      const foreign=record?.origin ? record.origin!==item?.origin : item?.replaced;
      if(!record || foreign || !item?.phases[Number(number)-1] ||
          (variant && (variant!=='under'||item.comparison?.phase!==Number(number)-1))) archive(id,record);
      else records[id]=record;
    }
  } catch {}
  const bundle=()=>({edition:key,records,archived});
  const historyCount=Object.keys(archived).length;
  $('archived').hidden=!historyCount;
  $('archived').textContent='已单独保留 '+historyCount+' 条旧战术意见，可随记录导出。';
  let current, timeline, phase=-1, start, end, t, running=0, lastTick, visibleFrame, lastShown, storageFailed=false, comparing=false;
  const phaseKey=i=>current.id+'/'+pad(i+1);
  const atTime=()=>Math.max(0,current.phases.findIndex(p=>t<=timeline.times[p.last]+1e-9));
  const currentIndex=()=>phase<0?atTime():phase;
  const currentPhase=()=>comparing ? {...current.phases[phase],...current.comparison}:current.phases[currentIndex()];
  const recordKey=()=>phaseKey(currentIndex())+(comparing?'/under':'');
  const whole=()=>phase===-1;
  const seconds=n=>Number(n).toFixed(3);
  function stop(){
    cancelAnimationFrame(running);
    running=0;
    lastTick=undefined;
    $('toggle').textContent=phase===0?'站位图':t>=end?'↻ 重播':'▶ 播放';
    $('toggle').setAttribute('aria-pressed','false');
  }
  function tick(timestamp){
    if(lastTick!=null)t=Math.min(end,t+(timestamp-lastTick)*parseFloat($('speed').value)/1000);
    lastTick=timestamp;
    draw();
    if(t>=end) stop();
    else running=requestAnimationFrame(tick);
  }
  function play(){
    if(start===end) return;
    if(t>=end) t=start;
    draw();
    $('toggle').textContent='Ⅱ 暂停';
    $('toggle').setAttribute('aria-pressed','true');
    running=requestAnimationFrame(tick);
  }
  function seek(value){
    t=Math.min(end,Math.max(start,value));
    stop();
    draw();
  }
  function download(name,data,type){
    const url=URL.createObjectURL(new Blob([data],{type}));
    const a=node('a');
    a.download=name;
    a.href=url;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  // Keep previous feedback visible and exportable, without assigning a verdict to new footage.
  const previousVersion=record=>record && record.revision!=='movement-2';
  function notes(){
    $('count').textContent='已复核 '+Object.entries(records).filter(([k,r])=>!k.endsWith('/under')&&!previousVersion(r)&&r.verdict!=='待复核').length+' / '+total;
    for(const [index,li] of Array.from($('phases').children).entries()){
      const r=records[phaseKey(index)];
      const b=li.firstChild;
      if (r) b.dataset.mark=previousVersion(r)?'prior':r.verdict==='通过'?'pass':'fix';
      else delete b.dataset.mark;
    }
    const r=records[recordKey()];
    const prior=previousVersion(r)?'上版 · '+r.action+' · ':'';
    $('save-state').textContent=(storageFailed?'浏览器未允许保存，请导出记录。 ':'')+(r?prior+r.verdict+' · '+seconds(r.time)+' 秒 '+r.remark:'');
    $('save-state').hidden=!$('save-state').textContent;
  }
  function court(snapshot,part,time=t,still=false){
    const play=current.play;
    let frame=snapshot.frame;
    const roles=$('focus').checked?part.roles:[];
    // A clip must never inherit the arrows of the preceding clip at its start.
    if(!still && (!$('routes').checked || (time<=start+1e-9 && start>0))) frame={...frame,actions:[]};
    let svg=PL.reviewCourt(frame,play,time,roles,48)
      .replaceAll('#115f58','#214d86').replaceAll('#9d341e','#9d242d')
      .replaceAll('opacity=".27"','opacity=".38"')
      .replaceAll('font-size="14"','font-size="16"').replaceAll('font-size="11.35"','font-size="14"');
    if (play.court==='half') svg=svg.replace('viewBox="-1.8 -2.1 17.6 19.2"','viewBox="-1 -1 16 17"')
      .replace(/width="[\d.]+" height="[\d.]+"/,'width="768" height="816"');
    return svg;
  }
  function draw(){
    const i=currentIndex(), step=currentPhase();
    const snapshot=timeline.at(t);
    const frame=snapshot.frame;
    visibleFrame=court(snapshot,step);
    $('court').innerHTML=visibleFrame;
    $('clock').textContent=seconds(t)+' / '+seconds(end)+' s';
    $('ball').textContent=(frame.ball?'红 '+frame.ball.slice(1)+' 持球':frame.flying?'球在空中':'已出手');
    $('seek').value=t;
    $('back').disabled=t<=start;
    $('step').disabled=t>=end;
    if(lastShown!==i) {
      lastShown=i;
      $('playing').textContent=pad(i+1)+'　'+step.title;
      $('test').textContent=step.test;
      $('check-label').textContent=comparing?'教学对照 · 绕后':'如何判断 · '+pad(i+1);
      Array.from($('phases').children).forEach((li,j)=>li.firstChild.setAttribute('aria-pressed',String(!comparing&&j===i)));
      notes();
    }
  }
  function populate(item){
    current=item;
    $('catalog').replaceChildren();
    $('entry').replaceChildren();
    for(const b of document.querySelectorAll('[data-side]')) b.setAttribute('aria-pressed',String(b.dataset.side===item.side));
    for(const opt of list.filter(t=>t.side===item.side)){
      const li=node('li'), b=node('button'), label=node('span',opt.short);
      b.dataset.id=opt.id;
      b.setAttribute('aria-current',String(opt.id===item.id));
      if(opt.latest) label.append(node('span','新增','new-badge'));
      label.append(node('span',opt.source+' · '+opt.phases.length+' 个动作','caption'));
      b.append(node('span',opt.id,'code'),label);
      b.addEventListener('click',()=>openItem(opt));
      li.append(b);
      $('catalog').append(li);
      $('entry').append(new Option(opt.id+'　'+opt.short+(opt.latest?' · 新增':''),opt.id));
    }
    $('entry').value=item.id;
    $('title').textContent=item.title;
    $('read').textContent=item.read;
    $('source').textContent=item.id+' · '+item.source+(item.latest?' · 新增':'');
    $('context').textContent=item.game?item.game.date+' · '+item.game.reconstruction:'基础教学示意 · '+item.origin;
    $('related').hidden=!item.related;
    if(item.related){
      $('related').href='#'+item.related[0];
      $('related').textContent=item.related[1]+' ↗';
    }
    $('court').dataset.format=item.play.court;
    $('phases').replaceChildren(...item.phases.map((p,i)=>{
      const li=node('li'), b=node('button');
      const duration=Math.round((timeline.times[p.last]-timeline.times[p.first])*1000)/1000;
      b.append(node('span',pad(i+1),'code'),node('span',p.title),node('span',duration?'▶ '+(Math.round(duration*10)/10).toFixed(1)+'s':'定格','time'));
      b.setAttribute('aria-label',(duration?'播放':'查看')+'第 '+(i+1)+' 段 '+p.title);
      b.addEventListener('click',()=>openItem(item,i,true));
      li.append(b);
      return li;
    }));
  }
  function openItem(item,index=-1,auto=false,link=true,under=false){
    stop();
    phase=index;
    comparing=under && !!item.comparison && item.comparison.phase===index;
    $('compare').hidden=!item.comparison;
    $('compare').textContent=comparing?'▶ 回到第 03 段 · 原回合挤过':'▶ 对照第 03 段 · 改走绕后（教学变体）';
    $('compare').setAttribute('aria-pressed',String(comparing));
    const frames=item.play.frames.slice();
    if(comparing) frames[item.phases[index].last]=item.comparison.frame;
    timeline=PL.makeTimeline(item.play,frames);
    if(current!==item) populate(item);
    lastShown=null;
    const part=item.phases[phase];
    // Use integral milliseconds so a range input cannot round its last tick
    // down and hide a screen which is established exactly on the endpoint.
    start=part?Number(timeline.times[part.first].toFixed(3)):0;
    end=Number((part?timeline.times[part.last]:timeline.duration).toFixed(3));
    t=start;
    $('whole').setAttribute('aria-pressed',String(whole()));
    $('toggle').disabled=$('seek').disabled=start===end;
    $('seek').min=start;
    $('seek').max=end;
    seek(start);
    if(link){
      const hash='#'+(part?recordKey():item.id);
      if(location.hash!==hash){
        try { history.replaceState(null,'',hash); } catch {}
      }
    }
    if(auto){
      const surface=document.querySelector('.surface');
      const bounds=surface.getBoundingClientRect();
      if(bounds.top<0 || bounds.bottom>innerHeight) surface.scrollIntoView({block:'start'});
      if(start<end) play();
    }
  }
  function fromHash(){
    const [id,num,variant]=location.hash.slice(1).split('/');
    const item=list.find(p=>p.id===id)||list.find(p=>p.latest)||list[0];
    const i=Number(num)-1;
    openItem(item,item.phases[i]?i:-1,false,false,variant==='under');
  }
  $('toggle').onclick=()=>running?stop():play();
  $('seek').oninput=()=>seek(Number($('seek').value));
  $('whole').onclick=()=>openItem(current,-1,true);
  $('compare').onclick=()=>openItem(current,current.comparison.phase,true,true,!comparing);
  $('back').onclick=()=>seek(t-.1);
  $('step').onclick=()=>seek(t+.1);
  $('routes').onchange=$('focus').onchange=draw;
  $('entry').onchange=()=>openItem(list.find(p=>p.id===$('entry').value));
  document.querySelectorAll('[data-side]').forEach(b=>b.onclick=()=>{
    if(b.dataset.side!==current.side) openItem(list.find(p=>p.side===b.dataset.side));
  });
  $('audit-open').onclick=()=>{
    stop();
    const order=[...list.filter(p=>p.replaced),...list.filter(p=>!p.replaced)];
    $('findings').replaceChildren(...order.map(item=>{
      const {number,topic,detail}=item.audit;
      const button=node('button');
      button.dataset.auditId=item.id;
      button.setAttribute('aria-current',String(item===current));
      const summary=node('span',null,'caption');
      summary.append(node('span',topic,'topic'),detail);
      const label=node('span',item.id+'　'+item.short);
      if(item.latest) label.append(node('span','新增','new-badge'));
      button.append(label,node('span','▶ 第 '+pad(number)+' 段','jump'),summary);
      button.onclick=()=>{ $('audit').close();openItem(item,number-1,true); };
      return button;
    }));
    $('audit').showModal();
    $('audit').scrollTop=0;
  };
  $('evidence').onclick=()=>{
    stop();
    const g=current.game;
    const detail=$('detail');
    detail.replaceChildren(node('p',current.title));
    if(g) detail.append(node('b',g.team+' 对 '+g.opponent),node('p',g.competition+' · '+g.date+(current.caseNo?' · 原库 '+pad(current.caseNo):' · 补充实战案例')),
      node('p',g.locator),node('b','比赛可核对的内容'),node('p',g.evidence),node('b','教学补画'),node('p',g.notes));
    else detail.append(node('p',current.origin+' · 按教学原理编排的示范回合。'));
    detail.append(node('b','跑位复查 · '+current.audit.topic),node('p',current.audit.detail));
    detail.append(node('p','图中红圆为进攻，蓝方块为防守。为逐段检查，已调整示意站位、绕行和传接球路线。掩护人在设立点站定，才在两人之间显示实心屏。'));
    const refs=node('ul');
    for(const {label,url} of current.sources){
      if(!url.startsWith('https://'))continue;
      const a=node('a',label),li=node('li');
      a.href=url;a.rel='noopener noreferrer';a.target='_blank';
      li.append(a);refs.append(li);
    }
    detail.append(node('b','外部参考资料'),refs);
    $('info').showModal();
  };
  $('note').onclick=()=>{
    stop();
    const prior=records[recordKey()];
    $('target').textContent=recordKey()+' · '+currentPhase().title+' · '+seconds(t)+' 秒';
    $('verdict').value=previousVersion(prior)?'待复核':prior?.verdict||'待复核';
    $('remark').value=prior?.remark||'';
    $('editor').showModal();
  };
  $('confirm').onclick=()=>{
    const remark=$('remark').value.trim(),verdict=$('verdict').value;
    const saved=records[recordKey()];
    const previous=previousVersion(saved)?saved:saved?.previous;
    if(!remark && verdict==='待复核'){
      if(previous) records[recordKey()]=previous;
      else delete records[recordKey()];
    } else records[recordKey()]={origin:current.origin,revision:'movement-2',previous,tactic:current.title,action:currentPhase().title,time:Number(t.toFixed(3)),verdict,remark};
    try {localStorage.setItem(key,JSON.stringify(bundle()));storageFailed=false;} catch {storageFailed=true;}
    notes();
    $('editor').close();
  };
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
  $('save').onclick=()=>{
    stop();
    download(recordKey().replaceAll('/','-')+'-'+seconds(t)+'s.svg',visibleFrame,'image/svg+xml');
  };
  $('gallery').onclick=()=>{
    stop();
    $('still-title').textContent=current.short+' · 关键帧';
    const base=PL.makeTimeline(current.play);
    $('images').replaceChildren(...current.phases.map((p,i)=>{
      const time=base.times[p.last];
      const b=node('button');
      b.setAttribute('aria-current',String(!comparing && currentIndex()===i));
      b.innerHTML=court(base.at(time),p,time,true);
      b.append(node('span',pad(i+1)+'　'+p.title),node('span',seconds(time)+' 秒','small'));
      b.onclick=()=>{
        $('stills').close();
        openItem(current,i);
        seek(end);
        document.querySelector('.surface').scrollIntoView({block:'nearest'});
      };
      return b;
    }));
    $('stills').showModal();
  };
  $('export').onclick=()=>download('Playlines-攻防复核记录.json',JSON.stringify(bundle(),null,2),'application/json');
  document.addEventListener('visibilitychange',()=>{if(document.hidden) stop();});
  window.addEventListener('hashchange',fromHash);
  fromHash();
})();
