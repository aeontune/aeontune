import type { ReactNode } from 'react';
import lockup from './brand/aeontune.svg?url&no-inline';
import mark from './brand/steps.svg?url&no-inline';
import { siteBase } from './site-base.js';
import { SiteFooter } from './site-chrome.js';

export interface AppSession {
  signingOut: boolean;
  notice: string;
  signOut: () => void;
}

/** One bar with the pages of the app, and the shared footer. */
export function AppPage({
  session,
  navigation,
  children,
}: {
  // Leave out while signed out and when there are no accounts.
  session?: AppSession;
  navigation?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <header className="app-bar">
        <a className="app-brand" href={siteBase}>
          <picture>
            <source media="(max-width: 700px)" srcSet={mark} />
            <img src={lockup} alt="AeonTune home" height={24} />
          </picture>
        </a>
        {navigation}
        <div className="app-bar-end">
          <a className="app-guide" href={siteBase + 'guide/'}>
            Guide
          </a>
          {session && (
            <>
              <span role="status">{session.notice}</span>
              <button type="button" disabled={session.signingOut} onClick={session.signOut}>
                Sign out
              </button>
            </>
          )}
        </div>
      </header>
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
