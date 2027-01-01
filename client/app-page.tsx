import { useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './icons.js';
import { siteBase } from './site-base.js';
import { SiteFooter, SiteHeader } from './site-chrome.js';

interface AppSession {
  email: string;
  accountLinks: { href: string; label: string; current: boolean }[];
  signingOut: boolean;
  notice: string;
  signOut: () => void;
}

export function ProfileMenu({ email, accountLinks, signingOut, notice, signOut }: AppSession) {
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);

  return (
    <div className="profile-control">
      <span role="status">{notice}</span>
      <button
        type="button"
        className="profile-button"
        aria-label={`Account menu for ${email}`}
        popoverTarget={menuId}
      >
        <Icon name="account" />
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
    </div>
  );
}

/** Common page wrapper with the content site navigation and footer. */
export function AppPage({ children }: { children: ReactNode }) {
  return (
    <>
      <SiteHeader base={siteBase} current="app/" />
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
