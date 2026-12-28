import { EFFECT_SETTINGS } from '../shared/channel-effects.js';
import type { ChannelEffect } from '../shared/channel-effects.js';

const driveCurve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 2));

function createStage(context: BaseAudioContext, effect: ChannelEffect) {
  const input = context.createGain();
  const output = context.createGain();
  const dry = context.createGain();
  const wet = context.createGain();
  input.connect(dry).connect(output);
  wet.connect(output);
  const delay =
    effect.type === 'delay' ? context.createDelay(EFFECT_SETTINGS.timeMs.max / 1000) : undefined;
  const feedback = delay && context.createGain();
  const drive = effect.type === 'overdrive' ? context.createGain() : undefined;
  const shaper = drive && context.createWaveShaper();
  if (delay && feedback) {
    input.connect(delay).connect(wet);
    delay.connect(feedback).connect(delay);
  }
  if (drive && shaper) {
    shaper.curve = driveCurve;
    shaper.oversample = '2x';
    input.connect(drive).connect(shaper).connect(wet);
  }

  let settings: ChannelEffect | undefined;
  function update(next: ChannelEffect) {
    const now = context.currentTime;
    function set(parameter: AudioParam, value: number, previous?: number) {
      if (previous === undefined) parameter.value = value;
      else if (previous !== value) parameter.setTargetAtTime(value, now, 0.008);
    }
    const mix = (next.bypass ? 0 : next.mix) / 100;
    const previousMix = settings && (settings.bypass ? 0 : settings.mix) / 100;
    set(dry.gain, 1 - mix, previousMix === undefined ? undefined : 1 - previousMix);
    set(wet.gain, mix, previousMix);
    if (next.type === 'delay' && delay && feedback) {
      const previous = settings?.type === 'delay' ? settings : undefined;
      set(delay.delayTime, next.timeMs / 1000, previous && previous.timeMs / 1000);
      set(feedback.gain, next.feedback / 100, previous && previous.feedback / 100);
    }
    if (next.type === 'overdrive' && drive) {
      const previous = settings?.type === 'overdrive' ? 10 ** (settings.driveDb / 20) : undefined;
      set(drive.gain, 10 ** (next.driveDb / 20), previous);
    }
    settings = next;
  }
  update(effect);

  return {
    input,
    output,
    update,
    id: effect.id,
    type: effect.type,
    dispose() {
      for (const node of [input, output, dry, wet, delay, feedback, drive, shaper])
        node?.disconnect();
    },
  };
}

type Stage = ReturnType<typeof createStage>;

/** Serial inserts between the channel filter and the fader. */
export class ChannelEffects {
  private stages: Stage[] = [];

  constructor(
    private readonly context: BaseAudioContext,
    private readonly input: AudioNode,
    private readonly output: AudioNode,
  ) {
    input.connect(output);
  }

  update(settings: readonly ChannelEffect[]) {
    if (
      settings.length === this.stages.length &&
      settings.every((effect, index) => {
        const stage = this.stages[index];
        return stage.id === effect.id && stage.type === effect.type;
      })
    ) {
      this.stages.forEach((stage, index) => stage.update(settings[index]));
      return;
    }

    this.input.disconnect();
    const previous = new Map(this.stages.map((stage) => [stage.id, stage]));
    for (const stage of this.stages) stage.output.disconnect();
    let tail = this.input;
    this.stages = settings.map((effect) => {
      const existing = previous.get(effect.id);
      const stage = existing?.type === effect.type ? existing : createStage(this.context, effect);
      if (existing === stage) {
        stage.update(effect);
        previous.delete(effect.id);
      }
      tail.connect(stage.input);
      tail = stage.output;
      return stage;
    });
    tail.connect(this.output);
    for (const stage of previous.values()) stage.dispose();
  }

  reset(settings: readonly ChannelEffect[]) {
    if (!settings.length) return;
    this.dispose();
    // Rebuilding the inserts clears the echo from before the seek.
    this.update(settings);
  }

  dispose() {
    this.input.disconnect();
    for (const stage of this.stages) stage.dispose();
    this.stages = [];
  }
}
