import { useEffect, useRef } from 'react';
import type { MasterReading } from './master-bus.js';

const FLOOR_DB = -60;

export function decibels(gain: number) {
  return gain > 0 ? 20 * Math.log10(gain) : -Infinity;
}

export function formatDecibels(gain: number) {
  const value = decibels(gain);
  return value === -Infinity ? '−∞ dB' : `${value.toFixed(1).replace('-', '−')} dB`;
}

/** A level in decibels with a unit, such as −14.2 LUFS. Silence and no reading are a dash. */
export function formatLevel(value: number | undefined, unit: string, digits = 1) {
  if (value === undefined || !Number.isFinite(value)) return '–';
  // No minus before a zero that only the rounding made
  const text = value.toFixed(digits).replace(/^-(?=0\.?0*$)/, '');
  return `${text.replace('-', '−')} ${unit}`;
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

/** Milliseconds between two paints of the numbers, which is how often the limiter reports */
const READOUT_MS = 100;

/**
 * The loudness of the output and the work of its limiter as numbers on the master strip. Paints
 * outside React, like the meters.
 */
export function MasterReadout({
  read,
  active,
}: {
  read: () => MasterReading | undefined;
  active: boolean;
}) {
  const loudness = useRef<HTMLElement>(null);
  const reduction = useRef<HTMLElement>(null);
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  useEffect(() => {
    if (!active) return;
    const [loud, limited] = [loudness.current, reduction.current];
    const paint = () => {
      const reading = latest.current();
      if (loud) loud.textContent = formatLevel(reading?.shortTerm, 'LUFS');
      if (limited) limited.textContent = formatLevel(reading?.reduction, 'dB');
    };
    paint();
    const timer = window.setInterval(paint, READOUT_MS);
    return () => {
      window.clearInterval(timer);
      if (loud) loud.textContent = '–';
      if (limited) limited.textContent = '–';
    };
  }, [active]);
  return (
    <dl className="master-readout">
      <div title="Loudness of the last 3 seconds of the output (short-term, ITU-R BS.1770)">
        <dt>Loudness</dt>
        <dd ref={loudness}>–</dd>
      </div>
      <div title="The most that the limiter turned the output down in the last second">
        <dt>Limiter</dt>
        <dd ref={reduction}>–</dd>
      </div>
    </dl>
  );
}
