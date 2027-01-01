# ADR 0035: The sound of an instrument is a Rust crate that the studio and plugins share

Status: proposed, 2027-01-01. The owner approved the plan and has not compared the two versions of Ukko by ear yet.

Context: the instruments are signal models in TypeScript ([ADR 0008](0008-instrument-engines.md)). They run in an audio worklet and in Node, and nowhere else. The owner wants them in a DAW as well, as Audio Unit, VST3 and CLAP plugins ([#228](https://github.com/aeontune/aeontune/issues/228)). A plugin cannot run a JavaScript engine on its audio thread without pauses for garbage collection, and a second version of each instrument would drift away from the first.

ADR 0008 turned down WebAssembly ports of existing synths, because of their licences, their size and sounds that the project could not change. None of this holds for a port of our own code: Ukko is 114 KiB and has one dependency under the MIT license.

Decision: the sound of an instrument becomes a crate in `native/`, and each platform has a thin shell around it. Ukko is the first.

- `native/crates/aeon-dsp` has the contract `Instrument` and the arithmetic. `native/crates/<id>` has the signal model. Neither knows a platform, and neither allocates memory while it plays. `native/crates/web` turns any instrument into functions that JavaScript can call, and the crates for plugins follow.
- Sines, powers and the like come from the crate `libm` and not from the system, so every build gives the same bits. A test compares the hashes of all programs between the native build and WebAssembly.
- The controls and programs stay in TypeScript, where the panel reads them. `npm run build:native` writes them as Rust into `spec.rs`, and a test fails when the file is old.
- The WebAssembly is in the repository, as text in a TypeScript file. Tests, previews and deployments need no Rust. CI builds it again and refuses a difference of one byte.
- The worklet module holds the WebAssembly, compiles it and computes the wavetables while it loads. So an engine is ready when `addModule` resolves, as before, also for an offline render. One copy serves all Ukko tracks of a context.
- The version in TypeScript stays for now. It plays where the browser refuses WebAssembly, and **Engine** in the transport bar, or `?dsp=ts` in the address, chooses it for a comparison by ear. The choice belongs to the browser and not to the project, because the two sound the same. `client/engines/switch-synth.ts` changes the version while a song plays and lets sounding notes end in the old one. While both exist, a test compares them for every program, so a change of the sound has to be made in both.
- The content security policy of the app allows `wasm-unsafe-eval`. In spite of its name it allows WebAssembly and not `eval`. The content site does not get it.

Alternatives that were not taken: AssemblyScript (close to the TypeScript, but native code would need a detour through WebAssembly in the plugin), C++ with JUCE (a licence to review beside AGPL and commercial licensing, and a manual memory model on the audio thread), Faust (the voices, patterns and notes of an engine do not fit its model well), and a JavaScript engine in the plugin. There is no VST 4 that we could find. VST 3.8 is current and under the MIT license.

Consequences: a change of the sound of Ukko needs Rust. The repository has a second language and a second lock file, and CI a second job. Measured on an Apple M5 Max, 110 of 116 renders (58 programs at 44.1 and 48 kHz) have the same samples in both versions and the others differ by less than −210 dBFS. WebAssembly took 42 % of the time of TypeScript in Node. In an offline render of four full tracks in the production build it took 179 ms in place of 245 ms in Chromium 161, 179 in place of 293 in Firefox 162 and 161 in place of 168 in WebKit 27. Those are single runs on one machine. All three play WebAssembly under the policy and the TypeScript version where the policy refuses it. Safari itself and phones were not tested. Songs, patches and IDs do not change.
