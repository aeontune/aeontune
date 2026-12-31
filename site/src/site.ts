import metadata from '../../package.json';
import { analyticsTags } from '../../shared/analytics.js';
import { buildVersion } from '../../shared/build-version.js';
import { siteOrigin } from '../../shared/site-origin.js';

const env = process.env;
const preview = env.PR_PREVIEW === 'true';
export const sha = env.COMMIT_SHA || '';

export const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
export const version = buildVersion(metadata.version, preview, sha);
export const publicSite = !preview && env.PUBLIC_LANDING === 'true';
export const analytics = analyticsTags(publicSite ? env.UMAMI_WEBSITE_ID : undefined);
export const origin = siteOrigin(preview);
