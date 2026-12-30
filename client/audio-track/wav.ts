/** Samples as 24-bit integers, or as 32-bit floats that also keep what is louder than full scale */
export type WavFormat = 'pcm24' | 'float32';

/**
 * A WAV file from the channels of a sound, with 24-bit samples unless floats are asked for. Every
 * browser that plays audio can decode both again.
 */
export function encodeWav(
  channels: readonly Float32Array[],
  sampleRate: number,
  format: WavFormat = 'pcm24',
): ArrayBuffer {
  const count = channels.length;
  const frames = channels[0]?.length ?? 0;
  const float = format === 'float32';
  const bytes = float ? 4 : 3;
  const size = frames * count * bytes;
  // A format other than integer PCM has a longer format chunk and a chunk with the frame count.
  const head = float ? 58 : 44;
  const buffer = new ArrayBuffer(head + size);
  const view = new DataView(buffer);
  const ascii = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index++)
      view.setUint8(offset + index, text.charCodeAt(index));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, head - 8 + size, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, float ? 18 : 16, true);
  view.setUint16(20, float ? 3 : 1, true);
  view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * count * bytes, true);
  view.setUint16(32, count * bytes, true);
  view.setUint16(34, bytes * 8, true);
  if (float) {
    view.setUint16(36, 0, true);
    ascii(38, 'fact');
    view.setUint32(42, 4, true);
    view.setUint32(46, frames, true);
  }
  ascii(head - 8, 'data');
  view.setUint32(head - 4, size, true);
  let offset = head;
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < count; channel++) {
      const sample = channels[channel][frame] || 0;
      if (float) view.setFloat32(offset, sample, true);
      else {
        const limited = Math.max(-1, Math.min(1, sample));
        const value = Math.round(limited < 0 ? limited * 0x800000 : limited * 0x7fffff);
        view.setUint8(offset, value & 255);
        view.setUint8(offset + 1, (value >> 8) & 255);
        view.setUint8(offset + 2, (value >> 16) & 255);
      }
      offset += bytes;
    }
  }
  return buffer;
}
