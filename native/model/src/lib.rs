//! The layer tree Open Canvas's native windows draw and edit: a `.fig` file read into values a
//! canvas can paint, and the arithmetic of looking at it.

pub mod align;
pub mod autolayout;
pub mod bitmap;
pub mod boolean;
pub mod clipboard;
pub mod components;
pub mod compose;
pub mod create;
pub mod document;
pub mod duplicate;
pub mod flatten;
pub mod grids;
pub mod group;
pub mod history;
pub mod layout;
mod network;
pub mod pages;
pub mod paint;
pub mod props;
pub mod regular;
pub mod relocate;
pub mod remove;
pub mod resize;
pub mod restack;
pub mod save;
pub mod snap;
pub mod styles;
pub mod text;
pub mod turn;
pub mod variants;
pub mod view;
