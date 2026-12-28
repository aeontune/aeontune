// The header and footer of the whole site. The app renders them live and the content site renders
// them to static HTML, so keep them free of hooks and browser globals.
import lockup from './brand/aeontune.svg?url&no-inline';

const navigation = [
  { path: 'features/', label: 'Features' },
  { path: 'guide/', label: 'Guide' },
  { path: 'about/', label: 'About' },
  { path: 'app/', label: 'App' },
];
const legal = [
  { path: 'privacy/', label: 'Privacy' },
  { path: 'terms/', label: 'Terms' },
  { path: 'licenses/', label: 'Licenses' },
];

export interface HeaderSession {
  signedIn: boolean;
  signingOut?: boolean;
  notice?: string;
  signOut?: () => void;
}

export function SiteHeader({
  base,
  current,
  session,
}: {
  base: string;
  // Path below the base, for example "about/".
  current: string;
  // Leave out while the session is unknown or when there are no accounts.
  session?: HeaderSession;
}) {
  return (
    <header className="site-header">
      <a className="site-brand" href={base}>
        <img src={lockup} alt="AeonTune home" height={34} />
      </a>
      <nav aria-label="Main">
        {navigation.map(({ path, label }) => (
          <a key={path} href={base + path} aria-current={path === current ? 'page' : undefined}>
            {label}
          </a>
        ))}
      </nav>
      {session && (
        <div className="site-session">
          <span role="status">{session.notice}</span>
          <a className="site-button" href={base + 'app/'} hidden={session.signedIn}>
            Sign in
          </a>
          <button
            type="button"
            className="site-button"
            hidden={!session.signedIn}
            disabled={session.signingOut}
            onClick={session.signOut}
          >
            Sign out
          </button>
        </div>
      )}
    </header>
  );
}

export function SiteFooter({
  base,
  version,
  sha,
  previews,
}: {
  base: string;
  version: string;
  sha: string;
  previews: boolean;
}) {
  return (
    <footer className="site-footer">
      <nav aria-label="Footer">
        {legal.map(({ path, label }) => (
          <a key={path} href={base + path}>
            {label}
          </a>
        ))}
        <a href={'https://github.com/aeontune/aeontune' + (sha && '/tree/' + sha)}>Source code</a>
        {previews && <a href="https://previews.aeontune.com/">Development previews</a>}
      </nav>
      <span>{version}</span>
    </footer>
  );
}
