import { useState } from 'react';
import type { PortInfo } from './ports.js';
import { delayOf, MAX_DELAY } from './sync-settings.js';
import type { DelayList } from './sync-settings.js';
import { midiHub } from './studio.js';
import { useMidi } from './track.js';

/** A delay in milliseconds. It is heard at once, so it can be set by ear. */
export function DelayInput({
  list,
  port,
  channel,
  label,
  title,
}: {
  list: DelayList;
  /** Without a port there is nothing to delay. */
  port: PortInfo | undefined;
  /** From 1 to 16, for the delay of the notes of one channel */
  channel?: number;
  label: string;
  title: string;
}) {
  const { sync, inputs, outputs } = useMidi();
  const connected = list === 'inputDelays' ? inputs : outputs;
  const ms = port ? delayOf(sync, list, port, connected, channel) : 0;
  // What is being typed, such as a lone minus sign, until the field is left
  const [draft, setDraft] = useState<string>();
  return (
    <input
      type="number"
      min={-MAX_DELAY}
      max={MAX_DELAY}
      step={1}
      disabled={!port}
      value={draft ?? ms}
      onChange={({ target }) => {
        setDraft(target.value);
        if (port && target.value !== '')
          midiHub().chooseDelay(list, port, target.valueAsNumber, channel);
      }}
      onBlur={() => setDraft(undefined)}
      aria-label={label}
      title={title}
    />
  );
}
