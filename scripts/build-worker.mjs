import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { agentCatalogFile, agentModuleNames, build, builtFiles, competitionMode, output } from './build.mjs';

if (competitionMode === 'acceptance') throw new Error('全量实战验收数据仅供本地验收，不能打包为公开 Worker。');
const revision = await build();
const assetText = await Promise.all(builtFiles.map(async (file) => [file, await readFile(new URL(file, output), 'utf8')]));
const agentCatalog = JSON.parse(await readFile(new URL(agentCatalogFile, output), 'utf8'));
const moduleFiles = ['timeline-core.mjs', 'animation-rules.mjs', 'screen-drill.mjs',
  'animation-template-compiler.mjs','generation-template.mjs','generation.mjs','generation-http.mjs', ...agentModuleNames];
const workerModules = await Promise.all(moduleFiles.map(async (file, index) => {
  const original = await readFile(new URL(`../lib/${file}`, import.meta.url), 'utf8');
  const names = [];
  const program = original.replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/([^']+)';\s*$/gm, (_, imports, imported) => {
    const dependency = moduleFiles.indexOf(imported);
    if (dependency < 0 || dependency >= index) throw new Error(`Worker 不支持导入：${imported}`);
    return `const {${imports.replace(/\s+as\s+/g, ': ')}} = workerModule${dependency};`;
  }).replace(/^export\s+((?:async\s+)?(?:function|class|const)\s+(\w+))/gm, (_, declaration, name) => {
    names.push(name);
    return declaration;
  });
  if (/^\s*(import|export)\s/m.test(program)) throw new Error(`Worker 模块包含未处理的导入或导出：${file}`);
  return `const workerModule${index} = (() => {\n${program}\nreturn {${names.join(', ')}};\n})();`;
}));
const server = new URL('server/', output);
await mkdir(server, { recursive: true });
const program = `${workerModules.join('\n')}
const { generationHttp } = workerModule${moduleFiles.indexOf('generation-http.mjs')};
const { tacticAgentHttp } = workerModule${moduleFiles.indexOf('tactic-agent-http.mjs')};
const assets = ${JSON.stringify(Object.fromEntries(assetText))};
const agentCatalog = ${JSON.stringify(agentCatalog)};
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };

export default {
  async fetch(request, environment) {
    const path = new URL(request.url).pathname;
    if (path === '/api/generate') {
      return generationHttp(request, {
        environment, templates:agentCatalog.templates,
        address: request.headers.get('cf-connecting-ip') || 'anonymous'
      });
    }
    if (path === '/api/tactic-agent') {
      return tacticAgentHttp(request, {
        environment:{PLAYLINES_AGENT_HARNESS:'v3',...environment}, catalog: agentCatalog,
        address: request.headers.get('cf-connecting-ip') || 'anonymous'
      });
    }
    const file = path === '/' ? 'index.html' : path.slice(1);
    if (!['GET', 'HEAD'].includes(request.method) || !Object.hasOwn(assets, file)) {
      return new Response('页面未找到', { status: 404 });
    }
    return new Response(request.method === 'HEAD' ? null : assets[file], {
      headers: {
        'content-type': types[file.split('.').at(-1)] + '; charset=utf-8',
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin'
      }
    });
  }
};
`;
await writeFile(new URL('index.js', server), program);
try {
  const manifest = await readFile(new URL('../.openai/hosting.json', import.meta.url));
  await mkdir(new URL('.openai/', output), { recursive: true });
  await writeFile(new URL('.openai/hosting.json', output), manifest);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
console.log(`Playlines worker build ${revision}`);
