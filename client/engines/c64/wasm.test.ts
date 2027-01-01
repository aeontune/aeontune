/** Runs the tests of the signal model again with the one in Rust. */
import { useEngine } from './offline.js';
import { createC64Wasm } from './wasm.js';

useEngine(createC64Wasm);
// These register their tests here. They have to come after the line above.
await import('./dsp.test.js');
