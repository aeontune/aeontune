import type { ReactNode } from 'react';
import { siteBase } from './site-base.js';
import { SiteFooter, SiteHeader } from './site-chrome.js';
import type { HeaderSession } from './site-chrome.js';

export function AppPage({ session, children }: { session?: HeaderSession; children: ReactNode }) {
  return (
    <>
      <SiteHeader base={siteBase} current="app/" session={session} />
      {children}
      <SiteFooter
        base={siteBase}
        version={__BUILD_VERSION__}
        sha={__BUILD_SHA__}
        previews={__PR_PREVIEW__}
      />
    </>
  );
}
