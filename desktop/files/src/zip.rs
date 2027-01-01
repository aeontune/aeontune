//! Reads the ZIP archives that `readZip` in `shared/zip.ts` reads, and refuses the same ones

use flate2::{Crc, Decompress, FlushDecompress, Status};
use std::io::{Error, ErrorKind, Read, Result, Seek, SeekFrom};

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
