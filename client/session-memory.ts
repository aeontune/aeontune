// Remembers in this browser that someone has signed in, so that content pages contact the API only
// when there may be a session to show. It grants no access.
const KEY = 'aeontune-signed-in';

export function sessionRemembered() {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch {
    return false;
  }
}

export function rememberSession(signedIn: boolean) {
  try {
    if (signedIn) localStorage.setItem(KEY, 'true');
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage, content pages show the signed-out header.
  }
}
