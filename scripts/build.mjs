import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { loadCompetition } from '../lib/competition.mjs';
import { loadHalfCourtCatalog, readFrozenHalfCourtReport, teachingOpeningIndex } from '../lib/half-court-catalog.mjs';
import { browserAnimationRules } from '../lib/animation-rules-browser.mjs';
import { buildActionTemplates, browserActionTemplateSource } from '../lib/animation-templates.mjs';
import { buildActionCalibration, buildCoreActions, calibrationFile, referenceFile } from './build-action-review.mjs';
import { browserTimelineSource } from './timeline-source.mjs';

const edition = process.env.PLAYLINES_EDITION ?? 'standard';
if (!['standard', 'experiment'].includes(edition)) throw new Error('未知的 Playlines 版本');
const storagePrefix = edition === 'experiment' ? 'experiment:' : '';

// The frozen teaching pages carry their own player and review storage. Scope
// those scripts only in the hosted copy and pin the new script in its CSP.
function scopeTeachingStorage(html) {
  if (!storagePrefix) return html;
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (scripts.length !== 1) throw new Error('教学页脚本结构已改变，请复核存储隔离');
  const source = scripts[0][1];
  const hash = code => "'sha256-" + createHash('sha256').update(code).digest('base64') + "'";
  if (!html.includes(hash(source))) throw new Error('教学页脚本指纹不匹配');
  const scoped = `((localStorage) => {
${source}
})({
  getItem: key => window.localStorage.getItem('${storagePrefix}' + key),
  setItem: (key, value) => window.localStorage.setItem('${storagePrefix}' + key, value)
});`;
  return html.replace(hash(source), hash(scoped)).replace(scripts[0][0], () => '<script>' + scoped + '</script>');
}

// Keep the signed-off offline report untouched. Only hosted teaching pages get app navigation.
function withTeachingNavigation(html, name) {
  html = scopeTeachingStorage(html).replace(/<title>[^<]*<\/title>/, `<title>${name} · Playlines${storagePrefix ? ' 实验版' : ''}</title>`)
    .replace('<h1>核心动作教学库</h1>', `<h1>${name}</h1>`)
    .replace('<span class="subtitle">攻防战术复核</span>', `<span class="subtitle">${name}</span>`);
  const script = `
      (() => {
        const key = '${storagePrefix}playlines-reference';
        try {
          const from = JSON.parse(sessionStorage.getItem(key));
          const navigationType = performance.getEntriesByType('navigation')[0]?.type;
          const returning = navigationType === 'reload' || navigationType === 'back_forward';
          if (!from || from.target !== location.href.split('#')[0] || history.length < 2) return;
          if (!returning) {
            if (from.length || Date.now()-from.at > 60000) {
              sessionStorage.removeItem(key);
              return;
            }
            from.length = history.length;
            sessionStorage.setItem(key,JSON.stringify(from));
          }
          if (!from.length) return;
          document.querySelector('[data-nav-back]').onclick = event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            const nav = window.navigation;
            if (nav?.currentEntry && from.originKey) {
              const source = nav.entries().find(entry => entry.key === from.originKey);
              if (!source || source.index >= nav.currentEntry.index) return;
              event.preventDefault();
              history.go(source.index - nav.currentEntry.index);
            } else {
              event.preventDefault();
              history.go(-1 - Math.max(0,history.length - from.length));
            }
          };
        } catch {}
      })();`;
  const hash = createHash('sha256').update(script).digest('base64');
  return html.replace('script-src ', `script-src 'sha256-${hash}' `).replace('<body>', `<body>
    <style>
      .teaching-return{display:flex;align-items:center;justify-content:space-between;background:#faf9f4;border-bottom:1px solid #deddd4;padding:0 max(10px,env(safe-area-inset-left))}
      .teaching-return a{display:inline-flex;align-items:center;justify-content:center;min-height:44px;min-width:44px;color:#183d35;font-size:15px;font-weight:650;text-decoration:none}
      @media print{.teaching-return{display:none}}
    </style>
    <div class="teaching-return" role="navigation" aria-label="页面导航">
      <a href="./#teaching" data-nav-back>← 返回教学库</a><a href="./#personal" data-nav-home>首页</a>
    </div>
    <script>${script}</script>`);
}

const source = new URL('../web/', import.meta.url);
export const competitionMode = process.env.PLAYLINES_COMPETITION_MODE || 'release';
const teachingVersion = process.env.PLAYLINES_TEACHING_VERSION || 'current';
const outputPaths = { release: '../dist/', acceptance: '../test-results/competition-acceptance/', rollback: '../test-results/competition-rollback/' };
if (!Object.hasOwn(outputPaths, competitionMode)) throw new Error(`未知的实战战术构建模式：${competitionMode}`);
if (!['current','legacy'].includes(teachingVersion)) throw new Error(`未知的教学目录版本：${teachingVersion}`);
const historicalRelease = teachingVersion === 'legacy' && competitionMode === 'release';
export const output = new URL(historicalRelease ? '../test-results/competition-history/' : outputPaths[competitionMode], import.meta.url);
const assets = [
  'base.css', 'court.css', 'editor.css', 'player.css', 'agent.css',
  'app.js', 'court.js', 'match.js', 'editor.js', 'player.js', 'portable.js', 'agent.js', 'start.js', 'icon.svg'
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
  const serverCode = await Promise.all([...agentModuleNames, 'generation.mjs',
    'animation-template-compiler.mjs', 'generation-template.mjs']
    .map((file) => readFile(new URL(`../lib/${file}`, import.meta.url), 'utf8')));
  const entryCode = await Promise.all(['../api/tactic-agent.mjs', '../server.mjs', '../lib/half-court-catalog.mjs',
    './build.mjs', './build-worker.mjs']
    .map((file) => readFile(new URL(file, import.meta.url), 'utf8')));
  const revision = createHash('sha256').update([edition, ...contents, timelineScript, ruleScript, registration,
    templateScript, catalog, coreActions, calibration, ...serverCode, ...entryCode].join('\u0000')).digest('hex').slice(0, 18);
  const worker = text['sw.js']
    .replace('__REVISION__', revision)
    .replace('/* PRECACHE */ []', JSON.stringify(['/', ...builtFiles.filter((name) => name !== 'sw.js').map((name) => `/${name}`)]));
  await mkdir(new URL('server/', output), { recursive: true });
  await Promise.all(['generator.js','generator.css'].map(file => rm(new URL(file,output),{force:true})));
  await writeFile(new URL(agentCatalogFile, output), catalog);
  await Promise.all(builtFiles.map((name) => writeFile(new URL(name, output), ({
    'index.html': text['index.html'].replace('__SCRIPT_HASH__', scriptHash)
      .replace('<html ', storagePrefix ? `<html data-storage-prefix="${storagePrefix}" ` : '<html ')
      .replace('</title>', storagePrefix ? ' · 实验版</title>' : '</title>')
      .replace('<head>', `<head>\n<meta name="playlines-build" content="${revision}">`),
    'match.js': teachingBundle,
    'timeline-core.js': timelineScript,
    'animation-rules.js': ruleScript,
    'standalone.html': standalone,
    [referenceFile]: withTeachingNavigation(coreActions,'核心动作教学库'),
    [calibrationFile]: withTeachingNavigation(calibration,'动作校准示意'),
    'sw.js': worker
  })[name] ?? text[name])));
  return revision;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(`Playlines build ${await build()}`);
}
