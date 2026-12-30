import type { Project } from '../shared/project.js';
import { clockworkPicnic } from './example-song-clockwork-picnic.js';
import { pocketQuest } from './example-song-pocket-quest.js';
import { warehouseSunrise } from './example-song-warehouse-sunrise.js';

/** The example songs of `examples/songs`, each with the name of its file and what builds it */
export const EXAMPLE_SONGS: readonly { file: string; build: () => Project }[] = [
  { file: 'clockwork-picnic.aeon', build: clockworkPicnic },
  { file: 'pocket-quest.aeon', build: pocketQuest },
  { file: 'warehouse-sunrise.aeon', build: warehouseSunrise },
];
