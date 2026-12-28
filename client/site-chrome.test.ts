import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SiteHeader } from './site-chrome.js';

const render = (props: Parameters<typeof SiteHeader>[0]) =>
  renderToStaticMarkup(createElement(SiteHeader, props));

describe('site header', () => {
  it('keeps links below the base path and marks the current page', () => {
    const html = render({ base: '/pr-7/', current: 'app/' });
    expect(html).toContain('<a href="/pr-7/app/" aria-current="page">App</a>');
    expect(html).toContain('<a href="/pr-7/about/">About</a>');
    expect(html).not.toContain('Sign');
  });

  it.each([true, false])('shows one session action when signed in is %s', (signedIn) => {
    const html = render({ base: '/', current: '', session: { signedIn } });
    expect(/<a class="site-button" href="\/app\/" hidden="">/.test(html)).toBe(signedIn);
    expect(/<button[^>]* hidden="">Sign out/.test(html)).toBe(!signedIn);
  });
});
