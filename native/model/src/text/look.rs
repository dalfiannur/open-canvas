//! A text layer's own style as the window sets it: its font, its alignment, and its spacing.

use open_pencil_fig::properties::scaled_length;

use super::{Align, CapTrim, Case, Decoration, Font, LineHeight, Text, VerticalAlign};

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

/// The settings of a text that neither its [`Look`] nor its size tells, which a text style
/// gives it.
#[derive(Debug, Clone, PartialEq)]
pub struct Finish {
    pub case: Case,
    pub decoration: Decoration,
    pub trim: Option<CapTrim>,
    /// Space below each paragraph, the first line's indent, and space below each list item.
    pub spacing: [f32; 3],
}

impl Finish {
    /// Whether a file says the same of both: what was measured in the font is not written.
    #[must_use]
    pub fn says(&self, other: &Self) -> bool {
        self.case == other.case
            && self.decoration == other.decoration
            && self.trim.is_some() == other.trim.is_some()
            && self.spacing == other.spacing
    }
}

/// All a text style gives a text.
#[derive(Debug, Clone, PartialEq)]
pub struct TextStyle {
    pub font: Font,
    pub size: f32,
    /// None where the font's own applies, as [`AUTO`] does.
    pub line_height: Option<LineHeight>,
    pub letter_spacing: Spacing,
    pub finish: Finish,
    natural_line_height: Option<f32>,
}

impl TextStyle {
    /// The settings of `text`, as a style made of it has them.
    #[must_use]
    pub fn of(text: &Text) -> Self {
        Self {
            font: text.font.clone(),
            size: text.size,
            line_height: text.line_height,
            letter_spacing: text.letter_spacing,
            finish: text.finish(),
            natural_line_height: text.natural_line_height,
        }
    }

    /// Whether a file says the same of both: what was measured in the font is not written.
    #[must_use]
    pub fn says(&self, other: &Self) -> bool {
        self.font == other.font
            && self.size.to_bits() == other.size.to_bits()
            && self.line_height.unwrap_or(AUTO) == other.line_height.unwrap_or(AUTO)
            && self.letter_spacing == other.letter_spacing
            && self.finish.says(&other.finish)
    }

    /// The settings as a text inside instances of these scales takes them, its lengths
    /// multiplied one instance at a time.
    #[must_use]
    #[expect(
        clippy::cast_possible_truncation,
        reason = "a file holds lengths as f32"
    )]
    pub fn scaled(&self, scales: &[f32]) -> Self {
        let mut scaled = self.clone();
        let through = |length: &mut f32| {
            *length = scales.iter().fold(*length, |length, &scale| {
                scaled_length(f64::from(length), f64::from(scale)) as f32
            });
        };
        through(&mut scaled.size);
        if let Some(LineHeight::Pixels(height)) = &mut scaled.line_height {
            through(height);
        }
        if let Spacing::Pixels(spacing) = &mut scaled.letter_spacing {
            through(spacing);
        }
        scaled
    }

    /// The look of a text of the look `own` once it follows this style: its alignment stays.
    #[must_use]
    pub fn look_over(&self, own: &Look) -> Look {
        Look {
            font: self.font.clone(),
            line_height: self.line_height,
            letter_spacing: self.letter_spacing,
            natural_line_height: self.natural_line_height,
            ..own.clone()
        }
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

    #[must_use]
    pub fn finish(&self) -> Finish {
        Finish {
            case: self.case,
            decoration: self.decoration,
            trim: self.trim,
            spacing: [
                self.paragraphs.spacing,
                self.paragraphs.indent,
                self.paragraphs.list_spacing,
            ],
        }
    }

    /// Exchanges those settings with `finish`.
    pub(crate) fn refinish(&mut self, finish: &mut Finish) {
        std::mem::swap(&mut self.case, &mut finish.case);
        std::mem::swap(&mut self.decoration, &mut finish.decoration);
        std::mem::swap(&mut self.trim, &mut finish.trim);
        let paragraphs = &mut self.paragraphs;
        for (own, other) in [
            &mut paragraphs.spacing,
            &mut paragraphs.indent,
            &mut paragraphs.list_spacing,
        ]
        .into_iter()
        .zip(&mut finish.spacing)
        {
            std::mem::swap(own, other);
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
