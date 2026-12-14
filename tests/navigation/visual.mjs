import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchBrowser } from '../playwright.mjs';
import { sampleRecords, seed } from './fixtures.mjs';

const sizes = { D: [1440, 900], P: [390, 844], L: [844, 390], S: [320, 568] };
const title = '验收长标题｜从后场推进到弱侧空切再掩护接球攻击的连续轮转战术';
const details = [
  { id:'agent', route:'#agent', back:'返回我的战术' },
  { id:'teaching', route:'#player?id=roll', back:'返回教学库' },
  { id:'personal', route:'#player?id=qa-pnr', back:'返回我的战术' },
  { id:'editor', route:'#editor?id=qa-pnr', back:'返回我的战术' },
  { id:'preview', route:'#editor?id=qa-pnr', back:'返回画板' },
  { id:'legend', route:'#legend', back:'返回教学库' },
  { id:'exercise', route:'#player?id=action-lab', back:'返回教学库' },
  { id:'invalid', route:'#visual-unknown', back:null }
];
const checkpoint = {
  'NAV-T02.1':'顶栏首页、详情页目的地返回、独立且正确的按钮顺序，顶层没有伪返回。',
  'NAV-T02.2':'手机触控区至少 44×44 CSS px，标签可读，滚动后仍可命中，横向溢出至多 1 px。',
  'NAV-T02.3':'真实键盘 Tab 产生可见焦点，可访问名称正确，Enter 激活返回及首页。'
};

async function openDetail(page, origin, detail, mobile) {
  await page.goto(new URL(detail.route, origin).href);
  if (detail.id === 'preview') {
    await page.locator('[data-ed="preview"]')[mobile ? 'tap' : 'click']();
    await page.waitForURL(url => new URLSearchParams(url.hash.split('?')[1]).get('preview') === '1');
  }
  await page.locator('#main h1').first().waitFor();
}

async function visualState(page) {
  return page.evaluate(() => {
    const visible = element => !!element?.getBoundingClientRect().width && !!element.getClientRects().length
      && getComputedStyle(element).visibility !== 'hidden';
    const name = element => element?.getAttribute('aria-label') || element?.textContent.trim() || '';
    const rect = element => element?.getBoundingClientRect().toJSON();
    const target = element => {
      if (!element) return null;
      const box = rect(element);
      const hit = document.elementFromPoint(box.left + box.width/2, box.top + box.height/2);
      return {
        box, text:element.textContent.trim().slice(0,100), name:name(element), hit:hit === element || element.contains(hit),
        width:element.clientWidth, textWidth:element.scrollWidth, tag:element.tagName,
        scope:element.closest('#masthead') ? 'masthead' : 'main'
      };
    };
    const matches = selector => [...document.querySelectorAll(selector)].filter(visible);
    const main = document.querySelector('#main');
    const back = matches('[data-nav-back]');
    const home = matches('[data-nav-home]');
    const title = [...main.querySelectorAll('h1')].find(visible);
    const surface = matches('[data-ui="board"] svg,.ed-court svg')[0];
    const primary = matches('[data-command="next-step"],[data-ed="preview"],[data-ui="range"]');
    const vv = visualViewport;
    const pageScroll = document.querySelector('.page-scroll');
    const scroll = pageScroll && /auto|scroll/.test(getComputedStyle(pageScroll).overflowY) ? pageScroll : document.scrollingElement;
    const safe = { left:vv.offsetLeft, top:vv.offsetTop, right:vv.offsetLeft+vv.width, bottom:vv.offsetTop+vv.height };
    const top = n => n?.getBoundingClientRect().top;
    return {
      hash:location.hash, title:name(title), titleTop:top(title), safe,
      viewport:[innerWidth,innerHeight], scroll:scroll.scrollTop, maxScroll:scroll.scrollHeight-scroll.clientHeight,
      documentOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
      back:back.map(target), home:home.map(target),
      legacyBack:matches('#main [data-command="back"]:not([data-nav-back]),#main [data-ed="back"]:not([data-nav-back])').map(name),
      nav:rect(matches('.page-navigation')[0]), scrollArea:rect(pageScroll),
      court:target(surface), primary:primary.map(target)
    };
  });
}

async function scrollTouch(page, session) {
  const { width, height } = page.viewportSize();
  const x = Math.round(width * .93);
  const start = Math.round(height * .77);
  const end = Math.round(height * .35);
  const event = (type, y) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints:type === 'touchEnd' ? [] : [{x,y,id:1}]
  });
  await event('touchStart', start);
  for (let i=1; i<=6; i++) {
    await event('touchMove', Math.round(start + (end-start) * i/6));
    await new Promise(done => setTimeout(done, 24));
  }
  await event('touchEnd');
  await page.waitForTimeout(250);
}

function navFits(state) {
  const { safe } = state;
  const controls = [...state.back,...state.home];
  const within = ({box}) => box.left >= safe.left-1 && box.top >= safe.top-1
    && box.right <= safe.right+1 && box.bottom <= safe.bottom+1;
  const targetOkay = control => within(control) && control.hit && control.box.width >= 43.99
    && control.box.height >= 43.99 && control.textWidth <= control.width+1;
  const contentNotObscured = [state.court,...state.primary].filter(Boolean).every(control => {
    const box = control.box;
    const center = { x:box.left+box.width/2, y:box.top+box.height/2 };
    const area = state.scrollArea;
    const nav = state.nav;
    const inArea = !area || (center.x >= area.left && center.x <= area.right &&
      center.y >= area.top && center.y <= area.bottom);
    if (!within(control) || !inArea) return true;
    return control.hit && (!nav || !(center.x >= nav.left && center.x <= nav.right &&
      center.y >= nav.top && center.y <= nav.bottom));
  });
  return { controls:controls.every(targetOkay), overflow:state.documentOverflow <= 1, contentNotObscured };
}

async function inspectKeyboard(page, origin, mode, shot) {
  const target = 'back';
  await page.goto(new URL('?nav-keyboard=back#player?id=roll',origin).href);
  await page.locator('#main h1').first().waitFor();
  const focusPath = [];
  const active = () => page.evaluate(() => {
    const node = document.activeElement;
    const css = getComputedStyle(node);
    return {
      kind:node.matches('[data-nav-back]') ? 'back' : node.matches('[data-nav-home]') ? 'home' : null,
      tag:node.tagName, name:node.getAttribute('aria-label') || node.textContent.trim().slice(0,80),
      focusVisible:node.matches(':focus-visible'),
      highlight:(css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0) || css.boxShadow !== 'none'
    };
  });
  for (let i=0;i<34;i++) {
    await page.keyboard.press('Tab');
    const current = await active();
    focusPath.push(current);
    if (current.kind === target) break;
  }
  const primary = focusPath.at(-1);
  let second = null;
  if (mode !== 'D') {
    await page.keyboard.press('Tab');
    second = await active();
    await page.keyboard.press('Shift+Tab');
  }
  const ready = await active();
  await shot('keyboard-back');
  await page.keyboard.press('Enter');
  const landingName = '教学库';
  let activated = true;
  try { await page.getByRole('heading',{name:landingName,exact:true}).waitFor({timeout:3500}); }
  catch { activated = false; }
  const activatedHash = new URL(page.url()).hash;
  await page.goto(new URL('?nav-keyboard=home#player?id=roll',origin).href);
  await page.locator('#main h1').first().waitFor();
  const homePath = [];
  for (let i=0;i<34;i++) {
    await page.keyboard.press('Tab');
    const current = await active();
    homePath.push(current);
    if (current.kind === 'home') break;
  }
  const focusedHome = homePath.at(-1);
  await shot('keyboard-home');
  await page.keyboard.press('Enter');
  let nextContent = true;
  try { await page.getByRole('heading',{name:'我的战术',exact:true}).waitFor({timeout:3500}); }
  catch { nextContent = false; }
  await page.keyboard.press('Tab');
  return {
    actual:{ focusPath, homePath, primary, second, ready, activated, activatedHash, nextContent, currentHash:new URL(page.url()).hash },
    ok:primary.kind === target && primary.name === '返回教学库'
      && primary.focusVisible && primary.highlight && ready.kind === target && activated && nextContent
      && focusedHome.kind === 'home' && focusedHome.name === '首页' && focusedHome.focusVisible && focusedHome.highlight
      && (mode === 'D' || (second?.kind === 'home' && second.name === '首页' && second.focusVisible && second.highlight))
  };
}

async function servedRevision(origin) {
  const response = await fetch(new URL('sw.js',origin));
  assert.ok(response.ok,`候选 Service Worker 响应 ${response.status}`);
  const worker = await response.text();
  const build = /const cacheName = cachePrefix \+ '([a-f0-9]+)'/.exec(worker)?.[1];
  assert.ok(build,'候选 Service Worker 缺少构建 ID');
  return {build,sha256:createHash('sha256').update(worker).digest('hex')};
}

export async function runVisualNavigation({ origin, output, browser:shared } = {}) {
  const revision = await servedRevision(origin);
  const browser = shared ?? await launchBrowser();
  const results = [];
  const root = resolve(output);
  const checks = (environmentId, checkpointId, ok, actual, evidence) => results.push({
    caseId:'NAV-T02', checkpointId, environmentId, expected:checkpoint[checkpointId],
    browser:browser.version(), viewport:sizes[environmentId], candidate:revision,
    input:environmentId === 'D' ? 'Chromium 鼠标及键盘' : 'Chromium CDP 触控及键盘',
    status:ok ? 'PASS' : 'FAIL', actual, evidence
  });
  try {
    for (const [mode,[width,height]] of Object.entries(sizes)) {
      const mobile = mode !== 'D';
      const evidenceDir = `visual/${mode}`;
      await mkdir(join(root,evidenceDir),{recursive:true});
      const context = await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
      const records = sampleRecords();
      records[0].formal.title = title;
      records[0].draft.title = title;
      await seed(context,records);
      const page = await context.newPage();
      const session = mobile && await context.newCDPSession(page);
      const evidence = [];
      const layout = [];
      const inspect = async (file) => {
        const sample = `${evidenceDir}/${file}.png`;
        await page.screenshot({path:join(root,sample),timeout:4500});
        evidence.push(sample);
        return visualState(page);
      };
      try {
        const top = [];
        for (const [file,route,heading] of [['home','#personal','我的战术'],['teaching-list','#teaching','教学库']]) {
          await page.goto(new URL(route,origin).href);
          await page.getByRole('heading',{name:heading,exact:true}).waitFor();
          top.push(await inspect(file));
        }
        for (const detail of details) {
          try {
            await openDetail(page,origin,detail,mobile);
            const initial = await inspect(`${detail.id}-top`);
            let scrolled = null;
            if (mobile && initial.maxScroll>2) {
              await scrollTouch(page,session);
              scrolled = await inspect(`${detail.id}-scroll`);
            }
            layout.push({ detail:detail.id, expectedBack:detail.back, initial, scrolled,
              initialCheck:mobile ? navFits(initial) : null, scrollCheck:scrolled ? navFits(scrolled) : null });
          } catch (error) {
            layout.push({detail:detail.id,error:error.message});
          }
        }
        const dataPath = `${evidenceDir}/measurements.json`;
        const keyboard = (mode === 'D' || mode === 'P') ? await inspectKeyboard(page,origin,mode,inspect) : null;
        await writeFile(join(root,dataPath),JSON.stringify({top,layout,keyboard},null,2)+'\n');
        const geometric = layout.every(r => r.initial && r.initial.home.length === 1
          && r.initial.home[0].text === '首页'
          && r.initial.back.length === (r.expectedBack ? 1 : 0)
          && !r.initial.legacyBack.length
          && (!r.expectedBack || (r.initial.back[0].text === r.expectedBack
            && (mobile ? r.initial.back[0].box.right <= r.initial.home[0].box.left+1
              : r.initial.back[0].box.bottom <= r.initial.titleTop+1))));
        checks(mode,'NAV-T02.1',top.every(state=>state.back.length===0 && state.home.length===1 && state.home[0].scope==='masthead') && geometric,
          {top,layout},[dataPath,...evidence]);
        if (mobile) {
          const fits = r => !r || Object.values(r).every(Boolean);
          checks(mode,'NAV-T02.2',layout.every(r => r.initial && fits(r.initialCheck) && fits(r.scrollCheck) &&
            (!r.scrolled || r.scrolled.scroll > r.initial.scroll+2)),
          {layout},[dataPath,...evidence]);
        }
        if (keyboard) checks(mode,'NAV-T02.3',keyboard.ok,keyboard.actual,[dataPath,...evidence.filter(path=>path.includes('keyboard-'))]);
      } finally {
        await context.close();
      }
    }
  } finally {
    if (!shared) await browser.close();
  }
  assert.deepEqual(await servedRevision(origin),revision,'验收期间候选变更，请复跑');
  await writeFile(join(root,'visual-results.json'),JSON.stringify(results,null,2)+'\n');
  return results;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const origin = process.env.PLAYLINES_URL ?? 'http://127.0.0.1:4317/';
  const output = process.env.PLAYLINES_QA_OUT ?? 'test-results/navigation/local';
  const results = await runVisualNavigation({origin,output});
  for (const row of results) console.log(row.environmentId,row.checkpointId,row.status);
  assert.ok(results.every(row=>row.status==='PASS'),'导航视觉验收有未通过项');
}
