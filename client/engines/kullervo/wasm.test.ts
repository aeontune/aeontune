/** Runs the tests of the signal model again with the one in Rust. */
import { useEngine } from './offline.js';
import { createKullervoWasm } from './wasm.js';

useEngine(createKullervoWasm);
// These register their tests here. They have to come after the line above.
await import('./dsp.test.js');
