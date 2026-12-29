import { useEffect, useRef } from 'react';
import { EFFECT_SETTINGS, EFFECT_TYPES, MAX_CHANNEL_EFFECTS } from '../shared/channel-effects.js';
import type { ChannelEffect, EffectType } from '../shared/channel-effects.js';
import type { ProjectTrack } from '../shared/project.js';
import { effectKnob } from './effect-values.js';
import { Icon } from './icons.js';
import { Knob } from './knob.js';

const effectNames = { delay: 'Delay', overdrive: 'Overdrive' } satisfies Record<EffectType, string>;
const effectSettings = {
  delay: ['timeMs', 'feedback', 'mix'],
  overdrive: ['driveDb', 'mix'],
} as const;

export function EffectControls({
  id,
  track,
  preview,
  change,
}: {
  id: string;
  track: ProjectTrack;
  /** Lets a turning knob be heard before it is saved */
  preview: (effects: readonly ChannelEffect[]) => void;
  change: (effects: readonly ChannelEffect[]) => void;
}) {
  const panel = useRef<HTMLFieldSetElement>(null);
  const effects = track.effects ?? [];
  useEffect(() => {
    panel.current?.focus();
  }, []);
  function add(type: EffectType) {
    const base = { id: crypto.randomUUID(), mix: EFFECT_SETTINGS.mix.initial, bypass: false };
    const effect: ChannelEffect =
      type === 'delay'
        ? {
            ...base,
            type,
            timeMs: EFFECT_SETTINGS.timeMs.initial,
            feedback: EFFECT_SETTINGS.feedback.initial,
          }
        : { ...base, type, driveDb: EFFECT_SETTINGS.driveDb.initial };
    change([...effects, effect]);
  }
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
              const settings: Partial<Record<keyof typeof EFFECT_SETTINGS, number>> = effect;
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
                      const { label, step, initial, format, turn, read } = effectKnob(setting);
                      const set = (value: number) => patched(effect.id, { [setting]: read(value) });
                      return (
                        <Knob
                          key={setting}
                          label={label}
                          value={turn(settings[setting] ?? 0)}
                          step={step}
                          initial={initial}
                          format={format}
                          brief
                          disabled={track.locked}
                          change={(value) => preview(set(value))}
                          commit={(value) => change(set(value))}
                        />
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </fieldset>
    </fieldset>
  );
}
