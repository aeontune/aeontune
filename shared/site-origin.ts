/** Where the site is published: the public site, and the previews of pull requests on their own host. */
export const SITE_ORIGIN = 'https://aeontune.com';
export const PREVIEW_ORIGIN = 'https://previews.aeontune.com';

/** The origin of a build. Link previews need whole addresses. */
export function siteOrigin(preview: boolean) {
  return preview ? PREVIEW_ORIGIN : SITE_ORIGIN;
}
