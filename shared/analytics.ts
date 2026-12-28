// Umami page view analytics for the production site. No website ID means no analytics.
export function analyticsTags(websiteId: string | undefined) {
  if (!websiteId) return [];
  return [
    {
      tag: 'script',
      injectTo: 'head' as const,
      attrs: {
        defer: true,
        src: 'https://cloud.umami.is/script.js',
        'data-website-id': websiteId,
        'data-domains': 'www.aeontune.com',
        'data-exclude-search': 'true',
      },
    },
  ];
}
