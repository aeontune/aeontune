import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { placeList } from '../dropdown.js';
import type { MidiState } from './hub.js';
import { findPort } from './ports.js';
import type { PortInfo } from './ports.js';
import { midiClock, midiHub } from './studio.js';
import type { ClockReading } from './sync-in.js';
import { delayOf, MAX_DELAY } from './sync-settings.js';
import type { DelayList } from './sync-settings.js';
import { useMidi, useMidiClock } from './track.js';

const names = (ports: readonly PortInfo[]) => ports.map(({ name }) => name).join(', ');

/** What the sync menu says about the clock, and whether it is a problem */
export function syncStatus(
  { status, inputs, outputs, sync }: Pick<MidiState, 'status' | 'inputs' | 'outputs' | 'sync'>,
  clock: ClockReading,
): { text: string; problem: boolean } {
  switch (status) {
    case 'unsupported':
      return {
        text: 'This browser has no Web MIDI, so the studio keeps its own tempo and sends no clock. Chrome, Edge and Firefox on a computer have it.',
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
  const { source } = sync;
  const away = sync.outputs.filter((chosen) => !findPort(outputs, chosen));
  const reached = sync.outputs.filter((chosen) => findPort(outputs, chosen));
  const lost = !!source && !findPort(inputs, source);
  const from = !source
    ? 'AeonTune keeps the tempo of the project.'
    : lost
      ? `${source.name} is not connected. The studio keeps its own tempo until it returns.`
      : clock.bpm === undefined
        ? `Waiting for the clock of ${source.name}. Start it on the device.`
        : `Follows ${source.name} at ${clock.bpm.toFixed(1)} BPM.`;
  const to = [
    reached.length ? `Sends the clock to ${names(reached)}.` : '',
    away.length ? `${names(away)} ${away.length === 1 ? 'is' : 'are'} not connected.` : '',
    sync.outputs.length ? '' : 'No output gets the clock.',
  ];
  return { text: [from, ...to].filter(Boolean).join(' '), problem: lost || away.length > 0 };
}

/**
 * The tempo in the transport bar: that of the project, or that of the device whose clock the
 * studio follows while its clock arrives.
 */
export function SyncedTempo({ bpm }: { bpm: number }) {
  const following = !!useMidi().sync.source;
  const clock = useMidiClock();
  // A clock that goes silent sends nothing that says so.
  useEffect(() => {
    if (!following) return;
    const timer = setInterval(() => midiClock().check(performance.now()), 500);
    return () => clearInterval(timer);
  }, [following]);
  return <>{following && clock.bpm !== undefined ? clock.bpm.toFixed(1) : bpm}</>;
}

/** The delay of a device in milliseconds. It is heard at once, so it can be set by ear. */
function DelayField({ list, port }: { list: DelayList; port: PortInfo }) {
  const { sync, inputs, outputs } = useMidi();
  const ms = delayOf(sync, list, port, list === 'outputDelays' ? outputs : inputs);
  // What is being typed, such as a lone minus sign, until the field is left
  const [draft, setDraft] = useState<string>();
  return (
    <span className="sync-delay">
      <input
        type="number"
        min={-MAX_DELAY}
        max={MAX_DELAY}
        step={1}
        value={draft ?? ms}
        onChange={({ target }) => {
          setDraft(target.value);
          if (target.value !== '') midiHub().chooseDelay(list, port, target.valueAsNumber);
        }}
        onBlur={() => setDraft(undefined)}
        aria-label={
          list === 'outputDelays'
            ? `Delay of ${port.name} in milliseconds`
            : `Delay after the clock of ${port.name} in milliseconds`
        }
        title={
          list === 'outputDelays'
            ? 'Delay of its notes and clock. Less than 0 is earlier.'
            : 'How much later than its clock the studio plays. Less than 0 is earlier.'
        }
      />
      ms
    </span>
  );
}

/**
 * MIDI sync in the transport bar: whether the studio is the master of the tempo or follows the
 * clock of a MIDI input, and which MIDI outputs get the clock of the studio. The choice belongs to
 * this computer and stays in this browser. A browser without Web MIDI has nothing to choose, so
 * the transport bar stays as it is there.
 */
export function SyncMenu() {
  const hub = midiHub();
  const state = useMidi();
  const clock = useMidiClock();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const { source, outputs } = state.sync;
  const ready = state.status === 'ready';
  const { text, problem } = syncStatus(state, clock);
  const asks = state.status === 'idle' || state.status === 'denied' || state.status === 'failed';

  const heard = findPort(state.inputs, source);
  const sources = [
    ...state.inputs.map((port) => ({ port, away: false })),
    ...(source && !heard ? [{ port: source, away: ready }] : []),
  ];
  // The connected outputs that get the clock. A remembered output is found by its ID or its name.
  const sending = new Set(outputs.map((chosen) => findPort(state.outputs, chosen)?.id));
  const targets = [
    ...state.outputs.map((port) => ({ port, away: false, on: sending.has(port.id) })),
    ...outputs
      .filter((chosen) => !findPort(state.outputs, chosen))
      .map((port) => ({ port, away: ready, on: true })),
  ];
  const locked = !!heard && clock.bpm !== undefined;

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const toggled = (event: Event) => setOpen((event as ToggleEvent).newState === 'open');
    const away = () => {
      if (element.matches(':popover-open')) element.hidePopover();
    };
    element.addEventListener('toggle', toggled);
    // The panel stays where it opened, so it closes when the window changes under it.
    window.addEventListener('resize', away);
    return () => {
      element.removeEventListener('toggle', toggled);
      window.removeEventListener('resize', away);
    };
  }, []);

  // Below its button, or above it where there is more room, and inside the window
  useLayoutEffect(() => {
    const element = panel.current;
    const anchor = button.current;
    if (!open || !element || !anchor) return;
    element.style.maxHeight = 'none';
    const place = placeList(
      anchor.getBoundingClientRect(),
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    Object.assign(element.style, {
      left: `${place.left}px`,
      top: `${place.top}px`,
      maxHeight: `${place.maxHeight}px`,
    });
  }, [open, sources.length, targets.length, asks, text]);

  if (state.status === 'unsupported') return null;
  return (
    <>
      <button
        ref={button}
        type="button"
        className="transport-sync"
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          source ? `MIDI sync: follows ${source.name}` : 'MIDI sync: AeonTune is the master'
        }
        title="MIDI sync"
        data-state={source ? (locked ? 'locked' : 'waiting') : 'internal'}
      >
        <span aria-hidden="true">Sync</span>
        <strong aria-hidden="true">
          {source ? 'EXT' : 'INT'}
          {outputs.length > 0 && <i>{` ▸${outputs.length}`}</i>}
        </strong>
      </button>
      <div
        ref={panel}
        id={id}
        className="sync-menu"
        popover="auto"
        role="dialog"
        aria-label="MIDI sync"
      >
        <fieldset>
          <legend>Clock source</legend>
          <label>
            <input
              type="radio"
              name={`${id}-source`}
              checked={!source}
              onChange={() => hub.chooseSyncSource(null)}
            />
            <span>
              AeonTune <small>Master, at the tempo of the project</small>
            </span>
          </label>
          {sources.map(({ port, away }) => (
            <div key={port.id} className="sync-row">
              <label>
                <input
                  type="radio"
                  name={`${id}-source`}
                  checked={(heard ?? source)?.id === port.id}
                  onChange={() => hub.chooseSyncSource({ id: port.id, name: port.name })}
                />
                <span>
                  {port.name} {away && <small>Not connected</small>}
                </span>
              </label>
              {(heard ?? source)?.id === port.id && <DelayField list="inputDelays" port={port} />}
            </div>
          ))}
        </fieldset>
        <fieldset>
          <legend>Send clock to</legend>
          {targets.map(({ port, away, on }) => (
            <div key={port.id} className="sync-row">
              <label>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(event) =>
                    hub.chooseSyncOutput({ id: port.id, name: port.name }, event.target.checked)
                  }
                />
                <span>
                  {port.name} {away && <small>Not connected</small>}
                </span>
              </label>
              <DelayField list="outputDelays" port={port} />
            </div>
          ))}
          {!targets.length && <p>{ready ? 'No MIDI outputs are connected.' : 'No outputs yet.'}</p>}
        </fieldset>
        <p role="status" data-problem={problem || undefined}>
          {text}
        </p>
        {asks && (
          <button type="button" onClick={() => void hub.request()}>
            {state.status === 'idle' ? 'Connect MIDI devices' : 'Try again'}
          </button>
        )}
        <p>
          The delay of an output moves its notes and its clock. Set less than 0 where the device is
          heard late.
        </p>
        <p>
          Start, stop and the place of the song go with the clock. Audio clips and sounds with a
          tempo of their own keep the tempo of the project. Device names stay in this browser.
        </p>
      </div>
    </>
  );
}
