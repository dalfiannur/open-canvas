//! A text layer's own settings, as `nodeChangeToProps` gives them
//! (`packages/fig/src/node-change/convert.ts`, `text/values.ts`, `font/style.ts`): its characters,
//! font and face, alignment, case, decoration, line height and letter spacing, spacing between
//! paragraphs, truncation, direction, and the size Figma laid its lines out at; and a `FigJam`
//! shape's own settings. The TypeScript stays the reference, and
//! `packages/fig/tests/crate/layers.test.ts` compares the two.
//!
//! Not yet ported: character style runs, paragraph styles, font variations and features, and the
//! saved glyphs.

use open_pencil_fig::model::{FontStyle, NodeChange, NodeType, Number, NumberUnits};
use serde::Serialize;

use crate::paint::{Fill, convert_fills};
use crate::records::{finite, kiwi_name, plugin_value};

/// A font a text without one is set in (`DEFAULT_FONT_FAMILY`).
const DEFAULT_FONT_FAMILY: &str = "Inter";

/// A font size a text without one has.
const DEFAULT_FONT_SIZE: f64 = 14.0;

/// The weight a face with no named weight has.
const REGULAR_WEIGHT: f64 = 400.0;

/// The names of the weights, by the weight each names, as a style's name spells them.
const WEIGHT_NAMES: &[(f64, &[&str])] = &[
    (100.0, &["thin", "hairline", "extrathin", "ultrathin"]),
    (200.0, &["extralight", "ultralight"]),
    (300.0, &["light"]),
    (400.0, &["regular", "normal", "book", "roman", "plain"]),
    (500.0, &["medium"]),
    (600.0, &["semibold", "demibold"]),
    (700.0, &["bold"]),
    (800.0, &["extrabold", "ultrabold"]),
    (900.0, &["black", "heavy"]),
];

/// The names of widths, longest first as the TypeScript's pattern lists them, which a style's
/// weight is read without.
const WIDTH_NAMES: &[&str] = &[
    "ultracondensed",
    "ultracompressed",
    "extracompressed",
    "semicompressed",
    "extracondensed",
    "semicondensed",
    "demicondensed",
    "extraexpanded",
    "extraextended",
    "ultraexpanded",
    "ultraextended",
    "semiexpanded",
    "semiextended",
    "compressed",
    "condensed",
    "expanded",
    "extended",
    "narrow",
    "wide",
];

/// The kinds of `FigJam` shape with text the scene graph models (`SHAPE_WITH_TEXT_TYPES`).
const SHAPE_WITH_TEXT_TYPES: &[&str] = &[
    "SQUARE",
    "ELLIPSE",
    "DIAMOND",
    "TRIANGLE_UP",
    "TRIANGLE_DOWN",
    "ROUNDED_RECTANGLE",
    "PARALLELOGRAM_RIGHT",
    "PARALLELOGRAM_LEFT",
    "ENG_DATABASE",
    "ENG_QUEUE",
    "ENG_FILE",
    "ENG_FOLDER",
    "TRAPEZOID",
    "PREDEFINED_PROCESS",
    "SHIELD",
    "DOCUMENT_SINGLE",
    "DOCUMENT_MULTIPLE",
    "MANUAL_INPUT",
    "HEXAGON",
    "CHEVRON",
    "PENTAGON",
    "OCTAGON",
    "STAR",
    "PLUS",
    "ARROW_LEFT",
    "ARROW_RIGHT",
    "SUMMING_JUNCTION",
    "OR",
    "SPEECH_BUBBLE",
    "INTERNAL_STORAGE",
];

/// A length in pixels or as a percent of the font size (`TextLength`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct TextLength {
    pub value: f64,
    pub unit: &'static str,
}

fn pixels(value: f64) -> TextLength {
    TextLength {
        value,
        unit: "PIXELS",
    }
}

fn percent(value: f64) -> TextLength {
    TextLength {
        value,
        unit: "PERCENT",
    }
}

/// A text layer's settings, by the scene graph's names for them.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextSettings {
    pub text: String,
    pub font_size: f64,
    pub font_family: String,
    pub font_weight: f64,
    pub italic: bool,
    pub font_style: Option<String>,
    pub text_align_horizontal: String,
    pub text_align_vertical: String,
    pub text_auto_resize: String,
    pub text_case: String,
    pub text_decoration: &'static str,
    pub text_decoration_style: String,
    pub text_decoration_thickness: Option<f64>,
    pub text_decoration_fills: Vec<Fill>,
    pub text_decoration_skip_ink: bool,
    pub text_underline_offset: Option<f64>,
    pub leading_trim: String,
    pub line_height: Option<TextLength>,
    pub letter_spacing: TextLength,
    pub max_lines: Option<i32>,
    pub list_spacing: f64,
    pub paragraph_spacing: f64,
    pub paragraph_indent: f64,
    pub hanging_list: bool,
    pub optical_size_from_font_size: bool,
    pub text_truncation: &'static str,
    pub text_direction: &'static str,
    pub derived_text_height: Option<f64>,
    /// Only a `FigJam` shape with text has these.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shape_with_text_type: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shape_user_height: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shape_truncates: Option<bool>,
}

/// A style's name lowercased with the first word for a slant removed and everything but letters
/// and digits dropped (`normalizeFontStyleName`).
fn normalized_style(style: &str) -> String {
    let lower = style.to_lowercase();
    let cut = ["italic", "oblique"]
        .iter()
        .filter_map(|word| lower.find(word).map(|at| (at, word.len())))
        .min_by_key(|(at, _)| *at);
    let spelled = cut.map_or_else(
        || lower.clone(),
        |(at, length)| format!("{}{}", &lower[..at], &lower[at + length..]),
    );
    spelled
        .chars()
        .filter(|letter| letter.is_ascii_lowercase() || letter.is_ascii_digit())
        .collect()
}

/// The name without the first width in it, the earliest one, and of those the longest.
fn without_width(name: &str) -> String {
    for at in 0..name.len() {
        if let Some(width) = WIDTH_NAMES
            .iter()
            .find(|width| name[at..].starts_with(**width))
        {
            return format!("{}{}", &name[..at], &name[at + width.len()..]);
        }
    }
    name.to_owned()
}

/// The weight a hundreds digit in a name gives, such as `450` read as nothing but `600` as 600
/// (`weightOfStyleName`): a standalone `100` to `900`.
fn numbered_weight(name: &str) -> Option<f64> {
    let bytes = name.as_bytes();
    (0..bytes.len().saturating_sub(2)).find_map(|at| {
        let hundreds =
            matches!(bytes[at], b'1'..=b'9') && bytes[at + 1] == b'0' && bytes[at + 2] == b'0';
        let before = at == 0 || !bytes[at - 1].is_ascii_digit();
        let after = bytes.get(at + 3).is_none_or(|next| !next.is_ascii_digit());
        (hundreds && before && after).then(|| f64::from(bytes[at] - b'0') * 100.0)
    })
}

fn weight_of_style(name: &str) -> f64 {
    numbered_weight(name).unwrap_or_else(|| {
        WEIGHT_NAMES
            .iter()
            .find(|(_, names)| names.contains(&name))
            .map_or(REGULAR_WEIGHT, |(weight, _)| *weight)
    })
}

/// The weight and slant a style's name gives (`parseFontStyle`).
fn parse_font_style(style: &str) -> (f64, bool) {
    let weight = weight_of_style(&without_width(&normalized_style(style)));
    let lower = style.to_lowercase();
    (
        weight,
        lower.contains("italic") || lower.contains("oblique"),
    )
}

/// The weight and slant of the face the text's font names, as Figma saved them beside its glyphs;
/// the name's own words where the file saved no glyphs (`savedFace`).
fn saved_face(record: &NodeChange) -> (f64, bool) {
    let Some(font) = record.font_name() else {
        return (REGULAR_WEIGHT, false);
    };
    let saved = record
        .derived_text_data()
        .and_then(|derived| derived.font_meta_data.as_ref())
        .and_then(|metas| {
            metas.iter().find(|meta| {
                meta.key
                    .as_ref()
                    .is_some_and(|key| key.family == font.family && key.style == font.style)
            })
        })
        .and_then(|meta| Some((meta.font_weight?, meta.font_style.as_ref())));
    match saved {
        Some((weight, slant)) => (f64::from(weight), slant == Some(&FontStyle::Italic)),
        None => parse_font_style(&font.style),
    }
}

/// Whether Figma writes the line height as automatic: 100 percent (`isFigmaAutoLineHeight`).
fn is_auto_line_height(height: &Number) -> bool {
    height.units == NumberUnits::Percent && height.value == 100.0
}

/// A line height as the scene keeps it (`convertLineHeight`).
fn line_height_of(height: &Number) -> Option<TextLength> {
    if is_auto_line_height(height) {
        return None;
    }
    match height.units {
        NumberUnits::Pixels => Some(pixels(height.value)),
        NumberUnits::Percent => Some(percent(height.value)),
        NumberUnits::Raw => Some(percent(height.value * 100.0)),
        NumberUnits::Unlisted(_) => None,
    }
}

/// Whether a character from `start` up to `end` has a line height from its range's style
/// (`rangeSetsLineHeight`).
fn range_sets_line_height(record: &NodeChange, start: usize, end: usize) -> bool {
    let Some(text) = record.text_data() else {
        return false;
    };
    let ids: Vec<u32> = text
        .style_override_table
        .iter()
        .flatten()
        .filter(|style| style.line_height().is_some())
        .filter_map(NodeChange::style_id)
        .collect();
    let characters = text.character_style_ids.as_deref().unwrap_or_default();
    let end = end.min(characters.len());
    characters
        .get(start..end.max(start))
        .unwrap_or_default()
        .iter()
        .any(|id| *id != 0 && ids.contains(id))
}

/// A text's line height. Figma saves each line at the larger of its line height and its tallest
/// font's height, so a first line shorter than the text's height in pixels was laid out at
/// another one (`importedTextLineHeight`).
fn imported_line_height(record: &NodeChange) -> Option<TextLength> {
    let height = record.line_height()?;
    if is_auto_line_height(height) {
        return None;
    }
    let first_line = record
        .derived_text_data()
        .and_then(|derived| derived.baselines.as_ref())
        .and_then(|lines| lines.first());
    if let Some(line) = first_line
        && height.units == NumberUnits::Pixels
        && let Some(saved) = line.line_height.filter(|saved| saved.is_finite())
        && saved < height.value
        && !range_sets_line_height(
            record,
            line.first_character.map_or(0, |at| at as usize),
            line.end_character.map_or(usize::MAX, |at| at as usize),
        )
    {
        return Some(pixels(saved));
    }
    line_height_of(height)
}

fn letter_spacing(record: &NodeChange) -> TextLength {
    record.letter_spacing().map_or_else(
        || percent(0.0),
        |spacing| {
            if spacing.units == NumberUnits::Pixels {
                pixels(spacing.value)
            } else {
                percent(spacing.value)
            }
        },
    )
}

fn text_decoration(record: &NodeChange) -> &'static str {
    match record.text_decoration().map(kiwi_name).as_deref() {
        Some("UNDERLINE") => "UNDERLINE",
        Some("STRIKETHROUGH") => "STRIKETHROUGH",
        _ => "NONE",
    }
}

/// Whether a text's box grows to its lines, which then never run past it (`sizesToLines`).
fn sizes_to_lines(record: &NodeChange) -> bool {
    matches!(
        record.text_auto_resize().map(kiwi_name).as_deref(),
        Some("HEIGHT" | "WIDTH_AND_HEIGHT")
    )
}

/// How tall the lines Figma saved are, from the top of the first to the bottom of the last
/// (`savedLinesHeight`).
fn saved_lines_height(record: &NodeChange) -> Option<f64> {
    let lines = record.derived_text_data()?.baselines.as_ref()?;
    if lines.is_empty() {
        return None;
    }
    let (mut top, mut bottom) = (f64::INFINITY, f64::NEG_INFINITY);
    for line in lines {
        let line_top = line
            .line_y
            .or_else(|| Some(line.position.as_ref()?.y - line.line_ascent?))?;
        top = top.min(line_top);
        bottom = bottom.max(line_top + line.line_height?);
    }
    Some(bottom - top)
}

fn direction(record: &NodeChange) -> &'static str {
    match plugin_value(record, "textDirection") {
        Some("LTR") => "LTR",
        Some("RTL") => "RTL",
        _ => "AUTO",
    }
}

/// A size a record gives, or 0 (unset) when it is missing, negative or not a finite number
/// (`givenSize`).
fn given_size(value: Option<f64>) -> f64 {
    finite(value).filter(|value| *value > 0.0).unwrap_or(0.0)
}

fn shape_kind(record: &NodeChange) -> &'static str {
    let name = record.shape_with_text_type().map(kiwi_name);
    SHAPE_WITH_TEXT_TYPES
        .iter()
        .find(|known| Some(**known) == name.as_deref())
        .copied()
        .unwrap_or("SQUARE")
}

fn name_or(name: Option<impl serde::Serialize>, default: &str) -> String {
    name.map_or_else(|| default.to_owned(), |name| kiwi_name(&name))
}

/// The size a text's layout came out at, as Figma saved it (`convertDerivedText`).
pub fn derived_text_size(record: &NodeChange) -> Option<(f64, f64)> {
    let size = record.derived_text_data()?.layout_size.as_ref()?;
    Some((size.x, size.y))
}

/// The text settings a record gives its layer.
#[must_use]
pub fn text_settings(record: &NodeChange) -> TextSettings {
    let (font_weight, italic) = saved_face(record);
    let is_shape = record.r#type() == Some(&NodeType::ShapeWithText);
    TextSettings {
        text: record
            .text_data()
            .and_then(|text| text.characters.clone())
            .unwrap_or_default(),
        font_size: finite(record.font_size()).unwrap_or(DEFAULT_FONT_SIZE),
        font_family: record.font_name().map_or_else(
            || DEFAULT_FONT_FAMILY.to_owned(),
            |font| font.family.clone(),
        ),
        font_weight,
        italic,
        // Figma finds the face by this exact name, which the weight and slant cannot always name.
        font_style: record
            .font_name()
            .map(|font| font.style.clone())
            .filter(|style| !style.is_empty()),
        text_align_horizontal: name_or(record.text_align_horizontal(), "LEFT"),
        text_align_vertical: name_or(record.text_align_vertical(), "TOP"),
        text_auto_resize: name_or(record.text_auto_resize(), "NONE"),
        text_case: name_or(record.text_case(), "ORIGINAL"),
        text_decoration: text_decoration(record),
        text_decoration_style: name_or(record.text_decoration_style(), "SOLID"),
        text_decoration_thickness: record.text_decoration_thickness().map(|size| size.value),
        text_decoration_fills: convert_fills(record.text_decoration_fill_paints()),
        text_decoration_skip_ink: record.text_decoration_skip_ink().unwrap_or(true),
        text_underline_offset: record.text_underline_offset().map(|offset| offset.value),
        leading_trim: name_or(record.leading_trim(), "NONE"),
        line_height: imported_line_height(record),
        letter_spacing: letter_spacing(record),
        max_lines: record.max_lines(),
        list_spacing: finite(record.list_spacing()).unwrap_or(0.0),
        paragraph_spacing: finite(record.paragraph_spacing()).unwrap_or(0.0),
        paragraph_indent: finite(record.paragraph_indent()).unwrap_or(0.0),
        hanging_list: record.hanging_list().unwrap_or(false),
        optical_size_from_font_size: record.detach_optical_size_from_font_size() != Some(true),
        text_truncation: if record.text_truncation().map(kiwi_name).as_deref() == Some("ENDING") {
            "ENDING"
        } else {
            "DISABLED"
        },
        text_direction: direction(record),
        derived_text_height: if sizes_to_lines(record) {
            None
        } else {
            saved_lines_height(record)
        },
        shape_with_text_type: is_shape.then(|| shape_kind(record)),
        shape_user_height: is_shape.then(|| given_size(record.shape_user_height())),
        shape_truncates: is_shape.then(|| record.shape_truncates() == Some(true)),
    }
}
