/** Runs the tests of the signal model again with the one in Rust. */
import { useEngine } from './offline.js';
import { createOtavaWasm } from './wasm.js';

useEngine(createOtavaWasm);
// These register their tests here. They have to come after the line above.
await import('./dsp.test.js');
