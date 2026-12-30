import { crc32 as reference } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32, zip } from './zip.js';

describe('ZIP archive', () => {
  const text = (value: string) => new TextEncoder().encode(value);

  it('computes the checksum that zlib computes', () => {
    const bytes = Uint8Array.from({ length: 5000 }, (_, index) => (index * 31 + 7) & 255);
    expect(crc32(bytes)).toBe(reference(bytes));
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('stores files with their names, sizes, checksums and places', async () => {
    const files = [
      { name: '01 Kick.wav', data: text('first file') },
      { name: '02 Sähkö ♫.wav', data: text('the second file') },
    ];
    const archive = zip(files, new Date(2026, 11, 30, 16, 45, 10));
    expect(archive.type).toBe('application/zip');
    const bytes = new Uint8Array(await archive.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const end = bytes.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 8, true)).toBe(2);
    expect(view.getUint16(end + 10, true)).toBe(2);
    let entry = view.getUint32(end + 16, true);
    expect(entry + view.getUint32(end + 12, true)).toBe(end);
    for (const { name, data } of files) {
      expect(view.getUint32(entry, true)).toBe(0x02014b50);
      // Names are UTF-8 and nothing is compressed.
      expect(view.getUint16(entry + 8, true)).toBe(0x0800);
      expect(view.getUint16(entry + 10, true)).toBe(0);
      expect(view.getUint16(entry + 12, true)).toBe((16 << 11) | (45 << 5) | 5);
      expect(view.getUint16(entry + 14, true)).toBe((46 << 9) | (12 << 5) | 30);
      expect(view.getUint32(entry + 16, true)).toBe(reference(data));
      expect(view.getUint32(entry + 20, true)).toBe(data.length);
      expect(view.getUint32(entry + 24, true)).toBe(data.length);
      const length = view.getUint16(entry + 28, true);
      const path = bytes.subarray(entry + 46, entry + 46 + length);
      expect(new TextDecoder().decode(path)).toBe(name);

      const local = view.getUint32(entry + 42, true);
      expect(view.getUint32(local, true)).toBe(0x04034b50);
      // The local header repeats the fields of the directory.
      expect(bytes.subarray(local + 4, local + 30)).toEqual(bytes.subarray(entry + 6, entry + 32));
      expect(bytes.subarray(local + 30, local + 30 + length)).toEqual(path);
      const start = local + 30 + length;
      expect(bytes.subarray(start, start + data.length)).toEqual(data);
      entry += 46 + length;
    }
    expect(entry).toBe(end);
  });

  it('makes an empty archive and refuses more files than the format counts', async () => {
    expect((await zip([]).arrayBuffer()).byteLength).toBe(22);
    const file = { name: 'a', data: new Uint8Array() };
    expect(() => zip(Array.from({ length: 0x10000 }, () => file))).toThrow(RangeError);
  });
});
