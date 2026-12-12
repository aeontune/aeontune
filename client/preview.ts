import type { CompiledArrangement } from '../shared/project.js';

export async function playExcerpt(
  song: CompiledArrangement,
  from = song.sections[1]?.tick ?? song.sections[0]?.tick ?? 0,
): Promise<() => void> {
  const context = new AudioContext();
  try {
    await context.resume();
    const secondsPerTick = 60 / song.bpm / song.ppq;
    const to = Math.min(from + 16 * song.ppq, song.duration);
    const start = context.currentTime + 0.1;
    const master = context.createGain();
    master.gain.value = 0.17;
    master.connect(context.destination);
    let scheduledNotes = 0;
    for (const track of song.tracks) {
      for (const note of track.notes) {
        if (note.tick < from || note.tick >= to) continue;
        scheduledNotes++;
        if (scheduledNotes > 2048) throw new Error('Too many notes for browser audition.');
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const when = start + (note.tick - from) * secondsPerTick;
        const duration = Math.min(note.duration, to - note.tick) * secondsPerTick;
        oscillator.type = track.channel === 9 ? 'sine' : track.id === 'bass' ? 'triangle' : 'sine';
        oscillator.frequency.value =
          track.channel === 9
            ? note.pitch === 35 || note.pitch === 36
              ? 65
              : [38, 39, 40].includes(note.pitch)
                ? 210
                : 2500
            : 440 * 2 ** ((note.pitch - 69) / 12);
        gain.gain.setValueAtTime(0.001, when);
        gain.gain.linearRampToValueAtTime(
          (note.velocity / 127) * 0.24,
          when + Math.min(0.008, duration / 3),
        );
        gain.gain.exponentialRampToValueAtTime(0.001, when + duration);
        oscillator.connect(gain).connect(master);
        oscillator.start(when);
        oscillator.stop(when + duration + 0.005);
      }
    }
    const close = () => {
      if (context.state !== 'closed') void context.close();
    };
    const timer = window.setTimeout(close, (to - from) * secondsPerTick * 1000 + 300);
    return () => {
      window.clearTimeout(timer);
      close();
    };
  } catch (error) {
    await context.close();
    throw error;
  }
}
