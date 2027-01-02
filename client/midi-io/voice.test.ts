import { describe, expect, it, vi } from 'vitest';
import { FakeClock, fakeHost, FakeOutput } from './fakes.js';
import { HIDDEN_AHEAD, MidiVoice, SEND_AHEAD, VoicePump } from './voice.js';

/** A voice on channel 1 of one output, with a clock whose time 0 is heard at 5000 ms */
function setup(values: Record<string, number> = { channel: 1, slot: 0 }) {
  const clock = new FakeClock();
  const out = new FakeOutput('out-1', 'Synth');
  const { host, watched, run } = fakeHost(clock, out);
  const voice = new MidiVoice(clock, values, host);
  const note = (start: number, end: number, pitch = 60, velocity = 100 / 127) =>
    voice.add({ start, end, pitch, velocity });
  return { clock, out, host, watched, run, voice, note };
}

describe('voice of a MIDI track', () => {
  it('sends a note as note on and note off, stamped on the audio clock just before it is due', () => {
    const { out, run, note, watched } = setup({ channel: 3, slot: 0 });
    note(0.5, 1);
    expect(out.sent).toEqual([]);
    run(0.5 - SEND_AHEAD - 0.05);
    expect(out.sent).toEqual([]);
    run(0.5 - SEND_AHEAD + 0.05);
    // The stamp is the time of the note, not the time of the timer that handed it over.
    expect(out.log()).toEqual(['on 60 100 ch3 @5500']);
    run(1 - SEND_AHEAD - 0.05);
    expect(out.sent).toHaveLength(1);
    run(1);
    expect(out.log()).toEqual(['on 60 100 ch3 @5500', 'off 60 ch3 @6000']);
    expect(out.sent[0].data).toEqual([0x92, 60, 100]);
    expect(out.sent[1].data).toEqual([0x82, 60, 0]);
    expect(watched.size).toBe(0);
  });

  it('moves note on and note off by the delay of the output', () => {
    const { out, host, run, note, voice } = setup();
    let delay = -60;
    host.delay = () => delay;
    expect(voice.committed).toBeCloseTo(SEND_AHEAD + 0.06, 9);
    note(0.5, 0.6);
    note(0.6, 0.8);
    run(0.5 - SEND_AHEAD - 0.085);
    expect(out.sent).toEqual([]);
    run(0.5 - SEND_AHEAD - 0.035);
    // It is handed over before the earlier time at which it sounds.
    expect(out.log()).toEqual(['on 60 100 ch1 @5440']);
    run(1);
    expect(out.log().slice(1)).toEqual([
      'off 60 ch1 @5540',
      'on 60 100 ch1 @5540',
      'off 60 ch1 @5740',
    ]);
    delay = 40;
    note(1.2, 1.3, 62);
    run(1.5);
    expect(out.log().slice(4)).toEqual(['on 62 100 ch1 @6240', 'off 62 ch1 @6340']);
  });

  it('has a delay of its own beside another channel of the same output', () => {
    const { clock, out, host, run, note } = setup({ channel: 2, slot: 0 });
    host.delay = (_, channel) => (channel === 2 ? -20 : 30);
    const other = new MidiVoice(clock, { channel: 10, slot: 0 }, host);
    note(0.5, 0.6);
    other.add({ start: 0.5, end: 0.6, pitch: 36, velocity: 100 / 127 });
    run(1);
    expect(out.log().sort()).toEqual([
      'off 36 ch10 @5630',
      'off 60 ch2 @5580',
      'on 36 100 ch10 @5530',
      'on 60 100 ch2 @5480',
    ]);
  });

  it('reaches as far ahead as playback does while the page is hidden', () => {
    const { out, host, note } = setup();
    host.isHidden = true;
    note(1.2, 1.4);
    note(HIDDEN_AHEAD + 0.2, HIDDEN_AHEAD + 0.4, 62);
    expect(out.log()).toEqual(['on 60 100 ch1 @6200', 'off 60 ch1 @6400']);
  });

  it('adds the latency of the output where the browser does not pair the clocks', () => {
    const { clock, out, run, note } = setup();
    clock.paired = false;
    clock.outputLatency = 0.03;
    note(0.2, 0.3);
    run(0.3);
    expect(out.log()).toEqual(['on 60 100 ch1 @5230', 'off 60 ch1 @5330']);
  });

  it('keeps velocity and pitch inside MIDI and gives the shortest note a note off after it', () => {
    const { out, run, voice } = setup();
    voice.add({ start: 0, end: 0, pitch: 60, velocity: 0 });
    voice.add({ start: 0.01, end: 0.02, pitch: 200, velocity: 3 });
    run(0.1);
    expect(out.log()).toEqual([
      'on 60 1 ch1 @5000',
      'off 60 ch1 @5001',
      'on 127 127 ch1 @5010',
      'off 127 ch1 @5020',
    ]);
  });

  it('ends every note on stop, also one whose note on is already on its way', () => {
    const { clock, out, run, note, voice, watched } = setup();
    note(0, 2, 60);
    note(0.08, 1, 62);
    note(0.5, 1, 64);
    expect(out.log()).toEqual(['on 60 100 ch1 @5000', 'on 62 100 ch1 @5080']);
    voice.stop();
    expect(out.log().slice(2)).toEqual([
      'off 60 ch1 @5000',
      // A sent note on cannot be taken back, so its note off follows it at once.
      'off 62 ch1 @5080',
      // All Notes Off after the last of them, for gear that lost a message.
      'cc 123 0 ch1 @5080',
    ]);
    const sent = out.sent.length;
    note(2.1, 2.2);
    run(3);
    expect(out.sent).toHaveLength(sent);
    expect(watched.size).toBe(0);
    expect(clock.listening).toBe(0);
    expect(() => voice.stop()).not.toThrow();
    expect(out.sent).toHaveLength(sent);
  });

  it('ends every note on a seek and plays on from the new place', () => {
    const { out, run, note, voice } = setup();
    note(0, 2, 60);
    note(0.08, 1, 62);
    note(0.5, 1, 64);
    voice.silence();
    expect(out.log().slice(2)).toEqual(['off 60 ch1 @5000', 'off 62 ch1 @5080']);
    // The new place strikes the pitch of the note that could not be taken back.
    note(0.03, 0.2, 62);
    run(1);
    expect(out.log().slice(4)).toEqual(['on 62 100 ch1 @5080', 'off 62 ch1 @5200']);
    // Per pitch: on, off, on, off, each no earlier than the one before.
    const of62 = out.sent.filter(({ data }) => data[1] === 62);
    expect(of62.map(({ data }) => data[0] & 0xf0)).toEqual([0x90, 0x80, 0x90, 0x80]);
    expect(of62.every(({ at }, index) => !index || at! >= of62[index - 1].at!)).toBe(true);
  });

  it('replaces the queue after an edit without striking a sent note twice', () => {
    const { out, run, note, voice } = setup();
    note(0, 2, 60);
    note(0.05, 0.06, 61);
    note(0.08, 1, 62);
    note(0.5, 1, 64);
    expect(out.log()).toEqual([
      'on 60 100 ch1 @5000',
      'on 61 100 ch1 @5050',
      'off 61 ch1 @5060',
      'on 62 100 ch1 @5080',
    ]);
    // Playback forgets what has not started and queues the notes of the edited track again.
    voice.clear();
    note(0.05, 0.06, 61);
    note(0.08, 0.6, 62);
    note(0.3, 0.4, 65);
    run(2);
    expect(out.log().slice(4)).toEqual([
      'on 65 100 ch1 @5300',
      'off 65 ch1 @5400',
      // The sent note takes its new length, and the removed one never plays.
      'off 62 ch1 @5600',
      // A note that sounds runs to its end.
      'off 60 ch1 @7000',
    ]);
  });

  it('holds its notes back while the track is muted', () => {
    const { out, run, note, voice } = setup();
    note(0, 1, 60);
    note(0.35, 0.6, 62);
    note(0.7, 0.9, 64);
    run(0.2);
    voice.level(0);
    expect(out.log()).toEqual(['on 60 100 ch1 @5000', 'off 60 ch1 @5200']);
    run(0.5);
    voice.level(0.8);
    run(1.2);
    // The note that fell into the mute is not struck late, and the next one plays.
    expect(out.log().slice(2)).toEqual(['on 64 100 ch1 @5700', 'off 64 ch1 @5900']);
    // Muting twice sends nothing more.
    voice.level(0);
    voice.level(0);
    expect(out.sent).toHaveLength(4);
  });

  it('ends sounding notes on pause and plays the waiting ones after resume', () => {
    const { clock, out, run, note } = setup();
    note(0, 1, 60);
    note(0.5, 0.7, 62);
    run(0.2);
    clock.setState('suspended');
    expect(out.log()).toEqual(['on 60 100 ch1 @5000', 'off 60 ch1 @5200']);
    // The audio clock stands still. A note that arrives now waits with the others.
    note(0.25, 0.3, 64);
    expect(out.sent).toHaveLength(2);
    clock.setState('running');
    run(1.2);
    expect(out.log().slice(2)).toEqual([
      'on 64 100 ch1 @5250',
      'off 64 ch1 @5300',
      'on 62 100 ch1 @5500',
      'off 62 ch1 @5700',
    ]);
  });

  it('ends a pitch before it strikes it again', () => {
    const { out, run, note } = setup();
    // Two notes that touch, as at the wrap of a loop
    note(0, 0.5, 60);
    note(0.5, 1, 60);
    // A note inside a longer one of the same pitch
    note(0, 1, 72);
    note(0.5, 0.8, 72);
    run(1.5);
    const messages = (pitch: number) =>
      out
        .log()
        .filter((line) => line.split(' ')[1] === String(pitch))
        .map((line) => line.replace(' 100', ''));
    expect(messages(60)).toEqual([
      'on 60 ch1 @5000',
      'off 60 ch1 @5500',
      'on 60 ch1 @5500',
      'off 60 ch1 @6000',
    ]);
    expect(messages(72)).toEqual([
      'on 72 ch1 @5000',
      'off 72 ch1 @5500',
      'on 72 ch1 @5500',
      'off 72 ch1 @5800',
    ]);
  });

  it('sends a note off to the port and channel of its note on after the track changed them', () => {
    const { out, host, run, note, voice } = setup();
    const other = new FakeOutput('out-2', 'Drums');
    note(0, 0.5, 60);
    host.out = other;
    voice.set({ channel: 10, slot: 0 });
    note(0.2, 0.4, 36);
    run(1);
    expect(out.log()).toEqual(['on 60 100 ch1 @5000', 'off 60 ch1 @5500']);
    expect(other.log()).toEqual(['on 36 100 ch10 @5200', 'off 36 ch10 @5400']);
    voice.stop();
    expect(out.log().at(-1)).toBe('cc 123 0 ch1 @6000');
    expect(other.log().at(-1)).toBe('cc 123 0 ch10 @6000');
  });

  it('plays nothing and fails nothing without an output or with one that went away', () => {
    const { out, host, run, note, voice, watched } = setup();
    host.out = undefined;
    note(0, 0.5);
    run(0.6);
    expect(out.sent).toEqual([]);
    expect(watched.size).toBe(0);
    host.out = out;
    note(0.7, 2);
    run(0.8);
    out.state = 'disconnected';
    expect(() => run(2.5)).not.toThrow();
    expect(() => voice.stop()).not.toThrow();
    expect(out.log()).toEqual(['on 60 100 ch1 @5700']);
  });

  it('finishes an auditioned note and then lets go of the clock', () => {
    const { clock, out, run, note, voice, watched } = setup();
    const ended = vi.fn();
    note(0, 0.28, 67);
    voice.finish(ended);
    expect(ended).not.toHaveBeenCalled();
    run(0.1);
    expect(ended).not.toHaveBeenCalled();
    run(0.3);
    expect(out.log()).toEqual(['on 67 100 ch1 @5000', 'off 67 ch1 @5280']);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(watched.size).toBe(0);
    expect(clock.listening).toBe(0);
    // A voice without notes finishes at once.
    const idle = setup();
    const done = vi.fn();
    idle.voice.finish(done);
    expect(done).toHaveBeenCalledTimes(1);
  });
});

describe('pump of the MIDI voices', () => {
  it('wakes voices on a timer only while one of them waits', () => {
    vi.useFakeTimers();
    try {
      const pump = new VoicePump(25);
      const a = { flush: vi.fn() };
      const b = { flush: vi.fn() };
      vi.advanceTimersByTime(100);
      pump.watch(a);
      pump.watch(a);
      pump.watch(b);
      vi.advanceTimersByTime(50);
      expect(a.flush).toHaveBeenCalledTimes(2);
      expect(b.flush).toHaveBeenCalledTimes(2);
      pump.unwatch(a);
      vi.advanceTimersByTime(25);
      expect(a.flush).toHaveBeenCalledTimes(2);
      expect(b.flush).toHaveBeenCalledTimes(3);
      pump.unwatch(b);
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(100);
      expect(b.flush).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
