import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { AccessAccount, UserAccess } from '../server/access.js';

export async function accountRequest(path: string, init?: RequestInit) {
  const response = await fetch(__API_URL__ + path, {
    ...init,
    credentials: __PR_PREVIEW__ ? 'omit' : (init?.credentials ?? 'include'),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Account request failed');
  return response;
}

function post(path: string, body: object, signal?: AbortSignal) {
  return accountRequest(path, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function AccountPanel({
  email,
  subject,
  signOut,
}: {
  email: string;
  subject: string;
  signOut: () => void;
}) {
  const [access, setAccess] = useState<UserAccess>();
  const [signingOut, setSigningOut] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void accountRequest('/api/v1/access', { signal: controller.signal })
      .then((response) => response.json() as Promise<UserAccess>)
      .then(setAccess)
      .catch(() => {
        if (!controller.signal.aborted) setNotice('Account access information is unavailable.');
      });
    return () => controller.abort();
  }, []);

  async function logout() {
    setSigningOut(true);
    try {
      await accountRequest('/auth/logout', { method: 'POST' });
      signOut();
    } catch {
      setNotice('Could not sign out. Try again.');
      setSigningOut(false);
    }
  }

  return (
    <section>
      <h2>Account</h2>
      <p className="account-email">{email}</p>
      <button disabled={signingOut} onClick={() => void logout()}>
        Sign out
      </button>
      {notice && <p role="status">{notice}</p>}
      {access?.administrator && <AccessManagement subject={subject} />}
    </section>
  );
}

interface AccountPage {
  accounts: AccessAccount[];
  next: string | null;
}

type AccountAction = 'aiBeta' | 'administrator' | 'loginBlocked';
const accountActions = {
  aiBeta: {
    path: 'beta',
    enable: 'Grant service OpenAI key access',
    disable: 'Revoke service OpenAI key access',
  },
  administrator: {
    path: 'administrator',
    enable: 'Grant administrator access',
    disable: 'Revoke administrator access',
  },
  loginBlocked: { path: 'login-block', enable: 'Block sign-in', disable: 'Restore sign-in' },
};

async function accountPage(after?: string, signal?: AbortSignal) {
  const response = await post('/api/v1/admin/accounts', { after }, signal);
  return (await response.json()) as AccountPage;
}

function AccessManagement({ subject }: { subject: string }) {
  const [email, setEmail] = useState('');
  const [accounts, setAccounts] = useState<AccessAccount[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void accountPage(undefined, signal)
      .then((page) => {
        if (signal.aborted) return;
        setAccounts(page.accounts);
        setNext(page.next);
        if (!page.accounts.length) setNotice('No users have signed in yet.');
      })
      .catch(() => {
        if (!signal.aborted) setNotice('Could not load accounts. Try again.');
      })
      .finally(() => {
        if (!signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, []);

  async function browse(after?: string) {
    setPending(true);
    setNotice('');
    try {
      const page = await accountPage(after);
      setAccounts((previous) => (after ? [...previous, ...page.accounts] : page.accounts));
      setNext(page.next);
      if (!after && !page.accounts.length) setNotice('No users have signed in yet.');
    } catch {
      setNotice('Could not load accounts. Try again.');
    } finally {
      setPending(false);
    }
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setNotice('');
    try {
      const response = await post('/api/v1/admin/accounts/search', { email: email.trim() });
      const matches = (await response.json()) as AccessAccount[];
      setAccounts(matches);
      setNext(null);
      if (!matches.length) setNotice('No account found. The user must sign in first.');
    } catch {
      setNotice('Could not find accounts. Try again.');
    } finally {
      setPending(false);
    }
  }

  async function toggle(account: AccessAccount, action: AccountAction) {
    setPending(true);
    setNotice('');
    const enabled = !account[action];
    try {
      await post('/api/v1/admin/' + accountActions[action].path, {
        subject: account.subject,
        enabled,
      });
      setAccounts((current) =>
        current.map((item) =>
          item.subject === account.subject ? { ...item, [action]: enabled } : item,
        ),
      );
      setNotice('Account updated.');
    } catch {
      setNotice('Could not update the account. Refresh the list and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <h3>User administration</h3>
      <form onSubmit={(event) => void search(event)}>
        <label>
          Account email
          <input
            type="email"
            required
            maxLength={254}
            value={email}
            disabled={pending}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <div className="actions">
          <button disabled={pending}>Find account</button>
          <button type="button" disabled={pending} onClick={() => void browse()}>
            Show all accounts
          </button>
        </div>
      </form>
      {accounts.length > 0 && (
        <ul className="admin-accounts">
          {accounts.map((account) => (
            <li key={account.subject}>
              <strong>{account.email}</strong>
              <p>
                {account.administrator ? 'Administrator' : 'Member'} ·{' '}
                {account.loginBlocked ? 'Sign-in blocked' : 'Sign-in allowed'}
              </p>
              <div className="actions">
                {(Object.keys(accountActions) as AccountAction[]).map((action) => {
                  const unavailable =
                    (action === 'administrator' &&
                      (account.subject === subject || account.loginBlocked)) ||
                    (action === 'loginBlocked' && account.administrator);
                  if (unavailable) return null;
                  return (
                    <button
                      key={action}
                      disabled={pending}
                      onClick={() => void toggle(account, action)}
                    >
                      {account[action]
                        ? accountActions[action].disable
                        : accountActions[action].enable}
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button disabled={pending} onClick={() => void browse(next)}>
          Load more accounts
        </button>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}
