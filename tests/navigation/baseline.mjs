import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eventually, launchBrowser } from '../playwright.mjs';
import { seed } from './fixtures.mjs';

export async function compareBaseline({ origin, baseline, output }) {
  const browser = await launchBrowser();
  const root = join(output, 'baseline');
  await mkdir(root, { recursive: true });
  const evidence = [];
  try {
    for (const [name, url] of [['old', baseline], ['candidate', origin]]) {
      const context = await browser.newContext({ viewport:{width:1440,height:900} });
      try {
        await seed(context);
        await context.addInitScript(() => {
          const setter = Storage.prototype.setItem;
          Storage.prototype.setItem = function(key, value) {
            if (this === localStorage && key === 'playlines-v1' && value.includes('NAV-BASELINE-QUOTA')) {
              throw new DOMException('Navigation test storage fault', 'QuotaExceededError');
            }
            return setter.call(this,key,value);
          };
        });
        const page = await context.newPage();
        const screenshot = async label => {
          const path = `${name}-${label}.png`;
          await page.screenshot({ path:join(root,path) });
          evidence.push(`baseline/${path}`);
        };
        await page.goto(new URL('#teaching',url).href);
        const sample = page.getByRole('link',{name:'播放挡拆顺下'});
        const expectedLesson = await page.evaluate(()=>window.PL.teachingCatalog?.dataVersion === 'half-court-v1') ? 'hc-v1-ar-01' : 'roll';
        assert.equal(await sample.getAttribute('href'),`#player?id=${expectedLesson}`);
        await sample.click();
        await page.locator('[data-command="copy"]').click();
        await page.waitForURL('**#editor?*');
        const copyRoute = new URL(page.url()).hash;
        const back = page.locator('[data-ed="back"]').first();
        const label = await back.innerText();
        await back.click();
        const expectedSource = name === 'old' ? '#personal' : `#player?id=${expectedLesson}`;
        await eventually(() => assert.equal(new URL(page.url()).hash,expectedSource));
        await screenshot('teaching-source');
        await page.goto(new URL('#editor?id=qa-pnr',url).href);
        const field = page.locator('[data-field="note"]');
        await field.fill('NAV-BASELINE-QUOTA');
        await page.locator('.brand').click();
        const expectedBrand = name === 'old' ? '#personal' : '#editor?id=qa-pnr';
        await eventually(() => assert.equal(new URL(page.url()).hash,expectedBrand));
        const guard = name === 'candidate' ? await page.getByRole('heading',{name:'草稿未保存'}).innerText() : null;
        const retained = name === 'candidate' ? await field.inputValue() : null;
        if (name === 'candidate') assert.equal(retained,'NAV-BASELINE-QUOTA');
        await screenshot('brand-storage');
        evidence.push({name, url, copyRoute, label, sourceAfterCopy:expectedSource, afterBrand:expectedBrand, guard, retained});
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  await writeFile(join(root,'observations.json'),JSON.stringify(evidence,null,2)+'\n');
  return evidence;
}
