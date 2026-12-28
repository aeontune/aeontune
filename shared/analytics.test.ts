import { describe, expect, it } from 'vitest';
import { analyticsTags } from './analytics.js';

describe('analytics', () => {
  it('adds nothing outside the production site', () => {
    expect(analyticsTags(false)).toEqual([]);
  });

  it('counts only the production domain and leaves out query strings', () => {
    const [script, ...rest] = analyticsTags(true);
    expect(rest).toEqual([]);
    expect(script.attrs).toMatchObject({
      src: 'https://cloud.umami.is/script.js',
      'data-domains': 'www.aeontune.com',
      'data-exclude-search': 'true',
    });
  });
});
