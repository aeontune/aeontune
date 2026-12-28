import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrandHeading } from './brand-heading.js';
import { startSessionCheck } from './session-check.js';
import type { SessionCheck } from './session-check.js';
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
    pendingCheck.current = startSessionCheck(
      // The app is served from app/ below the preview path.
      __PR_PREVIEW__ ? new URL('../', window.location.href).pathname : undefined,
      (result) => {
        if (result.state !== 'slow') pendingCheck.current = null;
        setCheck(result);
      },
    );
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
    <main className="landing">
      <header className="workspace-header">
        <BrandHeading href="../" />
        <span className="tag" title={__BUILD_SHA__ || undefined}>
          {__BUILD_VERSION__}
        </span>
      </header>
      <section aria-labelledby="sign-in-heading">
        <h2 id="sign-in-heading">Sign in</h2>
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
      <footer className="landing-links">
        <a href="../">About AeonTune</a>
        <a href="../privacy/">Privacy</a>
        <a href="../terms/">Terms</a>
        <a
          href={
            'https://github.com/aeontune/aeontune' + (__BUILD_SHA__ && '/tree/' + __BUILD_SHA__)
          }
        >
          Source code
        </a>
      </footer>
    </main>
  );
}

const root = createRoot(document.getElementById('root')!);
root.render(import.meta.env.DEV ? <Workspace /> : <SessionGate />);
