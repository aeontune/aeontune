import { useEffect, useState } from 'react';
import type { UserAccess } from '../server/access.js';
import { AccountPanel, AdministrationPanel } from './account.js';
import { AiUsagePanel } from './ai-usage-panel.js';
import { accountRequest } from './api.js';
import { AppPage } from './app-page.js';
import { SettingsPanel } from './settings.js';
import { Studio } from './studio.js';

type WorkspacePage = 'home' | 'projects' | 'studio' | 'account' | 'settings' | 'administration';

function currentPage(): WorkspacePage {
  if (window.location.hash === '#projects') return 'projects';
  if (window.location.hash === '#studio') return 'studio';
  if (window.location.hash === '#settings') return 'settings';
  if (window.location.hash === '#account') return 'account';
  if (window.location.hash === '#administration') return 'administration';
  return 'home';
}

export function Workspace({
  user,
  signOut,
}: {
  user?: { email: string; subject: string };
  signOut?: () => void;
}) {
  const [page, setPage] = useState(currentPage);
  const [hasProject, setHasProject] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [notice, setNotice] = useState('');
  const subject = user?.subject;
  const [access, setAccess] = useState<UserAccess>();
  const [accessFailed, setAccessFailed] = useState(false);

  useEffect(() => {
    const onHashChange = () => setPage(currentPage());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (subject === undefined) return;
    const controller = new AbortController();
    void accountRequest('/api/v1/access', { signal: controller.signal })
      .then((response) => response.json() as Promise<UserAccess>)
      .then((value) => {
        if (!controller.signal.aborted) setAccess(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAccessFailed(true);
      });
    return () => controller.abort();
  }, [subject]);

  async function logout() {
    if (unsaved && !window.confirm('Sign out and discard unsaved changes to the open project?'))
      return;
    setSigningOut(true);
    setNotice('');
    try {
      await accountRequest('/auth/logout', { method: 'POST' });
      signOut?.();
    } catch {
      setNotice('Could not sign out. Try again.');
      setSigningOut(false);
    }
  }

  const isAdministrator = access?.administrator === true;
  const items: { page: WorkspacePage; label: string }[] = [
    { page: 'home', label: 'Home' },
    { page: 'projects', label: 'Projects' },
  ];
  if (hasProject) items.push({ page: 'studio', label: 'Studio' });
  if (!user) items.push({ page: 'settings', label: 'Settings' });
  const accountLinks = [
    { href: '#account', label: 'Account', current: page === 'account' },
    { href: '#settings', label: 'Settings', current: page === 'settings' },
  ];
  if (isAdministrator)
    accountLinks.push({
      href: '#administration',
      label: 'Administration',
      current: page === 'administration',
    });

  return (
    <AppPage
      session={
        user && {
          email: user.email,
          accountLinks,
          signingOut,
          notice,
          signOut: () => void logout(),
        }
      }
      navigation={
        <nav className="workspace-nav" aria-label="Workspace">
          {items.map((item) => (
            <a
              key={item.page}
              href={`#${item.page}`}
              aria-current={page === item.page ? 'page' : undefined}
            >
              {item.label}
            </a>
          ))}
        </nav>
      }
    >
      <main className={page === 'studio' ? 'workspace workspace-studio' : 'workspace'}>
        <h1 className="visually-hidden">AeonTune studio</h1>
        <Studio
          subject={subject}
          page={page === 'home' || page === 'projects' || page === 'studio' ? page : 'hidden'}
          onUnsavedChange={setUnsaved}
          onOpen={() => {
            setHasProject(true);
            setPage('studio');
            window.location.hash = 'studio';
          }}
        />
        {page === 'settings' && <SettingsPanel />}
        {page === 'account' && user && (
          <AccountPanel email={user.email} access={access} accessFailed={accessFailed} />
        )}
        {page === 'administration' &&
          user &&
          (isAdministrator ? (
            <>
              <AiUsagePanel />
              <AdministrationPanel subject={user.subject} />
            </>
          ) : (
            <section>
              <h2>Administration</h2>
              <p role="status">
                {accessFailed
                  ? 'Account access information is unavailable.'
                  : access
                    ? 'Administrator access is required.'
                    : 'Checking account access…'}
              </p>
              <a href="#home">Back to Home</a>
            </section>
          ))}
      </main>
    </AppPage>
  );
}
