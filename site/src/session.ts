import { accountRequest } from '../../client/api';
import { startSessionCheck } from '../../client/session-check';
import { rememberSession, sessionRemembered } from '../../client/session-memory';

const session = document.querySelector('.site-session')!;
const signIn = session.querySelector('a')!;
const signOut = session.querySelector('button')!;
const notice = session.querySelector('[role="status"]')!;
const channel = new BroadcastChannel('aeontune-session');

function show(signedIn: boolean) {
  signIn.hidden = signedIn;
  signOut.hidden = !signedIn;
  signOut.disabled = false;
  notice.textContent = '';
}

function update() {
  const remembered = sessionRemembered();
  show(remembered);
  if (!remembered) return;
  startSessionCheck(__PR_PREVIEW__ ? import.meta.env.BASE_URL : undefined, (result) => {
    if (result.state === 'ready') {
      rememberSession(result.session.authenticated);
      show(result.session.authenticated);
    } else if (result.state === 'disabled' || result.state === 'inactive') show(false);
  });
}

signOut.addEventListener('click', () => {
  signOut.disabled = true;
  accountRequest('/auth/logout', { method: 'POST' }).then(
    () => {
      rememberSession(false);
      channel.postMessage('signed-out');
      show(false);
    },
    () => {
      signOut.disabled = false;
      notice.textContent = 'Could not sign out. Try again.';
    },
  );
});
channel.addEventListener('message', ({ data }) => {
  if (data === 'signed-out') show(false);
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) update();
});
update();
