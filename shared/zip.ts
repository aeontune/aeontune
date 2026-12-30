/** A file of a ZIP archive */
export interface ZipEntry {
  name: string;
  data: Uint8Array;
  /** The data after `deflate`, for a file that is worth compressing */
  deflated?: Uint8Array;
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

const STORED = 0;
const DEFLATED = 8;

/** The largest size and offset that the format holds without its 64-bit extension */
const MAX_BYTES = 0xffffffff;

/**
 * A ZIP archive of files. They are stored as they are unless they come deflated: audio does not
 * get much smaller, and the files are not copied. Names are UTF-8.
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
  for (const { name, data, deflated } of entries) {
    const body = deflated ?? data;
    const path = new TextEncoder().encode(name);
    // Version 2.0, names in UTF-8, the method, then the time, checksum, sizes and name length.
    const fields = new DataView(new ArrayBuffer(26));
    fields.setUint16(0, 20, true);
    fields.setUint16(2, 0x0800, true);
    fields.setUint16(4, deflated ? DEFLATED : STORED, true);
    fields.setUint16(6, time, true);
    fields.setUint16(8, date, true);
    fields.setUint32(10, crc32(data), true);
    fields.setUint32(14, body.length, true);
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

    parts.push(local, body);
    directory.push(central);
    offset += local.length + body.length;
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

export async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A file in an archive that is being read. Nothing of it is unpacked before `read`. */
export interface ZippedFile {
  readonly name: string;
  /** The size that the archive claims. `read` never returns more or less. */
  readonly size: number;
  read(): Promise<Uint8Array<ArrayBuffer>>;
}

/** The end record and the longest comment behind it */
const MAX_END_BYTES = 22 + 0xffff;
const MAX_FILES = 2048;
const MAX_DIRECTORY_BYTES = 1024 * 1024;

const damaged = (): never => {
  throw new Error('This ZIP archive is damaged or of a kind that is not supported.');
};

/**
 * The files of a ZIP archive, from its central directory. Archives of other programs work too, as
 * long as they are not encrypted, split or in the 64-bit extension of the format.
 */
export async function readZip(archive: Blob): Promise<ZippedFile[]> {
  const view = async (start: number, length: number) => {
    if (start + length > archive.size) damaged();
    return new DataView(await archive.slice(start, start + length).arrayBuffer());
  };
  const tailLength = Math.min(archive.size, MAX_END_BYTES);
  const tail = await view(archive.size - tailLength, tailLength);
  let end = tailLength - 22;
  while (
    end >= 0 &&
    (tail.getUint32(end, true) !== 0x06054b50 ||
      end + 22 + tail.getUint16(end + 20, true) !== tailLength)
  )
    end--;
  if (end < 0) damaged();
  const count = tail.getUint16(end + 10, true);
  const length = tail.getUint32(end + 12, true);
  if (count > MAX_FILES || length > MAX_DIRECTORY_BYTES) damaged();
  const directory = await view(tail.getUint32(end + 16, true), length);

  const files: ZippedFile[] = [];
  let entry = 0;
  for (let index = 0; index < count; index++) {
    if (entry + 46 > length || directory.getUint32(entry, true) !== 0x02014b50) damaged();
    const encrypted = directory.getUint16(entry + 8, true) & 1;
    const method = directory.getUint16(entry + 10, true);
    const checksum = directory.getUint32(entry + 16, true);
    const packed = directory.getUint32(entry + 20, true);
    const size = directory.getUint32(entry + 24, true);
    const nameLength = directory.getUint16(entry + 28, true);
    const rest = directory.getUint16(entry + 30, true) + directory.getUint16(entry + 32, true);
    const place = directory.getUint32(entry + 42, true);
    if (entry + 46 + nameLength + rest > length) damaged();
    const name = new TextDecoder().decode(new Uint8Array(directory.buffer, entry + 46, nameLength));
    entry += 46 + nameLength + rest;
    files.push({
      name,
      size,
      async read() {
        if (encrypted || (method !== STORED && method !== DEFLATED)) damaged();
        const local = await view(place, 30);
        if (local.getUint32(0, true) !== 0x04034b50) damaged();
        const start = place + 30 + local.getUint16(26, true) + local.getUint16(28, true);
        if (start + packed > archive.size) damaged();
        const body = archive.slice(start, start + packed);
        if (method === STORED && packed !== size) damaged();
        const bytes =
          method === STORED ? new Uint8Array(await body.arrayBuffer()) : await inflate(body, size);
        if (crc32(bytes) !== checksum) damaged();
        return bytes;
      },
    });
  }
  return files;
}

/** Inflate to exactly the size that was claimed, and stop where the data goes on behind it. */
async function inflate(body: Blob, size: number) {
  const reader = body.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const bytes = new Uint8Array(size);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > size) {
      await reader.cancel();
      damaged();
    }
    bytes.set(value, length);
    length += value.length;
  }
  if (length !== size) damaged();
  return bytes;
}
