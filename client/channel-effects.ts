import { EFFECT_SETTINGS } from '../shared/channel-effects.js';
import type { ChannelEffect } from '../shared/channel-effects.js';
import { activeWidth, DEFAULT_WIDTH } from '../shared/channel-tone.js';
import type { ChannelTone } from '../shared/channel-tone.js';
import { effectNode, setting } from './effects/node.js';

const driveCurve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 2));
const level = (decibels: number) => 10 ** (decibels / 20);

/** Finds the signal of the track that a sidechain names, or nothing where it does not play */
export type SidechainOf = (trackId: string) => AudioNode | undefined;

/** The width of the channel, which stands behind the inserts and works as one more of them */
interface WidthStage {
  /** No insert can have this ID, because the IDs of a project start with a letter or a digit. */
  readonly id: ':width';
  readonly type: 'width';
  readonly bypass: boolean;
  readonly mix: 100;
  readonly width: number;
  readonly spread: number;
}
type StageSettings = ChannelEffect | WidthStage;

/** The controls of an effect as the values that its nodes take */
type Controls = Map<AudioParam, number>;

/**
 * What an effect does to the sound between the dry and the wet path. `controls` reads its
 * settings, and `makeup` is a level that belongs to the wet path.
 */
interface Processor {
  readonly nodes: readonly AudioNode[];
  controls(effect: StageSettings): Controls;
  makeup?(effect: StageSettings): number;
  /** Listen to another signal in place of the input. Undefined is silence. */
  listen?(effect: StageSettings, sidechainOf: SidechainOf): void;
  /** Carries 1 while a mono sound goes in that comes out in stereo */
  readonly widened?: { readonly node: AudioNode; readonly output: number };
  dispose?(): void;
}

/**
 * The way into a tail or a detector. After a jump of the playhead it opens when the new place
 * begins to sound, so that the fade of the old one neither echoes on nor ducks the start.
 */
function entrance(context: BaseAudioContext, opens: number | undefined) {
  const gate = context.createGain();
  if (opens !== undefined) {
    gate.gain.value = 0;
    gate.gain.setValueAtTime(1, opens);
  }
  return gate;
}

function createDelay(context: BaseAudioContext, input: AudioNode, wet: AudioNode): Processor {
  const delay = context.createDelay(EFFECT_SETTINGS.timeMs.max / 1000);
  const feedback = context.createGain();
  input.connect(delay).connect(wet);
  delay.connect(feedback).connect(delay);
  return {
    nodes: [delay, feedback],
    controls: (effect) =>
      new Map(
        effect.type === 'delay'
          ? [
              [delay.delayTime, effect.timeMs / 1000],
              [feedback.gain, effect.feedback / 100],
            ]
          : [],
      ),
  };
}

function createOverdrive(context: BaseAudioContext, input: AudioNode, wet: AudioNode): Processor {
  const drive = context.createGain();
  const shaper = context.createWaveShaper();
  shaper.curve = driveCurve;
  shaper.oversample = '2x';
  input.connect(drive).connect(shaper).connect(wet);
  return {
    nodes: [drive, shaper],
    controls: (effect) =>
      new Map(effect.type === 'overdrive' ? [[drive.gain, level(effect.driveDb)]] : []),
  };
}

function createReverb(
  context: BaseAudioContext,
  input: AudioNode,
  wet: AudioNode,
  opens?: number,
): Processor | undefined {
  const reverb = effectNode(context, 'reverb');
  if (!reverb) return undefined;
  const gate = entrance(context, opens);
  const preDelay = context.createDelay(EFFECT_SETTINGS.preDelayMs.max / 1000);
  input.connect(gate).connect(preDelay).connect(reverb).connect(wet, 0);
  // Whether the sound is mono counts from its start, before the pre-delay.
  input.connect(reverb, 0, 1);
  return {
    nodes: [gate, preDelay, reverb],
    widened: { node: reverb, output: 1 },
    controls: (effect) =>
      new Map(
        effect.type === 'reverb'
          ? [
              [preDelay.delayTime, effect.preDelayMs / 1000],
              [setting(reverb, 'decay'), effect.decayMs / 1000],
              [setting(reverb, 'damping'), effect.damping / 100],
            ]
          : [],
      ),
    dispose: () => reverb.port.postMessage('finish'),
  };
}

function createCompressor(
  context: BaseAudioContext,
  input: AudioNode,
  wet: AudioNode,
  opens?: number,
): Processor | undefined {
  // The detector turns a gain up and down, so the sound itself stays in native nodes: it has no
  // latency, keeps its channels and goes on while the processor starts.
  const detector = effectNode(context, 'compressor');
  if (!detector) return undefined;
  const gain = context.createGain();
  const gate = entrance(context, opens);
  input.connect(gain).connect(wet);
  gate.connect(detector).connect(gain.gain);
  let heard: AudioNode | undefined;
  function listenTo(source: AudioNode | undefined) {
    if (source === heard) return;
    // The source has other listeners, which stay connected.
    heard?.disconnect(gate);
    source?.connect(gate);
    heard = source;
  }
  return {
    nodes: [gain, gate, detector],
    controls: (effect) =>
      new Map(
        effect.type === 'compressor'
          ? [
              [setting(detector, 'threshold'), effect.thresholdDb],
              [setting(detector, 'ratio'), effect.ratio],
              [setting(detector, 'attack'), effect.attackMs / 1000],
              [setting(detector, 'release'), effect.releaseMs / 1000],
            ]
          : [],
      ),
    makeup: (effect) => (effect.type === 'compressor' ? level(effect.makeupDb) : 1),
    listen(effect, sidechainOf) {
      if (effect.type !== 'compressor') return;
      listenTo(effect.sidechainTrackId ? sidechainOf(effect.sidechainTrackId) : input);
    },
    dispose() {
      listenTo(undefined);
      detector.port.postMessage('finish');
    },
  };
}

function createWidth(
  context: BaseAudioContext,
  input: AudioNode,
  wet: AudioNode,
): Processor | undefined {
  const node = effectNode(context, 'width');
  if (!node) return undefined;
  input.connect(node).connect(wet, 0);
  return {
    nodes: [node],
    widened: { node, output: 1 },
    controls: (effect) =>
      new Map(
        effect.type === 'width'
          ? [
              [setting(node, 'width'), effect.width / 100],
              [setting(node, 'spread'), effect.spread / 100],
            ]
          : [],
      ),
    dispose: () => node.port.postMessage('finish'),
  };
}

const processors = {
  delay: createDelay,
  overdrive: createOverdrive,
  reverb: createReverb,
  compressor: createCompressor,
  width: createWidth,
};

function createStage(
  context: BaseAudioContext,
  effect: StageSettings,
  sidechainOf: SidechainOf,
  opens?: number,
) {
  const input = context.createGain();
  const output = context.createGain();
  const dry = context.createGain();
  const wet = context.createGain();
  input.connect(dry).connect(output);
  wet.connect(output);
  // Without its processor an effect passes the sound on as if it were bypassed.
  const processor = processors[effect.type](context, input, wet, opens);

  let settings: Controls | undefined;
  function update(next: StageSettings, sidechainOf: SidechainOf) {
    const now = context.currentTime;
    const mix = next.bypass || !processor ? 0 : next.mix / 100;
    const controls: Controls = new Map([
      [dry.gain, 1 - mix],
      [wet.gain, mix * (processor?.makeup?.(next) ?? 1)],
      ...(processor?.controls(next) ?? []),
    ]);
    for (const [parameter, value] of controls) {
      if (!settings) parameter.value = value;
      else if (settings.get(parameter) !== value) parameter.setTargetAtTime(value, now, 0.008);
    }
    processor?.listen?.(next, sidechainOf);
    settings = controls;
  }
  update(effect, sidechainOf);

  return {
    input,
    output,
    update,
    id: effect.id,
    type: effect.type,
    widened: processor?.widened,
    dispose() {
      processor?.dispose?.();
      for (const node of [input, output, dry, wet, ...(processor?.nodes ?? [])]) node.disconnect();
    },
  };
}

type Stage = ReturnType<typeof createStage>;

/**
 * How much louder the pan of a channel plays a mono sound once it has become stereo. The panner
 * spreads the power of a mono sound over both sides, and it adds one side of a stereo sound to
 * the other. With this gain both give the same.
 */
export const monoTrim = (pan: number) => 1 / (2 * Math.cos((Math.PI / 4) * (1 - Math.abs(pan))));

/** Serial inserts and the width of the channel, between its equalizer and its fader. */
export class ChannelEffects {
  private stages: Stage[] = [];
  /** What the input plays into: the first insert, or the output */
  private head?: AudioNode;
  private panned = 0;
  /** Keeps the level of a mono channel that a reverb or the width makes stereo */
  private trim?: { readonly output: GainNode; readonly amount: GainNode };

  constructor(
    private readonly context: BaseAudioContext,
    /** A sidechain may listen here too, so only the inserts are ever disconnected from it. */
    private readonly input: AudioNode,
    private readonly output: AudioNode,
    private readonly sidechainOf: SidechainOf = () => undefined,
  ) {
    this.play(output);
  }

  private play(head: AudioNode | undefined) {
    if (this.head) this.input.disconnect(this.head);
    if (head) this.input.connect(head);
    this.head = head;
  }

  /**
   * What follows the pan of the channel where a reverb or the width makes a mono sound stereo. A pan lane
   * moves it together with the panner. Another list of inserts can have another one.
   */
  get panTrim(): AudioParam | undefined {
    return this.trim?.amount.gain;
  }

  /** The inserts follow the pan of the channel, which comes after them. */
  pan(value: number) {
    if (value === this.panned) return;
    this.panned = value;
    this.trim?.amount.gain.setTargetAtTime(monoTrim(value) - 1, this.context.currentTime, 0.006);
  }

  /**
   * The inserts and the width that play. A width that is back at neutral keeps its place until the
   * next jump, so that turning its knob over the middle does not build the chain anew.
   */
  private listed(effects: readonly ChannelEffect[], tone: ChannelTone | undefined) {
    const active = activeWidth(tone);
    if (!active && !this.stages.some(({ type }) => type === 'width')) return effects;
    const width: WidthStage = {
      id: ':width',
      type: 'width',
      bypass: !!tone?.bypass,
      mix: 100,
      ...(active ?? { width: tone?.width ?? DEFAULT_WIDTH, spread: tone?.spread ?? 0 }),
    };
    return [...effects, width];
  }

  update(effects: readonly ChannelEffect[], opens?: number, tone?: ChannelTone) {
    const settings = this.listed(effects, tone);
    if (
      settings.length === this.stages.length &&
      settings.every((effect, index) => {
        const stage = this.stages[index];
        return stage.id === effect.id && stage.type === effect.type;
      })
    ) {
      this.stages.forEach((stage, index) => stage.update(settings[index], this.sidechainOf));
      return;
    }

    const previous = new Map(this.stages.map((stage) => [stage.id, stage]));
    for (const stage of this.stages) stage.output.disconnect();
    let tail: AudioNode | undefined;
    this.stages = settings.map((effect) => {
      const existing = previous.get(effect.id);
      const stage =
        existing?.type === effect.type
          ? existing
          : createStage(this.context, effect, this.sidechainOf, opens);
      if (existing === stage) {
        stage.update(effect, this.sidechainOf);
        previous.delete(effect.id);
      }
      tail?.connect(stage.input);
      tail = stage.output;
      return stage;
    });
    const end = this.end();
    tail?.connect(end);
    this.play(this.stages[0]?.input ?? end);
    for (const stage of previous.values()) stage.dispose();
  }

  /** Where the last insert plays into */
  private end() {
    const widened = this.stages.flatMap((stage) => stage.widened ?? []);
    if (!widened.length) {
      this.dropTrim();
      return this.output;
    }
    if (!this.trim) {
      const output = this.context.createGain();
      const amount = this.context.createGain();
      amount.gain.value = monoTrim(this.panned) - 1;
      amount.connect(output.gain);
      output.connect(this.output);
      this.trim = { output, amount };
    }
    // Only the first of them, a reverb or the width, gets the mono sound of a mono channel.
    for (const { node, output } of widened) node.connect(this.trim.amount, output);
    return this.trim.output;
  }

  private dropTrim() {
    this.trim?.output.disconnect();
    this.trim?.amount.disconnect();
    this.trim = undefined;
  }

  /** Start anew for a place of the song that begins to sound at a time of the audio clock. */
  reset(effects: readonly ChannelEffect[], opens?: number, tone?: ChannelTone) {
    if (!effects.length && !this.stages.length) return;
    this.dispose();
    // Rebuilding the inserts clears the tails and the gains from before the seek.
    this.update(effects, opens, tone);
  }

  dispose() {
    this.play(undefined);
    for (const stage of this.stages) stage.dispose();
    this.stages = [];
    this.dropTrim();
  }
}
