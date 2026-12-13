import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { loadCompetition } from '../lib/competition.mjs';
import { loadHalfCourtCatalog, readFrozenHalfCourtReport, teachingOpeningIndex } from '../lib/half-court-catalog.mjs';
import { browserAnimationRules } from '../lib/animation-rules-browser.mjs';
import { buildActionTemplates, browserActionTemplateSource } from '../lib/animation-templates.mjs';
import { buildActionCalibration, buildCoreActions, calibrationFile, referenceFile } from './build-action-review.mjs';
import { browserTimelineSource } from './timeline-source.mjs';

const source = new URL('../web/', import.meta.url);
export const competitionMode = process.env.PLAYLINES_COMPETITION_MODE || 'release';
const teachingVersion = process.env.PLAYLINES_TEACHING_VERSION || 'current';
const outputPaths = { release: '../dist/', acceptance: '../test-results/competition-acceptance/', rollback: '../test-results/competition-rollback/' };
if (!Object.hasOwn(outputPaths, competitionMode)) throw new Error(`未知的实战战术构建模式：${competitionMode}`);
if (!['current','legacy'].includes(teachingVersion)) throw new Error(`未知的教学目录版本：${teachingVersion}`);
const historicalRelease = teachingVersion === 'legacy' && competitionMode === 'release';
export const output = new URL(historicalRelease ? '../test-results/competition-history/' : outputPaths[competitionMode], import.meta.url);
const assets = [
  'base.css', 'court.css', 'editor.css', 'player.css', 'generator.css', 'agent.css',
  'app.js', 'court.js', 'match.js', 'editor.js', 'player.js', 'generator.js', 'agent.js', 'start.js', 'icon.svg'
];
const templateNames = ['index.html', 'standalone.html', 'standalone.js', 'standalone.css', 'sw.js'];
export const agentModuleNames = ['tactic-agent-rules.mjs', 'agent-knowledge.mjs', 'agent-claims.mjs',
  'agent-events.mjs', 'agent-opening.mjs', 'agent-solver.mjs', 'agent-tools.mjs', 'tactic-agent.mjs', 'tactic-agent-http.mjs'];
export const agentCatalogFile = 'server/agent-catalog.json';
export const builtFiles = ['index.html', ...assets, 'timeline-core.js', 'animation-rules.js', 'standalone.html', referenceFile, calibrationFile, 'sw.js'];

export async function build() {
  const files = [...assets, ...templateNames];
  const [contents, timelineScript, ruleScript, templateScript] = await Promise.all([
    Promise.all(files.map(name=>readFile(new URL(name,source),'utf8'))),
    browserTimelineSource(), browserAnimationRules(), browserActionTemplateSource()
  ]);
  const text = Object.fromEntries(files.map((name, index) => [name, contents[index]]));
  const legacy = { window: { PL: {} } };
  runInNewContext([timelineScript,text['court.js'], text['match.js']].join('\n;\n'), legacy, { timeout: 1000 });
  const { teaching, actionLab } = legacy.window.PL;
  const { mode, dataVersion, manifestVersion, plays, counts } = await loadCompetition({
    mode: competitionMode,
    manifestPath: process.env.PLAYLINES_COMPETITION_MANIFEST,
    reservedIds: [...teaching.map((play) => play.id), actionLab.id],
  });
  const current = competitionMode === 'release' && !historicalRelease
    ? await loadHalfCourtCatalog({
        manifestPath:process.env.PLAYLINES_HALF_COURT_MANIFEST,
        reservedIds:[...teaching.map(play=>play.id), ...plays.map(play=>play.id), actionLab.id]
      }) : null;
  const actionTemplates = buildActionTemplates();
  const registration = JSON.stringify({
    legacy:{ mode, dataVersion, manifestVersion, counts, plays },
    current, actionTemplates
  })
    .replace(/</g, '\\u003c');
  const teachingBundle = `${text['match.js']}\n;(() => {
  const PL = window.PL;
  const { current, legacy, actionTemplates } = ${registration};
  const { plays, ...historical } = legacy;
  PL.historicalTeaching = [...PL.teaching, ...plays];
  PL.historicalCompetition = Object.freeze(historical);
  if (current) {
    const { plays:active, presets, ...catalog } = current;
    PL.teaching = active;
    PL.teachingPresets = Object.freeze(presets);
    PL.teachingCatalog = Object.freeze(catalog);
  } else {
    PL.teaching = PL.historicalTeaching;
  }
  PL.competition = PL.teachingCatalog ?? PL.historicalCompetition;
  PL.actionTemplates = Object.freeze(actionTemplates);
})();\n${templateScript}\n`;
  const agentLessons = mode === 'acceptance' ? (await loadCompetition({ mode:'release' })).plays : plays;
  const legacyVersion = `teaching-${createHash('sha256').update(text['match.js']).digest('hex').slice(0, 12)}`;
  const catalog = JSON.stringify({
    ...teachingOpeningIndex(current?.plays ?? [...teaching,...agentLessons], current?.dataVersion ?? dataVersion, legacyVersion),
    manifestVersion:current?.manifestVersion ?? manifestVersion,
    templates:actionTemplates
  });
  const program = ['window.PL = {};', timelineScript, text['court.js'], ruleScript, text['player.js'], text['standalone.js']].join('\n;\n');
  const script = program.replace(/<\/script/gi, '<\\/script');
  const scriptHash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
  const standalone = text['standalone.html']
    .replace('__SCRIPT_HASH__', scriptHash)
    .replace('/* PLAYER_STYLES */', () => [text['court.css'], text['standalone.css']].join('\n'))
    .replace('/* PLAYER_SCRIPT */', () => script);
  const coreActions = current ? await readFrozenHalfCourtReport() : await buildCoreActions(text['court.js'], text['player.js'], plays);
  const calibration = await buildActionCalibration(text['court.js'],text['player.js']);
  const serverCode = await Promise.all([...agentModuleNames, 'generation.mjs', 'generation-http.mjs',
    'animation-template-compiler.mjs', 'generation-template.mjs']
    .map((file) => readFile(new URL(`../lib/${file}`, import.meta.url), 'utf8')));
  const entryCode = await Promise.all(['../api/tactic-agent.mjs', '../api/generate.mjs', '../server.mjs', '../lib/half-court-catalog.mjs',
    './build.mjs', './build-worker.mjs']
    .map((file) => readFile(new URL(file, import.meta.url), 'utf8')));
  const revision = createHash('sha256').update([...contents, timelineScript, ruleScript, registration,
    templateScript, catalog, coreActions, calibration, ...serverCode, ...entryCode].join('\u0000')).digest('hex').slice(0, 18);
  const worker = text['sw.js']
    .replace('__REVISION__', revision)
    .replace('/* PRECACHE */ []', JSON.stringify(['/', ...builtFiles.filter((name) => name !== 'sw.js').map((name) => `/${name}`)]));
  await mkdir(new URL('server/', output), { recursive: true });
  await writeFile(new URL(agentCatalogFile, output), catalog);
  await Promise.all(builtFiles.map((name) => writeFile(new URL(name, output), ({
    'index.html': text['index.html'].replace('__SCRIPT_HASH__', scriptHash)
      .replace('<head>', `<head>\n<meta name="playlines-build" content="${revision}">`),
    'match.js': teachingBundle,
    'timeline-core.js': timelineScript,
    'animation-rules.js': ruleScript,
    'standalone.html': standalone,
    [referenceFile]: coreActions,
    [calibrationFile]: calibration,
    'sw.js': worker
  })[name] ?? text[name])));
  return revision;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(`Playlines build ${await build()}`);
}
