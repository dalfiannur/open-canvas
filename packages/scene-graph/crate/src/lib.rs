//! Open Canvas's scene graph semantics over `.fig` documents that `opencanvas-fig` reads. It
//! follows the TypeScript scene graph in `Open Canvas`'s `packages/scene-graph/src/`, which stays
//! the reference.
//!
//! So far it holds variables and their bindings: the collections and variables a document
//! defines, their values in each mode, resolving a variable through aliases, composed colors, and
//! formulas in the modes a layer is in, and the values a page's layers take from the variables
//! they bind. Its `convert` module turns a layer's record into the settings the scene graph holds
//! for it, as far as the TypeScript converter has been ported.

pub mod bindings;
mod component;
pub mod convert;
mod glyphs;
mod grids;
mod layout;
mod metadata;
mod motion;
mod paint;
mod placement;
mod records;
mod relative;
mod runs;
mod slide;
mod source;
mod text;
mod textpath;
pub mod variables;
mod vector;
#[cfg(all(target_arch = "wasm32", feature = "exports"))]
mod wasm;

pub use variables::Variables;

/// The README's examples, compiled as doc tests.
#[doc = include_str!("../README.md")]
#[cfg(doctest)]
pub struct ReadmeDoctests;
