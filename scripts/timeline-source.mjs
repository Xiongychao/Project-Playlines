import { readFile } from 'node:fs/promises';

export async function browserTimelineSource() {
  const program = await readFile(new URL('../lib/timeline-core.mjs', import.meta.url), 'utf8');
  const names = [];
  const script = program.replace(/^export (function|const) (\w+)/gm, (_, declaration, name) => {
    names.push(name);
    return declaration + ' ' + name;
  });
  return `(() => {\n${script}\nwindow.PlaylinesTimeline = Object.freeze({${names.join(', ')}});\n})();`;
}
