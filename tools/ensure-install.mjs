// Lets `npm start` work on a fresh copy: installs the libraries when they are missing.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
if (!existsSync(new URL('../node_modules/vite', import.meta.url))) {
  console.log('First start: installing libraries ...');
  execFileSync('npm', ['install'], { cwd: root, stdio: 'inherit' });
}
