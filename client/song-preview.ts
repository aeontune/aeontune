import { compileProject, DEFAULT_MASTER_GAIN } from '../shared/project.js';
import type { Project } from '../shared/project.js';
import { groupChannel } from '../shared/track-groups.js';
import { playAsMedia } from './audio-session.js';
import { loadEffects } from './effects/node.js';
import { decodeKit } from './drum-kit.js';
import type { Kit, Samples } from './drum-kit.js';
import { initialChannel } from './playback.js';
import { Transport } from './preview.js';
import { loadTb303 } from './tb303-node.js';

export type SongPreviewState =
  { mode: 'stopped'; error?: string } | { mode: 'loading' | 'playing'; tick: number };

/** Plays a song that is not open in the studio, with the sounds that it would have there. */
export class SongPreview {
  private context?: AudioContext;
  private transport?: Transport;
  private request = 0;
  private readonly kits = new Map<Kit, Samples>();

  constructor(private readonly report: (state: SongPreviewState) => void) {}

  /** Play from a tick to the end of the song. */
  async play(project: Project, start = 0) {
    this.silence();
    const request = this.request;
    this.report({ mode: 'loading', tick: start });
    try {
      playAsMedia();
      const clock = (this.context ??= new AudioContext());
      await clock.resume();
      const channels = project.tracks.map(initialChannel);
      const missing = new Set(channels.flatMap(({ kit }) => kit ?? []));
      for (const kit of this.kits.keys()) missing.delete(kit);
      // A synth engine that fails to load leaves its track on a plain oscillator.
      const engines = new Set(channels.flatMap(({ engine }) => engine?.engine ?? []));
      await Promise.all([
        loadTb303(clock),
        loadEffects(clock).catch(() => undefined),
        ...[...engines].map((engine) => engine.load(clock).catch(() => undefined)),
        ...[...missing].map(async (kit) => this.kits.set(kit, await decodeKit(kit, clock))),
      ]);
      if (request !== this.request) return;
      const song = compileProject(project);
      this.transport = new Transport(
        clock,
        song,
        { start, end: song.duration, loop: false },
        {
          channels,
          groups: project.groups?.map(groupChannel),
          master: project.masterGain ?? DEFAULT_MASTER_GAIN,
          kits: this.kits,
        },
        (tick) => this.report({ mode: 'playing', tick }),
        (error) => this.stop(error),
      );
      // A phone call or another app can take the audio away.
      clock.onstatechange = () => {
        if (clock.state !== 'running') this.stop();
      };
      this.transport.start();
    } catch {
      if (request === this.request)
        this.stop('Playback unavailable. Check the connection and audio settings, then retry.');
    }
  }

  stop(error?: string) {
    this.silence();
    this.report({ mode: 'stopped', error });
  }

  /** Stop for good, without a report. */
  dispose() {
    this.silence();
    void this.context?.close();
    this.context = undefined;
    this.kits.clear();
  }

  private silence() {
    this.request++;
    if (this.context) this.context.onstatechange = null;
    this.transport?.stop();
    this.transport = undefined;
  }
}
