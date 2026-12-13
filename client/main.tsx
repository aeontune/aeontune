import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrandHeading } from './brand-heading.js';
import { Studio } from './studio.js';
import { startSessionCheck } from './session-check.js';
import type { SessionCheck } from './session-check.js';
import { Workspace } from './workspace.js';
import arrangementImage from './teaser/arrangement.png';
import studioPhoto from './teaser/studio-photo.webp';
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
      __PR_PREVIEW__ ? window.location.pathname : undefined,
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
    <Landing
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

function Landing({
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
