(() => {
  let previous;
  const loadedInLandscape = !matchMedia('(orientation: portrait)').matches;
  let rotatedWhilePlaying = false;
  let pauseAfterRotation = false;
  let pauseAfterResume = false;
  const clickPause = () => {
    const button = document.querySelector('[data-command=play]');
    if (button?.textContent.includes('暂停')) button.click();
  };
  const box = selector => {
    const node = document.querySelector(selector);
    if (!node) return null;
    const b = node.getBoundingClientRect();
    return [b.x,b.y,b.width,b.height];
  };
  function collect(event = null) {
    const svg = document.querySelector('[data-ui="board"] svg');
    const slider = document.querySelector('[data-ui="range"]');
    if (!svg || !slider) return;
    const field = svg.querySelector('[data-court-field]');
    if (!field) return;
    const screen = svg.getScreenCTM();
    const projected = (x,y) => {
      const p = new DOMPoint(x,y).matrixTransform(screen);
      return [p.x,p.y];
    };
    const command = name => '[data-command="' + name + '"]';
    const chosen = name => document.querySelector(command(name) + '[aria-pressed=true]')?.dataset.value;
    const pose = {
      loadedInLandscape, scrollY, maxScrollX:document.documentElement.scrollWidth-innerWidth,
      case: new URLSearchParams(location.hash.split('?')[1]).get('id'),
      time: Number(slider.value),
      playing: document.querySelector(command('play'))?.textContent.includes('暂停'),
      presenting: Boolean(document.querySelector('.pl-present')),
      portrait: matchMedia('(orientation: portrait)').matches,
      viewport: [innerWidth,innerHeight,visualViewport.width,visualViewport.height],
      courtType: svg.dataset.courtType,
      frame: document.querySelector('[data-ui="frame-title"]')?.textContent,
      branch: chosen('scenario'), filter:chosen('filter'), speed:chosen('speed'), mode:chosen('mode'),
      step: document.querySelector('[data-ui="step-select"]')?.value,
      field: [projected(0,0),projected(field.width.baseVal.value,field.height.baseVal.value)],
      matrix: [screen.a,screen.b,screen.c,screen.d],
      bounds: { court:box('[data-ui="board"] svg'), controls:box('.pl-controls'), title:box('.pl-head h1'), slider:box('[data-ui="range"]'),
        exit:box(command('present')), previous:box(command('back-step')), play:box(command('play')), next:box(command('next-step')) },
      event,
    };
    if (pose.presenting && pose.playing && !pose.portrait) rotatedWhilePlaying = true;
    if (pose.presenting && pose.playing && pose.portrait && rotatedWhilePlaying && !pauseAfterRotation) {
      pauseAfterRotation = true;
      setTimeout(clickPause,1850);
    }
    if (pauseAfterRotation && !pauseAfterResume && pose.presenting && !pose.playing && event?.cmd === 'play' && event.trusted) {
      pauseAfterResume=true;
      setTimeout(clickPause,1450);
    }
    const serialized=JSON.stringify(pose);
    if (serialized!==previous || event) {
      previous=serialized;
      navigator.sendBeacon('/ios-qa-log',JSON.stringify({...pose,at:performance.now()}));
    }
  }
  document.addEventListener('click', e => {
    const cmd=e.target.closest('[data-command]')?.dataset.command;
    if (cmd) collect({ cmd, trusted:e.isTrusted });
  },true);
  setInterval(collect,200);
})();
