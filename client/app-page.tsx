import { useId, useRef } from 'react';
import type { ReactNode } from 'react';
import lockup from './brand/aeontune.svg?url&no-inline';
import mark from './brand/steps.svg?url&no-inline';
import { siteBase } from './site-base.js';
import { SiteFooter } from './site-chrome.js';

export interface AppSession {
  email: string;
  accountLinks: { href: string; label: string; current: boolean }[];
  signingOut: boolean;
  notice: string;
  signOut: () => void;
}

function ProfileMenu({ email, accountLinks, signingOut, signOut }: AppSession) {
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const localPart = email.split('@')[0];
  const words = localPart.match(/[\p{L}\p{N}]+/gu) ?? [];
  const initials = (
    words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...localPart].slice(0, 2)
  )
    .join('')
    .toUpperCase();

  return (
    <>
      <button
        type="button"
        className="profile-button"
        aria-label={`Account menu for ${email}`}
        popoverTarget={menuId}
      >
        {initials}
      </button>
      <div className="profile-menu" id={menuId} ref={menu} popover="auto">
        <nav aria-label="Account">
          {accountLinks.map(({ href, label, current }) => (
            <a
              key={href}
              href={href}
              aria-current={current ? 'page' : undefined}
              onClick={() => menu.current?.hidePopover()}
            >
              {label}
            </a>
          ))}
        </nav>
        <button type="button" disabled={signingOut} onClick={signOut}>
          Sign out
        </button>
      </div>
    </>
  );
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
              <ProfileMenu {...session} />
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
