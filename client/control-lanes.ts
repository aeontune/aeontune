import type { AutomationPoint, ControlLane, TrackAutomation } from '../shared/project.js';
import type { ClipTiming } from './audio-track/clip-player.js';
import { controlLane, limitValue } from './engines/engine.js';
import type { EngineParam, EngineValues, EngineVoice, InstrumentEngine } from './engines/engine.js';
import { NO_LANE } from './engines/lane-controls.js';
import { stretches, writeLane, writeSteps } from './lane-schedule.js';

/** Samples that the audio thread renders at once. A parameter has one value in them. */
const BLOCK = 128;
const NO_POINTS: readonly AutomationPoint[] = [];

interface Control {
  readonly lane: ControlLane;
  readonly param: EngineParam;
  readonly audio: AudioParam;
}

/** The lanes that turn controls of an engine on one track (ADR 0025) */
export class ControlLanes {
  private readonly controls: readonly Control[];
  /** The parameters that a lane moves. The others stand at `NO_LANE`. */
  private readonly moved = new Set<Control>();
  private nextCycle?: number;
  private readonly lead: number;

  constructor(engine: InstrumentEngine, voice: EngineVoice, sampleRate: number) {
    this.controls = (engine.automated ?? []).map((id) => ({
      lane: controlLane(engine, id),
      param: engine.params.find((param) => param.id === id)!,
      audio: voice.lane!(id),
    }));
    this.lead = BLOCK / sampleRate;
  }

  /** Whether an edit changed one of these lanes */
  differ(automation?: TrackAutomation, before?: TrackAutomation) {
    return this.controls.some(({ lane }) => automation?.[lane] !== before?.[lane]);
  }

  /**
   * Forget what was written from now on. The next `schedule` writes it anew. A control whose lane
   * is gone goes back to the panel.
   */
  reset(automation: TrackAutomation | undefined, now: number) {
    for (const control of this.moved) {
      control.audio.cancelScheduledValues(now);
      if (automation?.[control.lane]?.length) continue;
      control.audio.setValueAtTime(NO_LANE, now);
      this.moved.delete(control);
    }
    this.nextCycle = undefined;
  }

  /** Write the passes that begin before the horizon. `values` count before the first points. */
  schedule(
    automation: TrackAutomation | undefined,
    values: EngineValues,
    passes: ClipTiming,
    now: number,
    horizon: number,
  ) {
    const active = this.controls.filter(({ lane }) => automation?.[lane]?.length);
    if (!active.length) return;
    // The lanes are a block ahead, so that a note starts with the value at its own tick.
    const early = { ...passes, anchor: passes.anchor - this.lead };
    for (const stretch of stretches(early, this.nextCycle, now, horizon)) {
      for (const control of active) {
        const { lane, param, audio } = control;
        this.moved.add(control);
        const write = param.options ? writeSteps : writeLane;
        write(
          audio,
          automation?.[lane] ?? NO_POINTS,
          stretch,
          passes.secondsPerTick,
          values[param.id],
          (value) => limitValue(param, value),
        );
      }
      this.nextCycle = stretch.cycle + 1;
    }
  }
}
