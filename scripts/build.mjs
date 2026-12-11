import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { loadCompetition } from '../lib/competition.mjs';

const source = new URL('../web/', import.meta.url);
export const competitionMode = process.env.PLAYLINES_COMPETITION_MODE || 'release';
const outputPaths = { release: '../dist/', acceptance: '../test-results/competition-acceptance/', rollback: '../test-results/competition-rollback/' };
if (!Object.hasOwn(outputPaths, competitionMode)) throw new Error(`未知的实战战术构建模式：${competitionMode}`);
export const output = new URL(outputPaths[competitionMode], import.meta.url);
const assets = [
  'base.css', 'court.css', 'editor.css', 'player.css', 'generator.css',
  'app.js', 'court.js', 'match.js', 'editor.js', 'player.js', 'generator.js', 'start.js', 'icon.svg'
];
const templateNames = ['index.html', 'standalone.html', 'standalone.js', 'standalone.css', 'sw.js'];
export const builtFiles = ['index.html', ...assets, 'standalone.html', 'sw.js'];

export async function build() {
  const files = [...assets, ...templateNames];
  const contents = await Promise.all(files.map((name) => readFile(new URL(name, source), 'utf8')));
  const text = Object.fromEntries(files.map((name, index) => [name, contents[index]]));
  const legacy = { window: { PL: {} } };
  runInNewContext([text['court.js'], text['match.js']].join('\n;\n'), legacy, { timeout: 1000 });
  const { teaching, actionLab } = legacy.window.PL;
  const { mode, dataVersion, manifestVersion, plays, counts } = await loadCompetition({
    mode: competitionMode,
    manifestPath: process.env.PLAYLINES_COMPETITION_MANIFEST,
    reservedIds: [...teaching.map((play) => play.id), actionLab.id],
  });
  const registration = JSON.stringify({ mode, dataVersion, manifestVersion, counts, plays })
    .replace(/</g, '\\u003c');
  const teachingBundle = `${text['match.js']}\n;(() => {
  const { plays, ...catalog } = ${registration};
  window.PL.teaching.push(...plays);
  window.PL.competition = Object.freeze(catalog);
})();\n`;
  const program = ['window.PL = {};', text['court.js'], text['player.js'], text['standalone.js']].join('\n;\n');
  const script = program.replace(/<\/script/gi, '<\\/script');
  const scriptHash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
  const standalone = text['standalone.html']
    .replace('__SCRIPT_HASH__', scriptHash)
    .replace('/* PLAYER_STYLES */', () => [text['court.css'], text['standalone.css']].join('\n'))
    .replace('/* PLAYER_SCRIPT */', () => script);
  const revision = createHash('sha256').update([...contents, registration].join('\u0000')).digest('hex').slice(0, 18);
  const worker = text['sw.js']
    .replace('__REVISION__', revision)
    .replace('/* PRECACHE */ []', JSON.stringify(['/', ...builtFiles.filter((name) => name !== 'sw.js').map((name) => `/${name}`)]));
  await mkdir(output, { recursive: true });
  await Promise.all(builtFiles.map((name) => writeFile(new URL(name, output), ({
    'index.html': text['index.html'].replace('__SCRIPT_HASH__', scriptHash),
    'match.js': teachingBundle,
    'standalone.html': standalone,
    'sw.js': worker
  })[name] ?? text[name])));
  return revision;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(`Playlines build ${await build()}`);
}
