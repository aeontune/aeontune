import type { InstrumentPatch } from '../../shared/instrument-patch.js';
import { midiChannel, midiPatch } from '../../shared/midi-instrument.js';
import type { ProjectTrack } from '../../shared/project.js';
import { RackGroup, RackOption } from '../rack/rack-group.js';
import type { MidiState } from './hub.js';
import { findPort } from './ports.js';
import type { PortInfo } from './ports.js';
import { DelayInput } from './delay-input.js';
import { midiHub } from './studio.js';
import { useMidi } from './track.js';
import { Dropdown } from '../dropdown.js';

const CHANNELS = Array.from({ length: 16 }, (_, index) => String(index + 1));
/** The value of the menu entry for a remembered port that is not plugged in */
const AWAY = ':away';

/** What the module says about the connection, and whether it is a problem */
export function midiStatus(
  { status, outputs, inputs }: Pick<MidiState, 'status' | 'outputs' | 'inputs'>,
  ports: { output: PortInfo | null; input: PortInfo | null; omni: boolean },
  channel: number,
): { text: string; problem: boolean } {
  switch (status) {
    case 'unsupported':
      return {
        text: 'This browser has no Web MIDI, so this track is silent here. Chrome, Edge and Firefox on a computer have it.',
        problem: true,
      };
    case 'idle':
      return {
        text: 'Not connected. The browser asks before it lets a site use MIDI devices.',
        problem: false,
      };
    case 'pending':
      return { text: 'Waiting for the permission of the browser…', problem: false };
    case 'denied':
      return {
        text: 'MIDI is blocked for this site. Allow MIDI devices in the site settings of the browser, then try again.',
        problem: true,
      };
    case 'failed':
      return { text: 'MIDI could not start in this browser. Try again.', problem: true };
  }
  const output = findPort(outputs, ports.output);
  const input = findPort(inputs, ports.input);
  const from = ports.input
    ? input
      ? ` Plays ${input.name} through${ports.omni ? ' from every channel' : ''}.`
      : ` ${ports.input.name} is not connected.`
    : '';
  if (!ports.output)
    return {
      text: 'Choose an output. The track makes no sound in the browser.' + from,
      problem: false,
    };
  if (!output)
    return {
      text: `${ports.output.name} is not connected. It is used again when it returns.` + from,
      problem: true,
    };
  return { text: `Sends to ${output.name} on channel ${channel}.` + from, problem: false };
}

function PortSelect({
  label,
  ports,
  chosen,
  disabled,
  choose,
}: {
  label: string;
  ports: readonly PortInfo[];
  chosen: PortInfo | null;
  disabled: boolean;
  choose: (port: PortInfo | null) => void;
}) {
  const connected = findPort(ports, chosen);
  return (
    <label className="rack-option midi-port">
      <Dropdown
        label={label}
        value={connected?.id ?? (chosen ? AWAY : '')}
        disabled={disabled}
        options={[
          { value: '', label: 'None' },
          ...(chosen && !connected
            ? [{ value: AWAY, label: `${chosen.name} (not connected)` }]
            : []),
          ...ports.map(({ id, name }) => ({ value: id, label: name })),
        ]}
        onChange={(value) => choose(ports.find(({ id }) => id === value) ?? null)}
      />
      <span aria-hidden="true">Port</span>
    </label>
  );
}

/**
 * The panel of a MIDI track: the output and the channel that its notes go to, the input that
 * plays through to them, and the state of the connection. The channel is saved with the project.
 * The ports and the note delay belong to this computer and stay in this browser, so a locked track can change them.
 */
export function MidiPanel({
  track,
  commit,
}: {
  track: ProjectTrack;
  commit: (patch: InstrumentPatch) => void;
}) {
  const hub = midiHub();
  const state = useMidi();
  const ports = hub.portsOf(track.id);
  const channel = midiChannel(track);
  const ready = state.status === 'ready';
  const { text, problem } = midiStatus(state, ports, channel);
  const asks = state.status === 'idle' || state.status === 'denied' || state.status === 'failed';
  return (
    <div className="rack-panel midi-panel">
      <RackGroup label="Output" columns={3}>
        <PortSelect
          label={`Output port of ${track.name}`}
          ports={state.outputs}
          chosen={ports.output}
          disabled={!ready}
          choose={(output) => hub.choose(track.id, { output })}
        />
        <RackOption
          label="Channel"
          options={CHANNELS}
          value={channel - 1}
          disabled={track.locked}
          change={(index) => commit(midiPatch(index + 1))}
        />
        <div className="rack-option midi-panic">
          <button
            type="button"
            title="End every note on this output and channel"
            disabled={!ready || !findPort(state.outputs, ports.output)}
            onClick={() => hub.panic(track.id)}
          >
            Panic
          </button>
          <span aria-hidden="true">Notes off</span>
        </div>
        <div className="rack-option midi-delay">
          <DelayInput
            list="noteDelays"
            port={findPort(state.outputs, ports.output)}
            channel={channel}
            label={`Note delay of ${track.name} in milliseconds`}
            title="Delay of the notes on this port and channel. The clock has its own in the Sync menu. Less than 0 is earlier."
          />
          <span aria-hidden="true">Delay ms</span>
        </div>
      </RackGroup>
      <RackGroup label="Input" columns={3}>
        <PortSelect
          label={`Input port of ${track.name}`}
          ports={state.inputs}
          chosen={ports.input}
          disabled={!ready}
          choose={(input) => hub.choose(track.id, { input })}
        />
        <RackOption
          label="All channels"
          options={['Off', 'On']}
          value={ports.omni ? 1 : 0}
          disabled={!ready || !ports.input}
          change={(index) => hub.choose(track.id, { omni: index === 1 })}
        />
      </RackGroup>
      <div className="rack-notes midi-notes">
        <p role="status" data-problem={problem || undefined}>
          {text}
        </p>
        {asks && (
          <button type="button" onClick={() => void hub.request()}>
            {state.status === 'idle' ? 'Connect MIDI devices' : 'Try again'}
          </button>
        )}
        <p>
          Mute and solo hold the notes back. The fader, the filter and the effects of the mixer do
          not reach external gear. Device names stay in this browser.
        </p>
      </div>
    </div>
  );
}
