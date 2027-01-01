import { KIT_NAMES, KITS, RUST_KITS } from './drum-kit.js';
import { engines } from './engines/registry.js';
import {
  enableWasmInstrument,
  enableWasmInstruments,
  useInstrumentSettings,
  webAssemblyRuns,
} from './engines/signal-model.js';
import { presets } from './instruments.js';

/** What has a version in Rust, by the ID that a track stores. Hiisi and the kits are no engines. */
export const WASM_INSTRUMENTS: readonly { id: string; label: string }[] = [
  ...engines.filter(({ webAssembly }) => webAssembly),
  { id: 'acid', label: presets.acid.label },
  ...KITS.filter((kit) => RUST_KITS[kit]).map((id) => ({ id, label: KIT_NAMES[id] })),
];

export function SettingsPanel() {
  const { enabled, excluded } = useInstrumentSettings();
  const supported = webAssemblyRuns();

  return (
    <section className="settings-panel" aria-labelledby="settings-heading">
      <h2 id="settings-heading">Settings</h2>
      <label className="settings-option">
        <input
          type="checkbox"
          role="switch"
          checked={supported && enabled}
          disabled={!supported}
          aria-describedby="wasm-description"
          onChange={(event) => enableWasmInstruments(event.target.checked)}
        />
        Experimental WASM instruments
      </label>
      <p id="wasm-description">
        {supported
          ? 'Use the experimental WebAssembly engines for playback and WAV export. Your choices are saved in this browser.'
          : 'WebAssembly is unavailable here. Playback and WAV export use TypeScript.'}
      </p>
      <fieldset disabled={!supported || !enabled}>
        <legend>Instruments</legend>
        {WASM_INSTRUMENTS.map(({ id, label }) => (
          <label className="settings-option" key={id}>
            <input
              type="checkbox"
              checked={!excluded.includes(id)}
              onChange={(event) => enableWasmInstrument(id, event.target.checked)}
            />
            {label}
          </label>
        ))}
      </fieldset>
    </section>
  );
}
