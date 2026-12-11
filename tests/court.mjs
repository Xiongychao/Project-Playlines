import { spawnSync } from 'node:child_process';
import { localApp } from './court-host.mjs';

const steps = [
  { file:'court-geometry.test.mjs', args:['--test'] },
  { file:'court-surfaces.mjs' },
  { file:'court-history.mjs' },
  { file:'court-player.mjs', mode:'acceptance', subdirectory:'player' },
  { file:'court-editor.mjs', mode:'acceptance' },
];
const folder = process.env.PLAYLINES_COURT_EVIDENCE || 'test-results/court-v2';
let catalogue;
try {
  for (const { file,args = [],mode,subdirectory } of steps) {
    if (mode && !catalogue) catalogue = await localApp({ mode });
    const result = spawnSync(process.execPath,[...args,`tests/${file}`],{
      stdio:'inherit',
      env:{
        ...process.env,
        ...(mode ? { PLAYLINES_URL:catalogue.url } : {}),
        PLAYLINES_COURT_EVIDENCE:subdirectory ? `${folder}/${subdirectory}` : folder,
      },
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exitCode = 1;
  }
} finally {
  await catalogue?.close();
}
