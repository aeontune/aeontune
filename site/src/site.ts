import metadata from '../../package.json';
import { analyticsTags } from '../../shared/analytics.js';
import { buildVersion } from '../../shared/build-version.js';

const env = process.env;
const preview = env.PR_PREVIEW === 'true';
const sha = env.COMMIT_SHA || '';

export const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
export const version = buildVersion(metadata.version, preview, sha);
export const publicSite = !preview && env.PUBLIC_LANDING === 'true';
export const analytics = analyticsTags(publicSite ? env.UMAMI_WEBSITE_ID : undefined);
export const sourceUrl = 'https://github.com/aeontune/aeontune' + (sha ? '/tree/' + sha : '');

// Search engines stay out until the owner clears the product name.
export const indexable = false;

export const navigation = [
  { path: 'features/', label: 'Features' },
  { path: 'guide/', label: 'Guide' },
  { path: 'about/', label: 'About' },
];

export const footer = [
  { path: 'privacy/', label: 'Privacy' },
  { path: 'terms/', label: 'Terms' },
  { path: 'licenses/', label: 'Licenses' },
];
