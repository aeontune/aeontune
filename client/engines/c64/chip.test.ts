import { describe, expect, it } from 'vitest';
import {
  ATTACK_DECAY,
  BAND_PASS,
  CONTROL,
  CUTOFF_HI,
  CUTOFF_LO,
  cutoffHertz,
  ENV3,
  FREQ_HI,
  FREQ_LO,
  frequencyRegister,
  GATE,
  HIGH_PASS,
  ladder,
  LOW_PASS,
  MODE_VOL,
  MOS6581,
  MOS8580,
  NOISE,
  OSC3,
  PAL_CLOCK,
  PULSE,
  PW_HI,
  PW_LO,
  RATE_PERIODS,
  RES_FILT,
  RING,
  SAWTOOTH,
  SidChip,
  SUSTAIN_RELEASE,
  SYNC,
  TEST,
  TRIANGLE,
  VOICE3_OFF,
} from './chip.js';
import type { ChipModel } from './chip.js';

const RATE = 48_000;
const decibels = (ratio: number) => 20 * Math.log10(ratio);
const peak = (samples: Float32Array) =>
  samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
const rms = (samples: Float32Array) =>
  Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);

/** A chip with the volume up, and a way to run it for a time and hear what it gave */
function machine(model: ChipModel = MOS8580) {
  const chip = new SidChip(RATE, model);
  chip.write(MODE_VOL, 15);
  const run = (seconds: number) => {
    const out = new Float32Array(Math.round(seconds * RATE));
    chip.render(out, 0, out.length);
    return out;
  };
  const voice = (
    index: number,
    hertz: number,
    control: number,
    { attackDecay = 0x00, sustainRelease = 0xf0, width = 0x800 } = {},
  ) => {
    const base = index * 7;
    const frequency = frequencyRegister(hertz);
    chip.write(base + FREQ_LO, frequency & 0xff);
    chip.write(base + FREQ_HI, frequency >> 8);
    chip.write(base + PW_LO, width & 0xff);
    chip.write(base + PW_HI, width >> 8);
    chip.write(base + ATTACK_DECAY, attackDecay);
    chip.write(base + SUSTAIN_RELEASE, sustainRelease);
    chip.write(base + CONTROL, control);
  };
  return { chip, run, voice };
}

/** Hertz of a steady tone, from its rising zero crossings */
function pitchOf(samples: Float32Array) {
  let first = -1;
  let last = -1;
  let count = 0;
  for (let i = 1; i < samples.length; i++) {
    if (samples[i - 1] < 0 && samples[i] >= 0) {
      const at = i - 1 - samples[i - 1] / (samples[i] - samples[i - 1]);
      if (first < 0) first = at;
      last = at;
      count++;
    }
  }
  return ((count - 1) * RATE) / (last - first);
}

/** The level of one frequency in a signal, by correlation with a sine and a cosine */
function levelAt(samples: Float32Array, hertz: number) {
  let re = 0;
  let im = 0;
  for (let i = 0; i < samples.length; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / samples.length);
    const angle = (2 * Math.PI * hertz * i) / RATE;
    re += samples[i] * window * Math.cos(angle);
    im += samples[i] * window * Math.sin(angle);
  }
  return (4 * Math.hypot(re, im)) / samples.length;
}

describe('SID converters', () => {
  it('computes an ideal resistor ladder as even steps', () => {
    const table = ladder(4);
    expect(table).toHaveLength(16);
    table.forEach((value, input) => expect(value).toBeCloseTo(input / 15, 12));
  });

  it('gives the 6581 its uneven steps, with a drop where the top bit takes over', () => {
    const table = ladder(12, 2.2, false);
    expect(table[0]).toBe(0);
    expect(table[4095]).toBeCloseTo(1, 12);
    expect(table[0x800]).toBeLessThan(table[0x7ff]);
    // Within one half of the range the output still rises with the input, almost everywhere.
    let falls = 0;
    for (let value = 1; value < 4096; value++) if (table[value] < table[value - 1]) falls++;
    expect(falls).toBeGreaterThan(10);
    expect(falls).toBeLessThan(2048);
  });

  it('maps the cutoff register as each chip does', () => {
    // The 8580 is a straight line up to 12.5 kHz.
    expect(cutoffHertz(MOS8580, 0)).toBeCloseTo(30, 6);
    expect(cutoffHertz(MOS8580, 2047)).toBeCloseTo(12_500, 6);
    expect(cutoffHertz(MOS8580, 1024)).toBeCloseTo(30 + (12_470 * 1024) / 2047, 3);
    // The 6581 hardly moves at the bottom, rises steeply in the middle and flattens at the top.
    expect(cutoffHertz(MOS6581, 0)).toBeCloseTo(220, 6);
    expect(cutoffHertz(MOS6581, 256) / cutoffHertz(MOS6581, 0)).toBeLessThan(1.2);
    expect(cutoffHertz(MOS6581, 1023) / cutoffHertz(MOS6581, 512)).toBeGreaterThan(10);
    expect(cutoffHertz(MOS6581, 2047) / cutoffHertz(MOS6581, 1536)).toBeLessThan(1.1);
    expect(cutoffHertz(MOS6581, 2047)).toBeGreaterThan(12_000);
    expect(cutoffHertz(MOS6581, -5)).toBe(cutoffHertz(MOS6581, 0));
    expect(cutoffHertz(MOS6581, 9999)).toBe(cutoffHertz(MOS6581, 2047));
  });

  it('turns hertz into the 16-bit frequency register of a PAL machine', () => {
    expect(frequencyRegister(440)).toBe(Math.round((440 * 2 ** 24) / PAL_CLOCK));
    expect(frequencyRegister(440)).toBe(7493);
    expect(frequencyRegister(-3)).toBe(0);
    expect(frequencyRegister(20_000)).toBe(0xffff);
  });
});

describe('SID oscillators', () => {
  it.each([
    ['triangle', TRIANGLE],
    ['sawtooth', SAWTOOTH],
    ['pulse', PULSE],
  ])('plays a %s at the pitch of its frequency register', (_, wave) => {
    const { run, voice } = machine();
    voice(0, 440, wave | GATE);
    run(0.1);
    const heard = pitchOf(run(0.5));
    // The register holds 440.03 Hz, the nearest pitch that 16 bits can name.
    expect(heard).toBeCloseTo((7493 * PAL_CLOCK) / 2 ** 24, 1);
    expect(Math.abs(1200 * Math.log2(heard / 440))).toBeLessThan(0.2);
  });

  it('shows the waveform of voice 3 in the register that programs read', () => {
    const { chip, run, voice } = machine();
    // The test bit holds the oscillator at zero: a saw reads 0, a triangle 0 and a pulse high.
    voice(2, 100, SAWTOOTH | TEST);
    run(0.01);
    expect(chip.read(OSC3)).toBe(0);
    chip.write(14 + CONTROL, PULSE | TEST);
    expect(chip.read(OSC3)).toBe(0xff);
    // A running saw climbs through all values.
    chip.write(14 + CONTROL, SAWTOOTH);
    const seen = new Set<number>();
    for (let i = 0; i < 600; i++) {
      run(1 / RATE);
      seen.add(chip.read(OSC3));
    }
    expect(Math.min(...seen)).toBeLessThan(16);
    expect(Math.max(...seen)).toBeGreaterThan(240);
    expect(chip.read(0)).toBe(0);
  });

  it('sets the width of the pulse from its 12-bit register', () => {
    const level = (width: number) => {
      const { run, voice } = machine();
      voice(0, 220, PULSE | GATE, { width });
      run(0.2);
      const heard = run(0.3);
      return [levelAt(heard, 220.01), levelAt(heard, 440.02)];
    };
    const [squareFirst, squareSecond] = level(0x800);
    const [narrowFirst, narrowSecond] = level(0x200);
    // A square has no even harmonics; a narrow pulse has them and a weaker fundamental.
    expect(decibels(squareSecond / squareFirst)).toBeLessThan(-40);
    expect(decibels(narrowSecond / narrowFirst)).toBeGreaterThan(-6);
    expect(narrowFirst).toBeLessThan(squareFirst);
  });

  it('makes noise that follows the frequency register and repeats exactly', () => {
    const noise = (hertz: number) => {
      const { run, voice } = machine();
      voice(0, hertz, NOISE | GATE);
      run(0.05);
      return run(0.5);
    };
    const high = noise(3000);
    const low = noise(100);
    expect(rms(high)).toBeGreaterThan(0.02);
    // A slow shift register gives a rumble with little treble.
    const treble = (samples: Float32Array) => {
      let sum = 0;
      for (let i = 1; i < samples.length; i++) sum += (samples[i] - samples[i - 1]) ** 2;
      return Math.sqrt(sum / samples.length) / rms(samples);
    };
    expect(treble(high)).toBeGreaterThan(4 * treble(low));
    expect(noise(3000)).toEqual(high);
  });

  it('silences noise that is combined with another waveform until the test bit resets it', () => {
    const { chip, run, voice } = machine();
    voice(0, 2000, NOISE | GATE);
    run(0.05);
    const before = rms(run(0.1));
    chip.write(CONTROL, NOISE | SAWTOOTH | GATE);
    run(0.1);
    chip.write(CONTROL, NOISE | GATE);
    run(0.05);
    expect(rms(run(0.1))).toBeLessThan(before / 100);
    // Holding the test bit fills the shift register again.
    chip.write(CONTROL, NOISE | TEST);
    run(0.05);
    chip.write(CONTROL, NOISE | GATE);
    run(0.05);
    expect(rms(run(0.1))).toBeGreaterThan(before / 2);
  });

  it('gives the combined waveforms less level than a plain one, least of all on the 6581', () => {
    const level = (model: ChipModel, wave: number) => {
      const { run, voice } = machine(model);
      voice(0, 220, wave | GATE, { width: 0x400 });
      run(0.2);
      return rms(run(0.3));
    };
    for (const model of [MOS6581, MOS8580] as const) {
      const plain = level(model, PULSE);
      for (const wave of [TRIANGLE | SAWTOOTH, TRIANGLE | PULSE, SAWTOOTH | PULSE]) {
        expect(level(model, wave)).toBeGreaterThan(0);
        expect(level(model, wave)).toBeLessThan(0.75 * plain);
      }
    }
    for (const wave of [TRIANGLE | SAWTOOTH, SAWTOOTH | PULSE]) {
      expect(level(MOS6581, wave)).toBeLessThan(0.6 * level(MOS8580, wave));
    }
    // All three together are heard on the new chip only.
    expect(level(MOS6581, TRIANGLE | SAWTOOTH | PULSE)).toBeLessThan(0.001);
    expect(level(MOS8580, TRIANGLE | SAWTOOTH | PULSE)).toBeGreaterThan(0.005);
    // Triangle with pulse is the combination that the old chip plays at a useful level.
    expect(level(MOS6581, TRIANGLE | PULSE)).toBeGreaterThan(0.5 * level(MOS6581, TRIANGLE));
  });

  it('restarts a synced oscillator with its neighbour', () => {
    const { run, voice } = machine();
    // Voice 1 follows voice 3, which gives no sound of its own.
    voice(2, 110, 0);
    voice(0, 367, SAWTOOTH | SYNC | GATE);
    run(0.2);
    const heard = run(0.5);
    // The wave repeats at the pitch of the neighbour, whatever its own pitch is.
    expect(levelAt(heard, 110)).toBeGreaterThan(10 * levelAt(heard, 367));
    expect(levelAt(heard, 220)).toBeGreaterThan(10 * levelAt(heard, 367));
  });

  it('ring modulates a triangle with its neighbour', () => {
    const { run, voice } = machine();
    voice(2, 300, 0);
    voice(0, 440, TRIANGLE | RING | GATE);
    run(0.2);
    const ringed = run(0.5);
    // Sum and difference of the two pitches take the place of the pitch itself.
    expect(levelAt(ringed, 140)).toBeGreaterThan(3 * levelAt(ringed, 440));
    expect(levelAt(ringed, 740)).toBeGreaterThan(3 * levelAt(ringed, 440));
  });
});

describe('SID envelope', () => {
  /** Seconds until the envelope of voice 3 first reaches a level */
  const until = (chip: SidChip, done: (level: number) => boolean, limit = 30) => {
    const out = new Float32Array(1);
    for (let i = 0; i < limit * RATE; i++) {
      if (done(chip.read(ENV3))) return i / RATE;
      out[0] = 0;
      chip.render(out, 0, 1);
    }
    return Infinity;
  };

  it.each([
    [0, 0.002],
    [4, 0.038],
    [9, 0.25],
    [12, 1],
  ])('rises in the time of the data sheet at attack rate %i', (rate, seconds) => {
    const { chip, voice } = machine();
    voice(2, 440, TRIANGLE | GATE, { attackDecay: rate << 4, sustainRelease: 0xf0 });
    const heard = until(chip, (level) => level === 255);
    expect(heard).toBeCloseTo((255 * RATE_PERIODS[rate]) / PAL_CLOCK, 2);
    expect(heard / seconds).toBeGreaterThan(0.85);
    expect(heard / seconds).toBeLessThan(1.25);
  });

  it('falls to the sustain level and holds it, then releases to silence', () => {
    const { chip, run, voice } = machine();
    voice(2, 440, TRIANGLE | GATE, { attackDecay: 0x04, sustainRelease: 0x86 });
    until(chip, (level) => level === 255);
    const decay = until(chip, (level) => level === 0x88);
    // Rate 4 falls in 114 ms from top to bottom; the sustain level is above the bottom.
    expect(decay).toBeGreaterThan(0.01);
    expect(decay).toBeLessThan(0.114);
    run(0.5);
    expect(chip.read(ENV3)).toBe(0x88);
    expect(chip.quiet).toBe(false);
    chip.write(14 + CONTROL, TRIANGLE);
    const release = until(chip, (level) => level === 0);
    expect(release).toBeGreaterThan(0.05);
    expect(release).toBeLessThan(0.3);
    run(0.1);
    expect(chip.read(ENV3)).toBe(0);
    expect(chip.quiet).toBe(true);
  });

  it('slows the fall in steps, so that the tail is long', () => {
    const { chip, voice } = machine();
    voice(2, 440, TRIANGLE | GATE, { attackDecay: 0x00, sustainRelease: 0xf6 });
    until(chip, (level) => level === 255);
    chip.write(14 + CONTROL, TRIANGLE);
    const half = until(chip, (level) => level <= 128);
    const rest = until(chip, (level) => level === 0);
    // A straight line would take as long for each half.
    expect(rest).toBeGreaterThan(4 * half);
  });

  it('starts an attack late when the rate counter has passed the new rate', () => {
    const late = (prepare: (chip: SidChip) => void) => {
      const { chip, run, voice } = machine();
      // A slow release from the sustain level leaves the rate counter high.
      voice(2, 440, TRIANGLE | GATE, { attackDecay: 0x00, sustainRelease: 0x8e });
      until(chip, (level) => level === 0x88);
      chip.write(14 + CONTROL, TRIANGLE);
      run(0.008);
      prepare(chip);
      const before = chip.read(ENV3);
      chip.write(14 + CONTROL, TRIANGLE | GATE);
      return until(chip, (level) => level > before);
    };
    // The counter must wrap around its 15 bits before it meets the fast rate: about 33 ms.
    const bugged = late(() => {});
    expect(bugged).toBeGreaterThan(0.015);
    expect(bugged).toBeLessThan(0.034);
    // A hard restart lets the envelope run out at the fastest rate first, which parks the counter.
    const restarted = late((chip) => {
      chip.write(14 + ATTACK_DECAY, 0);
      chip.write(14 + SUSTAIN_RELEASE, 0);
      const out = new Float32Array(Math.round(0.04 * RATE));
      chip.render(out, 0, out.length);
    });
    expect(restarted).toBeLessThan(0.0005);
  });
});

describe('SID filter and output', () => {
  const sawThrough = (
    model: ChipModel,
    mode: number,
    cutoff: number,
    resonance = 0,
    routed = 1,
  ) => {
    const { chip, run, voice } = machine(model);
    chip.write(CUTOFF_LO, cutoff & 7);
    chip.write(CUTOFF_HI, cutoff >> 3);
    chip.write(RES_FILT, (resonance << 4) | routed);
    chip.write(MODE_VOL, mode | 15);
    voice(0, 110, SAWTOOTH | GATE);
    run(0.3);
    return run(0.5);
  };

  it('passes the lows, the band or the highs of a routed voice', () => {
    // 1 kHz on the 8580
    const cutoff = Math.round(((1000 - 30) * 2047) / 12_470);
    const open = sawThrough(MOS8580, LOW_PASS, cutoff, 0, 0);
    const low = sawThrough(MOS8580, LOW_PASS, cutoff);
    const band = sawThrough(MOS8580, BAND_PASS, cutoff);
    const high = sawThrough(MOS8580, HIGH_PASS, cutoff);
    const fundamental = 110.003;
    const overtone = 40 * fundamental;
    expect(decibels(levelAt(low, fundamental) / levelAt(open, fundamental))).toBeGreaterThan(-1);
    expect(decibels(levelAt(low, overtone) / levelAt(open, overtone))).toBeLessThan(-18);
    expect(decibels(levelAt(high, fundamental) / levelAt(open, fundamental))).toBeLessThan(-30);
    expect(decibels(levelAt(high, overtone) / levelAt(open, overtone))).toBeGreaterThan(-2);
    expect(decibels(levelAt(band, fundamental) / levelAt(open, fundamental))).toBeLessThan(-12);
    expect(decibels(levelAt(band, overtone) / levelAt(open, overtone))).toBeLessThan(-8);
    // A voice that is routed to the filter while no mode is selected is not heard at all.
    expect(peak(sawThrough(MOS8580, 0, cutoff))).toBe(0);
  });

  it('lifts the band at the cutoff with resonance, further on the 8580', () => {
    const lift = (model: ChipModel, cutoff: number, harmonic: number) => {
      const at = harmonic * 110.003;
      return decibels(
        levelAt(sawThrough(model, LOW_PASS, cutoff, 15), at) /
          levelAt(sawThrough(model, LOW_PASS, cutoff, 0), at),
      );
    };
    // 990 Hz, the ninth harmonic, on both chips
    const new8580 = lift(MOS8580, Math.round(((990 - 30) * 2047) / 12_470), 9);
    let cutoff6581 = 0;
    while (cutoffHertz(MOS6581, cutoff6581) < 990) cutoff6581++;
    const old6581 = lift(MOS6581, cutoff6581, 9);
    expect(old6581).toBeGreaterThan(1.5);
    expect(new8580).toBeGreaterThan(old6581 + 2);
    expect(new8580).toBeLessThan(14);
  });

  it('distorts in the filter of the 6581 and not in that of the 8580', () => {
    // A triangle has only odd harmonics. What the filter adds between them is its own.
    const even = (model: ChipModel) => {
      const { chip, run, voice } = machine(model);
      let cutoff = 0;
      while (cutoffHertz(model, cutoff) < 600) cutoff++;
      chip.write(CUTOFF_LO, cutoff & 7);
      chip.write(CUTOFF_HI, cutoff >> 3);
      chip.write(RES_FILT, 0xf1);
      chip.write(MODE_VOL, LOW_PASS | 15);
      voice(0, 110, TRIANGLE | GATE);
      run(0.3);
      const heard = run(0.5);
      return decibels(levelAt(heard, 220.006) / levelAt(heard, 110.003));
    };
    expect(even(MOS8580)).toBeLessThan(-55);
    expect(even(MOS6581)).toBeGreaterThan(-45);
  });

  it('follows the volume register and switches voice 3 off', () => {
    const level = (modeVolume: number) => {
      const { chip, run, voice } = machine();
      chip.write(MODE_VOL, modeVolume);
      voice(2, 440, TRIANGLE | GATE);
      run(0.2);
      return rms(run(0.2));
    };
    expect(level(15) / level(5)).toBeCloseTo(3, 1);
    expect(level(0)).toBe(0);
    expect(level(VOICE3_OFF | 15)).toBe(0);
  });

  it('keeps the offset of the 6581 out of the output and resamples without folding', () => {
    for (const model of [MOS6581, MOS8580] as const) {
      const { run, voice } = machine(model);
      voice(0, 440, TRIANGLE | GATE);
      run(0.5);
      const heard = run(0.5);
      const mean = heard.reduce((sum, sample) => sum + sample, 0) / heard.length;
      expect(Math.abs(mean)).toBeLessThan(0.002);
      expect(peak(heard)).toBeGreaterThan(0.2);
      expect(peak(heard)).toBeLessThan(0.45);
    }
    // A triangle at 3 kHz has harmonics far above half the output rate. None comes back down:
    // below the pitch there is only the hum of the chip's own clock, far under the tone.
    const { run, voice } = machine();
    voice(0, 3000, TRIANGLE | GATE);
    run(0.2);
    const high = run(0.5);
    const tone = levelAt(high, (frequencyRegister(3000) * PAL_CLOCK) / 2 ** 24);
    for (const hertz of [500, 1000, 1700, 2300]) {
      expect(decibels(levelAt(high, hertz) / tone)).toBeLessThan(-60);
    }
  });

  it('answers a register write within a third of a millisecond', () => {
    const { chip } = machine();
    expect(chip.latency).toBeGreaterThan(0);
    expect(chip.latency).toBeLessThan(0.00035);
    expect(new SidChip(44_100).latency).toBeLessThan(0.0007);
    expect(chip.innerRate).toBe(PAL_CLOCK / 4);
  });

  it('falls silent and starts clean after a reset', () => {
    const { chip, run, voice } = machine(MOS6581);
    voice(0, 440, SAWTOOTH | GATE);
    expect(peak(run(0.1))).toBeGreaterThan(0.1);
    chip.reset();
    expect(chip.quiet).toBe(true);
    expect(peak(run(0.1))).toBe(0);
    chip.setModel(MOS8580);
    chip.write(MODE_VOL, 15);
    voice(0, 440, SAWTOOTH | GATE);
    expect(peak(run(0.1))).toBeGreaterThan(0.1);
    chip.write(99, 1);
    chip.write(-1, 1);
  });
});
