import { useEffect, useRef } from 'react';
import {
  EFFECT_SETTINGS,
  EFFECT_TYPES,
  MAX_CHANNEL_EFFECTS,
  newEffect,
} from '../shared/channel-effects.js';
import type { ChannelEffect, EffectType } from '../shared/channel-effects.js';
import { isMidiTrack } from '../shared/midi-instrument.js';
import type { Project } from '../shared/project.js';
import { canListen } from '../shared/track-groups.js';
import { VOCAL_PRESETS, VOCAL_SCALE_IDS } from '../shared/vocal.js';
import type { VocalPresetValues, VocalScale } from '../shared/vocal.js';
import { isLocked } from './channel-owner.js';
import type { ChannelOwner } from './channel-owner.js';
import { Dropdown } from './dropdown.js';
import { PITCH_NAMES } from './editor-controls.js';
import { effectKnob } from './effect-values.js';
import { Icon } from './icons.js';
import { Knob } from './knob.js';

const effectNames = {
  delay: 'Delay',
  overdrive: 'Overdrive',
  reverb: 'Reverb',
  compressor: 'Compressor',
  vocal: 'Vocal',
} satisfies Record<EffectType, string>;
const effectSettings = {
  delay: ['timeMs', 'feedback', 'mix'],
  overdrive: ['driveDb', 'mix'],
  reverb: ['decayMs', 'damping', 'preDelayMs', 'mix'],
  compressor: ['thresholdDb', 'ratio', 'attackMs', 'releaseMs', 'makeupDb', 'mix'],
  vocal: ['tune', 'speedMs', 'deEss', 'compress', 'double', 'mix'],
} as const;

type Settings = Partial<Record<keyof typeof EFFECT_SETTINGS, number>>;

const scaleNames = {
  chromatic: 'All notes',
  major: 'Major',
  minor: 'Minor',
  harmonicMinor: 'Harmonic minor',
  majorPentatonic: 'Major pentatonic',
  minorPentatonic: 'Minor pentatonic',
} satisfies Record<VocalScale, string>;

type VocalEffect = Extract<ChannelEffect, { type: 'vocal' }>;

/** The preset that the settings of a vocal processor are those of, if there is one */
const presetOf = (effect: VocalEffect) =>
  VOCAL_PRESETS.find(({ values }) =>
    (Object.keys(values) as (keyof VocalPresetValues)[]).every(
      (key) => values[key] === effect[key],
    ),
  );

/** The preset of a vocal processor, and the notes that it tunes to */
function VocalChoices({
  name,
  effect,
  disabled,
  change,
}: {
  name: string;
  effect: VocalEffect;
  disabled: boolean;
  change: (patch: Partial<VocalEffect>) => void;
}) {
  const preset = presetOf(effect);
  return (
    <div className="channel-effect-vocal">
      <label>
        <span aria-hidden="true">Preset</span>
        <Dropdown<string>
          label={`Preset of ${name}`}
          disabled={disabled}
          value={preset?.id ?? ''}
          options={[
            ...(preset ? [] : [{ value: '', label: 'Own settings' }]),
            ...VOCAL_PRESETS.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          onChange={(id) => {
            const chosen = VOCAL_PRESETS.find((item) => item.id === id);
            if (chosen) change(chosen.values);
          }}
        />
      </label>
      <label>
        <span aria-hidden="true">Scale</span>
        <Dropdown<VocalScale>
          label={`Scale of ${name}`}
          disabled={disabled}
          value={effect.scale}
          options={VOCAL_SCALE_IDS.map((id) => ({ value: id, label: scaleNames[id] }))}
          onChange={(scale) => change({ scale })}
        />
      </label>
      <label>
        <span aria-hidden="true">Key</span>
        <Dropdown<string>
          label={`Key of ${name}`}
          disabled={disabled || effect.scale === 'chromatic'}
          value={String(effect.root)}
          options={PITCH_NAMES.map((label, root) => ({ value: String(root), label }))}
          onChange={(root) => change({ root: Number(root) })}
        />
      </label>
    </div>
  );
}

/** The track or the group that a compressor listens to */
function Sidechain({
  name,
  effect,
  track,
  project,
  change,
}: {
  name: string;
  effect: Extract<ChannelEffect, { type: 'compressor' }>;
  track: ChannelOwner;
  project: Project;
  change: (sidechainTrackId: string | undefined) => void;
}) {
  const current = effect.sidechainTrackId;
  // A compressor cannot hear itself, alone or through a group.
  const heard = ({ id }: { id: string }) =>
    id === current || (id !== track.id && canListen(project, track.id, id));
  return (
    <label className="channel-effect-sidechain">
      <span aria-hidden="true">Sidechain</span>
      <Dropdown<string>
        label={`Sidechain of ${name}`}
        disabled={isLocked(track)}
        value={current ?? ''}
        options={[
          { value: '', label: 'This channel' },
          // A MIDI track plays external gear, so there is nothing in the browser to listen to.
          ...project.tracks
            .filter((item) => heard(item) && (item.id === current || !isMidiTrack(item)))
            .map(({ id, name }) => ({ value: id, label: name })),
          ...(project.groups ?? [])
            .filter(heard)
            .map(({ id, name }) => ({ value: id, label: `${name} (group)` })),
        ]}
        onChange={(id) => change(id || undefined)}
      />
    </label>
  );
}

export function EffectControls({
  id,
  track,
  project,
  preview,
  change,
}: {
  id: string;
  track: ChannelOwner;
  /** Has the tracks and groups that a compressor can listen to, and the key for a vocal processor */
  project: Project;
  /** Lets a turning knob be heard before it is saved */
  preview: (effects: readonly ChannelEffect[]) => void;
  change: (effects: readonly ChannelEffect[]) => void;
}) {
  const panel = useRef<HTMLFieldSetElement>(null);
  const effects = track.effects ?? [];
  const locked = isLocked(track);
  useEffect(() => {
    panel.current?.focus();
  }, []);
  const add = (type: EffectType) => {
    const effect = newEffect(type, crypto.randomUUID());
    change([...effects, effect.type === 'vocal' ? { ...effect, root: project.key.root } : effect]);
  };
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
      <fieldset className="channel-effect-controls" disabled={locked} aria-label="Effect controls">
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
                  {effect.type === 'vocal' && (
                    <VocalChoices
                      name={name}
                      effect={effect}
                      disabled={locked}
                      change={(patch) => change(patched(effect.id, patch))}
                    />
                  )}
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
                          disabled={locked}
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
                      project={project}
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
