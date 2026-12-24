//! Reads and writes draw.io (diagrams.net) files: `.drawio` and `.dio`, plain or with compressed
//! pages, and the diagram a draw.io PNG or SVG export embeds. The result is the document model of
//! `packages/drawio/src/model.ts`, with no scene graph; `@open-pencil/core` converts it to and
//! from design layers.
//!
//! Everything a file unpacks, its compressed pages and image chunks together, shares one size
//! limit, which the caller gives as a [`Budget`].

use std::fmt;

mod embedded;
mod inflate;
pub mod model;
pub mod pairs;
mod read;
pub mod style;
mod text;
mod write;
mod xml;

#[cfg(feature = "exports")]
mod wasm;

pub use embedded::read_bytes;
pub use inflate::Budget;
pub use model::File;
pub use read::parse_file;
pub use write::write_file;

/// Why a file could not be read or written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error(String);

impl Error {
    pub(crate) fn new(message: impl Into<String>) -> Self {
        Self(message.into())
    }
}

impl fmt::Display for Error {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

impl std::error::Error for Error {}
