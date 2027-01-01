/** Runs the tests of the signal model again with the one in Rust. */
import { useEngine } from '../../hiisi.test.js';
import { createHiisiWasm } from './wasm.js';

// The import has registered the tests. They ask for the engine when they run.
useEngine(createHiisiWasm);
