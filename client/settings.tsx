import { engines } from './engines/registry.js';
import {
  enableWasmInstrument,
  enableWasmInstruments,
  useInstrumentSettings,
  webAssemblyRuns,
} from './engines/signal-model.js';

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
        {engines
          .filter(({ webAssembly }) => webAssembly)
          .map(({ id, label }) => (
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
