# ADR 0037: The desktop versions work offline, and only AI needs sign-in

Status: accepted, 2027-01-01, not built yet. The owner chose offline use without an account.

Context: the hosted workspace requires Google sign-in for everything ([SECURITY](../SECURITY.md)). A desktop app keeps its projects on the computer, needs no server to make music and should open on a train. Google refuses sign-in inside a web view that belongs to an app.

Decision:

- Composing, playing, saving and exporting need no account and no network in the desktop versions. AI needs a signed-in account with beta access, and the server checks it as it does for the web version. The rule for the hosted workspace does not change.
- Sign-in goes through the browser of the system:
  1. The app makes a secret verifier, listens on a free port of `127.0.0.1` and opens `/auth/desktop/start` of the API with the hash of the verifier and the port.
  2. The server runs the Google sign-in that it has today. At the end it sends the browser to that port with a code that works once and for a short time.
  3. The app exchanges the code and the verifier for a session.
- The app keeps the session in the keychain of the system and sends it from Rust as a bearer token. The web view of the Tauri version never sees it.
- A desktop session is a kind of its own. It reaches the session, access, AI and sign-out routes and never the administrator routes. Cookies keep their Origin check, and a bearer token is not accepted in place of a cookie elsewhere.
- Requests name the version of the app, so that the server can refuse one that is too old.

Alternatives that were not taken: sign-in for everything, as on the web (needs the network or a rule for working without it), no accounts at all (no AI), and the app talking to Google itself (a second OAuth client, and tokens of Google on the computer).

Consequences: the server gets new routes and a migration. Projects of the desktop versions belong to the user of the computer and not to an account. Live AI stays off until the security gate is met.
