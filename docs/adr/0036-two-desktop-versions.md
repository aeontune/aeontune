# ADR 0036: Two desktop versions, one around the web studio and one in Rust

Status: accepted, 2027-01-01. The owner approved the plan and then chose to build the Rust version first. The Tauri version waits. Its recording test is still open ([#232](https://github.com/aeontune/aeontune/issues/232), [#233](https://github.com/aeontune/aeontune/issues/233)).

Context: AeonTune runs only in a browser. The owner wants it as a desktop app in two forms that are built side by side: the web studio in a window of its own, and a native app whose interface is drawn by the GPU. ADR 0035 already moves the sound of the instruments into Rust crates that know no platform.

Decision:

- **Tauri version:** the React client, Web Audio and the worklets run unchanged in the web view of the system. Rust replaces only what the web view lacks, such as Web MIDI in WebKit, and what belongs on a desktop, such as files. So its sound is the code of the web version.
- **Rust version:** the interface uses GPUI. The project model (`aeon-project`) and the player (`aeon-play`) are crates in `native/` without a platform or an interface. No logic of the music lives in the interface, so a change of the toolkit would not touch it.
- **The web app stays TypeScript.** The Rust project model is a port of `shared/`. Test cases written from the TypeScript run in both languages, and a change of the model goes into both.
- **`desktop/` is a new part of the repository** with a Cargo workspace of its own. Its many dependencies then never change the lock file behind the WebAssembly that CI compares byte by byte. Crates without a platform stay in `native/`.
- **Light and dark mode** are in all three versions. The web studio is light only today, and the Tauri version shows the web client, so the web app gets the dark mode too. The choice is **System**, **Light** or **Dark**, starts with System and is kept on the device and not in the song. One list of named colours with a light and a dark value feeds the stylesheet and the Rust version. Instruments keep their skins in both modes, because a skin is the look of a device. Meanings of colours (green plays, amber loops, red records, violet selects) and the colours of tracks stay, with other shades where the contrast needs it.
- macOS 14 or later comes first, then Windows. Linux is left for later.
- Both apps take their version from `package.json`. Songs are files, not a shared library ([ADR 0038](0038-songs-as-files-on-the-desktop.md)). Their bundle IDs differ, so both can be installed.
- [docs/desktop/features.json](../desktop/features.json) lists what each version can do. A skill compares the versions ([#234](https://github.com/aeontune/aeontune/issues/234)).

Alternatives that were not taken: Electron (a browser of its own with every app, which would give Web MIDI and one engine on all systems, at a much larger size), egui and Iced for the Rust version (egui is the one to return to if GPUI fails its spike), a JavaScript engine inside the Rust app (no second project model, but a slow bridge), and moving the web app to the Rust project model (one source, at a risk for the web app that is not needed now).

Consequences: every web feature has to be given a status for both versions. Changes of the project model are made twice. The Tauri version depends on the web view of the system, which changes with macOS. GPUI is at 0.3 and promises no stable interface, so its version is pinned. A published app needs signing, and under the AGPL its users need access to the source. Neither is decided, so nothing is published.
