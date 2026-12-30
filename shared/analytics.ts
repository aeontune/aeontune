/** Where the analytics script comes from and where it reports. The content security policy allows both. */
export const ANALYTICS_SCRIPT = 'https://cloud.umami.is/script.js';
export const ANALYTICS_COLLECTOR = 'https://gateway.umami.is';

// Umami page view analytics for the content pages of the production site. The app, where people
// are signed in, loads no script of another party. No website ID means no analytics.
export function analyticsTags(websiteId: string | undefined) {
  if (!websiteId) return [];
  return [
    {
      tag: 'script',
      injectTo: 'head' as const,
      attrs: {
        defer: true,
        src: ANALYTICS_SCRIPT,
        'data-website-id': websiteId,
        'data-domains': 'aeontune.com',
        'data-exclude-search': 'true',
      },
    },
  ];
}
