//! Reads the ZIP archives that `readZip` in `shared/zip.ts` reads, refuses the same ones, and writes
//! them as `zip` does

use flate2::write::DeflateEncoder;
use flate2::{Compression, Crc, Decompress, FlushDecompress, Status};
use std::io::{Error, ErrorKind, Read, Result, Seek, SeekFrom, Write};

const STORED: u16 = 0;
const DEFLATED: u16 = 8;
/// The end record and the longest comment behind it
const END: usize = 22;
const MAX_END: u64 = END as u64 + 0xffff;
const MAX_FILES: u16 = 2048;
const MAX_DIRECTORY: u32 = 1024 * 1024;

/// A file in the archive. Nothing of it is unpacked before `read`.
pub struct Entry {
    pub name: String,
    /// The size that the archive claims. `read` never returns more or less.
    pub size: u32,
    packed: u32,
    checksum: u32,
    method: u16,
    encrypted: bool,
    place: u32,
}

/// Anything that is wrong with the archive itself
pub fn damaged() -> Error {
    ErrorKind::InvalidData.into()
}

fn view(archive: &mut (impl Read + Seek), from: u64, length: u64, size: u64) -> Result<Vec<u8>> {
    if from + length > size {
        return Err(damaged());
    }
    archive.seek(SeekFrom::Start(from))?;
    let mut bytes = vec![0; length as usize];
    archive.read_exact(&mut bytes)?;
    Ok(bytes)
}

fn short(bytes: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([bytes[at], bytes[at + 1]])
}

fn long(bytes: &[u8], at: usize) -> u32 {
    u32::from(short(bytes, at)) | u32::from(short(bytes, at + 2)) << 16
}

/// The files of an archive, from its central directory
/// @param size The length of the archive
pub fn entries(archive: &mut (impl Read + Seek), size: u64) -> Result<Vec<Entry>> {
    let length = size.min(MAX_END);
    let tail = view(archive, size - length, length, size)?;
    let ends = |at: &usize| {
        long(&tail, *at) == 0x0605_4b50
            && at + END + usize::from(short(&tail, at + 20)) == tail.len()
    };
    let places = 0..(tail.len() + 1).saturating_sub(END);
    let end = places.rev().find(ends).ok_or_else(damaged)?;
    let (count, length) = (short(&tail, end + 10), long(&tail, end + 12));
    if count > MAX_FILES || length > MAX_DIRECTORY {
        return Err(damaged());
    }
    let start = u64::from(long(&tail, end + 16));
    let directory = view(archive, start, u64::from(length), size)?;
    let mut entries = Vec::with_capacity(usize::from(count));
    let mut rest = &directory[..];
    for _ in 0..count {
        if rest.len() < 46 || long(rest, 0) != 0x0201_4b50 {
            return Err(damaged());
        }
        let name = 46 + usize::from(short(rest, 28));
        let next = name + usize::from(short(rest, 30)) + usize::from(short(rest, 32));
        if next > rest.len() {
            return Err(damaged());
        }
        entries.push(Entry {
            name: String::from_utf8_lossy(&rest[46..name]).into_owned(),
            size: long(rest, 24),
            packed: long(rest, 20),
            checksum: long(rest, 16),
            method: short(rest, 10),
            encrypted: short(rest, 8) & 1 == 1,
            place: long(rest, 42),
        });
        rest = &rest[next..];
    }
    Ok(entries)
}

impl Entry {
    /// @param size The length of the archive
    pub fn read(&self, archive: &mut (impl Read + Seek), size: u64) -> Result<Vec<u8>> {
        if self.encrypted || ![STORED, DEFLATED].contains(&self.method) {
            return Err(damaged());
        }
        let place = u64::from(self.place);
        let local = view(archive, place, 30, size)?;
        if long(&local, 0) != 0x0403_4b50 {
            return Err(damaged());
        }
        let start = place + 30 + u64::from(short(&local, 26)) + u64::from(short(&local, 28));
        if self.method == STORED && self.packed != self.size {
            return Err(damaged());
        }
        let body = view(archive, start, u64::from(self.packed), size)?;
        let bytes = match self.method {
            STORED => body,
            _ => inflate(&body, self.size as usize)?,
        };
        let mut sum = Crc::new();
        sum.update(&bytes);
        if sum.sum() != self.checksum {
            return Err(damaged());
        }
        Ok(bytes)
    }
}

/// Inflate to exactly the size that was claimed.
fn inflate(body: &[u8], size: usize) -> Result<Vec<u8>> {
    // A byte more than it should be, which shows that the data goes on
    let mut bytes = Vec::with_capacity(size + 1);
    let mut stream = Decompress::new(false);
    loop {
        let before = (stream.total_in(), stream.total_out());
        let left = &body[before.0 as usize..];
        let status = stream
            .decompress_vec(left, &mut bytes, FlushDecompress::Finish)
            .map_err(|_| damaged())?;
        let after = (stream.total_in(), stream.total_out());
        match status {
            Status::StreamEnd if after == (body.len() as u64, size as u64) => return Ok(bytes),
            Status::StreamEnd => return Err(damaged()),
            _ if after == before || bytes.len() > size => return Err(damaged()),
            _ => {}
        }
    }
}

/// Writes an archive from its start to its end. Names are UTF-8.
pub struct Writer<Out> {
    out: Out,
    /// The date and the time of every file, as the format has them
    time: [u8; 4],
    directory: Vec<u8>,
    count: u16,
    place: u32,
}

fn too_much() -> Error {
    Error::other("too much data for an archive")
}

impl<Out: Write> Writer<Out> {
    pub fn new(out: Out, modified: jiff::civil::DateTime) -> Self {
        let part = |x: i8| u16::from(x.unsigned_abs());
        let time = part(modified.hour()) << 11
            | part(modified.minute()) << 5
            | part(modified.second()) >> 1;
        let year = (modified.year() - 1980).clamp(0, 127) as u16;
        let date = year << 9 | part(modified.month()) << 5 | part(modified.day());
        let ([a, b], [c, d]) = (time.to_le_bytes(), date.to_le_bytes());
        Self {
            out,
            time: [a, b, c, d],
            directory: Vec::new(),
            count: 0,
            place: 0,
        }
    }

    /// Add a file. Sound does not get much smaller, so it is stored as it is.
    pub fn add(&mut self, name: &str, data: &[u8], deflate: bool) -> Result<()> {
        let packed = if deflate {
            let mut stream = DeflateEncoder::new(Vec::new(), Compression::default());
            stream.write_all(data)?;
            Some(stream.finish()?)
        } else {
            None
        };
        let body = packed.as_deref().unwrap_or(data);
        let size = |bytes: &[u8]| u32::try_from(bytes.len()).map_err(|_| too_much());
        let mut sum = Crc::new();
        sum.update(data);
        let name_length = u16::try_from(name.len()).map_err(|_| too_much())?;
        // Version 2.0, names in UTF-8, the method, then the time, checksum, sizes and name length.
        let mut fields = vec![20, 0, 0, 8];
        fields.extend(if deflate { DEFLATED } else { STORED }.to_le_bytes());
        fields.extend(self.time);
        fields.extend(sum.sum().to_le_bytes());
        fields.extend(size(body)?.to_le_bytes());
        fields.extend(size(data)?.to_le_bytes());
        fields.extend(name_length.to_le_bytes());
        fields.extend([0, 0]);

        self.out.write_all(&0x0403_4b50_u32.to_le_bytes())?;
        self.out.write_all(&fields)?;
        self.out.write_all(name.as_bytes())?;
        self.out.write_all(body)?;

        self.directory.extend(0x0201_4b50_u32.to_le_bytes());
        self.directory.extend([20, 0]);
        self.directory.extend(&fields);
        // No comment, one disk, no attributes, then the place of the file in the archive.
        self.directory.extend([0; 10]);
        self.directory.extend(self.place.to_le_bytes());
        self.directory.extend(name.as_bytes());

        let length = 30 + name.len() as u64 + body.len() as u64;
        let place = u64::from(self.place) + length;
        self.place = u32::try_from(place).map_err(|_| too_much())?;
        self.count = self.count.checked_add(1).ok_or_else(too_much)?;
        Ok(())
    }

    pub fn finish(mut self) -> Result<Out> {
        let size = u32::try_from(self.directory.len()).map_err(|_| too_much())?;
        self.place.checked_add(size).ok_or_else(too_much)?;
        self.out.write_all(&self.directory)?;
        self.out.write_all(&0x0605_4b50_u32.to_le_bytes())?;
        self.out.write_all(&[0; 4])?;
        self.out.write_all(&self.count.to_le_bytes())?;
        self.out.write_all(&self.count.to_le_bytes())?;
        self.out.write_all(&size.to_le_bytes())?;
        self.out.write_all(&self.place.to_le_bytes())?;
        self.out.write_all(&[0; 2])?;
        Ok(self.out)
    }
}
