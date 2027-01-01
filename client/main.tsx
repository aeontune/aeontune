import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { startSessionCheck } from './session-check.js';
import type { SessionCheck } from './session-check.js';
import { rememberSession } from './session-memory.js';
import { AppPage } from './app-page.js';
import { framed } from './frame-guard.js';
import { siteBase } from './site-base.js';
import { Workspace } from './workspace.js';
import './style.css';

const sessionMessage = {
  checking: 'Checking session…',
  slow: 'Still checking. The sign-in service may be starting up.',
  timeout: 'The session check took too long. Try again.',
  unavailable: 'Could not reach the sign-in service. Try again.',
  disabled: 'Google sign-in is unavailable.',
  inactive: 'This PR is not the active test preview.',
  ready: 'Sign in to open the studio.',
};

function SessionGate() {
  const [check, setCheck] = useState<SessionCheck>({ state: 'checking' });
  const pendingCheck = useRef<(() => void) | null>(null);
  const channel = useRef<BroadcastChannel>(null);

  const cancelCheck = useCallback(() => {
    pendingCheck.current?.();
    pendingCheck.current = null;
  }, []);

  const recheck = useCallback(() => {
    cancelCheck();
    setCheck({ state: 'checking' });
    pendingCheck.current = startSessionCheck(__PR_PREVIEW__ ? siteBase : undefined, (result) => {
      if (result.state !== 'slow') pendingCheck.current = null;
      if (result.state === 'ready') rememberSession(result.session.authenticated);
      setCheck(result);
    });
  }, [cancelCheck]);

  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) recheck();
    };
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel('aeontune-session');
      channel.current.onmessage = ({ data }) => {
        if (data === 'signed-out') recheck();
      };
    }
    window.addEventListener('pageshow', restored);
    window.addEventListener('pagehide', cancelCheck);
    recheck();
    return () => {
      cancelCheck();
      channel.current?.close();
      channel.current = null;
      window.removeEventListener('pageshow', restored);
      window.removeEventListener('pagehide', cancelCheck);
    };
  }, [recheck, cancelCheck]);

  const session = check.state === 'ready' ? check.session : undefined;

  if (session?.authenticated) {
    return (
      <Workspace
        key={session.user.subject}
        user={session.user}
        signOut={() => {
          cancelCheck();
          rememberSession(false);
          channel.current?.postMessage('signed-out');
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
          setCheck({ state: 'ready', session: { authenticated: false, loginAvailable: true } });
        }}
      />
    );
  }

  const canRetry = check.state === 'timeout' || check.state === 'unavailable';
  return (
    <SignIn
      loginAvailable={session?.loginAvailable === true}
      status={sessionMessage[check.state]}
      retry={
        canRetry
          ? () => {
              if (!pendingCheck.current) recheck();
            }
          : undefined
      }
    />
  );
}

function SignIn({
  loginAvailable,
  status,
  retry,
}: {
  loginAvailable: boolean;
  status: string;
  retry?: () => void;
}) {
  return (
    <AppPage>
      <main className="sign-in">
        <section aria-labelledby="sign-in-heading">
          <h1 id="sign-in-heading">Sign in</h1>
          <p role="status">{status}</p>
          <div className="sign-in-actions">
            <button
              type="button"
              className="button-primary"
              disabled={!loginAvailable}
              onClick={() => window.location.assign(__API_URL__ + '/auth/google/start')}
            >
              Sign in with Google
            </button>
            {retry && (
              <button type="button" onClick={retry}>
                Retry
              </button>
            )}
          </div>
        </section>
      </main>
    </AppPage>
  );
}

/** Shown in place of the app inside a frame, where another page could steer clicks. */
function Framed() {
  return (
    <main className="sign-in">
      <section aria-labelledby="framed-heading">
        <h1 id="framed-heading">Open AeonTune in its own tab</h1>
        <p>AeonTune does not run inside another page.</p>
        <a href={window.location.href} target="_top">
          Open AeonTune
        </a>
      </section>
    </main>
  );
}

const root = createRoot(document.getElementById('root')!);
// The desktop app works without an account, as local development does.
root.render(
  import.meta.env.DEV || __DESKTOP__ ? <Workspace /> : framed() ? <Framed /> : <SessionGate />,
);
