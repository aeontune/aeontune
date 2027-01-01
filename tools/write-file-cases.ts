import { writeFileSync } from 'node:fs';
import { FILE_CASES, fileCases } from './file-cases.js';

const cases = await fileCases();
writeFileSync(FILE_CASES, cases);
console.log(`${Math.round(cases.length / 1024)} KB of files for desktop/files`);
