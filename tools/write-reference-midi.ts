import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { exportMidi } from '../shared/midi.js';
import { composeProject } from '../shared/music.js';
import { serializeProject } from '../shared/project.js';
import { REFERENCE_BRIEFS } from '../test/fixtures/reference-briefs.js';

const directory = resolve(process.argv[2] ?? 'reference-midi');
mkdirSync(directory, { recursive: true });
for (const [id, brief] of Object.entries(REFERENCE_BRIEFS)) {
  const project = composeProject(brief, `reference-${id}`);
  writeFileSync(join(directory, `${id}.mid`), exportMidi(project));
  writeFileSync(join(directory, `${id}.aeon`), serializeProject(project));
  console.log(join(directory, id) + '.{mid,aeon}');
}
