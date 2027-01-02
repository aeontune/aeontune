/** Sample interval for a transport pass, measured from the first captured sample. */
export function takeFrameRange({
  firstTime,
  firstBoundary,
  period,
  pass,
  latency,
  sampleRate,
}: {
  firstTime: number;
  firstBoundary: number;
  period: number;
  pass: number;
  latency: number;
  sampleRate: number;
}) {
  const boundary = firstBoundary + pass * period;
  const frame = (time: number) => Math.round((time + latency - firstTime) * sampleRate);
  return {
    from: frame(pass === 0 ? firstTime : boundary),
    limit: frame(boundary + period),
  };
}
