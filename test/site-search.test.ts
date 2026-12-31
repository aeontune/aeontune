import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Plugin } from 'vite';
import cards from '../site/src/social-cards.json' with { type: 'json' };
import { robotsTxt, sitemapXml } from '../site/src/search.js';
import { scriptJson, structuredData } from '../site/src/structured-data.js';
import config from '../vite.config.js';

const root = new URL('../', import.meta.url);
const content = new URL('site/src/content/', root);
const pages = [
  ...['home', 'instruments'].map((id) => ({ id, file: new URL(`${id}.md`, content) })),
  ...readdirSync(new URL('pages/', content)).map((name) => ({
    id: name.replace(/\.md$/, ''),
    file: new URL(`pages/${name}`, content),
  })),
];

/** Width and height of a baseline or progressive JPEG */
function jpegSize(file: URL) {
  const bytes = readFileSync(file);
  for (let at = 2; at < bytes.length; at += 2 + bytes.readUInt16BE(at + 2))
    if ([0xc0, 0xc2].includes(bytes[at + 1]))
      return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
  return undefined;
}

describe('search and sharing', () => {
  it('has one share card for every page and the app', () => {
    const wanted = [...pages.map(({ id }) => id), 'app'].sort();
    expect(Object.keys(cards).sort()).toEqual(wanted);
    for (const id of wanted)
      expect(jpegSize(new URL(`site/src/assets/social/${id}.jpeg`, root)), id).toEqual([1200, 630]);
  });

  it('draws the cards from pictures that exist', () => {
    for (const name of Object.values(cards).flatMap(({ pictures }) => pictures))
      expect(existsSync(new URL(`site/src/assets/${name}`, root)), name).toBe(true);
  });

  it('gives every page its own name and a description that fits a search result', () => {
    const names = new Set<string>();
    for (const { id, file } of pages) {
      const text = readFileSync(file, 'utf8');
      const field = (name: string) => new RegExp(`^${name}: (.+)$`, 'm').exec(text)?.[1];
      const name = field('searchTitle') ?? field('title')!;
      expect(names.has(name), id).toBe(false);
      names.add(name);
      expect(name.length, id).toBeLessThanOrEqual(60);
      expect(field('description')!.length, id).toBeLessThanOrEqual(160);
    }
  });

  it('lists the built pages without the error page', () => {
    const map = sitemapXml('https://aeontune.com', ['guide/', '404/', '']);
    expect(map.match(/<loc>.*?<\/loc>/g)).toEqual([
      '<loc>https://aeontune.com/</loc>',
      '<loc>https://aeontune.com/guide/</loc>',
    ]);
  });

  it('names the sitemap only when there is one', () => {
    expect(robotsTxt('https://aeontune.com', false)).toBe('User-agent: *\nAllow: /\n');
    expect(robotsTxt('https://aeontune.com', true)).toContain(
      'Sitemap: https://aeontune.com/sitemap.xml',
    );
  });

  it('describes the app on the front page and the place of other pages', () => {
    const types = (path: string) =>
      structuredData({ path, name: 'Name', description: 'Text', image: 'https://x/y.jpeg' })[
        '@graph'
      ].map((item) => item['@type']);
    expect(types('')).toEqual(['WebPage', 'WebSite', 'WebApplication']);
    expect(types('about/')).toEqual(['AboutPage', 'WebSite', 'BreadcrumbList']);
  });

  it('keeps text from ending the script element', () => {
    const json = scriptJson({ text: '</script>' });
    expect(json).not.toContain('<');
    expect(JSON.parse(json)).toEqual({ text: '</script>' });
  });

  it('gives the share card of the app a whole address', async () => {
    if (typeof config !== 'function') throw new Error('The Vite config must be a function');
    const { plugins = [] } = await config({ mode: 'production', command: 'build' });
    const plugin = (plugins.flat() as Plugin[]).find(({ name }) => name === 'link-preview-address');
    const { handler } = plugin!.transformIndexHtml as unknown as {
      handler: (html: string) => string;
    };
    expect(handler(readFileSync(new URL('index.html', root), 'utf8'))).toContain(
      '<meta property="og:image" content="https://aeontune.com/',
    );
  });
});
