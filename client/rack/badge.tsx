/**
 * Pixel badges for the instruments of the rack. A badge is a glyph of eight by eight pixels,
 * drawn as crisp squares in the color of the text around it. Badges are decoration: the name of
 * the instrument is always in words beside them.
 */

/** Eight rows of eight cells: `#` is a pixel. */
export type Glyph = readonly string[];

export const GLYPHS = {
  /** The seven stars of the Plough, which Otava is named after */
  plough: [
    '#.......',
    '..#.....',
    '...#....',
    '....#..#',
    '........',
    '........',
    '....#..#',
    '........',
  ],
  /** The lightning of Ukko */
  bolt: [
    '....##..',
    '...##...',
    '..##....',
    '.#####..',
    '...##...',
    '..##....',
    '.##.....',
    '.#......',
  ],
  /** The sword of Kullervo */
  sword: [
    '.......#',
    '......##',
    '.....##.',
    '#...##..',
    '.#.##...',
    '..##....',
    '.#.#....',
    '#...#...',
  ],
  /** The hammer of the smith Ilmarinen */
  hammer: [
    '..#####.',
    '.######.',
    '..#####.',
    '...##...',
    '...##...',
    '...##...',
    '...##...',
    '...##...',
  ],
  /** Turso of the sea, whose name is also in the Finnish word for an octopus */
  octopus: [
    '..####..',
    '.######.',
    '.#.##.#.',
    '.######.',
    '..####..',
    '.#.##.#.',
    '#..##..#',
    '.##..##.',
  ],
  /** The sun behind the hill where Louhi hid it */
  hill: [
    '..####..',
    '.######.',
    '########',
    '###..###',
    '##.##.##',
    '#.####.#',
    '.######.',
    '########',
  ],
  /** A chip with its pins, for Ahjo Kantele */
  chip: [
    '..#..#..',
    '.######.',
    '##....##',
    '.#....#.',
    '.#....#.',
    '##....##',
    '.######.',
    '..#..#..',
  ],
  /** A speech bubble, for the words of Vipunen */
  bubble: [
    '.######.',
    '#......#',
    '#......#',
    '#......#',
    '.#..###.',
    '.#.#....',
    '.##.....',
    '........',
  ],
  /** The bird that nests on the knee of Ilmatar, and sings */
  bird: [
    '..##....',
    '.####...',
    '##.##...',
    '..###..#',
    '..######',
    '..#####.',
    '...###..',
    '...#.#..',
  ],
  /** An acid line */
  squiggle: [
    '........',
    '.##.....',
    '#..#....',
    '#..#...#',
    '...#..#.',
    '...#..#.',
    '....##..',
    '........',
  ],
  /** Rising steps of an arpeggio */
  steps: [
    '......##',
    '......##',
    '....##..',
    '....##..',
    '..##....',
    '..##....',
    '##......',
    '##......',
  ],
  /** A drum, for the TR machines */
  drum: [
    '.######.',
    '#......#',
    '.######.',
    '#......#',
    '#......#',
    '#......#',
    '.######.',
    '........',
  ],
  /** A metronome, for the rhythm box */
  metronome: [
    '...##...',
    '...##...',
    '..#..#..',
    '..#.##..',
    '.#.#..#.',
    '.##...#.',
    '#......#',
    '########',
  ],
  /** A square wave, for the sound chips */
  square: [
    '........',
    '.###....',
    '.#.#....',
    '.#.#...#',
    '.#.#...#',
    '##.#####',
    '........',
    '........',
  ],
  /** A six-sided pad */
  hexagon: [
    '..####..',
    '.#....#.',
    '#......#',
    '#......#',
    '#......#',
    '.#....#.',
    '..####..',
    '........',
  ],
  /** The snow of a screen without a channel, for the noise of Kohina */
  snow: [
    '#..#.#..',
    '.#...#.#',
    '..##..#.',
    '#...#...',
    '.##..#.#',
    '...#..#.',
    '#.#..#..',
    '..#.#..#',
  ],
  /** A mill, for Sampo */
  mill: [
    '#..##...',
    '.#.##..#',
    '..#..##.',
    '##.##...',
    '...##.##',
    '.##..#..',
    '#..##.#.',
    '...##..#',
  ],
  /** The five pins of a MIDI socket */
  socket: [
    '..####..',
    '.#....#.',
    '#......#',
    '#.#..#.#',
    '#......#',
    '.#.##.#.',
    '..####..',
    '........',
  ],
  /** Level bars, for every other sound */
  bars: [
    '........',
    '.....#..',
    '.....#..',
    '..#..#..',
    '..#..#..',
    '#.#..#.#',
    '#.#.##.#',
    '#.#.##.#',
  ],
  /** A sound wave, for a track of recordings */
  wave: [
    '........',
    '...#....',
    '.#.#..#.',
    '.#.##.#.',
    '##.##.##',
    '.#.##.#.',
    '.#.#..#.',
    '...#....',
  ],
} as const satisfies Record<string, Glyph>;

export type GlyphName = keyof typeof GLYPHS;

/** Glyphs by the ID of an engine, a drum machine or a sound. Others get the level bars. */
const BADGES: Readonly<Record<string, GlyphName>> = {
  otava: 'plough',
  ukko: 'bolt',
  kullervo: 'sword',
  ilmarinen: 'hammer',
  turso: 'octopus',
  louhi: 'hill',
  c64: 'chip',
  sampo: 'mill',
  vipunen: 'bubble',
  ilmatar: 'bird',
  acid: 'squiggle',
  'tr-808': 'drum',
  'tr-909': 'drum',
  'tuoni-model': 'drum',
  'tr-606': 'drum',
  'cr-78': 'metronome',
  chip: 'square',
  sid: 'square',
  hex: 'hexagon',
  kohina: 'snow',
  midi: 'socket',
  audio: 'wave',
};

export const badgeOf = (id: string | undefined): GlyphName =>
  (id !== undefined && Object.hasOwn(BADGES, id) && BADGES[id]) || 'bars';

/** The pixels of a glyph as one SVG path of unit squares */
export function glyphPath(glyph: Glyph) {
  return glyph
    .flatMap((row, y) => [...row].map((cell, x) => (cell === '#' ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
}

export function InstrumentBadge({ id, className }: { id: string | undefined; className?: string }) {
  const name = badgeOf(id);
  return (
    <svg
      className={'pixel-badge' + (className ? ' ' + className : '')}
      viewBox="0 0 8 8"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
      data-glyph={name}
    >
      <path d={glyphPath(GLYPHS[name])} />
    </svg>
  );
}
