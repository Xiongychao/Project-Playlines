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
  'base.css', 'court.css', 'editor.css', 'player.css', 'generator.css', 'agent.css',
  'app.js', 'court.js', 'match.js', 'editor.js', 'player.js', 'generator.js', 'agent.js', 'start.js', 'icon.svg'
];
const templateNames = ['index.html', 'standalone.html', 'standalone.js', 'standalone.css', 'sw.js'];
export const agentModuleNames = ['tactic-agent-rules.mjs', 'tactic-agent.mjs', 'tactic-agent-http.mjs'];
export const agentCatalogFile = 'server/agent-catalog.json';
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
  const released = mode === 'release' ? { plays, dataVersion } : await loadCompetition({ mode: 'release' });
  const teachingVersion = `teaching-${createHash('sha256').update(text['match.js']).digest('hex').slice(0, 12)}`;
  const catalog = JSON.stringify({ dataVersion: released.dataVersion, plays: [...teaching, ...released.plays].map((play) => ({
    id: play.id, title: play.title, family: play.family, court: play.court, direction: play.direction, tags: play.tags, keywords: play.keywords,
    sourceVersion: play.caseRef?.dataVersion ?? (released.plays.includes(play) ? released.dataVersion : teachingVersion),
    frames: [{ players: play.frames[0].players, ball: play.frames[0].ball }],
    roleActions: play.frames.flatMap((frame) => [...(frame.actions ?? []), ...(frame.motionActions ?? [])])
      .filter(({ kind }) => ['screen','pass','shot','pullup'].includes(kind))
      .map(({ kind, player, target, defender }) => ({ kind, player, target, defender })),
  })) });
  const program = ['window.PL = {};', text['court.js'], text['player.js'], text['standalone.js']].join('\n;\n');
  const script = program.replace(/<\/script/gi, '<\\/script');
  const scriptHash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
  const standalone = text['standalone.html']
    .replace('__SCRIPT_HASH__', scriptHash)
    .replace('/* PLAYER_STYLES */', () => [text['court.css'], text['standalone.css']].join('\n'))
    .replace('/* PLAYER_SCRIPT */', () => script);
  const serverCode = await Promise.all([...agentModuleNames, 'generation.mjs', 'generation-http.mjs']
    .map((file) => readFile(new URL(`../lib/${file}`, import.meta.url), 'utf8')));
  const entryCode = await Promise.all(['../api/tactic-agent.mjs', '../api/generate.mjs', '../server.mjs', './build.mjs', './build-worker.mjs']
    .map((file) => readFile(new URL(file, import.meta.url), 'utf8')));
  const revision = createHash('sha256').update([...contents, registration, catalog, ...serverCode, ...entryCode].join('\u0000')).digest('hex').slice(0, 18);
  const worker = text['sw.js']
    .replace('__REVISION__', revision)
    .replace('/* PRECACHE */ []', JSON.stringify(['/', ...builtFiles.filter((name) => name !== 'sw.js').map((name) => `/${name}`)]));
  await mkdir(new URL('server/', output), { recursive: true });
  await writeFile(new URL(agentCatalogFile, output), catalog);
  await Promise.all(builtFiles.map((name) => writeFile(new URL(name, output), ({
    'index.html': text['index.html'].replace('__SCRIPT_HASH__', scriptHash)
      .replace('<head>', `<head>\n<meta name="playlines-build" content="${revision}">`),
    'match.js': teachingBundle,
    'standalone.html': standalone,
    'sw.js': worker
  })[name] ?? text[name])));
  return revision;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(`Playlines build ${await build()}`);
}
