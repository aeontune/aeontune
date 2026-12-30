import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { exportMidi } from '../shared/midi.js';
import { composeProject } from '../shared/music.js';
import { packProject } from '../shared/project-file.js';
import { REFERENCE_BRIEFS } from '../test/fixtures/reference-briefs.js';

const directory = resolve(process.argv[2] ?? 'reference-midi');
mkdirSync(directory, { recursive: true });
for (const [id, brief] of Object.entries(REFERENCE_BRIEFS)) {
  const project = composeProject(brief, `reference-${id}`);
  writeFileSync(join(directory, `${id}.mid`), exportMidi(project));
  const { file } = await packProject(project, async () => undefined);
  writeFileSync(join(directory, `${id}.aeon`), new Uint8Array(await file.arrayBuffer()));
  console.log(join(directory, id) + '.{mid,aeon}');
}
