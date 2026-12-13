import { readFile } from 'node:fs/promises';

export async function browserAnimationRules() {
  const original = await readFile(new URL('./animation-rules.mjs', import.meta.url), 'utf8');
  const names = [];
  const program = original.replace(/^import \{ ([^}]+) \} from '\.\/timeline-core\.mjs';$/m, (_, imports) =>
    `const { ${imports} } = window.PlaylinesTimeline;`).replace(/^export\s+((?:function|const)\s+(\w+))/gm, (_, declaration, name) => {
    names.push(name);
    return declaration;
  });
  if (/^\s*(import|export)\s/m.test(program)) throw new Error('浏览器动画规则包含未处理的导入或导出。');
  const drill = (await readFile(new URL('./screen-drill.mjs', import.meta.url),'utf8'))
    .replace(/^import .*\n/gm,'').replace(/^export\s+/gm,'');
  return `(() => {\n${program}\nwindow.PL.Animation = { ${names.join(', ')} };\nwindow.PL.validateAnimation = validateAnimation;\n})();
(() => {
const { ANIMATION_VERSION, rotateAnimationPoint, validateAnimation } = window.PL.Animation;
const { unprojectCourtPoint } = window.PlaylinesTimeline;
${drill}
window.PL.compileScreenDrill = compileScreenDrill;
})();\n`;
}
