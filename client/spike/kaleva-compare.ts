// The listening page of the spike for issue 227: each sound of Kaleva, the old recording and the
// new model, one after the other, and beats that switch between the two while they play. It is how
// the owner decides by ear, and it goes away with the decision.
import { decodeKit, voices } from '../drum-kit.js';
import type { Samples } from '../drum-kit.js';
import { KALEVA_APART, KALEVA_TOP } from '../drum-synth/kaleva-values.js';
import { beatLoop, BEATS } from './kaleva-beats.js';
import { decodeRecorded } from './kaleva-recorded.js';
import { kitSpeed, SPEED_RATE } from './kaleva-speed.js';
import type { KitSpeed } from './kaleva-speed.js';
import './kaleva-compare.css';

const MODEL = 'tr-909';
const sounds = voices.filter(({ levels }) => levels[MODEL] !== undefined);

interface Ready {
  context: AudioContext;
  kits: Record<'recorded' | 'model', Samples>;
}
type Side = keyof Ready['kits'];

let ready: Promise<Ready> | undefined;
/** The audio context starts at the first click, as browsers ask, and the kits load once */
const load = () =>
  (ready ??= (async () => {
    const context = new AudioContext();
    const [recorded, model] = await Promise.all([
      decodeRecorded(context),
      decodeKit(MODEL, context),
    ]);
    return { context, kits: { recorded, model } };
  })());

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  className = '',
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (text) made.textContent = text;
  if (className) made.className = className;
  return made;
}

const root = document.querySelector<HTMLElement>('#compare')!;
const status = element('p', '', 'status');
status.setAttribute('role', 'status');

/** One sound of one kit at a time of the audio clock, and the seconds that it lasts */
function strike({ context, kits }: Ready, side: Side, pitch: number, when: number) {
  const sample = kits[side].get(pitch);
  if (!sample) return 0;
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = sample.buffer;
  gain.gain.value = sample.level;
  source.connect(gain).connect(context.destination);
  source.start(when);
  return sample.buffer.duration;
}

async function hear(pitch: number, sides: readonly Side[]) {
  const loaded = await load();
  await loaded.context.resume();
  let when = loaded.context.currentTime + 0.03;
  // In turn, with room between them: the ear compares best what follows at once
  for (const side of sides) when += Math.max(0.4, strike(loaded, side, pitch, when) + 0.15);
}

function soundTable() {
  const table = element('table');
  const head = table.createTHead().insertRow();
  for (const [title, className] of [
    ['Sound', ''],
    ['Old', ''],
    ['New', ''],
    ['Old and new in turn', ''],
    ['Apart', 'number'],
    ['Top', 'number'],
  ]) {
    const cell = element('th', title, className);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = table.createTBody();
  for (const { id, name, pitches } of sounds) {
    const row = body.insertRow();
    const title = element('th', name);
    title.scope = 'row';
    row.append(title);
    for (const [label, sides] of [
      ['Old', ['recorded']],
      ['New', ['model']],
      ['Old, new, old, new', ['recorded', 'model', 'recorded', 'model']],
    ] as const) {
      const button = element('button', label);
      button.type = 'button';
      button.setAttribute('aria-label', `${name}: ${label.toLowerCase()}`);
      button.addEventListener('click', () => void hear(pitches[0], sides));
      row.insertCell().append(button);
    }
    const apart = row.insertCell();
    apart.className = 'number';
    apart.textContent = KALEVA_APART[id] === undefined ? '' : `${KALEVA_APART[id].toFixed(1)} dB`;
    const top = row.insertCell();
    top.className = 'number';
    top.textContent = KALEVA_TOP[id] === undefined ? '' : `${KALEVA_TOP[id].toFixed(1)} dB`;
  }
  return table;
}

interface Playing {
  stop(): void;
  hear(side: Side): void;
}
let playing: Playing | undefined;

/** Both kits play the same beat in step, and only one of them is heard */
async function playBeat(index: number, side: Side): Promise<Playing> {
  const { context, kits } = await load();
  await context.resume();
  const loops = {
    recorded: beatLoop(BEATS[index], kits.recorded, context.sampleRate),
    model: beatLoop(BEATS[index], kits.model, context.sampleRate),
  };
  // One gain for both, so that the louder of the two stays the louder
  let peak = 0;
  for (const loop of Object.values(loops))
    for (const value of loop) peak = Math.max(peak, Math.abs(value));
  const when = context.currentTime + 0.05;
  const parts = (Object.keys(loops) as Side[]).map((name) => {
    const buffer = context.createBuffer(1, loops[name].length, context.sampleRate);
    buffer.getChannelData(0).set(loops[name]);
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.value = name === side ? 1 : 0;
    const level = context.createGain();
    level.gain.value = peak > 0 ? 0.85 / peak : 1;
    source.connect(gain).connect(level).connect(context.destination);
    source.start(when);
    return { name, source, gain };
  });
  return {
    stop: () => parts.forEach(({ source }) => source.stop()),
    hear: (heard) =>
      parts.forEach(({ name, gain }) =>
        gain.gain.setTargetAtTime(name === heard ? 1 : 0, context.currentTime, 0.004),
      ),
  };
}

function beatControls() {
  const box = element('div');
  let side: Side = 'recorded';
  let current = -1;
  const starts: HTMLButtonElement[] = [];
  const sides = new Map<Side, HTMLButtonElement>();
  const show = () => {
    starts.forEach((button, index) =>
      button.setAttribute('aria-pressed', String(index === current)),
    );
    for (const [name, button] of sides) button.setAttribute('aria-pressed', String(name === side));
    status.textContent =
      current < 0 ? '' : `${BEATS[current].name}: the ${side === 'model' ? 'new' : 'old'} kit`;
  };
  const stop = () => {
    playing?.stop();
    playing = undefined;
    current = -1;
  };
  const beats = element('div', '', 'row');
  BEATS.forEach(({ name }, index) => {
    const button = element('button', name);
    button.type = 'button';
    button.addEventListener('click', () => {
      const again = current === index;
      stop();
      if (!again) {
        current = index;
        void playBeat(index, side).then((started) => {
          // Another beat may have been asked for while this one loaded
          if (current === index && !playing) playing = started;
          else started.stop();
        });
      }
      show();
    });
    starts.push(button);
    beats.append(button);
  });
  const choice = element('div', '', 'row');
  for (const [name, label] of [
    ['recorded', 'Old'],
    ['model', 'New'],
  ] as const) {
    const button = element('button', label);
    button.type = 'button';
    button.addEventListener('click', () => {
      side = name;
      playing?.hear(side);
      show();
    });
    sides.set(name, button);
    choice.append(button);
  }
  box.append(beats, choice, status);
  show();
  return box;
}

/** The rows of the table of speed: what is measured, and the number of each of the two */
function speedRows(recorded: KitSpeed, model: KitSpeed): [string, string, string][] {
  const ms = (value: number) => `${value.toFixed(value < 10 ? 1 : 0)} ms`;
  const both = (read: (speed: KitSpeed) => string): [string, string] => [
    read(recorded),
    read(model),
  ];
  return [
    ['Loading the kit, the first time on this page', ...both(({ first }) => ms(first))],
    ['Loading the kit again', ...both(({ again }) => ms(again))],
    ['The page stands still while it loads', ...both(({ stall }) => ms(stall))],
    ...Object.keys(recorded.turned).map((name): [string, string, string] => [
      `${name} with a knob turned, slowest in brackets`,
      ...both(({ turned }) => `${ms(turned[name].median)} (${ms(turned[name].slowest)})`),
    ]),
    ['Audio buffers of the loaded kit', ...both(({ kept }) => `${kept.toFixed(1)} MB`)],
  ];
}

function speedControls() {
  const box = element('div');
  const button = element('button', 'Measure');
  button.type = 'button';
  const result = element('div');
  result.setAttribute('role', 'status');
  button.addEventListener('click', () => {
    button.disabled = true;
    result.replaceChildren(element('p', 'Measuring.'));
    void (async () => {
      // One after the other, so that neither waits for the other
      const recorded = await kitSpeed('recorded');
      const model = await kitSpeed('model');
      const table = element('table');
      const head = table.createTHead().insertRow();
      for (const [title, className] of [
        ['', ''],
        ['Old', 'number'],
        ['New', 'number'],
      ]) {
        const cell = element('th', title, className);
        cell.scope = 'col';
        head.append(cell);
      }
      const body = table.createTBody();
      for (const [title, ...numbers] of speedRows(recorded, model)) {
        const row = body.insertRow();
        const name = element('th', title);
        name.scope = 'row';
        row.append(name);
        for (const number of numbers) {
          const cell = row.insertCell();
          cell.className = 'number';
          cell.textContent = number;
        }
      }
      result.replaceChildren(
        table,
        element(
          'p',
          `At ${SPEED_RATE} Hz, ${navigator.hardwareConcurrency} cores. ${navigator.userAgent}`,
        ),
      );
    })()
      .catch(() => result.replaceChildren(element('p', 'The measurement failed.')))
      .finally(() => (button.disabled = false));
  });
  box.append(button, result);
  return box;
}

root.append(
  element('h1', 'Kaleva: old and new'),
  element(
    'p',
    'A spike for issue 227. Old is the recording of a TR-909 that Kaleva played up to version 0.1.117. New is made in code, and is what Kaleva plays now. Its kick, snare, clap, rim and toms follow the circuits of the machine. The hats and the cymbals of a real TR-909 are recordings too, so there is no circuit to follow, and the new ones are metal of our own. Nobody has listened to the new sounds yet: that is what this page is for.',
  ),
  element('h2', 'Sound by sound'),
  element(
    'p',
    'Apart is the distance of the measure of npm run match in decibels. Less is closer. It compares spectrum and level over time and hears no pitch. Top is the difference in what the two have above 1 to 14 kHz over three seconds, which is where the first listening found noise.',
  ),
  soundTable(),
  element('h2', 'In a beat'),
  element(
    'p',
    'Start a beat and switch between the two while it plays. A beat that is pressed again stops.',
  ),
  beatControls(),
  element('h2', 'Speed'),
  element(
    'p',
    'What the two cost in this browser. A recording is fetched and decoded beside the page. The model is computed by the page itself, so the page stands still for that long. The first load of the recording includes fetching its files, unless a sound was played before. A knob that turns asks for the sound again at each step.',
  ),
  speedControls(),
);
