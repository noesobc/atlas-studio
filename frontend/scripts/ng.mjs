// Runs the Angular CLI (`node scripts/ng.mjs build …`, `… serve …`) with the
// Stadia Maps API key from the STADIA_API_KEY environment variable, passed as
// a build-time constant (`--define`, read in src/app/map/map-provider.ts).
//
// The key is only for the native app (Capacitor): on the web Stadia
// authenticates by domain, so web builds leave the variable unset and the
// constant is empty. The key comes from the environment only, never from a
// file in the repository, and this script never prints it.
// See docs/deployment.md, "Maps and place search (Stadia Maps)".
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const ng = join(dirname(require.resolve('@angular/cli/package.json')), 'bin', 'ng.js');

const key = (process.env.STADIA_API_KEY ?? '').trim();
if (key && !/^[A-Za-z0-9-]+$/.test(key)) {
  console.error('STADIA_API_KEY has unexpected characters; check the value (it is not shown here).');
  process.exit(1);
}
console.log(key ? 'Stadia Maps: building with the API key from STADIA_API_KEY.' : 'Stadia Maps: no API key (the web is authenticated by domain).');

const args = [ng, ...process.argv.slice(2), `--define=STADIA_API_KEY=${JSON.stringify(key)}`];
const child = spawn(process.execPath, args, { stdio: 'inherit' });
child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
