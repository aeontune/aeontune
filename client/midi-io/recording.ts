import type { Transport } from '../preview.js';

import type { MidiRecordingMode } from './record-pass.js';
export type CapturePlace = ReturnType<Transport['capturePlace']>;

export interface CapturedNote {
  startTick: number;
  durationTicks: number;
  pitch: number;
  velocity: number;
}

export interface MidiPass {
  trackId: string;
  startTick: number;
  endTick: number;
  mode: MidiRecordingMode;
  notes: CapturedNote[];
}

interface Key {
  channel: number;
  startTick: number;
  pitch: number;
  velocity: number;
  released?: boolean;
}

/** One stretch of capture on a track. The transport provides the tick and pass for every event. */
export class MidiRecording {
  private notes: CapturedNote[] = [];
  private readonly held = new Map<number, Key>();
  private readonly sustain = new Set<number>();

  constructor(
    readonly trackId: string,
    private place: CapturePlace,
    private mode: MidiRecordingMode,
    private readonly commit: (pass: MidiPass) => void,
  ) {}

  advance(next: CapturePlace, pendingMode: MidiRecordingMode) {
    if (!next.loop || next.cycle <= this.place.cycle) return false;
    this.write(this.place.end);
    for (let cycle = this.place.cycle + 1; cycle <= next.cycle; cycle++) {
      this.place = { ...next, cycle, tick: next.start };
      this.mode = pendingMode;
      for (const key of this.held.values()) key.startTick = next.start;
      if (cycle < next.cycle) this.write(next.end);
    }
    return true;
  }

  receive(data: ArrayLike<number>, place: CapturePlace) {
    const tick =
      place.cycle < this.place.cycle ? this.place.tick : Math.max(this.place.tick, place.tick);
    const channel = data[0] & 15;
    const kind = data[0] & 0xf0;
    const pitch = data[1];
    const velocity = data[2] ?? 0;
    const id = channel * 128 + pitch;
    if (kind === 0x90 && velocity > 0) {
      this.release(id, tick);
      if (tick >= this.place.end) return;
      this.held.set(id, { channel, pitch, velocity, startTick: tick });
    } else if (kind === 0x80 || kind === 0x90) {
      const key = this.held.get(id);
      if (key && this.sustain.has(channel)) key.released = true;
      else this.release(id, tick);
    } else if (kind === 0xb0 && pitch === 64) {
      if (velocity >= 64) this.sustain.add(channel);
      else {
        this.sustain.delete(channel);
        for (const [heldId, key] of this.held) {
          if (key.channel === channel && key.released) this.release(heldId, tick);
        }
      }
    } else if (kind === 0xb0 && (pitch === 120 || pitch === 123)) {
      this.sustain.delete(channel);
      for (const [heldId, key] of this.held) {
        if (key.channel === channel) this.release(heldId, tick);
      }
    }
  }

  /** What the running pass holds so far, as if it ended with its range and the held keys did too */
  peek(): MidiPass & { cycle: number } {
    const { cycle, tick, end } = this.place;
    const held = [...this.held.values()].map(({ pitch, velocity, startTick }) => ({
      pitch,
      velocity,
      startTick,
      durationTicks: end - startTick,
    }));
    return {
      cycle,
      trackId: this.trackId,
      startTick: tick,
      endTick: end,
      mode: this.mode,
      notes: [...this.notes, ...held],
    };
  }

  finish(place: CapturePlace, pendingMode: MidiRecordingMode) {
    this.advance(place, pendingMode);
    this.write(place.tick);
    this.held.clear();
    this.sustain.clear();
  }

  private release(id: number, endTick: number) {
    const key = this.held.get(id);
    if (!key) return;
    this.held.delete(id);
    this.append(key, Math.min(this.place.end, Math.max(endTick, key.startTick + 1)));
  }

  private append({ pitch, velocity, startTick }: Key, endTick: number) {
    if (startTick < endTick)
      this.notes.push({ pitch, velocity, startTick, durationTicks: endTick - startTick });
  }

  private write(endTick: number) {
    if (endTick <= this.place.tick) return;
    for (const key of this.held.values()) this.append(key, endTick);
    const notes = this.notes
      .filter(({ startTick }) => startTick < endTick)
      .map((note) => ({
        ...note,
        durationTicks: Math.min(note.durationTicks, endTick - note.startTick),
      }));
    this.notes = [];
    if (!notes.length && this.mode === 'overdub') return;
    this.commit({
      trackId: this.trackId,
      startTick: this.place.tick,
      endTick,
      notes,
      mode: this.mode,
    });
  }
}
