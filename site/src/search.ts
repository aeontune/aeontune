// Search engines stay out until the owner clears the product name. Set this to true to let them in:
// the pages lose their noindex and the build writes a sitemap.
export const indexable: boolean = false;

/**
 * Crawlers may read every page, also while they are not to be indexed: a crawler that is kept out
 * never sees the noindex of a page.
 */
export function robotsTxt(origin: string, sitemap: boolean) {
  return 'User-agent: *\nAllow: /\n' + (sitemap ? `\nSitemap: ${origin}/sitemap.xml\n` : '');
}

/** The sitemap of the pages that Astro has built, given as paths without a leading slash. */
export function sitemapXml(origin: string, paths: readonly string[]) {
  const urls = paths
    .filter((path) => !/^404(\/|\.html)?$/.test(path))
    .sort()
    .map((path) => `  <url><loc>${new URL(path, origin + '/').href}</loc></url>\n`);
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.join('') +
    '</urlset>\n'
  );
}
