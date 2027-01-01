# ADR 0012: The C-64 instrument models the SID chip with an implementation of its own

Status: accepted for the C-64 instrument spike, 2026-12-30. Nobody has listened to the sounds yet.

Names have changed since: C-64 is Ahjo Kantele ([ADR 0034](0034-names-apart-from-ids.md)).

Context: the owner wants an instrument that reproduces the SID sound chip of the Commodore 64 as well as possible, with the classic sounds of the machine ([#123](https://github.com/aeontune/aeontune/issues/123)). The engines so far model no particular hardware ([ADR 0008](0008-instrument-engines.md)). The accurate SID emulators that exist, reSID and its descendants, are licensed under the GPL. AeonTune is AGPL-3.0-only with separately negotiated commercial licensing ([LICENSING.md](../LICENSING.md)), which a GPL component would rule out, and ADR 0008 already declined ports of existing synths for that reason. Those emulators also owe much of their accuracy to tables that were sampled from real chips.

Decision: the C-64 engine is written for this project, in two layers.

- `client/engines/c64/chip.ts` is the chip: its 25 write registers in, sound out, one clock cycle at a time. It is built from the published behaviour of the chip: the data sheet, the register map and the descriptions of its oscillators, noise generator, envelope generator, converters and filter that the emulation community has published. Behaviour is taken as fact; no code, no sampled waveform tables and no measured filter curves are copied. Where the behaviour is only known from such tables, the model uses a rule of its own and says so: the combined waveforms, the cutoff curve of the 6581 and the distortion of its filter.
- `client/engines/c64/dsp.ts` is the player, in the place of the music routine of a C-64 program: it turns notes and the positions of the panel into register writes on a frame clock. Wave tables, sweeps and chord arpeggios live here.
- The instrument is called C-64 and its documentation names the SID, the 6581 and the 8580 to say what it models. The program names describe techniques and are not taken from games, tunes or composers. No sample is played.
- The controls follow a survey of three SID synths (reFX QuadraSID, the MSSIAH cartridge and the Elektron SidStation), which the README of the engine records.

Alternatives that were not taken: a port of reSID or a WebAssembly build of it (GPL, see above), sampled waveform and filter tables from a real chip (no chip to measure, and published tables come with the emulators), a preset bank for one of the existing engines (none has the stepped modulation, the shared filter or the envelope of the chip, which are the sound), and playing `.sid` files (that needs the processor of the machine and the tunes themselves, which are other people's works).

Consequences: the instrument can be licensed with the rest of AeonTune. Its oscillators, envelope and digital behaviour should match the chip closely, including the late attack that a hard restart avoids. Its 6581 filter and its combined waveforms are estimates and will differ from any real chip, more than a table-based emulator would. Only a listener who knows the machine can say how much that matters, and the README of the engine lists what was measured and what was not. The engine costs more than the others while it sounds, because the chip runs a million cycles a second whatever it plays. Its program IDs, control IDs and the order of the wave tables become part of the contract with saved projects once it is merged.
