/**
 * The controls of an engine that lanes of the track turn, on the audio thread. The page moves a
 * parameter for each of them, on the audio clock. This file runs in the worklets, so it has no
 * types of Web Audio.
 */

/**
 * What the parameter of a control stands at while no lane moves it. The voice then has the value
 * of the panel, exactly as it was sent: a parameter would round it to 32 bits.
 */
export const NO_LANE = -1024;

/** Descriptions of the parameters, for the processor of the engine */
export const laneParameters = (ids: readonly string[]) =>
  ids.map((name) => ({
    name,
    defaultValue: NO_LANE,
    minValue: NO_LANE,
    maxValue: -NO_LANE,
    automationRate: 'k-rate',
  }));

/** Turns the controls of a voice to their lanes, and back to the panel where a lane ends */
export class LaneControls {
  private readonly panel: Record<string, number>;
  private readonly held = new Set<string>();

  constructor(
    private readonly ids: readonly string[],
    values: Readonly<Record<string, number>>,
    private readonly turn: (id: string, value: number) => void,
  ) {
    this.panel = { ...values };
  }

  /** Keep what the panel says. The caller gives it to the voice, and `read` puts the lanes back. */
  set(values: Readonly<Record<string, number>>) {
    Object.assign(this.panel, values);
  }

  /** Take the values of the lanes for the block that is rendered next. */
  read(parameters: Readonly<Record<string, Float32Array>>) {
    for (const id of this.ids) {
      const value = parameters[id]?.[0] ?? NO_LANE;
      if (value !== NO_LANE) {
        this.held.add(id);
        this.turn(id, value);
      } else if (this.held.delete(id)) this.turn(id, this.panel[id]);
    }
  }
}
