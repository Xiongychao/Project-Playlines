import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { launchBrowser } from './playwright.mjs';

const base = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4497/');
const output = process.env.PLAYLINES_QA_OUT || 'test-results/half-court/opening-roles';
const view = process.env.PLAYLINES_HC_VIEW || 'desktop';
const viewport = {desktop:{width:1440,height:900},portrait:{width:390,height:844},landscape:{width:844,height:390}}[view];
const mobile = view !== 'desktop';
const ed = (page, key) => page.locator(`[data-ed="${key}"]`);
const field = (page, key) => page.locator(`[data-field="${key}"]`);
const activate = node => mobile ? node.tap() : node.click();
const court = page => page.locator('.ed-court');
const idOf = page => new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
const draft = page => page.evaluate(id => window.PL.getDraft(id), idOf(page));
const validation = page => page.evaluate(id => window.PL.validateAnimation(window.PL.getDraft(id)), idOf(page));
const project = ([x,y], length) => [(9*x-38)*length/824,(5.6*y-31)*15/498];
const coords = (player, length) => project([player.x,player.y],length);
const results = [];
await mkdir(output,{recursive:true});
const browser = await launchBrowser();

async function test(id, expected, run) {
  const context = await browser.newContext({viewport,hasTouch:mobile,isMobile:mobile});
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const entry = {id,expected,view,viewport,artifacts:[]};
  const screenshot = async name => {
    const artifact = `${view}-${id}-${name}.png`;
    await page.screenshot({path:join(output,artifact),fullPage:true});
    entry.artifacts.push(artifact);
  };
  try {
    await page.goto(new URL('#editor?id=new',base).href,{waitUntil:'domcontentloaded'});
    entry.build = await page.locator('meta[name=playlines-build]').getAttribute('content');
    entry.actual = await run(page,screenshot);
    entry.status = 'PASS';
  } catch (error) {
    entry.status = 'FAIL';
    entry.error = error.message;
    await screenshot('FAIL').catch(()=>{});
  } finally {
    results.push(entry);
    console.log(id, view, entry.status, entry.error || '');
    await context.close();
  }
}

async function drag(page,id,target) {
  const svg = court(page).locator('svg');
  await svg.scrollIntoViewIfNeeded();
  const { start,end } = await svg.evaluate((node,{id,target})=>{
    const marker=node.querySelector(`[data-player="${id}"]`);
    const [x,y]=marker.dataset.anchor.split(',').map(Number);
    const matrix=node.getScreenCTM();
    const pickup=new DOMPoint().matrixTransform(matrix.inverse().multiply(marker.getScreenCTM()));
    const screen = (a,b) => {const p=new DOMPoint(a,b).matrixTransform(matrix);return [p.x,p.y];};
    return {start:screen(pickup.x,pickup.y),end:screen(pickup.x+target[0]-x,pickup.y+target[1]-y)};
  },{id,target});
  if (!mobile) {
    await page.mouse.move(...start);
    await page.mouse.down();
    await page.mouse.move(...end,{steps:5});
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const point = t => [{x:start[0]+(end[0]-start[0])*t,y:start[1]+(end[1]-start[1])*t,id:1}];
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:point(0)});
  for (const step of [.2,.4,.6,.8,1]) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:point(step)});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await cdp.detach();
}

async function moveByKey(page, id, key) {
  await activate(ed(page,`select:${id}`));
  await court(page).focus();
  await page.keyboard.press(key);
}

async function save(page,title) {
  await activate(ed(page,'save'));
  const form=page.locator('[data-edform=save]');
  await form.locator('[name=title]').fill(title);
  await form.locator('[name=category]').selectOption({index:1});
  await activate(form.getByRole('button',{name:'保存战术',exact:true}));
}

async function formAt(page,key,heading) {
  const form=page.locator(`[data-edform="${key}"]`);
  if (!await form.isVisible()) await activate(page.getByText(heading,{exact:true}));
  return form;
}

try {
  await test('AZ-03-roster','默认五对五，人少可保存草稿。改为少人练习后可正式保存与重开，保留两名实际在场球员。',async(page,shot)=>{
    assert.equal(await field(page,'setup-roster').inputValue(),'five-on-five');
    await activate(ed(page,'begin'));
    for (const who of ['o1','d5']) await moveByKey(page,who,'Enter');
    await activate(ed(page,'add').first());
    await moveByKey(page,'o1','Shift+ArrowRight');
    const id = idOf(page);
    await page.reload({waitUntil:'domcontentloaded'});
    assert.equal((await draft(page)).rosterMode,'five-on-five');
    await save(page,'AZ-03 两人配合');
    const blocked=await page.getByRole('alert').innerText();
    assert.match(blocked,/两队各 5 人/);
    await shot('five-on-five-blocked');
    await activate(ed(page,'close-modal'));
    await field(page,'roster-mode').selectOption('practice');
    assert.equal((await draft(page)).rosterMode,'practice');
    const issues=(await validation(page)).issues;
    assert.deepEqual(issues,[]);
    await save(page,'AZ-03 两人配合');
    const formal=await page.evaluate(id=>window.PL.getPlay(id),id);
    assert.equal(formal?.rosterMode,'practice');
    const active = formal.frames.map(frame=>frame.players.filter(player=>player.placed!==false).map(({id})=>id));
    assert.deepEqual(active,[['o1','d5'],['o1','d5']]);
    await page.goto(new URL(`#player?id=${id}&restart=1`,base).href);
    await page.getByRole('heading',{name:'AZ-03 两人配合',exact:true}).waitFor();
    await page.reload({waitUntil:'domcontentloaded'});
    const output=await page.locator('.pl-court').first().locator('[data-player]').evaluateAll(items=>items.map(node=>node.dataset.player));
    assert.deepEqual(output,['o1','d5']);
    await shot('practice-reopened');
    return {blocked,mode:formal.rosterMode,active,presented:output};
  });

  await test('AZ-02-four-player','弱侧底角／45°各在正确区域，红4中路接应，刷新保留角色、位置和球权。',async(page,shot)=>{
    await activate(ed(page,'begin'));
    const records={};
    for (const mode of ['corner','wing']) {
      await activate(ed(page,'suggest-opening:4'));
      await field(page,'opening-fourth').selectOption(mode);
      await activate(ed(page,'confirm-opening'));
      const saved=await draft(page);
      const weak=coords(saved.frames[0].players.find(player=>player.id==='o5'),14);
      assert.deepEqual(weak.map(value=>+value.toFixed(2)),mode==='corner'?[12.2,1.2]:[7.2,2.8]);
      assert.equal(saved.opening.roles.o4.kind,'receive');
      assert.equal(saved.frames[0].ball,'o1');
      await page.reload({waitUntil:'domcontentloaded'});
      assert.deepEqual((await draft(page)).opening,saved.opening);
      records[mode]={weak,roles:saved.opening.roles,holder:saved.frames[0].ball};
      await shot(mode);
    }
    return records;
  });

  await test('AZ-03-midline-trailer','半场红5无职责靠中线时提示；全场拖后角色及位置保留。左右攻坐标相加为完整场地尺寸，球权不变。',async(page,shot)=>{
    await activate(ed(page,'begin'));
    await activate(ed(page,'fill'));
    await drag(page,'o5',[1.5,2.8]);
    const issues=(await validation(page)).issues;
    const absent=issues.find(item=>item.code==='spacing.midline_unassigned'&&item.actors.includes('o5'));
    assert.ok(absent,JSON.stringify(issues));
    await shot('half-unassigned');
    for (const length of [14,28]) {
      if (length===28) {
        await activate(ed(page,'court:full'));
        await activate(ed(page,'confirm-turn'));
        await drag(page,'o5',[14.3,2.8]);
        const form=await formAt(page,'opening-role','开场职责');
        await form.locator('[name=player]').selectOption('o5');
        await form.locator('[name=kind]').selectOption('trailer');
        await form.locator('[name=reason]').fill('全场推进中拖后接应并保护后场');
        await activate(form.getByRole('button',{name:'记录开场职责'}));
      }
      const prior=await draft(page);
      await field(page,'direction').selectOption('left');
      await activate(ed(page,'confirm-turn'));
      const next=await draft(page);
      const errors=prior.frames[0].players.map(player=>{
        const a=coords(player,length),b=coords(next.frames[0].players.find(other=>other.id===player.id),length);
        return Math.hypot(a[0]+b[0]-length,a[1]+b[1]-15);
      });
      assert.ok(Math.max(...errors)<=.02,JSON.stringify(errors));
      assert.equal(next.frames[0].ball,prior.frames[0].ball);
      if (length===28) {
        assert.equal(next.opening.roles.o5.kind,'trailer');
        assert.ok(!(await validation(page)).issues.some(item=>item.code.startsWith('spacing.') && item.actors?.includes('o5')));
        await page.reload({waitUntil:'domcontentloaded'});
        assert.deepEqual((await draft(page)).opening.roles.o5,next.opening.roles.o5);
        await shot('full-trailer-left');
        return {half:absent,full:{role:next.opening.roles.o5,maximumMirrorError:Math.max(...errors),position:coords(next.frames[0].players.find(player=>player.id==='o5'),length)}};
      }
      await field(page,'direction').selectOption('right');
      await activate(ed(page,'confirm-turn'));
    }
  });

  await test('AZ-20-front','CT-13 普通贴防反例报错。绕前记住传球人红1、接球人红5、执行蓝5、协防蓝4并通过校验。',async(page,shot)=>{
    await activate(ed(page,'begin'));
    await activate(ed(page,'insert-template'));
    await field(page,'template-id').selectOption('CT-13');
    await activate(ed(page,'confirm-template'));
    await activate(ed(page,'frame:1'));
    const writeDuty=async values=>{
      const form=await formAt(page,'defense','防守职责');
      for (const [name,value] of Object.entries(values)) await form.locator(`[name=${name}]`).selectOption(value);
      await activate(form.getByRole('button',{name:'记录职责'}));
    };
    await writeDuty({kind:'normal',defender:'d5',attacker:'o5'});
    const wrong=(await validation(page)).issues.find(item=>item.code==='defense.wrong_side');
    assert.ok(wrong);
    await shot('unmarked-wrong-side');
    await writeDuty({kind:'front',defender:'d5',attacker:'o5',passer:'o1',weakHelp:'d4'});
    const saved=await draft(page);
    const duty=saved.responsibilities.find(item=>item.kind==='front');
    assert.deepEqual([duty.defender,duty.attacker,duty.passer,duty.partner],['d5','o5','o1','d4']);
    const after=await validation(page);
    assert.ok(after.passed,JSON.stringify(after.issues));
    const position=id=>coords(saved.frames[1].players.find(player=>player.id===id),14);
    const [passer,receiver,deny,help]=['o1','o5','d5','d4'].map(position);
    const a=receiver.map((x,i)=>x-passer[i]);
    const d=deny.map((x,i)=>x-passer[i]);
    const line=Math.hypot(...a);
    const offset=Math.abs(a[0]*d[1]-a[1]*d[0])/line;
    const projection=(a[0]*d[0]+a[1]*d[1])/line**2;
    assert.ok(offset<=.5 && projection>0 && projection<1);
    await page.reload({waitUntil:'domcontentloaded'});
    assert.deepEqual((await draft(page)).responsibilities.find(item=>item.kind==='front'),duty);
    await formAt(page,'defense','防守职责');
    await shot('qualified-front');
    return {wrong,duty,geometry:{projection,offset,help,helpFromRim:Math.hypot(help[0]-12.425,help[1]-7.5)},issues:after.issues};
  });
} finally {
  await browser.close();
  await writeFile(join(output,`${view}-results.json`),JSON.stringify(results,null,2));
  if (results.some(item=>item.status==='FAIL')) process.exitCode=1;
}
