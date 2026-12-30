/**
 * The beat that plays, kept outside React state. A new beat then redraws only what shows it,
 * and not the timeline, the rack and the mixer with it.
 */
export interface BeatClock {
  /** The tick of the beat */
  get: () => number;
  set: (tick: number) => void;
  /** Hear of every change of beat. The returned function stops listening. */
  subscribe: (listener: () => void) => () => void;
}

export function beatClock(initial = 0): BeatClock {
  let tick = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => tick,
    set(next) {
      if (next === tick) return;
      tick = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
