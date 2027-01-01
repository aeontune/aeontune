const paths = {
  play: 'M4 2v12l10-6z',
  // A play mark inside a returning arrow
  loop: 'M3 3h8V1l4 3-4 3V5H4v3H2V3zM13 13H5v2l-4-3 4-3v2h7V8h2v5z',
  pause: 'M3 2h4v12H3zM9 2h4v12H9z',
  stop: 'M3 3h10v10H3z',
  undo: 'M6 2v3h4a4 4 0 0 1 0 9H4v-2h6a2 2 0 0 0 0-5H6v3L1 6z',
  redo: 'M10 2v3H6a4 4 0 0 0 0 9h6v-2H6a2 2 0 0 1 0-5h4v3l5-4z',
  account: 'M8 1.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM2 14v-1a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v1z',
  folder: 'M1 3h6l2 2h6v9H1zm2 4v5h10V7z',
  save: 'M2 2h10l2 2v10H2zm3 1v3h5V3zm0 6v4h6V9z',
  download: 'M7 1h2v7h3l-4 4-4-4h3zM2 13h12v2H2z',
  plus: 'M7 2h2v5h5v2H9v5H7V9H2V7h5z',
  flag: 'M3 1h2v1h9l-3 4 3 4H5v5H3z',
  minus: 'M2 7h12v2H2z',
  random: 'M2 2h12v12H2zm2 2v2h2V4zm6 0v2h2V4zM7 7v2h2V7zm-3 3v2h2v-2zm6 0v2h2v-2z',
  copy: 'M1 1h9v3H8V3H3v5h1v2H1zM6 6h9v9H6zm2 2v5h5V8z',
  paste: 'M5 1h6v2h3v12H2V3h3zm2 2v1h2V3zM4 6v7h8V6z',
  remove: 'M6 1h4v1h4v2H2V2h4zM3 5h10v10H3zm2 2v6h2V7zm4 0v6h2V7z',
  left: 'M10 2v12L3 8z',
  right: 'M6 2v12l7-6z',
  chevron: 'M5 2l7 6-7 6V11l3.5-3L5 5z',
  repeat: 'M1 2h2v12H1zM5 7h5V4l5 4-5 4V9H5z',
  // Two columns of dots, for a handle that moves its box
  grip: 'M4 2h3v3H4zM9 2h3v3H9zM4 6.5h3v3H4zM9 6.5h3v3H9zM4 11h3v3H4zM9 11h3v3H9z',
  close: 'M3.4 2 8 6.6 12.6 2 14 3.4 9.4 8l4.6 4.6-1.4 1.4L8 9.4 3.4 14 2 12.6 6.6 8 2 3.4z',
  // A speech bubble
  chat: 'M1 2h14v9H7l-4 4v-4H1zm2 2v5h10V4z',
  // A clock, for what happened earlier
  history:
    'M8 1a7 7 0 1 1 0 14A7 7 0 0 1 8 1zm0 2a5 5 0 1 0 0 10A5 5 0 0 0 8 3zM7 4h2v3.6l2.4 1.4-1 1.7L7 8.7z',
  send: 'M1 2l14 6-14 6 2-6zm2.6 5H9v2H3.6L3 11l7-3-7-3z',
  side: 'M1 2h14v12H1zm2 2v8h6V4z',
  bottom: 'M1 2h14v12H1zm2 2v4h10V4z',
} as const;

/** A flat icon on a 16 px grid. The button around it carries the name. */
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">
      <path fillRule="evenodd" d={paths[name]} />
    </svg>
  );
}
