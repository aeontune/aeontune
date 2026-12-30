import type { InstrumentEngine } from './engine.js';

// Every folder with an engine.ts is an instrument of the studio.
const modules = import.meta.glob<{ default: InstrumentEngine }>('./*/engine.ts', { eager: true });

export const engines: readonly InstrumentEngine[] = Object.values(modules)
  .map((module) => module.default)
  .sort((a, b) => a.order - b.order);

export const engineOf = (presetId: string | null | undefined) =>
  engines.find(({ id }) => id === presetId);
