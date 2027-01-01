import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import cards from '../site/src/social-cards.json' with { type: 'json' };
import { findBrowser } from './browser.js';

/*
 * Draw the pictures that a link to the site shows when it is shared:
 *
 *   npm run social-cards
 *
 * The words and the studio pictures of each page are in site/src/social-cards.json. The cards are
 * written to site/src/assets/social/<page>.jpeg, and the icon for a phone home screen to
 * client/brand/. Look at them before you commit them.
 */

const root = new URL('../', import.meta.url);
const assets = new URL('site/src/assets/', root);

function dataUrl(file: URL, type: string) {
  return `data:${type};base64,${readFileSync(file).toString('base64')}`;
}
function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
}
const lockup = dataUrl(new URL('client/brand/aeontune.svg', root), 'image/svg+xml');
const mark = dataUrl(new URL('client/brand/steps.svg', root), 'image/svg+xml');

// The colors of the brand, which are cooler than the grays of client/theme.css.
const style = `
@font-face { font-family: Heading; font-weight: 400 700;
  src: url(${dataUrl(new URL('client/fonts/space-grotesk.woff2', root), 'font/woff2')}); }
@font-face { font-family: Body; font-weight: 400 700;
  src: url(${dataUrl(new URL('client/fonts/ibm-plex-sans.woff2', root), 'font/woff2')}); }
* { box-sizing: border-box; margin: 0; }
body { position: relative; width: 1200px; height: 630px; overflow: hidden; color: #151721;
  background: #f5f6fa; font-family: Body; }
.lockup { position: absolute; left: 56px; top: 52px; height: 60px; }
.words { position: absolute; left: 64px; top: 164px; bottom: 56px; width: 470px;
  display: flex; flex-direction: column; justify-content: center; }
h1 { font: 700 62px/1.04 Heading; letter-spacing: -0.035em; text-wrap: balance; }
p { margin-top: 24px; color: #505462; font-size: 29px; line-height: 1.35; }
.side { position: absolute; left: 580px; top: 0; right: 0; bottom: 0; overflow: hidden;
  background: #c5b7ed; }
.side::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 12px;
  background: #a8d7ce; }
.shot { position: absolute; left: 64px; top: 64px; height: 640px; border-radius: 10px;
  box-shadow: 0 12px 40px #15172155; }
.shot + .shot { left: 250px; top: 320px; height: 270px; }
.mark { position: absolute; left: 116px; top: 115px; width: 400px; }
`;

const browser = findBrowser();
const folder = mkdtempSync(join(tmpdir(), 'aeontune-cards-'));

function capture(body: string, css: string, width: number, height: number, output: URL) {
  const page = join(folder, 'card.html');
  writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>${css}</style>${body}`);
  execFileSync(
    browser,
    [
      '--headless',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      `--window-size=${width},${height}`,
      `--screenshot=${fileURLToPath(output)}`,
      pathToFileURL(page).href,
    ],
    { stdio: 'pipe', timeout: 60_000 },
  );
  console.log(fileURLToPath(output));
}

try {
  for (const [page, card] of Object.entries(cards)) {
    const { heading, text, pictures } = card;
    // A wide picture is drawn lower than the card, so that more of its width shows.
    const height = 'pictureHeight' in card ? card.pictureHeight : undefined;
    const size = height ? `.shot { top: ${(630 - height) / 2}px; height: ${height}px; }` : '';
    const side = pictures.length
      ? pictures
          .map((name) => `<img class="shot" src="${dataUrl(new URL(name, assets), 'image/webp')}">`)
          .join('')
      : `<img class="mark" src="${mark}">`;
    const body =
      `<img class="lockup" src="${lockup}"><div class="words"><h1>${escape(heading)}</h1>` +
      `<p>${escape(text)}</p></div><div class="side">${side}</div>`;
    capture(body, style + size, 1200, 630, new URL(`social/${page}.jpeg`, assets));
  }
  capture(
    `<img src="${mark}">`,
    'body { margin: 0; background: #f5f6fa; } img { display: block; width: 140px; margin: 20px; }',
    180,
    180,
    new URL('client/brand/apple-touch-icon.png', root),
  );
} finally {
  rmSync(folder, { recursive: true, force: true });
}
