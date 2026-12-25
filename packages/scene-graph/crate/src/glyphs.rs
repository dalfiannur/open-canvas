//! The glyphs Figma saved with a text's layout, as `convertFigmaDerivedTextGlyphs` reads them
//! (`packages/fig/src/node-change/derived-text/glyphs.ts`): each with its outline, place, size,
//! and the character it starts. The TypeScript stays the reference, and
//! `packages/fig/tests/crate/layers.test.ts` compares the two.

use open_pencil_fig::Document;
use open_pencil_fig::model::{DerivedTextData, EmojiImageSet, NodeChange};
use serde::Serialize;

use crate::vector::hex;

/// One glyph, by the scene graph's names for its fields (`DerivedTextGlyph`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Glyph {
    /// The outline's drawing commands as lowercase hex.
    commands_blob: String,
    pub(crate) x: f64,
    pub(crate) y: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) font_size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    first_character: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    rotation: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    advance: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    emoji_code_points: Option<Vec<u32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    emoji_image_set: Option<&'static str>,
}

/// Whether the glyphs are those Open Canvas wrote for text it had none for: one unwrapped line,
/// with a character offset map one entry longer than the text, where Figma's has one entry per
/// character (`isUnshapedOpenPencilText`).
fn is_unshaped(derived: &DerivedTextData, characters: &str) -> bool {
    let Some(map) = derived.logical_index_to_character_offset_map.as_ref() else {
        return false;
    };
    if map.len() != characters.encode_utf16().count() + 1 {
        return false;
    }
    let [baseline] = derived.baselines.as_deref().unwrap_or_default() else {
        return false;
    };
    let baseline_y = baseline.position.as_ref().map(|position| position.y);
    derived.glyphs.iter().flatten().all(|glyph| {
        glyph.rotation.unwrap_or(0.0) == 0.0
            && glyph.position.as_ref().map(|position| position.y) == baseline_y
    })
}

/// The glyphs of a text's saved layout; none where any glyph has no outline, since text drawn
/// from some would have gaps. Glyphs from the truncation on are hidden, as Figma hides them.
#[must_use]
pub fn derived_glyphs(record: &NodeChange, document: &Document) -> Vec<Glyph> {
    let Some(derived) = record.derived_text_data() else {
        return Vec::new();
    };
    let characters = record
        .text_data()
        .and_then(|text| text.characters.as_deref())
        .unwrap_or_default();
    if is_unshaped(derived, characters) {
        return Vec::new();
    }
    let saved = derived.glyphs.as_deref().unwrap_or_default();
    let shown = derived
        .truncation_start_index
        .and_then(|start| usize::try_from(start).ok())
        .map_or(saved, |start| &saved[..saved.len().min(start)]);
    let mut glyphs = Vec::with_capacity(shown.len());
    for glyph in shown {
        let Some(blob) = glyph.commands_blob.and_then(|index| document.blob(index)) else {
            return Vec::new();
        };
        let Some(position) = glyph.position.as_ref() else {
            return Vec::new();
        };
        // Kiwi stores the advance in ems; files that omit it leave decorations to the layer
        // width.
        let advance = glyph
            .advance
            .zip(glyph.font_size)
            .map(|(advance, size)| advance * size);
        let emoji = glyph
            .emoji_code_points
            .as_ref()
            .filter(|points| !points.is_empty());
        glyphs.push(Glyph {
            commands_blob: hex(blob),
            x: position.x,
            y: position.y,
            font_size: glyph.font_size,
            first_character: glyph.first_character,
            rotation: glyph.rotation,
            advance: advance.filter(|advance| advance.is_finite()),
            emoji_code_points: emoji.cloned(),
            emoji_image_set: emoji
                .and(glyph.emoji_image_set.as_ref())
                .filter(|set| **set == EmojiImageSet::Noto)
                .map(|_| "NOTO"),
        });
    }
    glyphs
}
