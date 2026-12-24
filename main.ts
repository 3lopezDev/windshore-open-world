// Entry program for Windshore (Node 22+, standard library only).
// Copies game/ and screenshots/ to MAKEFUN_OUTPUT_DIR (or /output in the grader)
// and generates dossier.json with the unchanged vendored makefun-game library.

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

if (!existsSync(join(here, 'game', 'index.html'))) {
  console.error('main.ts: game/index.html is missing');
  process.exit(1);
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  const shotCount = readdirSync(join(out, 'screenshots')).length;
  console.log(`Windshore packaged to ${out} (dossier.json: ${dossier.byteLength} bytes, ${shotCount} screenshots)`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`buildDossier failed: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
