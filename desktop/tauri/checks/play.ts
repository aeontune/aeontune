import { decodeKit } from '../../../client/drum-kit.js';
import type { Kit, Samples } from '../../../client/drum-kit.js';
import { loadEffects } from '../../../client/effects/node.js';
import { engines } from '../../../client/engines/registry.js';
import { loadHiisi } from '../../../client/hiisi-node.js';
import { initialChannel } from '../../../client/playback.js';
import { Transport } from '../../../client/preview.js';
import { compileProject } from '../../../shared/project.js';
import { openProjectFile } from '../../../shared/project-file.js';
import { log, project, showWindow } from './app.js';
import type { CheckJob } from './app.js';

/** So quiet that nobody hears it, and not silence, which WebKit could treat as no playback */
const QUIET = 1e-4;
/** What playback queues ahead while the page is shown, in milliseconds */
const AHEAD = 180;

/**
 * Plays a song in a loop, first with the window shown and then hidden. It reports the longest time
 * between two rounds of the timer, the notes that came too late and how far the audio clock fell
 * behind, which is what a stalled audio thread does.
 */
export async function play({ shownSeconds = 20, hiddenSeconds = 600 }: CheckJob) {
  const { project: song } = await openProjectFile(new Blob([await project()]));
  const arrangement = compileProject(song);
  const context = new AudioContext();
  await context.resume();
  await Promise.all([
    loadHiisi(context),
    loadEffects(context),
    ...engines.map((engine) => engine.load(context)),
  ]);
  const channels = song.tracks.map(initialChannel);
  const kits = new Map<Kit, Samples>();
  for (const { kit } of channels)
    if (kit && !kits.has(kit)) kits.set(kit, await decodeKit(kit, context));

  let late = 0;
  const player = Transport.prototype as unknown as { catchUp: (...all: unknown[]) => void };
  const { catchUp } = player;
  player.catchUp = function (...all) {
    late++;
    return catchUp.apply(this, all);
  };
  let stopped: string | undefined;
  const transport = new Transport(
    context,
    arrangement,
    { start: 0, end: arrangement.duration, loop: true },
    { channels, groups: song.groups, master: QUIET, kits },
    () => {},
    (error) => (stopped = error ?? 'ended'),
  );
  transport.start();

  let last = performance.now();
  let longest = 0;
  let overAhead = 0;
  setInterval(() => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    if (now - last > AHEAD) overAhead++;
    last = now;
  }, 30);

  async function measure(phase: string, seconds: number) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    [longest, overAhead, late] = [0, 0, 0];
    const [clock, time] = [context.currentTime, performance.now()];
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    const passed = (performance.now() - time) / 1000;
    await log({
      phase,
      seconds: Math.round(passed),
      hidden: document.hidden,
      context: context.state,
      longestGapMs: Math.round(longest),
      gapsOver180Ms: overAhead,
      lateNotes: late,
      clockBehindMs: Math.round((passed - (context.currentTime - clock)) * 1000),
      stopped,
    });
  }

  await showWindow(true);
  await measure('shown', shownSeconds);
  await showWindow(false);
  await measure('hidden', hiddenSeconds);
  transport.stop();
}
