import { writeFileSync } from 'node:fs';
import { CASES_FILE, projectCases } from './project-cases.js';

const cases = await projectCases();
writeFileSync(CASES_FILE, cases);
console.log(`${Math.round(cases.length / 1024)} KB of cases for native/crates/aeon-project`);
