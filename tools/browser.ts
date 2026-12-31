import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fail } from './cli.js';

/** The headless browser: AEONTUNE_BROWSER, the newest one of Playwright, or an installed Chrome */
export function findBrowser() {
  const given = process.env.AEONTUNE_BROWSER;
  if (given) return given;
  const caches = [
    join(homedir(), 'Library/Caches/ms-playwright'),
    join(homedir(), '.cache/ms-playwright'),
  ];
  for (const cache of caches.filter(existsSync)) {
    const versions = readdirSync(cache)
      .filter((name) => name.startsWith('chromium_headless_shell-'))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const version of versions)
      for (const system of readdirSync(join(cache, version))) {
        const path = join(cache, version, system, 'chrome-headless-shell');
        if (existsSync(path)) return path;
      }
  }
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  return existsSync(chrome) ? chrome : fail('No Chromium found. Set AEONTUNE_BROWSER to one.');
}
