import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { featureProblems, featureTable } from '../tools/desktop-features.js';
import type { Feature, FeatureList } from '../tools/desktop-features.js';

const read = (path: string) => readFileSync(new URL(`../docs/${path}`, import.meta.url), 'utf8');

const feature = (changes: Partial<Feature> = {}): Feature => ({
  id: 'mixer',
  section: 'Mixer',
  feature: 'Faders',
  tauri: { status: 'same', evidence: 'Checked on 2027-01-01' },
  rust: { status: 'missing' },
  ...changes,
});
const list = (...features: Feature[]): FeatureList => ({ notFeatures: [], features });
const PAGE = '# Studio\n\n## Mixer\n';

describe('features of the desktop versions', () => {
  it('has a status in both versions for every section of the user interface', () => {
    const features = JSON.parse(read('desktop/features.json')) as FeatureList;
    expect(featureProblems(features, read('USER_INTERFACE.md'))).toEqual([]);
  });

  it('accepts a complete list', () => {
    expect(featureProblems(list(feature()), PAGE)).toEqual([]);
  });

  it('finds a new section, an unknown section and an ID that is there twice', () => {
    expect(featureProblems(list(feature()), PAGE + '### Groups\n')).toEqual([
      'The section Groups has no feature',
    ]);
    expect(featureProblems(list(feature(), feature({ section: 'Rack' })), PAGE)).toEqual([
      'mixer is there twice',
      'mixer names no section: Rack',
    ]);
  });

  it('wants evidence for what is the same and a note for what differs', () => {
    const claimed = feature({ tauri: { status: 'same' }, rust: { status: 'different' } });
    expect(featureProblems(list(claimed), PAGE)).toEqual([
      'mixer is "same" in tauri without evidence',
      'mixer is "different" in rust without evidence',
      'mixer is "different" in rust without a note',
    ]);
  });

  it('counts each status also when the table shows one of them', () => {
    const table = featureTable(
      list(feature(), feature({ id: 'b', rust: feature().tauri })),
      'missing',
    );
    expect(table.match(/Faders/g)).toHaveLength(1);
    expect(table).toContain('rust: 1 same, 0 different, 1 missing, 0 does not apply');
  });
});
