import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const evidence = process.env.PLAYLINES_COURT_EVIDENCE || 'test-results/court-v2';
export const courtLength = (court) => court === 'full' ? 28 : 14;

export function meters([x,y], court) {
  return [(9 * x - 38) * courtLength(court) / 824, (5.6 * y - 31) * 15 / 498];
}

export function near(measured, expected, tolerance, label) {
  assert.ok(Math.abs(measured - expected) <= tolerance, `${label}: ${measured}, expected ${expected} ±${tolerance}`);
}

export async function courtMeasure(locator, legacy = false) {
  return locator.evaluate((svg, legacy) => {
    const field = legacy ? svg.querySelector('g[stroke] rect[width="824"]') : svg.querySelector('[data-court-field]');
    if (!field) throw new Error('Missing painted court boundary');
    const view = svg.viewBox.baseVal;
    const rect = field.getBBox();
    const matrix = field.getScreenCTM();
    const axis = [Math.hypot(matrix.a, matrix.b), Math.hypot(matrix.c, matrix.d)];
    const screen = (x, y) => [x * matrix.a + y * matrix.c + matrix.e, x * matrix.b + y * matrix.d + matrix.f];
    const svgMatrix = svg.getScreenCTM();
    const svgBox = svg.getBoundingClientRect();
    const fieldPoints = [[rect.x,rect.y],[rect.x + rect.width,rect.y],
      [rect.x,rect.y + rect.height],[rect.x + rect.width,rect.y + rect.height]].map(point => screen(...point));
    const contained = fieldPoints.every(([x,y]) => {
      let parent = svg;
      while (parent && parent !== document.body) {
        const box = parent.getBoundingClientRect();
        const style = getComputedStyle(parent);
        if (['hidden','clip','auto','scroll'].includes(style.overflowX) && (x < box.left - 1 || x > box.right + 1)) return false;
        if (['hidden','clip','auto','scroll'].includes(style.overflowY) && (y < box.top - 1 || y > box.bottom + 1)) return false;
        parent = parent.parentElement;
      }
      return true;
    });
    return {
      axes: axis, field: [rect.width,rect.height], screen: [rect.width * axis[0],rect.height * axis[1]],
      drawn: [view.width * Math.hypot(svgMatrix.a,svgMatrix.b), view.height * Math.hypot(svgMatrix.c,svgMatrix.d)],
      view: [view.x,view.y,view.width,view.height], stage: [svgBox.width,svgBox.height],
      contained, fieldPoints, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      hoops: svg.querySelectorAll('[data-court-line="rim"]').length,
    };
  }, legacy);
}

export function assertCourt(measured, court) {
  const expected = courtLength(court) / 15;
  near(measured.screen[0] / measured.screen[1] / expected, 1, .01, 'Painted playing area ratio');
  near(measured.axes[0] / measured.axes[1], 1, .01, 'Screen axis scale');
  assert.ok(measured.contained, 'All four corners of the actual playing area are visible');
  assert.ok(measured.overflow <= 1, 'No horizontal overflow');
  return measured;
}

export async function measurePng(page, bytes, measured, court, direction = 'right') {
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const length = courtLength(court);
  const result = await page.evaluate(async ({ encoded, view, length, court, direction }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), char => char.charCodeAt(0))], { type: 'image/png' }));
    const { width, height } = bitmap;
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width, height });
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = ctx.getImageData(0, 0, width, height);
    const scale = [width / view[2], height / view[3]];
    const x = (coordinate) => (coordinate - view[0]) * scale[0];
    const y = (coordinate) => (coordinate - view[1]) * scale[1];
    function line(vertical, expected, start, end, edge) {
      const bright = [];
      for (let at = Math.floor(expected) - 7; at <= Math.ceil(expected) + 7; at++) {
        let hits = 0;
        let total = 0;
        for (let along = Math.ceil(start); along < end; along += 3) {
          const index = (vertical ? along * width + at : at * width + along) * 4;
          if (data[index] >= 245 && data[index+1] >= 234 && data[index+2] >= 211) hits++;
          total++;
        }
        if (hits / total > .62) bright.push(at);
      }
      if (!bright.length) throw new Error(`No raster line within 7 px of ${expected}`);
      if (edge === 'start') return bright.at(-1) + 1;
      if (edge === 'end') return bright[0];
      return (bright[0] + bright.at(-1) + 1) / 2;
    }
    const left = line(true, x(0), y(1.4), y(13.6), court === 'half' && direction === 'right' ? 'center' : 'start');
    const right = line(true, x(length), y(1.4), y(13.6), court === 'half' && direction === 'left' ? 'center' : 'end');
    const top = line(false, y(0), x(length * .12), x(length * .88), 'start');
    const bottom = line(false, y(15), x(length * .12), x(length * .88), 'end');
    return {
      canvas: [width,height], scale, lines: [left,right,top,bottom],
      expected: [x(0),x(length),y(0),y(15)], field: [right-left,bottom-top],
    };
  }, { encoded: bytes.toString('base64'), view: measured.view, length, court, direction });
  near(result.scale[0] / result.scale[1], 1, .01, 'PNG axis scaling');
  result.lines.forEach((actual, index) => near(actual, result.expected[index], 2, 'PNG playing boundary'));
  near((result.field[0] / result.field[1]) / (length / 15), 1, .01, 'PNG playing area aspect');
  return result;
}

export async function resultFile(name, value) {
  await mkdir(evidence, { recursive: true });
  await writeFile(join(evidence, name), JSON.stringify(value, null, 2) + '\n');
}

export async function screenshot(page, name) {
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: join(evidence, name), animations: 'disabled' });
}
