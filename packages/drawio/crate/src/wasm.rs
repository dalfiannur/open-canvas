//! Raw exports for WebAssembly hosts, with no binding generator: bytes and text cross as
//! (pointer, length), and a result lands in one output buffer whose length the call returns.
//!
//! The host's contract: every (pointer, length) an export takes is a buffer the host got from
//! `alloc` with that length and filled, and frees with `dealloc` after the call returns
//! (`withBytes` in `packages/drawio/src/module.ts`). An export reads it only during the call.
//! After a call, `status` says what the output buffer holds: [`OK`], [`NONE`], or [`FAILED`].

use std::alloc::{Layout, alloc as raw_alloc, dealloc as raw_dealloc};
use std::cell::{Cell, RefCell};

use crate::{Budget, File, parse_file, read_bytes, write_file};

/// The output is the JSON of the file read, or the XML of the file written.
const OK: u32 = 0;
/// The bytes hold no draw.io diagram; the output is empty.
const NONE: u32 = 1;
/// The output is why the file could not be read or written.
const FAILED: u32 = 2;

thread_local! {
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static STATUS: Cell<u32> = const { Cell::new(OK) };
}

fn finish(status: u32, output: Vec<u8>) -> usize {
    let length = output.len();
    OUTPUT.set(output);
    STATUS.set(status);
    length
}

fn finish_file(file: Result<Option<File>, String>) -> usize {
    match file {
        Ok(Some(file)) => match serde_json::to_vec(&file) {
            Ok(json) => finish(OK, json),
            Err(error) => finish(FAILED, error.to_string().into_bytes()),
        },
        Ok(None) => finish(NONE, Vec::new()),
        Err(message) => finish(FAILED, message.into_bytes()),
    }
}

/// The bytes of a buffer the host passes.
///
/// # Safety
///
/// `pointer` and `length` follow the host's contract above, and the slice is not kept past the
/// call.
unsafe fn bytes<'a>(pointer: *const u8, length: usize) -> &'a [u8] {
    if length == 0 {
        &[]
    } else {
        // SAFETY: by the contract, `pointer` points at `length` initialized bytes `alloc`
        // returned.
        unsafe { std::slice::from_raw_parts(pointer, length) }
    }
}

/// One byte per byte, at least one, so no allocation is zero-sized. A length no layout holds
/// traps: the host writes into what `alloc` returns without checking it.
#[expect(
    clippy::expect_used,
    reason = "a trap is the only answer the host reads for a buffer it cannot have"
)]
fn layout(length: usize) -> Layout {
    Layout::from_size_align(length.max(1), 1).expect("a buffer length within `isize::MAX`")
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    // SAFETY: `layout` has a nonzero size.
    unsafe { raw_alloc(layout(length)) }
}

#[unsafe(no_mangle)]
pub extern "C" fn dealloc(pointer: *mut u8, length: usize) {
    // SAFETY: the host frees a buffer `alloc` returned for the same `length`, so the same layout.
    unsafe { raw_dealloc(pointer, layout(length)) }
}

#[unsafe(no_mangle)]
pub extern "C" fn output_ptr() -> *const u8 {
    OUTPUT.with_borrow(Vec::as_ptr)
}

/// What the last call left in the output buffer.
#[unsafe(no_mangle)]
pub extern "C" fn status() -> u32 {
    STATUS.get()
}

/// The file in a `.drawio` or `.dio` file, or a PNG or SVG export that embeds one, as JSON.
/// Everything it unpacks shares `limit` bytes.
#[unsafe(no_mangle)]
pub extern "C" fn read_file_bytes(pointer: *const u8, length: usize, limit: usize) -> usize {
    // SAFETY: the host passes its buffers by the contract above.
    let file = unsafe { bytes(pointer, length) };
    finish_file(read_bytes(file, &mut Budget::new(limit)).map_err(|error| error.to_string()))
}

/// The file in draw.io XML given as UTF-8 text, as JSON.
#[unsafe(no_mangle)]
pub extern "C" fn read_file_text(pointer: *const u8, length: usize, limit: usize) -> usize {
    // SAFETY: the host passes its buffers by the contract above.
    let source = unsafe { bytes(pointer, length) };
    finish_file(
        std::str::from_utf8(source)
            .map(|source| parse_file(source, &mut Budget::new(limit)))
            .map_err(|error| error.to_string()),
    )
}

/// The XML of the file given as JSON.
#[unsafe(no_mangle)]
pub extern "C" fn write_file_json(pointer: *const u8, length: usize) -> usize {
    // SAFETY: the host passes its buffers by the contract above.
    let json = unsafe { bytes(pointer, length) };
    match serde_json::from_slice::<File>(json) {
        Ok(file) => match write_file(&file) {
            Ok(xml) => finish(OK, xml.into_bytes()),
            Err(error) => finish(FAILED, error.to_string().into_bytes()),
        },
        Err(error) => finish(FAILED, error.to_string().into_bytes()),
    }
}
