import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INSTRUMENTS, NATIVE_KITS } from './instrument-spec.js';

/*
 * Build the instruments in Rust for the studio:
 *
 *   npm run build:native
 *
 * It writes the controls and programs of each instrument as Rust, builds its WebAssembly and puts
 * that into a TypeScript file. The files are in the repository, so that only a change of the sound
 * needs Rust. CI builds them again and refuses a difference.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const native = join(root, 'native');
const cargoHome = process.env.CARGO_HOME ?? join(homedir(), '.cargo');

for (const { spec, specFile } of [...INSTRUMENTS, ...NATIVE_KITS])
  writeFileSync(join(root, specFile), spec());

for (const { id, wasmFile } of INSTRUMENTS) {
  execFileSync(
    'cargo',
    ['build', '--release', '--locked', '--target', 'wasm32-unknown-unknown', '-p', `${id}-wasm`],
    {
      cwd: native,
      stdio: 'inherit',
      // Without the folders of this computer, so that every computer builds the same file.
      env: {
        ...process.env,
        RUSTC_WRAPPER: join(native, 'rustc-wrapper.sh'),
        RUSTFLAGS: `--remap-path-prefix=${native}=/native --remap-path-prefix=${cargoHome}=/cargo`,
      },
    },
  );
  const wasm = readFileSync(
    join(native, 'target/wasm32-unknown-unknown/release', `${id}_wasm.wasm`),
  );
  writeFileSync(
    join(root, wasmFile),
    '/** Written by `npm run build:native` from `native/`. Do not edit. */\n' +
      `export const WASM = '${wasm.toString('base64')}';\n`,
  );
  console.log(`${wasmFile}: ${Math.round(wasm.length / 1024)} KiB of WebAssembly`);
}
