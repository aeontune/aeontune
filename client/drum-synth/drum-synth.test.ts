import { describe, expect, it } from 'vitest';
import { chip, chipFrames, FRAME_RATE as CHIP_FRAME_RATE } from './chip.js';
import { downsample, PEAK, seeded, square } from './dsp.js';
import { clearRenders, isSynthKit, renderDrum, SYNTH_KITS } from './index.js';
import { FRAME_RATE as SID_FRAME_RATE, sid, sidDrums } from './sid.js';
import { centroid, dominant, likeness, pitch, rms, soundingTime, spectrum } from './spectrum.js';

const RATE = 48000;
const sounds = Object.entries(SYNTH_KITS).flatMap(([kit, kitSounds]) =>
  Object.keys(kitSounds).map((id) => [kit, id] as const),
);

describe('synthesised drum machines', () => {
  it('offers the eight kits with the sounds that the step editor starts with', () => {
    expect(Object.keys(SYNTH_KITS)).toEqual([
      'TR-808M',
      'CR-78',
      'TR-606',
      'Chip',
      'SID',
      'Hex',
      'Kohina',
      'GM',
    ]);
    for (const kit of Object.values(SYNTH_KITS))
      expect(Object.keys(kit)).toEqual(expect.arrayContaining(['BD', 'SD', 'CH', 'OH']));
    expect(Object.keys(SYNTH_KITS['CR-78']).sort()).toEqual(
      [
        'BD',
        'SD',
        'RS',
        'CH',
        'OH',
        'CY',
        'HB',
        'LB',
        'LC',
        'TB',
        'GU',
        'MA',
        'CB',
        'CL',
        'MB',
      ].sort(),
    );
    expect(Object.keys(SYNTH_KITS['TR-606']).sort()).toEqual(
      ['BD', 'SD', 'LT', 'HT', 'CH', 'OH', 'CY'].sort(),
    );
    expect(isSynthKit('TR-808')).toBe(false);
    expect(isSynthKit('toString')).toBe(false);
    expect(() => renderDrum('TR-808', 'BD', RATE)).toThrow(RangeError);
    expect(() => renderDrum('Chip', 'GU', RATE)).toThrow(RangeError);
  });

  describe.each([44100, 48000])('at %i Hz', (sampleRate) => {
    it.each(sounds)('renders %s %s as a clean one-shot', (kit, id) => {
      const samples = renderDrum(kit, id, sampleRate);
      let peak = 0;
      let sum = 0;
      for (const value of samples) {
        expect(Number.isFinite(value)).toBe(true);
        peak = Math.max(peak, Math.abs(value));
        sum += value;
      }
      // Loud enough to hear, and below full scale before the kit level
      expect(peak).toBeCloseTo(PEAK, 5);
      // The model of the TR-808 has the lengths of its recordings: its cymbal rings for 2.3 s,
      // which is longer and so quieter on average than a cymbal of the other kits.
      const recorded = kit === 'TR-808M' && id === 'CY';
      expect(rms(samples)).toBeGreaterThan(recorded ? 0.02 : 0.03);
      // No offset that would thump when the sound starts or stops
      expect(Math.abs(sum / samples.length)).toBeLessThan(0.002);
      // Starts from silence and ends in it
      expect(Math.abs(samples[0])).toBe(0);
      expect(Math.abs(samples[1])).toBeLessThan(0.05);
      const end = samples.subarray(samples.length - Math.round(sampleRate / 1000));
      expect(Math.max(...end.map(Math.abs))).toBeLessThan(0.002);
      // Hats stay short enough to choke each other, and nothing rings past a cymbal
      const time = samples.length / sampleRate;
      expect(time).toBeGreaterThan(0.04);
      expect(time).toBeLessThanOrEqual(recorded ? 2.5 : id === 'CH' || id === 'OH' ? 0.5 : 1.5);
    });
  });

  it('renders the same samples every time', () => {
    const first = sounds.map(([kit, id]) => Float32Array.from(renderDrum(kit, id, RATE)));
    expect(renderDrum('CR-78', 'SD', RATE)).toBe(renderDrum('CR-78', 'SD', RATE));
    clearRenders();
    sounds.forEach(([kit, id], index) => expect(renderDrum(kit, id, RATE)).toEqual(first[index]));
    const random = seeded(78);
    const again = seeded(78);
    const values = Array.from({ length: 100 }, random);
    expect(values).toEqual(Array.from({ length: 100 }, again));
    expect(new Set(values).size).toBe(100);
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
  });

  // The pitch where most of the energy is. Sounds that fall in pitch are given
  // the range that they fall through.
  it.each([
    ['CR-78', 'BD', 62, 70],
    ['CR-78', 'SD', 205, 225],
    ['CR-78', 'LC', 192, 208],
    ['CR-78', 'LB', 340, 360],
    ['CR-78', 'HB', 505, 535],
    ['CR-78', 'RS', 1700, 1800],
    ['CR-78', 'CL', 2400, 2500],
    ['CR-78', 'CB', 535, 825],
    ['TR-606', 'BD', 55, 70],
    ['TR-606', 'SD', 178, 192],
    ['TR-606', 'LT', 120, 140],
    ['TR-606', 'HT', 185, 215],
    ['Chip', 'BD', 50, 110],
    ['Chip', 'LT', 52, 147],
    ['Chip', 'MT', 70, 196],
    ['Chip', 'HT', 94, 262],
    ['Chip', 'RS', 1700, 1800],
    ['Chip', 'CB', 530, 810],
    ['Chip', 'CL', 2440, 2540],
    ['SID', 'BD', 42, 100],
    ['SID', 'LT', 50, 135],
    ['SID', 'MT', 70, 190],
    ['SID', 'HT', 100, 265],
    ['Hex', 'BD', 48, 75],
    ['Hex', 'LT', 80, 152],
    ['Hex', 'MT', 115, 216],
    ['Hex', 'HT', 160, 300],
    ['GM', 'BD', 48, 75],
    ['GM', 'LC', 192, 208],
    ['GM', 'MC', 290, 310],
    ['GM', 'HC', 305, 335],
    ['GM', 'TL', 340, 360],
    ['GM', 'TH', 505, 535],
    ['GM', 'AL', 775, 805],
    ['GM', 'AH', 1160, 1200],
    ['GM', 'WO', 740, 780],
    ['GM', 'WH', 1070, 1130],
    ['GM', 'WS', 2250, 2450],
    ['GM', 'MB', 4400, 4560],
    ['GM', 'TM', 4400, 4560],
  ] as const)('tunes %s %s between %i and %i Hz', (kit, id, low, high) => {
    const frequency = dominant(renderDrum(kit, id, RATE), RATE);
    expect(frequency).toBeGreaterThanOrEqual(low);
    expect(frequency).toBeLessThanOrEqual(high);
  });

  it('orders drums of one family by pitch', () => {
    const tuned = (kit: string, ...ids: string[]) =>
      ids.map((id) => dominant(renderDrum(kit, id, RATE), RATE));
    for (const frequencies of [
      tuned('CR-78', 'BD', 'LC', 'LB', 'HB', 'RS', 'CL'),
      tuned('TR-606', 'BD', 'LT', 'HT'),
      tuned('Chip', 'BD', 'LT', 'MT', 'HT'),
      tuned('SID', 'BD', 'LT', 'MT', 'HT'),
      tuned('Hex', 'BD', 'LT', 'MT', 'HT'),
      tuned('GM', 'BD', 'LT', 'MT', 'HT'),
      tuned('GM', 'LC', 'MC', 'HC', 'LB', 'HB'),
      tuned('GM', 'TL', 'TH', 'AL', 'AH'),
      tuned('GM', 'WO', 'WH'),
    ])
      expect(frequencies).toEqual([...frequencies].sort((a, b) => a - b));
  });

  it.each(Object.keys(SYNTH_KITS))('gives %s bright hats and a longer open one', (kit) => {
    const closed = renderDrum(kit, 'CH', RATE);
    const open = renderDrum(kit, 'OH', RATE);
    for (const hat of [closed, open]) {
      expect(centroid(hat, RATE)).toBeGreaterThan(5000);
      expect(centroid(hat, RATE)).toBeGreaterThan(2 * centroid(renderDrum(kit, 'SD', RATE), RATE));
    }
    expect(centroid(renderDrum(kit, 'BD', RATE), RATE)).toBeLessThan(600);
    expect(soundingTime(closed, RATE)).toBeLessThan(0.08);
    expect(soundingTime(open, RATE)).toBeGreaterThan(3 * soundingTime(closed, RATE));
    // The hats of the model of the TR-808 are as long as their recordings, which are 0.17 and 0.43 s.
    expect(open.length).toBeGreaterThan((kit === 'TR-808M' ? 2 : 3) * closed.length);
    expect(soundingTime(renderDrum(kit, 'CY', RATE), RATE)).toBeGreaterThan(
      2 * soundingTime(open, RATE),
    );
  });

  it('gives the GM kit the long and the short form of its paired sounds', () => {
    const time = (id: string) => soundingTime(renderDrum('GM', id, RATE), RATE);
    // Long and short whistle, long and short güiro, open and mute triangle and conga
    expect(time('WL')).toBeGreaterThan(3 * time('WS'));
    expect(time('GL')).toBeGreaterThan(1.5 * time('GU'));
    expect(time('MB')).toBeGreaterThan(5 * time('TM'));
    expect(time('MC')).toBeGreaterThan(2 * time('HC'));
    expect(time('QO')).toBeGreaterThan(2 * time('QM'));
    // The cuíca slides up in pitch, and further when it is open.
    const open = renderDrum('GM', 'QO', RATE);
    expect(pitch(open, RATE, 0.15, 0.25)).toBeGreaterThan(1.2 * pitch(open, RATE, 0, 0.03));
    // Cymbals are bright and long, the splash is the shortest and the Chinese one the darkest.
    const bright = (id: string) => centroid(renderDrum('GM', id, RATE), RATE);
    for (const id of ['CY', 'RD', 'SC', 'CC']) expect(bright(id)).toBeGreaterThan(3000);
    expect(bright('CC')).toBeLessThan(bright('SC'));
    expect(bright('CC')).toBeLessThan(bright('RD'));
    expect(time('SC')).toBeLessThan(time('CY'));
    expect(time('RD')).toBeGreaterThan(time('SC'));
    // A shaker and a rattle have no pitch but a place in the spectrum.
    expect(bright('CA')).toBeGreaterThan(6000);
    expect(bright('VS')).toBeGreaterThan(2000);
    expect(bright('VS')).toBeLessThan(5000);
  });

  it('keeps the square oscillators and the downsampling free of strong aliases', () => {
    // 9 kHz square at 48 kHz: its harmonics above 24 kHz would fold to 3, 15 and 21 kHz
    const samples = new Float32Array(1 << 14);
    const step = 9000 / RATE;
    for (let i = 0, phase = 0.1; i < samples.length; i++, phase = (phase + step) % 1)
      samples[i] = square(phase, step);
    const bins = spectrum(samples);
    const at = (frequency: number) => {
      const centre = Math.round((frequency / RATE) * 2 * bins.length);
      return Math.max(...bins.subarray(centre - 3, centre + 4));
    };
    expect(at(3000) / at(9000)).toBeLessThan(0.1);
    expect(Math.abs(samples.reduce((sum, value) => sum + value, 0) / samples.length)).toBeLessThan(
      0.01,
    );

    // A tone above the new Nyquist frequency is removed, one below it is kept
    const tone = (frequency: number) =>
      Float32Array.from({ length: 8192 }, (_, i) =>
        Math.sin((2 * Math.PI * frequency * i) / (4 * RATE)),
      );
    expect(rms(downsample(tone(30000), 4), 200, 1800)).toBeLessThan(0.003);
    expect(rms(downsample(tone(15000), 4), 200, 1800)).toBeCloseTo(Math.SQRT1_2, 2);
    expect(downsample(tone(1000), 2)).toHaveLength(4096);
  });
});

describe('Chip kit', () => {
  it('steps pitch once per 60 Hz frame to what the timer can play', () => {
    expect(CHIP_FRAME_RATE).toBe(60);
    const wanted = [880, 660, 440, 330];
    const samples = chip(
      RATE,
      wanted.map((triangle) => ({ triangle })),
    );
    wanted.forEach((frequency, frame) => {
      // Skip the edges of the frame, where the filters blur two pitches
      const from = (frame + 0.1) / 60;
      const to = (frame + 0.9) / 60;
      const timer = Math.round(1789773 / (32 * frequency));
      const played = pitch(samples, RATE, from, to);
      expect(played).toBeCloseTo(1789773 / (32 * timer), -1);
      expect(Math.abs(played - frequency) / frequency).toBeLessThan(0.02);
      // One pitch for the whole frame
      const half = (from + to) / 2;
      expect(pitch(samples, RATE, from, half)).toBeCloseTo(pitch(samples, RATE, half, to), -1);
    });
  });

  it('steps volume once per frame in sixteenths', () => {
    const volumes = [15, 12, 9, 6, 3, 1];
    const samples = chip(
      RATE,
      volumes.map((volume) => ({ noise: { period: 3, volume } })),
    );
    const frame = RATE / 60;
    const level = (index: number, from: number, to: number) =>
      rms(samples, Math.round((index + from) * frame), Math.round((index + to) * frame));
    const loudest = level(0, 0.1, 0.9);
    volumes.forEach((volume, index) => {
      expect(level(index, 0.1, 0.9) / loudest).toBeCloseTo(volume / 15, 1);
      expect(level(index, 0.1, 0.5) / level(index, 0.5, 0.9)).toBeCloseTo(1, 0);
    });
    // Every table of the kit uses whole volumes from 0 to 15
    for (const frames of Object.values(chipFrames))
      for (const { noise, pulse, pulse2 } of frames)
        for (const channel of [noise, pulse, pulse2])
          if (channel) {
            expect(Number.isInteger(channel.volume)).toBe(true);
            expect(channel.volume).toBeGreaterThanOrEqual(0);
            expect(channel.volume).toBeLessThanOrEqual(15);
          }
  });

  it('makes hiss in the long mode of the shift register and a buzz in the short one', () => {
    const noise = (short: boolean) =>
      chip(
        RATE,
        Array.from({ length: 12 }, () => ({ noise: { period: 2, volume: 15, short } })),
      );
    const peakiness = (samples: Float32Array) => {
      const bins = spectrum(samples).subarray(40);
      return Math.max(...bins) / (bins.reduce((sum, value) => sum + value, 0) / bins.length);
    };
    // The short mode repeats every 93 steps of 16 CPU cycles, so it has a pitch
    const buzz = noise(true);
    const fundamental = 1789773 / (16 * 93);
    const harmonic = dominant(buzz, RATE, 500) / fundamental;
    expect(Math.abs(harmonic - Math.round(harmonic))).toBeLessThan(0.02);
    expect(peakiness(buzz)).toBeGreaterThan(5 * peakiness(noise(false)));
    expect(chipFrames.RD.every((frame) => frame.noise?.short)).toBe(true);
    expect(chipFrames.SD.some((frame) => frame.noise?.short)).toBe(false);
  });
});

describe('SID kit', () => {
  it('switches waveform and pitch once per 50 Hz frame', () => {
    expect(SID_FRAME_RATE).toBe(50);
    const samples = sid(RATE, {
      frames: [
        { wave: 'noise', frequency: 3000 },
        { wave: 'pulse', frequency: 400, width: 0.5 },
        { wave: 'triangle', frequency: 300 },
        { wave: 'pulse', frequency: 200 },
      ],
      decay: 0,
      sustain: 15,
      tail: 0.05,
    });
    const frame = (index: number) =>
      samples.subarray(((index + 0.1) * RATE) / 50, ((index + 0.9) * RATE) / 50);
    expect(centroid(frame(0), RATE)).toBeGreaterThan(4000);
    [400, 300, 200].forEach((frequency, index) => {
      expect(pitch(samples, RATE, (index + 1.1) / 50, (index + 1.9) / 50)).toBeCloseTo(
        frequency,
        -1,
      );
    });
    // A pulse wave is brighter than a triangle wave of a similar pitch
    expect(centroid(frame(1), RATE)).toBeGreaterThan(2 * centroid(frame(2), RATE));
    // Every drum of the kit starts with the stick: one frame of noise, or a noise sound
    for (const id of ['BD', 'SD', 'LT', 'MT', 'HT', 'RS'])
      expect(sidDrums[id].frames.map(({ wave }) => wave).slice(0, 2)).toEqual(['noise', 'pulse']);
  });

  it('lets the envelope fall fast at first and slowly at the end', () => {
    const samples = sid(RATE, {
      frames: Array.from({ length: 20 }, () => ({ wave: 'pulse', frequency: 500, width: 0.5 })),
      decay: 9,
      tail: 0.4,
    });
    const level = (time: number) =>
      rms(samples, Math.round(time * RATE), Math.round((time + 0.01) * RATE));
    // Rate 9 falls from 255 to 93 in 0.16 s and takes 0.59 s more to reach zero
    expect(level(0.16) / level(0.01)).toBeCloseTo(93 / 255, 1);
    expect(level(0.45) / level(0.01)).toBeGreaterThan(0.02);
    expect(level(0.45) / level(0.01)).toBeLessThan(0.08);
    expect(level(0.78)).toBeLessThan(0.001);
  });

  it('sounds unlike the Chip kit', () => {
    const shared = Object.keys(SYNTH_KITS.SID).filter((id) => SYNTH_KITS.Chip[id]);
    expect(shared.length).toBeGreaterThanOrEqual(10);
    for (const id of shared) {
      const sound = renderDrum('SID', id, RATE);
      expect(likeness(sound, sound, RATE)).toBeCloseTo(1, 6);
      expect(likeness(sound, renderDrum('Chip', id, RATE), RATE)).toBeLessThan(0.9);
    }
    // The SID kick is a filtered pulse wave with a buzz that the triangle of the Chip kick lacks
    expect(centroid(renderDrum('SID', 'BD', RATE), RATE)).toBeGreaterThan(
      2 * centroid(renderDrum('Chip', 'BD', RATE), RATE),
    );
  });
});

describe('render time', () => {
  it('renders every sound of every kit well within a second', () => {
    clearRenders();
    const start = performance.now();
    for (const [kit, id] of sounds) renderDrum(kit, id, RATE);
    // About 0.1 s on a 2020s laptop. The bound only catches a change that makes loading slow.
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
