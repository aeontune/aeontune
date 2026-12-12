import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrandHeading } from './brand-heading.js';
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

  return <Landing loginAvailable={session?.loginAvailable === true} status={status} />;
}

const examplePattern = [
  [0, 4, 8, 12],
  [2, 6, 10, 14],
  [1, 4, 7, 9, 12, 15],
  [0, 2, 5, 8, 10, 13],
];

function Landing({ loginAvailable, status }: { loginAvailable: boolean; status: string }) {
  return (
    <main className="landing">
      <header className="workspace-header">
        <BrandHeading />
        <span className="tag" title={__BUILD_SHA__ || undefined}>
          {__BUILD_VERSION__}
        </span>
      </header>
      <section className="landing-hero" aria-labelledby="landing-heading">
        <div className="landing-intro">
          <h2 id="landing-heading">Compose in patterns.</h2>
          <p>
            Build electronic music arrangements, edit the details and export your tracks to a DAW.
          </p>
          {__PR_PREVIEW__ && <h3>Sign-in required</h3>}
          {(__PR_PREVIEW__ || !loginAvailable) && (
            <p className="landing-status" role="status">
              {status}
            </p>
          )}
          <button
            className="button-primary google-sign-in"
            disabled={!loginAvailable}
            onClick={() => window.location.assign(__API_URL__ + '/auth/google/start')}
          >
            Sign in with Google
          </button>
          <div className="landing-links">
            {!__PUBLIC_LANDING__ && (
              <a href="https://previews.aeontune.com/">Development previews</a>
            )}
            <a href="https://github.com/aeontune/aeontune">Source code</a>
          </div>
        </div>
        <div className="landing-pattern" aria-hidden="true">
          <div className="landing-pattern-header">
            <strong>Afterglow</strong>
            <span>124 BPM · Fm</span>
          </div>
          <div className="landing-steps">
            {examplePattern.flatMap((steps, row) =>
              Array.from({ length: 16 }, (_, step) => (
                <span key={row * 16 + step} data-step={steps.includes(step) ? row : undefined} />
              )),
            )}
          </div>
        </div>
      </section>
      <div className="landing-features">
        <section>
          <h2>Arrange</h2>
          <p>Build tracks with reusable patterns and clips.</p>
        </section>
        <section>
          <h2>Edit</h2>
          <p>Shape melodies and drums in dedicated editors.</p>
        </section>
        <section>
          <h2>Export</h2>
          <p>Take your MIDI arrangement into a DAW.</p>
        </section>
      </div>
    </main>
  );
}

const root = createRoot(document.getElementById('root')!);
root.render(
  import.meta.env.DEV ? (
    <main>
      <header className="workspace-header">
        <BrandHeading />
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
