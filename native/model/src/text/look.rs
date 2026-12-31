//! A text layer's own style as the window sets it: its font, its alignment, and its spacing.

use super::{Align, Font, LineHeight, Text, VerticalAlign};

/// The weights a style can have, with the words Figma names them by in Inter and in the families
/// of Google Fonts.
const WEIGHTS: [(f32, &str, &str); 9] = [
    (100.0, "Thin", "Thin"),
    (200.0, "Extra Light", "ExtraLight"),
    (300.0, "Light", "Light"),
    (400.0, "Regular", "Regular"),
    (500.0, "Medium", "Medium"),
    (600.0, "Semi Bold", "SemiBold"),
    (700.0, "Bold", "Bold"),
    (800.0, "Extra Bold", "ExtraBold"),
    (900.0, "Black", "Black"),
];

/// The line height that follows the font, as Figma writes it.
pub const AUTO: LineHeight = LineHeight::OfFont(100.0);

/// Extra space after each glyph, in the unit a layer states it in.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Spacing {
    Pixels(f32),
    /// A percentage of the font size, which follows it.
    Percent(f32),
}

impl Spacing {
    #[must_use]
    pub fn pixels(self, size: f32) -> f32 {
        match self {
            Self::Pixels(pixels) => pixels,
            Self::Percent(percent) => percent / 100.0 * size,
        }
    }
}

/// How all of a text is set, but where a range of it says otherwise.
#[derive(Debug, Clone, PartialEq)]
pub struct Look {
    pub font: Font,
    pub align: Align,
    pub vertical_align: VerticalAlign,
    /// None where the font's own applies, as [`AUTO`] does.
    pub line_height: Option<LineHeight>,
    pub letter_spacing: Spacing,
    /// The font's own line height as the file measured it, which another font does not have.
    natural_line_height: Option<f32>,
}

impl Look {
    /// Sets the text in another font.
    pub fn set_font(&mut self, font: Font) {
        if self.font != font {
            self.natural_line_height = None;
            self.font = font;
        }
    }

    /// Whether a file says the same of both: what was measured in it is not written.
    #[must_use]
    pub fn says(&self, other: &Self) -> bool {
        self.font == other.font
            && self.align == other.align
            && self.vertical_align == other.vertical_align
            && self.line_height.unwrap_or(AUTO) == other.line_height.unwrap_or(AUTO)
            && self.letter_spacing == other.letter_spacing
    }
}

/// The CSS weights a style can be asked for.
pub fn weights() -> impl Iterator<Item = f32> {
    WEIGHTS.into_iter().map(|(weight, ..)| weight)
}

/// The name of a font's style, such as `Semi Bold Italic` in Inter.
#[must_use]
pub fn style_name(font: &Font) -> String {
    let spaced = font.family == "Inter";
    let weight = WEIGHTS
        .into_iter()
        .min_by(|(a, ..), (b, ..)| (a - font.weight).abs().total_cmp(&(b - font.weight).abs()))
        .map_or(
            "Regular",
            |(_, inter, other)| {
                if spaced { inter } else { other }
            },
        );
    match (font.italic, weight) {
        (false, weight) => weight.to_owned(),
        (true, "Regular") => "Italic".to_owned(),
        (true, weight) => format!("{weight} Italic"),
    }
}

impl Text {
    #[must_use]
    pub fn look(&self) -> Look {
        Look {
            font: self.font.clone(),
            align: self.align,
            vertical_align: self.vertical_align,
            line_height: self.line_height,
            letter_spacing: self.letter_spacing,
            natural_line_height: self.natural_line_height,
        }
    }

    /// Exchanges the text's own style with `look`.
    pub(crate) fn restyle(&mut self, look: &mut Look) {
        std::mem::swap(&mut self.font, &mut look.font);
        std::mem::swap(&mut self.align, &mut look.align);
        std::mem::swap(&mut self.vertical_align, &mut look.vertical_align);
        std::mem::swap(&mut self.line_height, &mut look.line_height);
        std::mem::swap(&mut self.letter_spacing, &mut look.letter_spacing);
        std::mem::swap(&mut self.natural_line_height, &mut look.natural_line_height);
    }
}
