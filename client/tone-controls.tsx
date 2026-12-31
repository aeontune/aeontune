import { useEffect, useRef } from 'react';
import {
  DEFAULT_EQ,
  DEFAULT_LOW_CUT,
  DEFAULT_WIDTH,
  EQ_BANDS,
  isBell,
  LOW_CUT_SLOPES,
  TONE_LIMITS,
  toneTurned,
} from '../shared/channel-tone.js';
import type { ChannelTone, EqBand, EqBandName, LowCut } from '../shared/channel-tone.js';
import { BackToAutomation, TAKE_OVER_HINT } from './automation-lanes.js';
import type { Lanes } from './automation-lanes.js';
import { isLocked } from './channel-owner.js';
import type { ChannelOwner } from './channel-owner.js';
import { Dropdown } from './dropdown.js';
import { Knob } from './knob.js';
import { formatLowCut, toneDb, toneKnobs } from './tone-values.js';

const bandNames: Record<EqBandName, string> = {
  low: 'Low shelf',
  lowMid: 'Low mid',
  highMid: 'High mid',
  high: 'High shelf',
};

const WIDTH = 480;
const HEIGHT = 96;
/** Decibels from the middle of the picture to its edge */
const RANGE_DB = 24;
const { min: LEAST_HZ, max: MOST_HZ } = TONE_LIMITS.hz;
const place = (hz: number) => (WIDTH * Math.log(hz / LEAST_HZ)) / Math.log(MOST_HZ / LEAST_HZ);
const height = (decibels: number) =>
  (HEIGHT / 2) * (1 - Math.max(-RANGE_DB, Math.min(RANGE_DB, decibels)) / RANGE_DB);

/** What the low cut and the equalizer do to each frequency. The knobs say the same in words. */
function ToneCurve({ tone }: { tone: ChannelTone }) {
  const points = Array.from({ length: WIDTH / 3 + 1 }, (_, index) => {
    const x = index * 3;
    const hz = LEAST_HZ * (MOST_HZ / LEAST_HZ) ** (x / WIDTH);
    return `${x},${height(toneDb(tone, hz)).toFixed(1)}`;
  });
  return (
    <svg
      className="tone-curve"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {[100, 1000, 10_000].map((hz) => (
        <line key={hz} x1={place(hz)} x2={place(hz)} y1={0} y2={HEIGHT} />
      ))}
      {[12, 0, -12].map((decibels) => (
        <line key={decibels} x1={0} x2={WIDTH} y1={height(decibels)} y2={height(decibels)} />
      ))}
      <polyline points={points.join(' ')} />
    </svg>
  );
}

/** The low cut, the equalizer and the width of a channel */
export function ToneControls({
  id,
  track,
  tone: heard = {},
  lanes,
  preview,
  change,
}: {
  id: string;
  track: ChannelOwner;
  /** The tone as it is heard, also while a knob turns */
  tone: ChannelTone | undefined;
  lanes: Lanes;
  preview: (tone: ChannelTone) => void;
  change: (tone: ChannelTone) => void;
}) {
  const panel = useRef<HTMLFieldSetElement>(null);
  const locked = isLocked(track);
  useEffect(() => {
    panel.current?.focus();
  }, []);
  const lowCut = heard.lowCut ?? DEFAULT_LOW_CUT;
  const cut = (patch: Partial<LowCut>) => ({ ...heard, lowCut: { ...lowCut, ...patch } });
  const banded = (name: EqBandName, patch: Partial<EqBand>) => ({
    ...heard,
    eq: { ...heard.eq, [name]: { ...DEFAULT_EQ[name], ...heard.eq?.[name], ...patch } },
  });

  function knob(
    key: keyof typeof toneKnobs,
    value: number,
    initial: number,
    changed: (value: number) => ChannelTone,
  ) {
    const { label, min, step, turn, read, format } = toneKnobs[key];
    return (
      <Knob
        key={key}
        label={label}
        min={min}
        step={step}
        value={turn(value)}
        initial={turn(initial)}
        format={(turned) => format.call(toneKnobs[key], turned)}
        disabled={locked}
        change={(turned) => preview(changed(read(turned)))}
        commit={(turned) => change(changed(read(turned)))}
      />
    );
  }

  return (
    <fieldset ref={panel} tabIndex={-1} id={id} className="channel-effects">
      <legend>{track.name} tone</legend>
      <fieldset className="channel-effect-controls" disabled={locked} aria-label="Tone controls">
        <div className="editor-actions">
          <button
            type="button"
            aria-pressed={!!heard.bypass}
            title="Hear the channel without its tone"
            onClick={() => change({ ...heard, bypass: !heard.bypass })}
          >
            Bypass
          </button>
          <button
            type="button"
            disabled={!track.tone}
            title="Open the low cut and set the equalizer and the width to neutral"
            onClick={() => change({})}
          >
            Reset
          </button>
        </div>
        <ToneCurve tone={heard} />
        <div className="channel-effect-list tone-parts" data-bypass={heard.bypass || undefined}>
          <div className="channel-effect" role="group" aria-label="Low cut">
            <strong>Low cut</strong>
            <div className="knobs">
              <Knob
                label="Cutoff"
                value={lowCut.cutoff}
                initial={0}
                format={formatLowCut}
                disabled={locked}
                {...lanes.knob(
                  track,
                  'lowCut',
                  (cutoff) => preview(cut({ cutoff })),
                  (cutoff) => change(cut({ cutoff })),
                )}
              />
              <label className="tone-slope">
                <span aria-hidden="true">Slope</span>
                <Dropdown<string>
                  label="Slope of the low cut"
                  disabled={locked}
                  value={String(lowCut.slope)}
                  options={LOW_CUT_SLOPES.map((slope) => ({
                    value: String(slope),
                    label: `${slope} dB`,
                  }))}
                  onChange={(value) =>
                    change(cut({ slope: LOW_CUT_SLOPES.find((slope) => String(slope) === value) }))
                  }
                />
              </label>
            </div>
            <BackToAutomation track={track} lanes={lanes} parameters={['lowCut']} />
            {lanes.state(track, 'lowCut') && <small>{TAKE_OVER_HINT}</small>}
          </div>
          {EQ_BANDS.map((name) => {
            const initial = DEFAULT_EQ[name];
            const band = heard.eq?.[name] ?? initial;
            return (
              <div key={name} className="channel-effect" role="group" aria-label={bandNames[name]}>
                <strong>{bandNames[name]}</strong>
                <div className="knobs">
                  {knob('gainDb', band.gainDb, 0, (gainDb) => banded(name, { gainDb }))}
                  {knob('hz', band.hz, initial.hz, (hz) => banded(name, { hz }))}
                  {isBell(name) && knob('q', band.q ?? 1, 1, (q) => banded(name, { q }))}
                </div>
              </div>
            );
          })}
          <div className="channel-effect" role="group" aria-label="Stereo width">
            <strong>Stereo</strong>
            <div className="knobs">
              {knob('width', heard.width ?? DEFAULT_WIDTH, DEFAULT_WIDTH, (width) => ({
                ...heard,
                width,
              }))}
              {knob('spread', heard.spread ?? 0, 0, (spread) => ({ ...heard, spread }))}
            </div>
            <small>Width changes stereo sounds. Spread widens mono sounds.</small>
          </div>
        </div>
      </fieldset>
    </fieldset>
  );
}

/** What the button of the tone panel says about a channel */
export function toneState(track: ChannelOwner) {
  if (!toneTurned(track.tone) && !track.automation?.lowCut?.length) return '';
  return track.tone?.bypass ? ' (off)' : ' (on)';
}
