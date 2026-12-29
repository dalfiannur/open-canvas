//! How a text sits in its box: where its lines stand, how its leading is trimmed, and where it
//! is cut short.

use open_pencil_fig::model::{NodeChange, TextAutoResize, TextTruncation};

/// Where the lines stand in a box taller or shorter than them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum VerticalAlign {
    #[default]
    Top,
    Center,
    Bottom,
}

/// Leading trim to the cap height: the lines start at the first one's capitals and end on the
/// last one's baseline.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CapTrim {
    /// The font's cap height per em as Figma laid the text out, which holds where the font is
    /// not at hand. None when the file's layout does not tell it.
    pub cap_height: Option<f32>,
}

/// Where a truncated text ends, with an ellipsis, when it has more lines.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Truncation {
    /// After this many lines.
    Lines(u32),
    /// After the lines that fit the box, and no fewer than one.
    Box,
}
pub(super) fn truncation_of(fields: &NodeChange) -> Option<Truncation> {
    if !matches!(fields.text_truncation(), Some(TextTruncation::Ending)) {
        return None;
    }
    let lines = fields.max_lines().and_then(|n| u32::try_from(n).ok());
    match lines.filter(|&n| n > 0) {
        Some(lines) => Some(Truncation::Lines(lines)),
        None => match fields.text_auto_resize() {
            // A box as wide as its text holds one line without a number of them.
            Some(TextAutoResize::WidthAndHeight) => Some(Truncation::Lines(1)),
            // A box as tall as its text grows to hold it all, as Figma lays it out.
            Some(TextAutoResize::Height) => None,
            _ => Some(Truncation::Box),
        },
    }
}

/// The font's cap height per em, from the first baseline of a trimmed text, which stands that
/// far below the box's top where the box starts where the lines do: aligned to the top, or
/// sized to them.
#[expect(clippy::cast_possible_truncation, reason = "font metrics are small")]
pub(super) fn cap_height_of(fields: &NodeChange, size: f32, align: VerticalAlign) -> Option<f32> {
    let hugged = matches!(
        fields.text_auto_resize(),
        Some(TextAutoResize::WidthAndHeight | TextAutoResize::Height)
    );
    if align != VerticalAlign::Top && !hugged {
        return None;
    }
    let baseline = fields
        .derived_text_data()?
        .baselines
        .as_ref()?
        .first()?
        .position
        .as_ref()?
        .y;
    let em = baseline as f32 / size;
    (em > 0.0 && em < 1.5).then_some(em)
}
