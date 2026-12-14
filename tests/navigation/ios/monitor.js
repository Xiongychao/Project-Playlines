(() => {
  const session = sessionStorage.getItem('nav-ios-run');
  if (!session) return;
  const page = crypto.randomUUID();
  const probe = document.createElement('i');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe);
  const one = (selector) => document.querySelector(selector);
  const box = (element) => {
    if (!element?.getClientRects().length) return null;
    const { x,y,width,height } = element.getBoundingClientRect();
    return [x,y,width,height].map(value=>Math.round(value*1000)/1000);
  };
  const hit = (element) => {
    const bounds = box(element);
    if (!bounds) return false;
    const x = bounds[0] + bounds[2]/2;
    const y = bounds[1] + bounds[3]/2;
    return element.contains(document.elementFromPoint(x,y));
  };
  const control = (selector) => {
    const element = [...document.querySelectorAll(selector)].find(node=>box(node)?.[2]);
    return element ? { name:element.textContent.trim(), box:box(element), hit:hit(element),
      textWidth:element.scrollWidth, width:element.clientWidth } : null;
  };
  const summary = (event) => {
    const vv = visualViewport;
    const field = one('#main [data-court-field]');
    const court = one('.ed-court svg,[data-ui="board"] svg');
    const actor = one('.ed-court [data-player="o1"]');
    const area = box(court);
    const draft = JSON.parse(localStorage.getItem('playlines-v1') || '[]').find(row=>row.id==='qa-pnr')?.draft;
    const selected = selector => one(selector)?.getAttribute('data-tab') ?? null;
    const params = new URLSearchParams(location.hash.split('?')[1]);
    const safeStyle = getComputedStyle(probe);
    const pageScroll = one('.page-scroll');
    const scroll = pageScroll && /auto|scroll/.test(getComputedStyle(pageScroll).overflowY) ? pageScroll.scrollTop : scrollY;
    const safe = ['top','right','bottom','left'].map(side=>parseFloat(safeStyle.getPropertyValue('padding-'+side)));
    // A lesson card may be taller than the rotated Safari viewport. Measure the
    // actual tappable portion without scrolling it or mutating the layout.
    const card = item => {
      const bounds = box(item);
      const entry = {route:item.getAttribute('href'),box:bounds};
      if (!bounds) return entry;
      const [x,y,width,height] = bounds;
      const left = Math.max(x,vv.offsetLeft+safe[3]), top = Math.max(y,vv.offsetTop+safe[0]);
      const right = Math.min(x+width,vv.offsetLeft+vv.width-safe[1]), bottom = Math.min(y+height,vv.offsetTop+vv.height-safe[2]);
      if (right-left>=44 && bottom-top>=44) {
        const point = [(left+right)/2,(top+bottom)/2];
        if (item.contains(document.elementFromPoint(...point))) entry.tap = point;
      }
      return entry;
    };
    let blank = null;
    const fieldBox = box(field);
    if (actor && fieldBox) {
      for (const pair of [[.3,.36],[.66,.34],[.24,.41],[.52,.26],[.5,.42],[.5,.6]]) {
        const x = fieldBox[0]+pair[0]*fieldBox[2];
        const y = fieldBox[1]+pair[1]*fieldBox[3];
        if (y < vv.offsetTop+135 || y > vv.offsetTop+vv.height-62) continue;
        const element = document.elementFromPoint(x,y);
        if (court?.contains(element) && !element.closest('[data-player],[data-inbound-anchor]')) {
          blank = [x,y];
          break;
        }
      }
    }
    return {
      session,page,hash:location.hash,params:Object.fromEntries(params),
      title:one('#main h1')?.textContent.trim() ?? null,
      orientation:matchMedia('(orientation:landscape)').matches ? 'landscape' : 'portrait',
      viewport:[vv.offsetLeft,vv.offsetTop,vv.width,vv.height], layout:[innerWidth,innerHeight],
      safe,
      scroll, documentScroll:scrollY, documentHeight:document.documentElement.scrollHeight,
      overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
      teachingFilter:selected('[aria-label="教学侧重点"] [aria-pressed="true"]'),
      personalFilter:selected('[aria-label="战术状态"] [aria-pressed="true"]'),
      search:one('input[data-field="q"]')?.value ?? null,
      list:[...document.querySelectorAll('a.card-open')].map(card),
      back:control('[data-nav-back]'),home:control('[data-nav-home]'),
      court:area, field:fieldBox, nav:box(one('.page-navigation')), controls:box(one('.pl-controls')),
      t:one('[data-ui="range"]')?.value ?? null, next:control('[data-command="next-step"]'), animated:!!one('.pl-present'),
      actor:actor ? { box:box(actor), anchor:actor.getAttribute('data-anchor') } : null,
      blank, draft:draft ? { title:draft.title, anchor:draft.scenarios?.[0]?.frames?.[0]?.players?.find(player=>player.id==='o1') ?? null,
        note:draft.scenarios?.[0]?.frames?.[0]?.note ?? null } : null,
      frame:one('.ed-frame-current')?.textContent.trim() ?? null,
      event
    };
  };
  let last;
  function emit(event = null) {
    const state = summary(event);
    const json = JSON.stringify(state);
    if (json === last && !event) return;
    last = json;
    navigator.sendBeacon('/nav-ios-events',JSON.stringify({...state,at:performance.now()}));
  }
  function interaction(event) {
    const input = event.changedTouches?.[0] ?? event;
    const target = event.target instanceof Element && event.target;
    const action = target?.closest?.('[data-nav-back],[data-nav-home],.card-open,[data-ed],[data-command],[data-tab],[data-player],a[data-route]');
    emit({ type:event.type, trusted:event.isTrusted, x:input.clientX,y:input.clientY, text:action?.textContent.trim().slice(0,75),
      action:action?.matches('[data-nav-back]') ? 'back' : action?.matches('[data-nav-home]') ? 'home' :
      action?.getAttribute('data-ed') || action?.getAttribute('data-command') || action?.getAttribute('data-tab') ||
      action?.getAttribute('data-player') || action?.getAttribute('href') || null });
  }
  for (const type of ['touchstart','touchend','click']) document.addEventListener(type,interaction,{capture:true,passive:true});
  for (const type of ['popstate','hashchange','resize']) addEventListener(type,()=>emit({type}));
  visualViewport.addEventListener('resize',()=>emit({type:'visual-resize'}));
  setInterval(emit,200);
  emit({type:'loaded',userAgent:navigator.userAgent});
})();
