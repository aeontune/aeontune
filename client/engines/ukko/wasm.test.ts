/** Runs the tests of the signal model again with the one in Rust. */
import { createUkkoWasm } from './wasm.js';
import { useEngine } from './test-helpers.js';

useEngine(createUkkoWasm);
// These register their tests here. They have to come after the line above.
await import('./dsp.test.js');
await import('./steady.test.js');
await import('./programs.test.js');
await import('./saved-sounds.test.js');
