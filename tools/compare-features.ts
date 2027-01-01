import { readFileSync } from 'node:fs';
import { arguments_, fail } from './cli.js';
import { featureProblems, featureTable, STATUSES } from './desktop-features.js';
import type { FeatureList, Status } from './desktop-features.js';

/*
 * Print what the desktop versions have of the features of the web version, and check the list:
 *
 *   npm run compare:features -- [--only missing]
 */

const { paths, options } = arguments_(['--only']);
const only = options.get('--only') as Status | undefined;
if (paths.length || (only && !STATUSES.includes(only)))
  fail(`Usage: npm run compare:features -- [--only ${STATUSES.join('|')}]`);
const read = (path: string) => readFileSync(new URL(`../docs/${path}`, import.meta.url), 'utf8');
const list = JSON.parse(read('desktop/features.json')) as FeatureList;
console.log(featureTable(list, only));
const problems = featureProblems(list, read('USER_INTERFACE.md'));
if (problems.length) fail(`\n${problems.join('\n')}`);
