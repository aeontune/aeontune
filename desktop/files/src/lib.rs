//! Songs as files: what `shared/project-file.ts` does in the web version, and the files that were
//! open before

mod project;
mod recent;
mod zip;

pub use project::{OpenedFile, Stamp, open, read, shown};
pub use recent::{Entry, MOST, Recent, app_folder};
