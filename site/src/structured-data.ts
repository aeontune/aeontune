import { SITE_ORIGIN } from '../../shared/site-origin.js';

const site = SITE_ORIGIN + '/';
const author = { '@type': 'Person', name: 'Jussi Kinnula', url: 'https://jussikinnula.com' };

export interface PageData {
  /** Path below the root of the site, such as `guide/`. Empty for the front page. */
  path: string;
  /** The name of the page without the name of the site */
  name: string;
  description: string;
  image: string;
  updated?: Date;
}

/** What a page is, for search engines, in the vocabulary of schema.org. */
export function structuredData({ path, name, description, image, updated }: PageData) {
  const url = site + path;
  const page = {
    '@type': path === 'about/' ? 'AboutPage' : 'WebPage',
    '@id': url,
    url,
    name,
    description,
    inLanguage: 'en',
    isPartOf: { '@id': site + '#website' },
    primaryImageOfPage: { '@type': 'ImageObject', url: image },
    ...(updated && { dateModified: updated.toISOString().slice(0, 10) }),
  };
  const website = {
    '@type': 'WebSite',
    '@id': site + '#website',
    url: site,
    name: 'AeonTune',
    inLanguage: 'en',
    publisher: author,
  };
  const graph = path
    ? [
        page,
        website,
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'AeonTune', item: site },
            { '@type': 'ListItem', position: 2, name, item: url },
          ],
        },
      ]
    : [
        page,
        website,
        {
          '@type': 'WebApplication',
          '@id': site + '#app',
          name: 'AeonTune',
          url: site + 'app/',
          description,
          image,
          applicationCategory: 'MultimediaApplication',
          operatingSystem: 'Any',
          browserRequirements: 'Requires JavaScript and Web Audio',
          isAccessibleForFree: true,
          offers: { '@type': 'Offer', price: 0, priceCurrency: 'EUR' },
          license: 'https://www.gnu.org/licenses/agpl-3.0.html',
          author,
        },
      ];
  return { '@context': 'https://schema.org', '@graph': graph };
}

/** JSON for a script element. A `<` in the text could otherwise end the element. */
export function scriptJson(value: unknown) {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}
