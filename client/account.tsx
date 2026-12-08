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

function post(path: string, body: object) {
  return accountRequest(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function AccountPanel({ email, signOut }: { email: string; signOut: () => void }) {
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
      <p>{email}</p>
      <button disabled={signingOut} onClick={() => void logout()}>
        Sign out
      </button>
      {notice && <p role="status">{notice}</p>}
      {access?.administrator && (
        <AccessManagement
          findAccounts={async (email) => {
            const response = await post('/api/v1/admin/accounts/search', { email });
            return (await response.json()) as AccessAccount[];
          }}
          setBetaAccess={async (subject, enabled) => {
            await post('/api/v1/admin/beta', { subject, enabled });
          }}
        />
      )}
    </section>
  );
}

export function AccessManagement({
  findAccounts,
  setBetaAccess,
  initialEmail = '',
}: {
  findAccounts: (email: string) => Promise<AccessAccount[]>;
  setBetaAccess: (subject: string, enabled: boolean) => Promise<void>;
  initialEmail?: string;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [accounts, setAccounts] = useState<AccessAccount[]>([]);
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setAccounts([]);
    setNotice('');
    try {
      const matches = await findAccounts(email.trim());
      setAccounts(matches);
      if (!matches.length) setNotice('No account found. The user must sign in first.');
    } catch {
      setNotice('Could not find accounts. Try again.');
    } finally {
      setPending(false);
    }
  }

  async function toggle(account: AccessAccount) {
    setPending(true);
    setNotice('');
    const enabled = !account.aiBeta;
    try {
      await setBetaAccess(account.subject, enabled);
      setAccounts((current) =>
        current.map((item) =>
          item.subject === account.subject ? { ...item, aiBeta: enabled } : item,
        ),
      );
      setNotice(enabled ? 'AI beta access granted.' : 'AI beta access revoked.');
    } catch {
      setNotice('Could not update beta access. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <h3>Manage AI beta access</h3>
      <form onSubmit={(event) => void search(event)}>
        <label>
          Account email
          <input
            type="email"
            required
            maxLength={254}
            value={email}
            disabled={pending}
            onChange={(event) => {
              setEmail(event.target.value);
              setAccounts([]);
              setNotice('');
            }}
          />
        </label>
        <button disabled={pending}>Find account</button>
      </form>
      {accounts.length > 0 && (
        <ul>
          {accounts.map((account) => (
            <li key={account.subject}>
              {account.email}
              {accounts.length > 1 && <small> · Google ID {account.subject}</small>}{' '}
              <button disabled={pending} onClick={() => void toggle(account)}>
                {account.aiBeta ? 'Revoke AI beta access' : 'Grant AI beta access'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}
