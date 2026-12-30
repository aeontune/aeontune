import { useEffect, useRef } from 'react';
import {
  EFFECT_SETTINGS,
  EFFECT_TYPES,
  MAX_CHANNEL_EFFECTS,
  newEffect,
} from '../shared/channel-effects.js';
import type { ChannelEffect, EffectType } from '../shared/channel-effects.js';
import { isMidiTrack } from '../shared/midi-instrument.js';
import type { ProjectTrack } from '../shared/project.js';
import { Dropdown } from './dropdown.js';
import { effectKnob } from './effect-values.js';
import { Icon } from './icons.js';
import { Knob } from './knob.js';

const effectNames = {
  delay: 'Delay',
  overdrive: 'Overdrive',
  reverb: 'Reverb',
  compressor: 'Compressor',
} satisfies Record<EffectType, string>;
const effectSettings = {
  delay: ['timeMs', 'feedback', 'mix'],
  overdrive: ['driveDb', 'mix'],
  reverb: ['decayMs', 'damping', 'preDelayMs', 'mix'],
  compressor: ['thresholdDb', 'ratio', 'attackMs', 'releaseMs', 'makeupDb', 'mix'],
} as const;

type Settings = Partial<Record<keyof typeof EFFECT_SETTINGS, number>>;

/** The track that a compressor listens to */
function Sidechain({
  name,
  effect,
  track,
  tracks,
  change,
}: {
  name: string;
  effect: Extract<ChannelEffect, { type: 'compressor' }>;
  track: ProjectTrack;
  tracks: readonly ProjectTrack[];
  change: (sidechainTrackId: string | undefined) => void;
}) {
  const current = effect.sidechainTrackId;
  return (
    <label className="channel-effect-sidechain">
      <span aria-hidden="true">Sidechain</span>
      <Dropdown<string>
        label={`Sidechain of ${name}`}
        disabled={track.locked}
        value={current ?? ''}
        options={[
          { value: '', label: 'This channel' },
          // A MIDI track plays external gear, so there is nothing in the browser to listen to.
          ...tracks
            .filter((item) => item.id !== track.id && (item.id === current || !isMidiTrack(item)))
            .map(({ id, name }) => ({ value: id, label: name })),
        ]}
        onChange={(id) => change(id || undefined)}
      />
    </label>
  );
}

export function EffectControls({
  id,
  track,
  tracks,
  preview,
  change,
}: {
  id: string;
  track: ProjectTrack;
  /** All tracks, which a compressor can listen to */
  tracks: readonly ProjectTrack[];
  /** Lets a turning knob be heard before it is saved */
  preview: (effects: readonly ChannelEffect[]) => void;
  change: (effects: readonly ChannelEffect[]) => void;
}) {
  const panel = useRef<HTMLFieldSetElement>(null);
  const effects = track.effects ?? [];
  useEffect(() => {
    panel.current?.focus();
  }, []);
  const add = (type: EffectType) => change([...effects, newEffect(type, crypto.randomUUID())]);
  const patched = (id: string, patch: Partial<ChannelEffect>) =>
    effects.map((item) => (item.id === id ? ({ ...item, ...patch } as ChannelEffect) : item));
  function move(from: number, to: number) {
    const next = effects.slice();
    [next[from], next[to]] = [next[to], next[from]];
    change(next);
  }

  return (
    <fieldset ref={panel} tabIndex={-1} id={id} className="channel-effects">
      <legend>{track.name} effects</legend>
      <fieldset
        className="channel-effect-controls"
        disabled={track.locked}
        aria-label="Effect controls"
      >
        <div className="editor-actions">
          {EFFECT_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              disabled={effects.length >= MAX_CHANNEL_EFFECTS}
              onClick={() => add(type)}
            >
              Add {effectNames[type].toLowerCase()}
            </button>
          ))}
        </div>
        {effects.length > 0 && (
          <ol className="channel-effect-list">
            {effects.map((effect, index) => {
              const title = effectNames[effect.type];
              const name = `${title} ${index + 1}`;
              const settings: Settings = effect;
              const initial: Settings = newEffect(effect.type, effect.id);
              return (
                <li
                  key={effect.id}
                  className="channel-effect"
                  role="group"
                  aria-label={name}
                  data-bypass={effect.bypass || undefined}
                >
                  <div className="channel-effect-bar">
                    <strong>{title}</strong>
                    <button
                      type="button"
                      aria-pressed={effect.bypass}
                      title="Hear the incoming sound alone"
                      onClick={() => change(patched(effect.id, { bypass: !effect.bypass }))}
                    >
                      Bypass
                    </button>
                    <div className="button-group">
                      {effects.length > 1 && (
                        <>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Move ${name} earlier`}
                            title="Move earlier"
                            disabled={index === 0}
                            onClick={() => move(index, index - 1)}
                          >
                            <Icon name="left" />
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Move ${name} later`}
                            title="Move later"
                            disabled={index === effects.length - 1}
                            onClick={() => move(index, index + 1)}
                          >
                            <Icon name="right" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Remove ${name}`}
                        title={`Remove ${title.toLowerCase()}`}
                        onClick={() => change(effects.filter((item) => item.id !== effect.id))}
                      >
                        <Icon name="remove" />
                      </button>
                    </div>
                  </div>
                  <div className="knobs">
                    {effectSettings[effect.type].map((setting) => {
                      const { label, step, format, turn, read } = effectKnob(setting);
                      const set = (value: number) => patched(effect.id, { [setting]: read(value) });
                      return (
                        <Knob
                          key={setting}
                          label={label}
                          value={turn(settings[setting] ?? 0)}
                          step={step}
                          initial={turn(initial[setting] ?? 0)}
                          format={format}
                          brief
                          disabled={track.locked}
                          change={(value) => preview(set(value))}
                          commit={(value) => change(set(value))}
                        />
                      );
                    })}
                  </div>
                  {effect.type === 'compressor' && (
                    <Sidechain
                      name={name}
                      effect={effect}
                      track={track}
                      tracks={tracks}
                      change={(sidechainTrackId) =>
                        change(patched(effect.id, { sidechainTrackId }))
                      }
                    />
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </fieldset>
    </fieldset>
  );
}
