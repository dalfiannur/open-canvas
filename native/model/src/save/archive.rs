//! A `.fig` file with another message in it: the canvas keeps its header and schema, and the
//! archive around it keeps every other entry byte for byte.

use std::io::Write as _;

use rawzip::{CompressionMethod, DataDescriptorOutput, ZipArchive, ZipArchiveWriter};

use super::SaveError;

/// What a bare canvas starts with, by its kind.
const CANVAS_HEADERS: [&[u8]; 3] = [b"fig-kiwi", b"fig-jam.", b"fig-deck"];
/// The level the message is compressed at; the reader takes any.
const LEVEL: i32 = 3;

pub(super) fn with_message(file: &[u8], message: &[u8]) -> Result<Vec<u8>, SaveError> {
    if is_canvas(file) {
        return canvas(file, message);
    }
    let archive = ZipArchive::from_slice(file).map_err(SaveError::archive)?;
    let mut writer = ZipArchiveWriter::new(Vec::with_capacity(file.len()));
    let mut replaced = false;
    for record in archive.entries() {
        let record = record.map_err(SaveError::archive)?;
        let path = record.file_path();
        let name = std::str::from_utf8(path.as_bytes()).map_err(SaveError::archive)?;
        let data = archive
            .get_entry(record.wayfinder())
            .map_err(SaveError::archive)?
            .data();
        if matches!(name, "canvas.fig" | "canvas") {
            let canvas = canvas(&inflated(data, record.compression_method())?, message)?;
            let (mut entry, config) = writer
                .new_file(name)
                .compression_method(CompressionMethod::STORE)
                .start()
                .map_err(SaveError::archive)?;
            let mut content = config.wrap(&mut entry);
            content.write_all(&canvas).map_err(SaveError::archive)?;
            let (_, written) = content.finish().map_err(SaveError::archive)?;
            entry.finish(written).map_err(SaveError::archive)?;
            replaced = true;
        } else {
            // The compressed bytes go across as they are, with the sizes the directory states.
            let (mut entry, _) = writer
                .new_file(name)
                .compression_method(record.compression_method())
                .start()
                .map_err(SaveError::archive)?;
            entry.write_all(data).map_err(SaveError::archive)?;
            entry
                .finish(DataDescriptorOutput::new(
                    record.crc32(),
                    record.uncompressed_size_hint(),
                ))
                .map_err(SaveError::archive)?;
        }
    }
    if !replaced {
        return Err(SaveError::Archive(
            "the archive has no canvas entry".to_owned(),
        ));
    }
    writer.finish().map_err(SaveError::archive)
}

fn is_canvas(bytes: &[u8]) -> bool {
    CANVAS_HEADERS
        .iter()
        .any(|header| bytes.starts_with(header))
}

fn inflated(data: &[u8], method: CompressionMethod) -> Result<Vec<u8>, SaveError> {
    match method {
        CompressionMethod::STORE => Ok(data.to_vec()),
        CompressionMethod::DEFLATE => miniz_oxide::inflate::decompress_to_vec(data)
            .map_err(|error| SaveError::Archive(error.to_string())),
        _ => Err(SaveError::Archive(
            "the canvas is compressed in a way that is not read".to_owned(),
        )),
    }
}

/// A canvas is its header, a version, and two chunks by length: the schema and the message.
fn canvas(old: &[u8], message: &[u8]) -> Result<Vec<u8>, SaveError> {
    let truncated = || SaveError::Archive("the canvas ends early".to_owned());
    let chunk_end = |at: usize| -> Result<usize, SaveError> {
        let length = old.get(at..at + 4).ok_or_else(truncated)?;
        let length = u32::from_le_bytes([length[0], length[1], length[2], length[3]]);
        Ok(at + 4 + usize::try_from(length).map_err(SaveError::archive)?)
    };
    let schema_end = chunk_end(12)?;
    let message_end = chunk_end(schema_end)?;
    // Zstandard with its decompressed size in the frame, which Figma requires.
    let compressed = zrip_encode::compress(message, LEVEL).map_err(SaveError::archive)?;
    let mut canvas = old.get(..schema_end).ok_or_else(truncated)?.to_vec();
    canvas.extend(
        u32::try_from(compressed.len())
            .map_err(SaveError::archive)?
            .to_le_bytes(),
    );
    canvas.extend(compressed);
    canvas.extend_from_slice(old.get(message_end..).ok_or_else(truncated)?);
    Ok(canvas)
}
