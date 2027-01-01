/**
 * Skins of the rack. A skin is the look of one instrument: the colors of its faceplate, its
 * display and its knobs. The colors are here, so that a test can measure their contrast, and the
 * marks of a skin, such as the stars of Otava or the floppy drive of Sampo, are drawn in the skin
 * section of `client/style.css`. A skin is an own design in the spirit of its instrument and
 * copies the panel of no real device.
 */

export interface Skin {
  /** The faceplate */
  readonly plate: string;
  /** Text and marks on the faceplate */
  readonly ink: string;
  /** Quieter text, such as hints and the ticks around a knob */
  readonly quiet: string;
  /** Menus and switches */
  readonly field: string;
  /** Buttons */
  readonly ruler: string;
  /** The strip of the instrument and its program. It holds controls and no text of its own. */
  readonly strip: string;
  /** The frame of a section */
  readonly line: string;
  /** The edge of a control */
  readonly control: string;
  /** The focus ring */
  readonly focus: string;
  /** The name strip of a section, and its text */
  readonly label: string;
  readonly labelInk: string;
  /** The program display: its ground, the name of the program and its category */
  readonly display: string;
  readonly displayInk: string;
  readonly displayQuiet: string;
  /** The color that the marks of the skin are drawn in */
  readonly accent: string;
  /** A knob: its cap, the ring around the cap, the skirt and the pointer on the cap */
  readonly cap: string;
  readonly ring: string;
  readonly skirt: string;
  readonly pointer: string;
}

export const SKINS = {
  /** The night sky of the Plough: navy, silver and the gold of its seven stars */
  otava: {
    plate: '#0d1b3a',
    ink: '#eef3ff',
    quiet: '#a9b8dc',
    field: '#071027',
    ruler: '#1a2c55',
    strip: '#09142d',
    line: '#34497c',
    control: '#7d92c8',
    focus: '#ffd75e',
    label: '#16264d',
    labelInk: '#ffe27a',
    display: '#050b1a',
    displayInk: '#8fe9ff',
    displayQuiet: '#6fa7c4',
    accent: '#ffd75e',
    cap: '#dfe6f5',
    ring: '#1b2a52',
    skirt: '#8da2d4',
    pointer: '#0d1b3a',
  },
  /** A storm: graphite clouds and the yellow of lightning */
  ukko: {
    plate: '#23262b',
    ink: '#f4f4ee',
    quiet: '#b4b8bf',
    field: '#14161a',
    ruler: '#33373e',
    strip: '#16181c',
    line: '#4a4f58',
    control: '#9aa0aa',
    focus: '#ffe14a',
    label: '#ffd81f',
    labelInk: '#15161a',
    display: '#0c0d10',
    displayInk: '#ffe14a',
    displayQuiet: '#b09a3a',
    accent: '#ffd81f',
    cap: '#15161a',
    ring: '#000000',
    skirt: '#666c76',
    pointer: '#ffd81f',
  },
  /** A large polysynth of its time: a black panel between wooden cheeks, with oxblood strips */
  kullervo: {
    plate: '#191613',
    ink: '#f1e9d8',
    quiet: '#b9ad97',
    field: '#0d0b09',
    ruler: '#2a2520',
    strip: '#6b4423',
    line: '#453c33',
    control: '#9a8e7c',
    focus: '#ffb86b',
    label: '#6e1414',
    labelInk: '#f6e7cf',
    display: '#120303',
    displayInk: '#ff5a48',
    displayQuiet: '#d9675a',
    accent: '#c2261c',
    cap: '#1a1a1a',
    ring: '#b9b2a3',
    skirt: '#4a443e',
    pointer: '#f1e9d8',
  },
  /** The forge of the smith: iron, copper and embers */
  ilmarinen: {
    plate: '#262525',
    ink: '#f3ece4',
    quiet: '#cdc3b8',
    field: '#171616',
    ruler: '#3a3837',
    strip: '#1b1918',
    line: '#55504c',
    control: '#a39990',
    focus: '#ffa04d',
    label: '#e07a2f',
    labelInk: '#1a120c',
    display: '#120a05',
    displayInk: '#ffa04d',
    displayQuiet: '#c07a3e',
    accent: '#ff7a1a',
    cap: '#c9773c',
    ring: '#1a1512',
    skirt: '#6b6560',
    pointer: '#1a120c',
  },
  /** The giant of the deep: violet dark, coral arms with suckers, and a light of its own */
  turso: {
    plate: '#2a1634',
    ink: '#f8ecf2',
    quiet: '#c9b0cf',
    field: '#190b20',
    ruler: '#3d2449',
    strip: '#1b0d23',
    line: '#583766',
    control: '#a987b6',
    focus: '#5ff0cf',
    label: '#ff8a6b',
    labelInk: '#22070a',
    display: '#07161a',
    displayInk: '#5ff0cf',
    displayQuiet: '#45a893',
    accent: '#ff8a6b',
    cap: '#f0a58f',
    ring: '#190b20',
    skirt: '#75507f',
    pointer: '#2a0d18',
  },
  /** The mistress of the North, who hid the sun in a hill: dark red wood, gold and bone */
  louhi: {
    plate: '#431a20',
    ink: '#f9ece0',
    quiet: '#dcb9ae',
    field: '#270c11',
    ruler: '#582830',
    strip: '#240a0f',
    line: '#7a4048',
    control: '#c99496',
    focus: '#ffd27a',
    label: '#e9b44c',
    labelInk: '#241004',
    display: '#14060a',
    displayInk: '#ffc861',
    displayQuiet: '#c0903f',
    accent: '#ffc247',
    cap: '#f0e2cc',
    ring: '#240a0f',
    skirt: '#8f5a58',
    pointer: '#431a20',
  },
  /** A home computer of the 1980s: a beige case, brown keys and a blue screen */
  c64: {
    plate: '#c9bca3',
    ink: '#2a221a',
    quiet: '#44392c',
    field: '#e4dccb',
    ruler: '#b7a98e',
    strip: '#a89a7e',
    line: '#9b8d72',
    control: '#5a4e3d',
    focus: '#3a2a9c',
    label: '#5c4a37',
    labelInk: '#f3ead7',
    display: '#3e31a2',
    displayInk: '#d5d0ff',
    displayQuiet: '#b3aaf5',
    accent: '#6a5dcf',
    cap: '#4a3d30',
    ring: '#2a221a',
    skirt: '#8a7b63',
    pointer: '#f3ead7',
  },
  /** A sampler of the 1980s: a putty case, a floppy drive and a small green display */
  sampo: {
    plate: '#d8d3c4',
    ink: '#23262a',
    quiet: '#43474d',
    field: '#ecebe3',
    ruler: '#c5c0b0',
    strip: '#b9b4a3',
    line: '#a29c8b',
    control: '#6a665c',
    focus: '#1f4fbf',
    label: '#3b4a5c',
    labelInk: '#eef2f6',
    display: '#a8b78a',
    displayInk: '#1c2415',
    displayQuiet: '#33422a',
    accent: '#e0552b',
    cap: '#3a3d42',
    ring: '#1b1c1e',
    skirt: '#8e8a7e',
    pointer: '#f2f2ee',
  },
  /** The giant under the forest: moss green, with letters and a grille of gold */
  vipunen: {
    plate: '#16291f',
    ink: '#f2ecd6',
    quiet: '#b4bb9d',
    field: '#0c1711',
    ruler: '#21392c',
    strip: '#0e1b14',
    line: '#365443',
    control: '#88a08b',
    focus: '#f0c75a',
    label: '#b8923a',
    labelInk: '#17140a',
    display: '#0a120d',
    displayInk: '#f0c75a',
    displayQuiet: '#a98f4a',
    accent: '#f0c75a',
    cap: '#c9a24a',
    ring: '#0c1711',
    skirt: '#5f6f58',
    pointer: '#17140a',
  },
  /** The maiden of the air at dawn: a pale sky over the sea, pearl and coral */
  ilmatar: {
    plate: '#d3e2ec',
    ink: '#14263a',
    quiet: '#34485c',
    field: '#eef5f9',
    ruler: '#bdd1de',
    strip: '#8fb4cb',
    line: '#93aebf',
    control: '#4c667b',
    focus: '#7a2f9c',
    label: '#2b4f73',
    labelInk: '#ffffff',
    display: '#12263d',
    displayInk: '#ffcdb8',
    displayQuiet: '#c79a90',
    accent: '#e8674a',
    cap: '#fbf4ee',
    ring: '#2b4f73',
    skirt: '#9fb6c6',
    pointer: '#c2432a',
  },
  /** A sound module of the 1990s: cool grey, teal and purple, and an orange display */
  'general-midi': {
    plate: '#dcdce6',
    ink: '#1f1f2b',
    quiet: '#4b4b5e',
    field: '#f0f0f6',
    ruler: '#c7c7d6',
    strip: '#b9b9cb',
    line: '#a3a3b8',
    control: '#66667c',
    focus: '#5335ad',
    label: '#166868',
    labelInk: '#ffffff',
    display: '#f2a23a',
    displayInk: '#2a1600',
    displayQuiet: '#5c3a08',
    accent: '#7a3fb0',
    cap: '#50506a',
    ring: '#1f1f2b',
    skirt: '#9a9ab0',
    pointer: '#ffffff',
  },
  /** A utility box for the gear outside: petrol enamel with white legends */
  midi: {
    plate: '#1a4449',
    ink: '#f1f7f6',
    quiet: '#cfe3e2',
    field: '#12353a',
    ruler: '#2a6067',
    strip: '#143a3f',
    line: '#3f7a80',
    control: '#9cc3c6',
    focus: '#ffd75e',
    label: '#f1f7f6',
    labelInk: '#12353a',
    display: '#0a1c1f',
    displayInk: '#6ff2c0',
    displayQuiet: '#5bb596',
    accent: '#ff5a3c',
    cap: '#e8eeee',
    ring: '#0a1c1f',
    skirt: '#7fa9ad',
    pointer: '#12353a',
  },
  /** The bass line: a glossy silver box with acid yellow */
  acid: {
    plate: '#c9ccd0',
    ink: '#17181a',
    quiet: '#43464b',
    field: '#e6e8ea',
    ruler: '#b4b8bd',
    strip: '#2a2c30',
    line: '#8f949b',
    control: '#5d6168',
    focus: '#5335ad',
    label: '#2a2c30',
    labelInk: '#ffe45c',
    display: '#1c1d1f',
    displayInk: '#ffe45c',
    displayQuiet: '#c7b24a',
    accent: '#ffd400',
    cap: '#eceef0',
    ring: '#17181a',
    skirt: '#a2a6ad',
    pointer: '#17181a',
  },
  /** The small sibling of the bass line: cool silver with blue strips and orange marks */
  'tr-606': {
    plate: '#d2d6db',
    ink: '#16181b',
    quiet: '#42464c',
    field: '#eaecef',
    ruler: '#bcc1c8',
    strip: '#1f4f9c',
    line: '#959ba4',
    control: '#5c6169',
    focus: '#5335ad',
    label: '#1f4f9c',
    labelInk: '#ffffff',
    display: '#101820',
    displayInk: '#ff9d3c',
    displayQuiet: '#c47a36',
    accent: '#ff8a1f',
    cap: '#2b2e33',
    ring: '#101214',
    skirt: '#9399a2',
    pointer: '#ff9d3c',
  },
  /** Charcoal with a run of warm colors from red to cream */
  'tr-808': {
    plate: '#2a2a28',
    ink: '#f3efe2',
    quiet: '#cfcabb',
    field: '#171716',
    ruler: '#393936',
    strip: '#191918',
    line: '#52524d',
    control: '#a5a29a',
    focus: '#ffd75e',
    label: '#e8552b',
    labelInk: '#140a05',
    display: '#100806',
    displayInk: '#ff8a3c',
    displayQuiet: '#c2703a',
    accent: '#ffb300',
    cap: '#ef7d1a',
    ring: '#0f0f0e',
    skirt: '#5d5d58',
    pointer: '#171716',
  },
  /** Warm light grey with orange strips */
  'tr-909': {
    plate: '#dcdad3',
    ink: '#1c1c1c',
    quiet: '#4a4a48',
    field: '#efeee9',
    ruler: '#c8c6be',
    strip: '#3b3b3a',
    line: '#a5a39a',
    control: '#686660',
    focus: '#5335ad',
    label: '#ee6a1f',
    labelInk: '#1a0d04',
    display: '#2b0d08',
    displayInk: '#ff6a3c',
    displayQuiet: '#d2664a',
    accent: '#ee6a1f',
    cap: '#5a5a58',
    ring: '#1c1c1c',
    skirt: '#a09e97',
    pointer: '#ffffff',
  },
  /** A rhythm box for the living room: a cream panel in a wooden cabinet */
  'cr-78': {
    plate: '#e6d7b4',
    ink: '#2b1d10',
    quiet: '#5a4630',
    field: '#f4ead2',
    ruler: '#d2c099',
    strip: '#6b4423',
    line: '#a8946a',
    control: '#6f5a3c',
    focus: '#5335ad',
    label: '#3a2414',
    labelInk: '#f4ead2',
    display: '#2b1d10',
    displayInk: '#ffb054',
    displayQuiet: '#c98a45',
    accent: '#e0662a',
    cap: '#2b1d10',
    ring: '#c9b68a',
    skirt: '#7a6548',
    pointer: '#f4ead2',
  },
  /** A console of the 8-bit years: off-white plastic with red strips */
  chip: {
    plate: '#e4e0d4',
    ink: '#1e1e20',
    quiet: '#4a4a4e',
    field: '#f3f1ea',
    ruler: '#cfcbbd',
    strip: '#3a3a3c',
    line: '#aaa698',
    control: '#69665d',
    focus: '#5335ad',
    label: '#a3202a',
    labelInk: '#ffffff',
    display: '#1e1e20',
    displayInk: '#ff7a7a',
    displayQuiet: '#cf6a6a',
    accent: '#c8202c',
    cap: '#3a3a3c',
    ring: '#1e1e20',
    skirt: '#9c998e',
    pointer: '#ffffff',
  },
  /** Six-sided pads of the early 1980s: black with a honeycomb and neon red */
  hex: {
    plate: '#16161b',
    ink: '#f2f2f7',
    quiet: '#b0b0c0',
    field: '#0c0c10',
    ruler: '#25252d',
    strip: '#0e0e12',
    line: '#3c3c48',
    control: '#8a8aa0',
    focus: '#ffd75e',
    label: '#ff2e63',
    labelInk: '#14030a',
    display: '#0c0c10',
    displayInk: '#ff5c85',
    displayQuiet: '#c9567a',
    accent: '#ff2e63',
    cap: '#16161b',
    ring: '#ff2e63',
    skirt: '#4a4a58',
    pointer: '#ff5c85',
  },
  /** A screen between two channels: graphite with pale marks and a cold blue light */
  kohina: {
    plate: '#23272e',
    ink: '#f1f5f9',
    quiet: '#c2cad6',
    field: '#12151a',
    ruler: '#30363f',
    strip: '#14171c',
    line: '#4a525e',
    control: '#98a3b3',
    focus: '#ffd75e',
    label: '#dfe6ee',
    labelInk: '#14171c',
    display: '#0b1013',
    displayInk: '#d6f3ff',
    displayQuiet: '#8fb1c0',
    accent: '#7fd8f5',
    cap: '#dfe6ee',
    ring: '#0c0e11',
    skirt: '#565f6c',
    pointer: '#14171c',
  },
} as const satisfies Record<string, Skin>;

export type SkinName = keyof typeof SKINS;

/** Sounds that wear the skin of another: Ahjo Vasara is Ahjo Kantele and the GM kit a GM module. */
const SHARED: Readonly<Record<string, SkinName>> = {
  sid: 'c64',
  gm: 'general-midi',
  // The model of Tuoni is a trial of that kit and looks like it
  'tuoni-model': 'tr-808',
};

/**
 * The skin of an engine, a drum machine or a sound by its ID. A sound without one, such as a
 * track of recordings, keeps the plain look of the studio.
 */
export function skinOf(id: string | undefined): SkinName | undefined {
  if (id === undefined) return undefined;
  if (Object.hasOwn(SKINS, id)) return id as SkinName;
  return Object.hasOwn(SHARED, id) ? SHARED[id] : undefined;
}

/** The red, green and blue of a color written as #rrggbb, from 0 to 255 */
export function rgb(color: string): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!match) throw new Error(`Not a color of six hex digits: ${color}`);
  return [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)];
}

/** Relative luminance by WCAG 2, from 0 for black to 1 for white */
export function luminance(color: string) {
  const [r, g, b] = rgb(color).map((channel) => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Whether light falls on the faceplate as a faint edge, as it does on a dark one */
export const isDark = (skin: Skin) => luminance(skin.plate) < 0.18;

const property = (key: string) =>
  '--skin-' + key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());

const STYLES = Object.fromEntries(
  Object.entries(SKINS).map(([name, skin]) => [
    name,
    Object.fromEntries(Object.entries(skin).map(([key, color]) => [property(key), color])),
  ]),
) as Record<SkinName, Readonly<Record<string, string>>>;

/** The colors of a skin as custom properties, which the skin section of the stylesheet reads */
export const skinStyle = (name: SkinName) => STYLES[name];
