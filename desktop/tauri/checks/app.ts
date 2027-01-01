/** The commands of `src/checks.rs` */
type Invoke = <T>(
  command: string,
  payload?: unknown,
  options?: { headers: Record<string, string> },
) => Promise<T>;
const { invoke } = (globalThis as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } })
  .__TAURI_INTERNALS__;

export interface CheckJob {
  kind: 'render' | 'play';
  /** For a render, as `tools/render-page.ts` takes it */
  render?: object;
  /** Seconds that the window is shown and then hidden while the song plays */
  shownSeconds?: number;
  hiddenSeconds?: number;
}

export const log = (value: unknown) =>
  invoke<void>('check_log', { text: typeof value === 'string' ? value : JSON.stringify(value) });
export const job = () => invoke<CheckJob>('check_job');
export const project = () => invoke<ArrayBuffer>('check_project');
export const file = (name: string, bytes: ArrayBuffer) =>
  invoke<void>('check_file', bytes, { headers: { 'x-name': encodeURIComponent(name) } });
export const showWindow = (shown: boolean) => invoke<void>('check_window', { shown });
export const end = (code: number) => invoke<void>('check_end', { code });
