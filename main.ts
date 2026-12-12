// Emberwick — The Lantern Maze (Node 22, standard library only).
//
// The game itself is the static site under game/ (game/index.html plus its ES
// module, no libraries and no network requests, so it plays offline in a
// desktop browser). This program hands it in: it copies game/ and screenshots/
// from beside this file to /output (or $MAKEFUN_OUTPUT_DIR outside the grader)
// and writes /output/dossier.json with the vendored make.fun library, which is
// the summary the judge reads.
//
// Play it locally:  node serve.ts   then open http://localhost:8080
// Hand it in locally:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const required of ['game/index.html', 'screenshots']) {
  if (!existsSync(join(here, required))) {
    console.error(`main.ts: ${required} is missing beside main.ts; nothing handed in.`);
    process.exit(1);
  }
}

const shotCount = readdirSync(join(here, 'screenshots')).filter((n) => !n.startsWith('.')).length;
if (shotCount < 3 || shotCount > 4) {
  console.error(`main.ts: screenshots/ holds ${shotCount} files; the bounty wants 3 or 4. Nothing handed in.`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps: at most 4 screenshots of 256 KiB each, and game/ far
// under its file-count and byte ceilings. text_max_bytes shapes how much of
// the source the dossier carries for the judge's outline.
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
  console.log(`Emberwick handed in: game/, ${shotCount} screenshots and dossier.json (${dossier.length} bytes) in ${out}`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    console.error('Fix the named file (screenshot count/size, or a game/ cap) and run again.');
    process.exitCode = 1;
  } else {
    throw err;
  }
}
