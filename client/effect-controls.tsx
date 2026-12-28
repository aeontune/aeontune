import { useEffect, useRef } from 'react';
import { EFFECT_SETTINGS, EFFECT_TYPES, MAX_CHANNEL_EFFECTS } from '../shared/channel-effects.js';
import type { ChannelEffect, EffectType } from '../shared/channel-effects.js';
import type { ProjectTrack } from '../shared/project.js';
import { NumberSetting } from './number-setting.js';

const effectNames = { delay: 'Delay', overdrive: 'Overdrive' } satisfies Record<EffectType, string>;

export function EffectControls({
  id,
  track,
  change,
}: {
  id: string;
  track: ProjectTrack;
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
  function replace(effect: ChannelEffect) {
    change(effects.map((item) => (item.id === effect.id ? effect : item)));
  }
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
              const name = `${effectNames[effect.type]} ${index + 1}`;
              return (
                <li key={effect.id}>
                  <fieldset className="channel-effect">
                    <legend>{name}</legend>
                    <div className="editor-actions">
                      <button
                        type="button"
                        aria-label={`Move ${name} up`}
                        disabled={index === 0}
                        onClick={() => move(index, index - 1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${name} down`}
                        disabled={index === effects.length - 1}
                        onClick={() => move(index, index + 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${name}`}
                        onClick={() => change(effects.filter((item) => item.id !== effect.id))}
                      >
                        Remove
                      </button>
                    </div>
                    <label>
                      <input
                        type="checkbox"
                        checked={effect.bypass}
                        onChange={(event) => replace({ ...effect, bypass: event.target.checked })}
                      />
                      Bypass
                    </label>
                    <NumberSetting
                      {...EFFECT_SETTINGS.mix}
                      value={effect.mix}
                      change={(mix) => replace({ ...effect, mix })}
                    />
                    {effect.type === 'delay' ? (
                      <>
                        <NumberSetting
                          {...EFFECT_SETTINGS.timeMs}
                          value={effect.timeMs}
                          change={(timeMs) => replace({ ...effect, timeMs })}
                        />
                        <NumberSetting
                          {...EFFECT_SETTINGS.feedback}
                          value={effect.feedback}
                          change={(feedback) => replace({ ...effect, feedback })}
                        />
                      </>
                    ) : (
                      <NumberSetting
                        {...EFFECT_SETTINGS.driveDb}
                        value={effect.driveDb}
                        change={(driveDb) => replace({ ...effect, driveDb })}
                      />
                    )}
                  </fieldset>
                </li>
              );
            })}
          </ol>
        )}
      </fieldset>
    </fieldset>
  );
}
