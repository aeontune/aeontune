import { useEffect, useRef } from 'react';

const FLOOR_DB = -60;

export function decibels(gain: number) {
  return gain > 0 ? 20 * Math.log10(gain) : -Infinity;
}

export function formatDecibels(gain: number) {
  const value = decibels(gain);
  return value === -Infinity ? '−∞ dB' : `${value.toFixed(1).replace('-', '−')} dB`;
}

/** Meter height from 0 to 1 on a scale from -60 to 0 dBFS */
export function meterPosition(peak: number) {
  return Math.min(1, Math.max(0, 1 - decibels(peak) / FLOOR_DB));
}

/** Paints outside React, so meters do not re-render the mixer on every frame. */
export function LevelMeter({ read, active }: { read: () => number; active: boolean }) {
  const bar = useRef<HTMLSpanElement>(null);
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let shown = 0;
    const element = bar.current;
    const paint = () => {
      // Rise at once and fall gradually, as a peak meter does.
      shown = Math.max(meterPosition(latest.current()), shown - 0.015);
      element?.style.setProperty('--level', shown.toFixed(3));
      frame = requestAnimationFrame(paint);
    };
    paint();
    return () => {
      cancelAnimationFrame(frame);
      element?.style.setProperty('--level', '0');
    };
  }, [active]);
  return <span ref={bar} className="level-meter" aria-hidden="true" />;
}
