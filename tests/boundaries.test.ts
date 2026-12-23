import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** These folders must run without a browser and may only use each other. */
const PURE = ['core', 'map', 'markings', 'physics', 'sim', 'ai', 'city'];
/** They find maps through Vite, and fetch and draw the city in the background. */
const EXCEPTIONS = ['src/map/catalogue.ts', 'src/city/worker.ts', 'src/city/link.ts', 'src/city/bundle.ts'];

const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .map((name) => `src/${name}`)
  .filter((path) => path.endsWith('.ts') && PURE.includes(path.split('/')[1]) && !EXCEPTIONS.includes(path));

describe('the simulation knows nothing about picture, sound or browser', () => {
  it.each(files)('%s', (path) => {
    const code = readFileSync(path, 'utf8');
    for (const [, target] of code.matchAll(/from '([^']+)'/g)) {
      expect(target.startsWith('.'), `${path} imports ${target}`).toBe(true);
      const folder = target.startsWith('./') ? path.split('/')[1] : target.split('/')[1];
      expect(PURE, `${path} imports ${target}`).toContain(folder);
    }
    expect(code).not.toMatch(/\b(window|document|navigator|localStorage|AudioContext)\./);
    expect(code).not.toMatch(/(Math\.random|Date\.now|performance\.now)\(/);
  });
});
