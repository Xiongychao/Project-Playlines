import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchBrowser } from '../playwright.mjs';

const base = new URL(process.env.PLAYLINES_URL || 'http://127.0.0.1:4512/');
const output = resolve(process.env.PLAYLINES_QA_OUT || 'test-results/half-court/a48');
const phases = [['opening',0],['setup',1.2],['pursuit',3.25],['roll',4.7],['catch',5.99],['finish',8]];
const expected = ['进攻 1 号持球','进攻 1 号持球','进攻 1 号持球','进攻 1 号持球','进攻 4 号持球','无持球'];
const contexts = [['desktop',1440,900],['portrait',390,844],['landscape',844,390]];
await mkdir(output,{recursive:true});
const browser = await launchBrowser();
const observations=[];
try {
  for (const [layout,width,height] of contexts) {
    const mobile=layout!=='desktop';
    const context=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile});
    try {
      const page=await context.newPage();
      const milestones=[];
      for (const [label,time] of phases) {
        await page.goto(new URL(`#player?id=hc-v1-ar-01&at=${time}`,base).href,{waitUntil:'domcontentloaded'});
        const board=page.locator('[data-ui="board"] svg');
        await board.waitFor();
        const file=layout+'-'+label+'.png';
        await board.screenshot({path:join(output,file)});
        const measured=await board.evaluate(svg=>({
          players:Object.fromEntries([...svg.querySelectorAll('[data-player]')].map(node=>[
            node.dataset.player,node.dataset.anchor.split(',').map(Number)
          ])),
          screen:svg.querySelector('[data-review-screen]')?.getAttribute('transform') ?? null,
          screenWidth:Number(svg.querySelector('[data-review-screen]')?.getAttribute('width')) || null
        }));
        assert.equal(Object.keys(measured.players).length,10);
        const ballState=await page.locator('[data-ui="ball-state"]').innerText();
        milestones.push({label,time,ballState,...measured,evidence:file});
      }
      assert.deepEqual(milestones.map(row=>row.ballState),expected);
      const [opening,setup,pursuit,roll]=milestones;
      assert.ok(opening.players.d1[0]>opening.players.o1[0]);
      assert.equal(setup.screenWidth,.86);
      assert.ok(pursuit.players.d1[0]<pursuit.players.o1[0]);
      assert.ok(roll.players.d1[0]>roll.players.o1[0] && roll.players.o4[0]>setup.players.o4[0]);
      observations.push({layout,viewport:[width,height],build:await page.locator('meta[name="playlines-build"]').getAttribute('content'),milestones});
    } finally { await context.close(); }
  }
  for (const entry of observations.slice(1)) {
    assert.equal(entry.build,observations[0].build);
    const measures=rows=>rows.map(({evidence,...data})=>data);
    assert.deepEqual(measures(entry.milestones),measures(observations[0].milestones));
  }
} finally {
  await writeFile(join(output,'measurements.json'),JSON.stringify(observations,null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({build:observations[0]?.build,layouts:observations.map(row=>row.layout),milestones:phases.length}));
