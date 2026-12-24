//! The draw.io diagram inside a file: the file itself for `.drawio` and `.dio`, or the one a PNG
//! export embeds in a text chunk or an SVG export in its root's `content`.

use crate::Error;
use crate::inflate::Budget;
use crate::model::File;
use crate::read::read_root;
use crate::text::{latin1, percent_decoded, utf8};
use crate::xml::{Xml, attribute, local_name};

/// A PNG starts with its eight-byte signature, and its chunks follow.
const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
/// The keyword draw.io stores its diagram under in a PNG's text chunks.
const DRAWIO_KEYWORD: &str = "mxfile";
/// A chunk's length and type come before its data.
const CHUNK_HEADER: usize = 8;
/// A chunk's CRC follows its data.
const CHUNK_CRC: usize = 4;

/// Where a NUL byte ends the field that starts at `from`.
fn field_end(data: &[u8], from: usize) -> Option<usize> {
    data.get(from..)?
        .iter()
        .position(|&byte| byte == 0)
        .map(|at| from + at)
}

/// The diagram a text chunk holds when its keyword is draw.io's: `tEXt` as Latin-1, `zTXt`
/// zlib-compressed, `iTXt` as UTF-8, compressed or not. draw.io percent-encodes the XML in all
/// three.
fn chunk_diagram(kind: &[u8], data: &[u8], budget: &mut Budget) -> Result<Option<String>, Error> {
    let Some(keyword_end) = field_end(data, 0) else {
        return Ok(None);
    };
    if latin1(&data[..keyword_end]) != DRAWIO_KEYWORD {
        return Ok(None);
    }
    let after = |from: usize| data.get(from..).unwrap_or_default();
    let text = match kind {
        b"tEXt" => percent_decoded(&latin1(after(keyword_end + 1))),
        // The compression method byte, then a zlib stream: a 2-byte header before raw deflate.
        b"zTXt" => percent_decoded(&latin1(&budget.inflate(after(keyword_end + 4))?)),
        // iTXt: compressed flag and method, then language and translated keyword, each NUL-ended.
        _ => {
            let compressed = data.get(keyword_end + 1) == Some(&1);
            let translated_end = field_end(data, keyword_end + 3)
                .and_then(|language_end| field_end(data, language_end + 1));
            let Some(translated_end) = translated_end else {
                return Ok(None);
            };
            let text = after(translated_end + 1);
            percent_decoded(&utf8(&if compressed {
                budget.inflate(text.get(2..).unwrap_or_default())?
            } else {
                text.to_vec()
            }))
        }
    };
    Ok(Some(text))
}

/// The draw.io diagram a PNG export carries, or `None` when it carries none. A compressed chunk
/// that is damaged or too large to unpack is an error that says so.
fn diagram_in_png(bytes: &[u8], budget: &mut Budget) -> Result<Option<String>, Error> {
    let mut offset = PNG_SIGNATURE.len();
    while offset + CHUNK_HEADER <= bytes.len() {
        let length = u32::from_be_bytes([
            bytes[offset],
            bytes[offset + 1],
            bytes[offset + 2],
            bytes[offset + 3],
        ]);
        let kind = &bytes[offset + 4..offset + CHUNK_HEADER];
        let start = offset + CHUNK_HEADER;
        if kind == b"IEND" {
            return Ok(None);
        }
        let end = usize::try_from(length)
            .ok()
            .and_then(|length| start.checked_add(length))
            .filter(|&end| end <= bytes.len())
            .ok_or_else(|| {
                Error::new("Could not read the draw.io diagram in this image: it is cut short")
            })?;
        if matches!(kind, b"tEXt" | b"zTXt" | b"iTXt") {
            let diagram = chunk_diagram(kind, &bytes[start..end], budget)
                .map_err(|_| Error::new("Could not read the draw.io diagram in this image"))?;
            if let Some(diagram) = diagram.filter(|diagram| !diagram.is_empty()) {
                return Ok(Some(diagram));
            }
        }
        offset = end + CHUNK_CRC;
    }
    Ok(None)
}

/// The draw.io file in `bytes`: a `.drawio` or `.dio` file, or the diagram a draw.io PNG or SVG
/// export embeds. `Ok(None)` when the bytes hold no draw.io diagram; an error when a PNG's
/// diagram is damaged. Everything the file unpacks shares `budget`.
pub fn read_bytes(bytes: &[u8], budget: &mut Budget) -> Result<Option<File>, Error> {
    let source = if bytes.starts_with(&PNG_SIGNATURE) {
        match diagram_in_png(bytes, budget)? {
            Some(source) => source,
            None => return Ok(None),
        }
    } else {
        utf8(bytes)
    };
    let Some(parsed) = Xml::parse(&source) else {
        return Ok(None);
    };
    let root = parsed.root();
    if local_name(root) != "svg" {
        return Ok(read_root(root, budget));
    }
    let Some(content) = attribute(root, "content").filter(|content| !content.is_empty()) else {
        return Ok(None);
    };
    Ok(Xml::parse(content).and_then(|inner| read_root(inner.root(), budget)))
}

#[cfg(test)]
mod tests {
    use super::*;

    const MODEL: &str =
        r#"<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>"#;

    fn chunk(kind: &str, data: &[u8]) -> Vec<u8> {
        let mut chunk = u32::try_from(data.len()).unwrap().to_be_bytes().to_vec();
        chunk.extend_from_slice(kind.as_bytes());
        chunk.extend_from_slice(data);
        chunk.extend_from_slice(&[0; 4]);
        chunk
    }

    fn png(chunks: &[Vec<u8>]) -> Vec<u8> {
        let mut bytes = PNG_SIGNATURE.to_vec();
        bytes.extend(chunk("IHDR", &[0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]));
        for chunk in chunks {
            bytes.extend_from_slice(chunk);
        }
        bytes.extend(chunk("IEND", &[]));
        bytes
    }

    #[test]
    fn reads_a_png_text_chunk_and_ignores_other_keywords() {
        let text = |keyword: &str, value: &str| {
            let mut data = format!("{keyword}\0").into_bytes();
            data.extend_from_slice(value.replace('<', "%3C").replace('>', "%3E").as_bytes());
            png(&[chunk("tEXt", &data)])
        };
        let mut budget = Budget::new(1 << 20);
        let file = read_bytes(&text("mxfile", MODEL), &mut budget).unwrap();
        assert_eq!(file.map(|file| file.pages.len()), Some(1));
        assert_eq!(
            read_bytes(&text("Software", "paint.net"), &mut budget).unwrap(),
            None
        );
    }

    #[test]
    fn says_a_png_cut_short_cannot_be_read() {
        let whole = png(&[chunk("tEXt", b"mxfile\0x")]);
        let error = read_bytes(&whole[..whole.len() - 20], &mut Budget::new(1 << 20)).unwrap_err();
        assert!(error.to_string().contains("cut short"));
    }

    #[test]
    fn reads_the_diagram_an_svg_export_keeps_in_content() {
        let svg = format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" content="{}"/>"#,
            MODEL.replace('"', "&quot;").replace('<', "&lt;")
        );
        let file = read_bytes(svg.as_bytes(), &mut Budget::new(1 << 20)).unwrap();
        assert!(file.is_some());
        assert_eq!(
            read_bytes(b"<svg/>", &mut Budget::new(1 << 20)).unwrap(),
            None
        );
    }
}
