/** A file of a ZIP archive */
export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

export function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index++)
    crc = CRC_TABLE[(crc ^ bytes[index]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** The largest size and offset that the format holds without its 64-bit extension */
const MAX_BYTES = 0xffffffff;

/**
 * A ZIP archive of files that are stored as they are, without compression: audio does not get
 * much smaller, and the files are not copied. Names are UTF-8.
 */
export function zip(entries: readonly ZipEntry[], modified = new Date()): Blob {
  if (entries.length > 0xffff) throw new RangeError('Too many files for a ZIP archive');
  const time =
    (modified.getHours() << 11) | (modified.getMinutes() << 5) | (modified.getSeconds() >> 1);
  const date =
    (Math.max(0, modified.getFullYear() - 1980) << 9) |
    ((modified.getMonth() + 1) << 5) |
    modified.getDate();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const path = new TextEncoder().encode(name);
    // Version 2.0, names in UTF-8, stored, then the time, checksum, sizes and name length.
    const fields = new DataView(new ArrayBuffer(26));
    fields.setUint16(0, 20, true);
    fields.setUint16(2, 0x0800, true);
    fields.setUint16(4, 0, true);
    fields.setUint16(6, time, true);
    fields.setUint16(8, date, true);
    fields.setUint32(10, crc32(data), true);
    fields.setUint32(14, data.length, true);
    fields.setUint32(18, data.length, true);
    fields.setUint16(22, path.length, true);
    fields.setUint16(24, 0, true);
    const shared = new Uint8Array(fields.buffer);

    const local = new Uint8Array(4 + shared.length + path.length);
    new DataView(local.buffer).setUint32(0, 0x04034b50, true);
    local.set(shared, 4);
    local.set(path, 4 + shared.length);

    const central = new Uint8Array(46 + path.length);
    const view = new DataView(central.buffer);
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(4, 20, true);
    central.set(shared, 6);
    // No comment, one disk, no attributes, then the place of the file in the archive.
    view.setUint32(42, offset, true);
    central.set(path, 46);

    parts.push(local, data);
    directory.push(central);
    offset += local.length + data.length;
    if (offset > MAX_BYTES) throw new RangeError('Too much data for a ZIP archive');
  }
  const size = directory.reduce((sum, { length }) => sum + length, 0);
  if (offset + size > MAX_BYTES) throw new RangeError('Too much data for a ZIP archive');
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, new Uint8Array(end.buffer)] as BlobPart[], {
    type: 'application/zip',
  });
}
