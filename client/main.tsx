import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Studio } from './studio.js';
import { accountRequest } from './account.js';
import { Workspace } from './workspace.js';
import './style.css';

type Session = { previewPath?: string } & (
  | { authenticated: false; loginAvailable: boolean }
  | { authenticated: true; loginAvailable: true; user: { email: string; subject: string } }
);

function usesCurrentPreview(session: Session) {
  return !__PR_PREVIEW__ || session.previewPath === window.location.pathname;
}

function SessionGate() {
  const [status, setStatus] = useState('Checking session…');
  const [session, setSession] = useState<Session>();
  const pendingCheck = useRef<AbortController>(null);
  const channel = useRef<BroadcastChannel>(null);

  useEffect(() => {
    async function check() {
      pendingCheck.current?.abort();
      const controller = new AbortController();
      pendingCheck.current = controller;
      try {
        const signal = controller.signal;
        const response = await accountRequest('/api/v1/session', { signal, credentials: 'omit' });
        const availability = (await response.json()) as Session;
        if (!availability.loginAvailable) {
          if (!signal.aborted) setStatus('Google sign-in is unavailable.');
          return;
        }
        if (!usesCurrentPreview(availability)) {
          if (!signal.aborted) setStatus('This PR is not the active test preview.');
          return;
        }
        const signedInResponse = await accountRequest('/api/v1/session', { signal });
        const value = (await signedInResponse.json()) as Session;
        if (signal.aborted) return;
        if (!usesCurrentPreview(value)) {
          setStatus('This PR is not the active test preview.');
          return;
        }
        setSession(value);
        setStatus(
          value.loginAvailable ? 'Sign in to open the studio.' : 'Google sign-in is unavailable.',
        );
      } catch {
        if (!controller.signal.aborted) setStatus('Sign-in service unavailable.');
      }
    }
    const recheck = () => {
      setSession(undefined);
      setStatus('Checking session…');
      void check();
    };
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
    void check();
    return () => {
      pendingCheck.current?.abort();
      channel.current?.close();
      channel.current = null;
      window.removeEventListener('pageshow', restored);
    };
  }, []);

  if (session?.authenticated) {
    return (
      <Workspace
        key={session.user.subject}
        user={session.user}
        signOut={() => {
          pendingCheck.current?.abort();
          channel.current?.postMessage('signed-out');
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
          setSession({ authenticated: false, loginAvailable: true });
          setStatus('Sign in to open the studio.');
        }}
      />
    );
  }

  if (__PUBLIC_LANDING__) {
    return <PublicLanding loginAvailable={session?.loginAvailable === true} />;
  }

  return (
    <main>
      <header>
        <div>
          <h1>AeonTune</h1>
          <p>{__PR_PREVIEW__ ? 'Test studio' : 'Electronic music composition and arrangement.'}</p>
        </div>
        <span className="tag" title={__BUILD_SHA__ || undefined}>
          {__BUILD_VERSION__}
        </span>
      </header>
      <section>
        <h2>Sign-in required</h2>
        <p role="status">{status}</p>
        <button
          className="google-sign-in"
          disabled={!session?.loginAvailable}
          onClick={() => window.location.assign(__API_URL__ + '/auth/google/start')}
        >
          Sign in with Google
        </button>
        <p>
          <a href="https://previews.aeontune.com/">Development previews</a>
        </p>
        <p>
          <a href="https://github.com/aeontune/aeontune">Source code</a>
        </p>
      </section>
    </main>
  );
}

function PublicLanding({ loginAvailable }: { loginAvailable: boolean }) {
  return (
    <main>
      <header>
        <h1>AeonTune</h1>
        <span className="tag">{__BUILD_VERSION__}</span>
      </header>
      <section aria-label="About AeonTune">
        <p>AeonTune is an electronic music composition and arrangement studio in development.</p>
        {loginAvailable ? (
          <button
            className="google-sign-in"
            onClick={() => window.location.assign(__API_URL__ + '/auth/google/start')}
          >
            Sign in with Google
          </button>
        ) : (
          <p>The studio is currently available in development previews.</p>
        )}
        <p>
          <a href="https://github.com/aeontune/aeontune">Source code</a>
        </p>
      </section>
    </main>
  );
}

const root = createRoot(document.getElementById('root')!);
root.render(
  import.meta.env.DEV ? (
    <main>
      <header className="workspace-header">
        <h1>AeonTune</h1>
        <span className="tag" title={__BUILD_SHA__ || undefined}>
          {__BUILD_VERSION__}
        </span>
      </header>
      <Studio />
    </main>
  ) : (
    <SessionGate />
  ),
);
