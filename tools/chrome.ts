import { chromium, type Browser } from 'playwright';

/** Google Chrome, or the browser that `CHROME` names, for computers without a screen or a graphics card. */
export function launchChrome(options: { headless?: boolean; args?: string[] } = {}): Promise<Browser> {
  const { CHROME } = process.env;
  if (!CHROME) return chromium.launch({ channel: 'chrome', ...options });
  return chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
}
