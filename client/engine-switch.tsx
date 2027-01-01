import { chooseSignalModel, useSignalModel, webAssemblyRuns } from './engines/signal-model.js';

const NAMES = { wasm: 'WebAssembly', ts: 'TypeScript' };

/**
 * Chooses between the two versions of the instruments that have both. The transport bar shows it
 * while a track plays one of them.
 */
export function EngineSwitch() {
  const model = useSignalModel();
  const available = webAssemblyRuns();
  const other = model === 'wasm' ? 'ts' : 'wasm';
  return (
    <button
      type="button"
      className="transport-sync"
      disabled={!available}
      aria-label={
        available
          ? `Engine: ${NAMES[model]}. Change to ${NAMES[other]}`
          : 'Engine: TypeScript. This browser does not run WebAssembly'
      }
      title={
        available
          ? `Instruments with two versions play in ${NAMES[model]}. Press for ${NAMES[other]}.`
          : 'This browser does not run WebAssembly here, so TypeScript plays.'
      }
      onClick={() => chooseSignalModel(other)}
    >
      <span aria-hidden="true">Engine</span>
      <strong aria-hidden="true">{model === 'wasm' ? 'WASM' : 'TS'}</strong>
    </button>
  );
}
