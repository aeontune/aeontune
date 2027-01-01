import { describe, expect, it } from 'vitest';
import { MIDI_INSTRUMENT_ID } from '../../../shared/midi-instrument.js';
import type { ProjectTrack } from '../../../shared/project.js';
import { midiStatus } from '../../midi-io/midi-panel.js';
import { midiSound } from '../../midi-io/track.js';
import type { Channel } from '../../preview.js';
import { badgeOf } from '../../rack/badge.js';
import { moduleKind, moduleModel } from '../../rack/instrument-rack.js';
import { engineValues } from '../engine.js';
import { engineOf, engines } from '../registry.js';
import midi from './engine.js';

const track = (
  id: string,
  channel: number,
  presetId: string | null,
  patch?: ProjectTrack['patch'],
) => ({ id, channel, presetId, patch }) as ProjectTrack;

describe('MIDI instrument', () => {
  it('is an instrument of the studio, listed after the synths', () => {
    expect(midi).toMatchObject({ id: 'midi', label: 'MIDI' });
    expect(engineOf(MIDI_INSTRUMENT_ID)).toBe(midi);
    expect(engines.at(-1)).toBe(midi);
    expect(midi.programs).toHaveLength(1);
    expect(engineValues(midi, { program: 'external', values: { channel: 40 } })).toEqual({
      channel: 16,
    });
    // It makes no changes to the notes: no arpeggio and no mono glide.
    expect(midi.arpeggio).toBeUndefined();
    expect(midi.monophonic).toBeUndefined();
  });

  it('loads nothing, so it never keeps other tracks from playing', async () => {
    await expect(midi.load({} as BaseAudioContext)).resolves.toBeUndefined();
  });

  it('plays melodic and drum tracks, each with its channel and a slot for its ports', () => {
    const bass = track('bass', 2, 'midi');
    const drums = track('drums', 9, 'midi', { program: 'external', values: { channel: 12 } });
    const sound = midiSound(bass)!;
    expect(sound.engine?.engine).toBe(midi);
    expect(sound.engine?.values.channel).toBe(3);
    // A drum track gives up its drum machine for the external gear.
    expect(midiSound(drums)).toMatchObject({ kit: undefined, engine: { values: { channel: 12 } } });
    expect('kit' in midiSound(drums)!).toBe(true);
    expect(midiSound(drums)!.engine!.values.slot).not.toBe(sound.engine!.values.slot);
    // The same track keeps its values, so playback does not turn its voice for nothing.
    expect(midiSound(bass)!.engine!.values).toBe(sound.engine!.values);
    expect(midiSound(track('lead', 1, 'otava'))).toBeUndefined();
    expect(midiSound(track('kit', 9, 'tr-909'))).toBeUndefined();
  });

  it('has a module and a badge of its own in the rack, on a drum track too', () => {
    const drums = track('drums', 9, 'midi');
    const channel = { preset: 'pluck', ...midiSound(drums) } as Channel;
    expect(moduleKind(drums, channel)).toBe('midi');
    expect(moduleModel(drums, channel)).toEqual({ id: 'midi', name: 'MIDI' });
    expect(badgeOf('midi')).toBe('socket');
    const kit = track('kit', 9, 'tr-909');
    expect(moduleKind(kit, { preset: 'pluck', kit: 'tr-909' } as Channel)).toBe('drums');
  });
});

describe('status of a MIDI module', () => {
  const synth = { id: 'out-1', name: 'Synth' };
  const keys = { id: 'in-1', name: 'Keys' };
  const none = { output: null, input: null, omni: false };
  const state = (status: Parameters<typeof midiStatus>[0]['status']) => ({
    status,
    outputs: [synth],
    inputs: [keys],
  });

  it('explains a browser without Web MIDI, a refusal and a failure', () => {
    expect(midiStatus(state('unsupported'), none, 1)).toMatchObject({
      text: expect.stringContaining('no Web MIDI') as string,
      problem: true,
    });
    expect(midiStatus(state('denied'), none, 1)).toMatchObject({
      text: expect.stringContaining('blocked') as string,
      problem: true,
    });
    expect(midiStatus(state('failed'), none, 1).problem).toBe(true);
    expect(midiStatus(state('idle'), none, 1).problem).toBe(false);
    expect(midiStatus(state('pending'), none, 1).text).toContain('Waiting');
  });

  it('names the output, the channel and the input of a connected track', () => {
    expect(midiStatus(state('ready'), none, 1).text).toContain('Choose an output');
    expect(midiStatus(state('ready'), { ...none, output: synth }, 10)).toEqual({
      text: 'Sends to Synth on channel 10.',
      problem: false,
    });
    expect(midiStatus(state('ready'), { output: synth, input: keys, omni: true }, 3).text).toBe(
      'Sends to Synth on channel 3. Plays Keys through from every channel.',
    );
    const away = midiStatus(
      state('ready'),
      { output: { id: 'x', name: 'Bass station' }, input: { id: 'y', name: 'Pads' }, omni: false },
      1,
    );
    expect(away).toEqual({
      text: 'Bass station is not connected. It is used again when it returns. Pads is not connected.',
      problem: true,
    });
  });
});
