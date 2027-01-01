import { writeFileSync } from 'node:fs';
import { EDIT_CASES_FILE, editCases } from './edit-cases.js';
import { CASES_FILE, projectCases } from './project-cases.js';

for (const [file, cases] of [
  [CASES_FILE, await projectCases()],
  [EDIT_CASES_FILE, editCases()],
] as const) {
  writeFileSync(file, cases);
  console.log(`${Math.round(cases.length / 1024)} KB of cases for native/crates/aeon-project`);
}
