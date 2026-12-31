/*
 * The controls of a drum sound beyond its level. They are musical amounts and not knob positions,
 * so that a project file says what it means: semitones, factors and decibels.
 */

export const DRUM_CONTROLS = ['tune', 'length', 'body', 'fall'] as const;
export type DrumControl = (typeof DRUM_CONTROLS)[number];

interface DrumSetting {
  min: number;
  max: number;
  /** The value at which the control changes nothing */
  initial: number;
}

export const DRUM_SETTINGS: Readonly<Record<DrumControl, DrumSetting>> = {
  /** Semitones that the drum is above its own pitch */
  tune: { min: -12, max: 12, initial: 0 },
  /** How much longer the drum sounds, as a factor */
  length: { min: 0.25, max: 4, initial: 1 },
  /** Decibels that everything behind the click is louder */
  body: { min: -12, max: 12, initial: 0 },
  /** How much longer the pitch takes to fall, as a factor */
  fall: { min: 0.25, max: 4, initial: 1 },
};

/** The controls of one sound that are turned. The others are at their initial value. */
export type DrumShape = Readonly<Partial<Record<DrumControl, number>>>;

/** The shapes of the sounds of a drum machine by the MIDI pitch that names the sound */
export type DrumShapes = Readonly<Record<string, DrumShape>>;

/** The sounds that have controls, by their pitch: the kick and the snare */
export const SHAPED_DRUMS: Readonly<Record<string, readonly DrumControl[]>> = {
  36: DRUM_CONTROLS,
  38: ['tune', 'length'],
};

/** Without the controls that change nothing, and without the sounds that have no other */
export function turnedShapes(shapes: DrumShapes): DrumShapes {
  return Object.fromEntries(
    Object.entries(shapes).flatMap(([pitch, shape]) => {
      const turned = DRUM_CONTROLS.filter(
        (name) => (shape[name] ?? DRUM_SETTINGS[name].initial) !== DRUM_SETTINGS[name].initial,
      );
      return turned.length
        ? [[pitch, Object.fromEntries(turned.map((name) => [name, shape[name]!]))]]
        : [];
    }),
  );
}
