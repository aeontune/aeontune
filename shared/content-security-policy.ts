import { ANALYTICS_COLLECTOR, ANALYTICS_SCRIPT } from './analytics.js';

export interface PolicySettings {
  /** Address of the API. Empty when the API serves the frontend itself. */
  apiUrl?: string;
  /** Whether the page loads the analytics script. Only content pages do. */
  analytics: boolean;
  /** Whether the page runs WebAssembly. Only the app does, for the instruments in `native/`. */
  wasm?: boolean;
  /** Whether the page is inside the Tauri app, whose commands travel as requests */
  desktop?: boolean;
}

// The policy of the content site and the app. GitHub Pages sends no headers of ours, so the policy
// travels in a meta element. A browser ignores frame-ancestors, report-uri and sandbox there.

/** Where scripts may come from. Nothing inline and no eval of JavaScript. */
export function scriptSources({ analytics, wasm }: PolicySettings) {
  return [
    "'self'",
    // Despite its name it allows WebAssembly alone. `unsafe-eval` would allow both.
    ...(wasm ? ["'wasm-unsafe-eval'"] : []),
    ...(analytics ? [new URL(ANALYTICS_SCRIPT).origin] : []),
  ];
}

/** Where style sheets may come from. Style attributes in markup are refused. */
export const STYLE_SOURCES = ["'self'"];

type Directive =
  `${'default-src' | 'connect-src' | 'img-src' | 'font-src' | 'base-uri' | 'form-action'} ${string}`;

/** Everything but scripts and styles. What is not named here is refused. */
export function resourceDirectives({ apiUrl, analytics, desktop }: PolicySettings): Directive[] {
  const connect = [
    "'self'",
    // The bundle holds the drum samples as data URLs, and the studio reads them with fetch.
    'data:',
    ...(apiUrl ? [new URL(apiUrl).origin] : []),
    ...(analytics ? [ANALYTICS_COLLECTOR] : []),
    // The first is the address on macOS, the second on Windows.
    ...(desktop ? ['ipc:', 'http://ipc.localhost'] : []),
  ];
  return [
    "default-src 'none'",
    `connect-src ${connect.join(' ')}`,
    "img-src 'self'",
    "font-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ];
}

/** The whole policy, for a page whose scripts and styles are all files. */
export function contentSecurityPolicy(settings: PolicySettings) {
  return [
    ...resourceDirectives(settings),
    `script-src ${scriptSources(settings).join(' ')}`,
    `style-src ${STYLE_SOURCES.join(' ')}`,
  ].join('; ');
}
