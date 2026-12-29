import { useMemo } from 'react';
import type { SongProposal } from '../shared/ai-song.js';
import { arrangeSections, composeProject } from '../shared/music.js';
import { rangeChords } from '../shared/range-edits.js';
import { chordNames, PITCH_NAMES } from './editor-controls.js';

/** What a proposed song would be, before it becomes a project */
export function SongOutline({ proposal: { plan, summary } }: { proposal: SongProposal }) {
  const chords = useMemo(() => {
    const project = composeProject(plan, 'outline');
    return chordNames(rangeChords(project, { startTick: 0, durationTicks: project.ppq * 16 }));
  }, [plan]);
  const sections = arrangeSections(plan);
  const bars = sections.reduce((sum, section) => sum + section.bars, 0);
  const seconds = Math.round((bars * 4 * 60) / plan.bpm);
  return (
    <section className="song-outline" aria-labelledby="song-outline-title">
      <h3 id="song-outline-title">{plan.title}</h3>
      <p role="status">{summary}</p>
      <p>
        {plan.bpm} BPM, {PITCH_NAMES[plan.root]} {plan.mode}, {bars} bars,{' '}
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}. Chords{' '}
        <strong>{chords}</strong>
      </p>
      <ol>
        {sections.map((section, index) => (
          <li key={index} style={{ flexGrow: section.bars }}>
            <strong>{section.label}</strong> {section.bars} bars
          </li>
        ))}
      </ol>
    </section>
  );
}
