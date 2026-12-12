import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrandHeading } from './brand-heading.js';
import { Studio } from './studio.js';
import { accountRequest } from './account.js';
import { Workspace } from './workspace.js';
import arrangementImage from './teaser/arrangement.png';
import studioPhoto from './teaser/studio-photo.webp';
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
          <h2 id="landing-heading">From first loop to full arrangement.</h2>
          <p>
            Compose electronic music with patterns, clips and hands-on MIDI editing. Take your
            tracks into your DAW when you’re ready.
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
        </div>
        <figure className="landing-teaser">
          <div className="landing-teaser-frame">
            <div className="landing-teaser-shot">
              <img
                className="landing-teaser-photo"
                src={studioPhoto}
                alt="DJ controller with lavender and teal pads beside a laptop running AeonTune."
                width={1536}
                height={1024}
                fetchPriority="high"
              />
              <img
                className="landing-teaser-screen"
                src={arrangementImage}
                alt=""
                width={1366}
                height={920}
              />
            </div>
          </div>
          <figcaption>
            <a href={arrangementImage}>View the AeonTune arrangement</a>
          </figcaption>
        </figure>
      </section>
      <section className="landing-studio" aria-labelledby="landing-studio-heading">
        <h2 id="landing-studio-heading">In the studio today</h2>
        <div className="landing-features">
          <div>
            <h3>Arrange</h3>
            <p>Build tracks with reusable patterns and clips.</p>
          </div>
          <div>
            <h3>Edit</h3>
            <p>Shape melodies in the piano roll and program drums in the step sequencer.</p>
          </div>
          <div>
            <h3>Export</h3>
            <p>Take your arrangement into a DAW as a MIDI file.</p>
          </div>
        </div>
        <div className="landing-planned">
          <h3>Planned</h3>
          <p>AI-assisted MIDI composition and regeneration for selected tracks or sections.</p>
        </div>
      </section>
      <footer className="landing-links">
        {!__PUBLIC_LANDING__ && <a href="https://previews.aeontune.com/">Development previews</a>}
        <a href="https://github.com/aeontune/aeontune">Source code</a>
      </footer>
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
