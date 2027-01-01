import { useEffect, useState } from 'react';
import type { UserAccess } from '../server/access.js';
import { AccountPanel, AdministrationPanel } from './account.js';
import { AiUsagePanel } from './ai-usage-panel.js';
import { accountRequest } from './api.js';
import { AppPage, ProfileMenu } from './app-page.js';
import { SettingsPanel } from './settings.js';
import { Studio } from './studio.js';

type WorkspacePage = 'projects' | 'studio' | 'account' | 'settings' | 'administration';

function currentPage(): WorkspacePage {
  if (window.location.hash === '#projects') return 'projects';
  if (window.location.hash === '#settings') return 'settings';
  if (window.location.hash === '#account') return 'account';
  if (window.location.hash === '#administration') return 'administration';
  return 'studio';
}

export function Workspace({
  user,
  signOut,
}: {
  user?: { email: string; subject: string };
  signOut?: () => void;
}) {
  const [page, setPage] = useState(currentPage);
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

  const showStudio = page === 'studio' || page === 'projects';
  function goToStudio() {
    setPage('studio');
    window.location.hash = 'studio';
  }

  const isAdministrator = access?.administrator === true;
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

  const accountControl = user ? (
    <ProfileMenu
      email={user.email}
      accountLinks={accountLinks}
      signingOut={signingOut}
      notice={notice}
      signOut={() => void logout()}
    />
  ) : (
    <a className="button-link" href="#settings">
      Settings
    </a>
  );

  return (
    <AppPage>
      <main className={showStudio ? 'workspace workspace-studio' : 'workspace'}>
        <h1 className="visually-hidden">AeonTune studio</h1>
        {!showStudio && (
          <div className="workspace-subpage-controls">
            <a className="button-link" href="#studio">
              Back to Studio
            </a>
            {user && accountControl}
          </div>
        )}
        <Studio
          subject={subject}
          showStudio={showStudio}
          accountControl={accountControl}
          projectsOpen={page === 'projects'}
          onUnsavedChange={setUnsaved}
          onOpen={goToStudio}
          onCloseProjects={goToStudio}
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
            </section>
          ))}
      </main>
    </AppPage>
  );
}
