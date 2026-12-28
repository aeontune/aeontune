// Umami page view analytics for the production site. The website ID is public.
export function analyticsTags(enabled: boolean) {
  if (!enabled) return [];
  return [
    {
      tag: 'script',
      injectTo: 'head' as const,
      attrs: {
        defer: true,
        src: 'https://cloud.umami.is/script.js',
        'data-website-id': '0a7922e0-7e32-4468-ba40-8461c7e05037',
        'data-domains': 'www.aeontune.com',
        'data-exclude-search': 'true',
      },
    },
  ];
}
