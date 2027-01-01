import { describe, expect, it } from 'vitest';
import {
  automationValue,
  holdPoint,
  holdsAt,
  laneOfPan,
  linePoints,
  moveAutomationPoint,
  panOfLane,
  putAutomationPoint,
  recordAutomation,
  recordSteps,
  simplifyAutomation,
  steppedValue,
} from './automation.js';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import {
  applyProjectEdit,
  commitProjectEdit,
  createProjectHistory,
  undoProjectEdit,
} from './project-edits.js';
import {
  compileProject,
  DEFAULT_TRACK_FILTER,
  parseProjectJson,
  serializeProject,
  validateProject,
} from './project.js';
import type { Pattern, Project, TrackAutomation } from './project.js';

describe('timeline patterns and track automation', () => {
  const song = composeProject(DEFAULT_BRIEF, 'timeline-fixture');
  const bass = song.tracks[3];
  const clip = song.clips.find((clip) => clip.trackId === bass.id)!;

  it('renames a track without changing clip references and supports undo', () => {
    const edited = commitProjectEdit(createProjectHistory(song), {
      type: 'rename-track',
      trackId: bass.id,
      name: 'Warehouse bass',
      expectedRevision: song.revisionId,
    });
    expect(edited.current.tracks[3].name).toBe('Warehouse bass');
    expect(edited.current.clips).toEqual(song.clips);
    expect(undoProjectEdit(edited, edited.current.revisionId).current.tracks[3].name).toBe(
      bass.name,
    );
    const locked = applyProjectEdit(song, {
      type: 'set-track-lock',
      trackId: bass.id,
      locked: true,
      expectedRevision: song.revisionId,
    });
    expect(() =>
      applyProjectEdit(locked, {
        type: 'rename-track',
        trackId: bass.id,
        name: 'New',
        expectedRevision: locked.revisionId,
      }),
    ).toThrow(/locked track/);
  });

  it('round-trips saved sounds and automation and undoes a recording', () => {
    const history = createProjectHistory(song);
    const sound = commitProjectEdit(history, {
      type: 'set-track-sound',
      trackId: bass.id,
      presetId: 'acid',
      expectedRevision: song.revisionId,
    });
    const automation = {
      cutoff: [
        { tick: 120, value: 0.2 },
        { tick: 480, value: 0.75 },
      ],
    };
    const recorded = commitProjectEdit(sound, {
      type: 'set-track-automation',
      trackId: bass.id,
      automation,
      expectedRevision: sound.current.revisionId,
    });
    const parsed = validateProject(JSON.parse(JSON.stringify(recorded.current)));
    expect(parsed.tracks[3]).toMatchObject({ presetId: 'acid', automation });
    expect(
      undoProjectEdit(recorded, recorded.current.revisionId).current.tracks[3].automation,
    ).toBeUndefined();
    expect(() =>
      validateProject({
        ...parsed,
        tracks: [
          {
            ...bass,
            automation: {
              cutoff: [
                { tick: 2, value: 0 },
                { tick: 2, value: 1 },
              ],
            },
          },
          ...parsed.tracks.filter((track) => track.id !== bass.id),
        ],
      }),
    ).toThrow('automation tick');
  });

  it('saves volume and pan lanes on tracks of notes and of audio, with undo', () => {
    const audio = applyProjectEdit(song, {
      type: 'add-track',
      expectedRevision: song.revisionId,
      track: {
        ...bass,
        id: 'voice',
        name: 'Voice',
        kind: 'audio',
        role: 'audio',
        presetId: 'audio',
        editor: undefined,
        automation: undefined,
      },
    });
    const added = audio.tracks.at(-1)!;
    expect(added.kind).toBe('audio');
    const automation = {
      volume: [
        { tick: 0, value: 0 },
        { tick: 960, value: 0.8 },
      ],
      pan: [{ tick: 480, value: laneOfPan(-0.5) }],
    };
    for (const { id } of [bass, added]) {
      const set = (automation: TrackAutomation, expectedRevision = audio.revisionId) =>
        ({ type: 'set-track-automation', trackId: id, automation, expectedRevision }) as const;
      const before = createProjectHistory(audio);
      const edited = commitProjectEdit(before, set(automation));
      const track = (project: Project) => project.tracks.find((track) => track.id === id)!;
      const reopened = parseProjectJson(serializeProject(edited.current));
      expect(reopened.schemaVersion).toBe(audio.schemaVersion);
      expect(track(reopened).automation).toEqual(automation);
      // The lanes leave the fader and the pan of the track as they are.
      expect(track(reopened)).toMatchObject({ gain: track(audio).gain, pan: track(audio).pan });
      const undone = undoProjectEdit(edited, edited.current.revisionId).current;
      expect(track(undone)).toEqual(track(audio));

      for (const volume of [
        [{ tick: 0, value: 1.01 }],
        [{ tick: 0.5, value: 1 }],
        [{ tick: audio.durationTicks, value: 1 }],
        [
          { tick: 9, value: 1 },
          { tick: 9, value: 0 },
        ],
      ])
        expect(() => applyProjectEdit(audio, set({ volume }))).toThrow(/automation/);
      const locked = applyProjectEdit(audio, {
        type: 'set-track-lock',
        trackId: id,
        locked: true,
        expectedRevision: audio.revisionId,
      });
      expect(() => applyProjectEdit(locked, set(automation, locked.revisionId))).toThrow(
        /locked track/,
      );
    }
    for (let pan = -100; pan <= 100; pan++) expect(panOfLane(laneOfPan(pan / 100))).toBe(pan / 100);
  });

  it('switches the filter on together with a recording', () => {
    const automation = { cutoff: [{ tick: 0, value: 0.4 }] };
    const filter = { ...DEFAULT_TRACK_FILTER, enabled: true };
    const recorded = commitProjectEdit(createProjectHistory(song), {
      type: 'set-track-automation',
      trackId: bass.id,
      automation,
      filter,
      expectedRevision: song.revisionId,
    });
    expect(recorded.current.tracks[3]).toMatchObject({ automation, filter });
    const undone = undoProjectEdit(recorded, recorded.current.revisionId).current.tracks[3];
    expect(undone.automation).toEqual(bass.automation);
    expect(undone.filter).toEqual(bass.filter);
  });

  it('rejects cross-type placements and changes to locked tracks', () => {
    const pattern: Pattern = { id: 'test-mono', type: 'mono', lengthTicks: 480, notes: [] };
    expect(() =>
      applyProjectEdit(song, {
        type: 'add-clip',
        expectedRevision: song.revisionId,
        pattern,
        clip: {
          ...clip,
          id: 'test-placement',
          patternId: pattern.id,
          trackId: song.tracks[0].id,
        },
      }),
    ).toThrow('pattern and track type');
    const locked = applyProjectEdit(song, {
      type: 'set-track-lock',
      trackId: bass.id,
      locked: true,
      expectedRevision: song.revisionId,
    });
    expect(() =>
      applyProjectEdit(locked, {
        type: 'set-track-automation',
        trackId: bass.id,
        automation: {},
        expectedRevision: locked.revisionId,
      }),
    ).toThrow(/locked track/);
  });

  it('compiles mono notes with no overlap without rewriting their source', () => {
    const pattern: Pattern = {
      id: 'test-mono',
      type: 'mono',
      lengthTicks: 480,
      notes: [
        {
          id: 'note-left',
          pitch: 40,
          velocity: 100,
          origin: 'user',
          locked: false,
          startTick: 0,
          durationTicks: 240,
        },
        {
          id: 'note-right',
          pitch: 45,
          velocity: 100,
          origin: 'user',
          locked: false,
          startTick: 120,
          durationTicks: 240,
        },
      ],
    };
    const edited = validateProject({
      ...song,
      patterns: [pattern],
      clips: [
        {
          ...clip,
          startTick: 0,
          patternId: pattern.id,
          durationTicks: 480,
          repeat: false,
          transpose: 0,
        },
      ],
    });
    expect(
      compileProject(edited).tracks[3].notes.map((n) => [n.pitch, n.duration, n.slideFrom]),
    ).toEqual([
      [40, 120, undefined],
      [45, 240, 40],
    ]);
    expect(edited.patterns[0].notes[0].durationTicks).toBe(240);
  });

  it('adds, replaces and moves points in order', () => {
    const lane = [
      { tick: 100, value: 0.1 },
      { tick: 200, value: 0.2 },
    ];
    expect(putAutomationPoint(lane, { tick: 150, value: 1 }).map(({ tick }) => tick)).toEqual([
      100, 150, 200,
    ]);
    expect(putAutomationPoint(lane, { tick: 200, value: 1 })).toEqual([
      lane[0],
      { tick: 200, value: 1 },
    ]);
    expect(putAutomationPoint([], lane[0])).toEqual([lane[0]]);
    expect(moveAutomationPoint(lane, 0, { tick: 900, value: 0.5 }, 1000)[0]).toEqual({
      tick: 199,
      value: 0.5,
    });
    expect(moveAutomationPoint(lane, 1, { tick: 5000, value: 0 }, 1000)[1].tick).toBe(999);
    expect(moveAutomationPoint(lane, 0, { tick: -5, value: 0 }, 1000)[0].tick).toBe(0);
  });

  it('holds a value and jumps in the last tick before the next point', () => {
    const steps = [
      { tick: 100, value: 0.2, hold: true as const },
      { tick: 200, value: 0.8, hold: true as const },
      { tick: 201, value: 0.4 },
      { tick: 301, value: 0.6 },
    ];
    const at = (tick: number) => automationValue(steps, tick, 0);
    expect([99, 100, 150, 199, 200, 201, 251].map(at)).toEqual([0, 0.2, 0.2, 0.2, 0.8, 0.4, 0.5]);
    expect(at(199.5)).toBeCloseTo(0.5);
    // What the audio clock gets is the pair of points that wrote a step before.
    expect(linePoints(steps)).toEqual([
      { tick: 100, value: 0.2 },
      { tick: 199, value: 0.2 },
      { tick: 200, value: 0.8 },
      { tick: 201, value: 0.4 },
      { tick: 301, value: 0.6 },
    ]);
    for (let tick = 90; tick < 320; tick += 0.25)
      expect(automationValue(linePoints(steps), tick, 0)).toBeCloseTo(at(tick), 12);
    expect(linePoints(steps)).toBe(linePoints(steps));
    const lines = steps.map(({ tick, value }) => ({ tick, value }));
    expect(linePoints(lines)).toBe(lines);
    // The last point holds anyway.
    expect(linePoints([steps[0]])).toEqual([{ tick: 100, value: 0.2 }]);
  });

  it('keeps holding when a point moves, and turns it on and off', () => {
    const steps = [
      { tick: 0, value: 0.2, hold: true as const },
      { tick: 200, value: 0.8 },
    ];
    expect(moveAutomationPoint(steps, 0, { tick: 50, value: 0.3 }, 1000)[0]).toEqual({
      tick: 50,
      value: 0.3,
      hold: true,
    });
    expect(holdPoint(steps, 1, true)[1]).toEqual({ tick: 200, value: 0.8, hold: true });
    expect(holdPoint(steps, 0, false)).toEqual([{ tick: 0, value: 0.2 }, steps[1]]);
    expect([holdsAt(steps, -1), holdsAt(steps, 120), holdsAt(steps, 200)]).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('thins a sweep without changing its shape', () => {
    const sweep = Array.from({ length: 101 }, (_, index) => ({
      tick: index * 10,
      value: Math.round(50 + 50 * Math.sin(index / 16)) / 100,
    }));
    const thin = simplifyAutomation(sweep, 0.01);
    expect(thin.length).toBeLessThan(30);
    for (const { tick, value } of sweep)
      expect(Math.abs(automationValue(thin, tick, 0) - value)).toBeLessThanOrEqual(0.0101);
    expect(simplifyAutomation([], 0.01)).toEqual([]);
    expect(simplifyAutomation(sweep.slice(0, 1), 0.01)).toHaveLength(1);
  });

  describe('recording', () => {
    const options = { range: { start: 0, end: 1000 }, duration: 2000, base: 0.5, ramp: 60 };
    const lane = [
      { tick: 0, value: 0 },
      { tick: 500, value: 0.9 },
      { tick: 1000, value: 1 },
    ];
    const at = (tick: number, value: number, cycle = 0) => ({ tick, value, cycle });

    it('replaces only the part that was held', () => {
      const next = recordAutomation(
        lane,
        [at(400, 0.2), at(440, 0.3)],
        { cycle: 0, tick: 600 },
        options,
      );
      expect(next.some(({ value }) => value === 0.9)).toBe(false);
      expect(automationValue(next, 420, 1)).toBeCloseTo(0.25);
      expect(automationValue(next, 600, 1)).toBe(0.3);
      for (const tick of [200, 399, 601, 800, 1500])
        expect(automationValue(next, tick, 1)).toBeCloseTo(automationValue(lane, tick, 1));
    });

    it('holds a still control instead of gliding to its next value', () => {
      const next = recordAutomation(
        [],
        [at(100, 0.2), at(500, 0.8)],
        { cycle: 0, tick: 510 },
        options,
      );
      expect(automationValue(next, 490, 1)).toBeCloseTo(0.2);
      expect(automationValue(next, 500, 1)).toBe(0.8);
      expect(automationValue(next, 50, 0.5)).toBe(0.5);
      expect(automationValue(next, 1800, 1)).toBe(0.5);
    });

    it('leaves the rest of a held value flat', () => {
      const steps = [
        { tick: 0, value: 0.2, hold: true as const },
        { tick: 1000, value: 0.8 },
      ];
      const recorded = recordAutomation(
        steps,
        [
          { cycle: 0, tick: 300, value: 0.5 },
          { cycle: 0, tick: 320, value: 0.6 },
        ],
        { cycle: 0, tick: 400 },
        options,
      );
      for (const tick of [0, 200, 299, 401, 700, 999])
        expect(automationValue(recorded, tick, 0)).toBe(0.2);
      expect(automationValue(recorded, 400, 0)).toBe(0.6);
      expect(automationValue(recorded, 1000, 0)).toBe(0.8);
    });

    it('continues over the loop boundary and covers a full pass', () => {
      const wrapped = recordAutomation(lane, [at(900, 0.3)], { cycle: 1, tick: 100 }, options);
      expect(automationValue(wrapped, 950, 1)).toBe(0.3);
      expect(automationValue(wrapped, 50, 1)).toBe(0.3);
      expect(automationValue(wrapped, 500, 1)).toBeCloseTo(0.9);
      expect(automationValue(wrapped, 1500, 0)).toBe(1);
      const full = recordAutomation(lane, [at(900, 0.3)], { cycle: 3, tick: 100 }, options);
      expect(automationValue(full, 500, 1)).toBe(0.3);
      const ticks = full.map(({ tick }) => tick);
      expect(ticks).toEqual([...new Set(ticks)].sort((a, b) => a - b));
    });
  });

  describe('of a switch', () => {
    const lane = [
      { tick: 100, value: 2 },
      { tick: 300, value: 5 },
    ];
    const at = (tick: number, value: number, cycle = 0) => ({ cycle, tick, value });

    it('holds a value from its point to the next one', () => {
      expect([0, 99, 100, 299, 300, 9999].map((tick) => steppedValue(lane, tick, 1))).toEqual([
        1, 1, 2, 2, 5, 5,
      ]);
      expect(steppedValue([], 10, 3)).toBe(3);
    });

    it('records turns on the grid and replaces what is between them', () => {
      const options = { grid: 120, end: 960 };
      expect(recordSteps(lane, [at(130, 3), at(350, 4)], options)).toEqual([
        { tick: 100, value: 2 },
        { tick: 120, value: 3 },
        { tick: 360, value: 4 },
      ]);
      // A turn right before the end stays inside the range, and the last of two on a line counts.
      expect(recordSteps([], [at(910, 1), at(950, 2)], options)).toEqual([{ tick: 840, value: 2 }]);
    });

    it('keeps the points of a pass that the turns did not cover', () => {
      expect(recordSteps(lane, [at(720, 6), at(0, 1, 1)], { grid: 120, end: 960 })).toEqual([
        { tick: 0, value: 1 },
        ...lane,
        { tick: 720, value: 6 },
      ]);
    });
  });
});
