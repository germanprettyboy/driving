import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { parseHandling } from './src/physics/handling.ts';

const VEHICLE_FILE = fileURLToPath(new URL('./data/vehicles.json', import.meta.url));

/** Lets the tuning panel write slider values back to data/vehicles.json. Development only. */
function tuningSaver(): Plugin {
  return {
    name: 'tuning-saver',
    apply: 'serve',
    configureServer(server) {
      server.ws.on('tuning:save', async (data: unknown, client) => {
        try {
          parseHandling(data);
          await writeFile(VEHICLE_FILE, `${JSON.stringify(data, null, 2)}\n`);
          client.send('tuning:saved', { ok: true });
        } catch (error) {
          client.send('tuning:saved', { ok: false, message: String(error) });
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [tuningSaver()],
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 900,
    // Props are loaded per map, so they must not end up inside the program.
    assetsInlineLimit: (file) => (file.includes('/assets/props/') ? false : undefined),
  },
  // Pursuits simulate minutes of driving; `one step of the police never takes long` watches the speed.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30000 },
});
