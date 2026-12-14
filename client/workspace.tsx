import { useEffect, useState } from 'react';
import type { UserAccess } from '../server/access.js';
import { accountRequest, AccountPanel, AdministrationPanel } from './account.js';
import { BrandHeading } from './brand-heading.js';
import { Studio } from './studio.js';

type WorkspacePage = 'home' | 'projects' | 'studio' | 'account' | 'administration';

function currentPage(): WorkspacePage {
  if (window.location.hash === '#projects') return 'projects';
  if (window.location.hash === '#studio') return 'studio';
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

  const isAdministrator = access?.administrator === true;
  const items: { page: WorkspacePage; label: string }[] = [
    { page: 'home', label: 'Home' },
    { page: 'projects', label: 'Projects' },
  ];
  if (hasProject) items.push({ page: 'studio', label: 'Studio' });
  if (user && signOut) items.push({ page: 'account', label: 'Account' });
  if (isAdministrator) items.push({ page: 'administration', label: 'Administration' });

  return (
    <main className={page === 'studio' ? 'workspace workspace-studio' : 'workspace'}>
      <header className="workspace-header workspace-topbar">
        <BrandHeading />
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
        <span className="workspace-version" title={__BUILD_SHA__ || undefined}>
          {__BUILD_VERSION__}
        </span>
      </header>
      <Studio
        subject={subject}
        page={page === 'home' || page === 'projects' || page === 'studio' ? page : 'hidden'}
        onOpen={() => {
          setHasProject(true);
          setPage('studio');
          window.location.hash = 'studio';
        }}
      />
      {page === 'account' && user && signOut && (
        <AccountPanel
          email={user.email}
          access={access}
          accessFailed={accessFailed}
          signOut={signOut}
        />
      )}
      {page === 'administration' &&
        user &&
        (isAdministrator ? (
          <AdministrationPanel subject={user.subject} />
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
  );
}
