// Checks whether the demo account, the sample trips and the local storage
// (IndexedDB, accounts hashed in the browser) are in a build's output.
//   node scripts/check-bundle-demo.mjs dist/atlas-studio absent    → fails if any marker is found (production)
//   node scripts/check-bundle-demo.mjs dist/dev-check present      → fails if they are missing (sanity check of the markers)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [dir = 'dist/atlas-studio', expect = 'absent'] = process.argv.slice(2);
// Strings that only exist in src/app/data/seed.ts and src/app/data/demo.ts, and in the
// local storage (src/app/data/indexed-db.ts, src/app/core/auth/password.ts) that only
// development builds include. (Avoid names that also appear in UI placeholders, such as "Amalfi Coast".)
const MARKERS = [
  'demo@atlas.studio',
  'atlas-demo',
  'Moldova: wine and monasteries',
  'Lisbon in autumn',
  'Path of the Gods',
  'Trattoria da Cump',
  'Capri Boat Tours',
  'K7Q2LM',
  'RO7K2P',
  'indexedDB.open',
  'deriveBits',
];

function files(path) {
  return statSync(path).isDirectory() ? readdirSync(path).flatMap((f) => files(join(path, f))) : [path];
}

const found = new Map();
for (const file of files(dir).filter((f) => /\.(js|mjs|html|json)$/.test(f))) {
  const text = readFileSync(file, 'utf8');
  for (const marker of MARKERS) if (text.includes(marker)) found.set(marker, [...(found.get(marker) ?? []), file]);
}

if (expect === 'absent') {
  if (found.size) {
    console.error('Demo data found in the build:');
    for (const [marker, where] of found) console.error(`  "${marker}" in ${where.join(', ')}`);
    process.exit(1);
  }
  console.log(`OK: no demo data in ${dir} (${MARKERS.length} markers checked).`);
} else {
  const missing = MARKERS.filter((m) => !found.has(m));
  if (missing.length) {
    console.error(`Expected demo data in ${dir}, missing: ${missing.join(', ')}`);
    process.exit(1);
  }
  console.log(`OK: demo data present in ${dir} (markers are valid).`);
}
