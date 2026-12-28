import { describe, expect, it } from 'vitest';
import { analyticsTags } from './analytics.js';

describe('analytics', () => {
  it('adds nothing without a website ID', () => {
    expect(analyticsTags(undefined)).toEqual([]);
    expect(analyticsTags('')).toEqual([]);
  });

  it('counts only the production domain and leaves out query strings', () => {
    const [script, ...rest] = analyticsTags('test-website-id');
    expect(rest).toEqual([]);
    expect(script.attrs).toMatchObject({
      src: 'https://cloud.umami.is/script.js',
      'data-website-id': 'test-website-id',
      'data-domains': 'www.aeontune.com',
      'data-exclude-search': 'true',
    });
  });
});
