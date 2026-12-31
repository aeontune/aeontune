/** Seconds of the fade from one delay to another while a song plays */
const FADE = 0.02;

/**
 * What a channel plays through behind its pan, so that all channels stay in time when the inserts
 * of one of them are late: it waits for the difference. Without a delay it is a connection and
 * nothing more. A delay or a destination that changes during playback fades from the old way to the
 * new one.
 */
export class ChannelAlign {
  private seconds = 0;
  private gone = false;
  private branch: { readonly nodes: readonly AudioNode[]; readonly gain?: GainNode };

  constructor(
    private readonly context: BaseAudioContext,
    private readonly input: AudioNode,
    private output: AudioNode,
  ) {
    input.connect(output);
    this.branch = { nodes: [] };
  }

  /** @param fades Whether the channel plays already */
  set(seconds: number, fades: boolean, output = this.output) {
    if (seconds === this.seconds && output === this.output) return;
    const before = this.output;
    this.seconds = seconds;
    this.output = output;
    const now = this.context.currentTime;
    const { nodes, gain } = this.branch;
    this.input.disconnect(nodes[0] ?? before);
    if (!fades) for (const node of nodes) node.disconnect();
    else {
      // The old way plays on from where it is. A direct one gets a gain to fade with.
      const old = gain ?? this.context.createGain();
      this.input.connect(nodes[0] ?? old);
      if (!gain) old.connect(before);
      old.gain.cancelScheduledValues(now);
      old.gain.setValueAtTime(1, now);
      old.gain.linearRampToValueAtTime(0, now + FADE);
      setTimeout(() => {
        if (!this.gone) this.input.disconnect(nodes[0] ?? old);
        for (const node of new Set([...nodes, old])) node.disconnect();
      }, 200);
    }
    if (!seconds && !fades) {
      this.input.connect(this.output);
      this.branch = { nodes: [] };
      return;
    }
    const level = this.context.createGain();
    if (fades) {
      level.gain.setValueAtTime(0, now);
      level.gain.linearRampToValueAtTime(1, now + FADE);
    }
    const delay = seconds ? this.context.createDelay(1) : undefined;
    if (delay) {
      delay.delayTime.value = seconds;
      this.input.connect(delay).connect(level);
    } else this.input.connect(level);
    level.connect(this.output);
    this.branch = { nodes: delay ? [delay, level] : [level], gain: level };
  }

  dispose() {
    this.gone = true;
    this.input.disconnect();
    for (const node of this.branch.nodes) node.disconnect();
  }
}
