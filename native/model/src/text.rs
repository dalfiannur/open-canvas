//! A text layer's content and how it is set: the layer's own style, and the ranges Figma sets
//! otherwise (`textData.characterStyleIDs` into `styleOverrideTable`, numbered as UTF-16 counts
//! the characters).

mod paragraphs;

use std::{borrow::Cow, ops::Range, sync::Arc};

pub use paragraphs::{Item, Items, ListType, Paragraph, Paragraphs};

use open_pencil_fig::model::{
    LeadingTrim, NodeChange, Number, NumberUnits, TextAlignHorizontal, TextAlignVertical,
    TextAutoResize, TextCase, TextData, TextDecoration,
};

use crate::paint::{Rgba, fills_of};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Align {
    Left,
    Center,
    Right,
}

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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Decoration {
    #[default]
    None,
    Underline,
    Strikethrough,
}

/// The letter case characters are shown in; the characters themselves stay as typed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Case {
    #[default]
    Original,
    Upper,
    Lower,
    Title,
    /// Lowercase letters drawn as small capitals, by the font's own feature.
    SmallCaps,
    /// Capitals drawn small as well.
    SmallCapsForced,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Font {
    /// The family, empty when none is named.
    pub family: String,
    /// The CSS weight of the style (`SemiBold` is 600), 400 when it names none.
    pub weight: f32,
    pub italic: bool,
}

/// A line height as a Figma layer states it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum LineHeight {
    Pixels(f32),
    /// A percentage of the font's own line height, so 100 is the automatic one.
    OfFont(f32),
}

/// What a range of a text sets otherwise than its layer does.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Style {
    pub font: Option<Font>,
    pub size: Option<f32>,
    pub color: Option<Rgba>,
    pub letter_spacing: Option<f32>,
    pub decoration: Option<Decoration>,
    pub case: Option<Case>,
    pub line_height: Option<LineHeight>,
}

#[derive(Debug, Clone)]
pub struct Text {
    pub characters: String,
    pub size: f32,
    pub align: Align,
    pub vertical_align: VerticalAlign,
    pub trim: Option<CapTrim>,
    /// The box takes its width from the characters, so only their line breaks end a line.
    pub auto_width: bool,
    pub font: Font,
    /// The distance between baselines, or none when the font's own applies.
    pub line_height: Option<LineHeight>,
    /// The font's own line height per em as Figma measured it when it laid the text out, which
    /// holds where the font is not at hand. None when the file keeps no layout, or the layer
    /// states its line height in pixels.
    pub natural_line_height: Option<f32>,
    /// Extra space after each glyph in pixels.
    pub letter_spacing: f32,
    pub decoration: Decoration,
    pub case: Case,
    pub paragraphs: Paragraphs,
    /// The ranges styled on their own, none when the layer's style sets all of it.
    ranges: Option<Arc<Ranges>>,
}

/// The styled ranges as the file has them, for the characters it has.
#[derive(Debug)]
struct Ranges {
    characters: String,
    /// The style of each UTF-16 unit, 0 and anything past the end being the layer's own.
    ids: Vec<u32>,
    styles: Vec<(u32, Style)>,
}

/// A stretch of a text's shown characters set one way.
#[derive(Debug, Clone, PartialEq)]
pub struct Segment<'a> {
    /// In bytes of the shown characters.
    pub range: Range<usize>,
    /// None where the layer's own style applies.
    pub style: Option<&'a Style>,
}

impl Text {
    pub(crate) fn read(fields: &NodeChange) -> Option<Self> {
        let data = fields.text_data()?;
        let characters = data.characters.clone()?;
        #[expect(clippy::cast_possible_truncation, reason = "font sizes are small")]
        let size = fields.font_size().unwrap_or(12.0) as f32;
        let line_height = fields.line_height().and_then(line_height_of);
        let ranges = ranges_of(data, &characters, size);
        let first_line = first_line_size(fields, ranges.as_deref(), size);
        let vertical_align = match fields.text_align_vertical() {
            Some(TextAlignVertical::Center) => VerticalAlign::Center,
            Some(TextAlignVertical::Bottom) => VerticalAlign::Bottom,
            _ => VerticalAlign::Top,
        };
        Some(Self {
            size,
            vertical_align,
            trim: matches!(fields.leading_trim(), Some(LeadingTrim::CapHeight)).then(|| CapTrim {
                cap_height: cap_height_of(fields, first_line, vertical_align),
            }),
            align: match fields.text_align_horizontal() {
                Some(TextAlignHorizontal::Center) => Align::Center,
                Some(TextAlignHorizontal::Right) => Align::Right,
                _ => Align::Left,
            },
            auto_width: matches!(
                fields.text_auto_resize(),
                Some(TextAutoResize::WidthAndHeight)
            ),
            font: font_of(fields).unwrap_or(Font {
                family: String::new(),
                weight: 400.0,
                italic: false,
            }),
            line_height,
            natural_line_height: natural_line_height_of(fields, first_line, line_height),
            letter_spacing: fields
                .letter_spacing()
                .and_then(|n| pixels_of(n, size))
                .unwrap_or(0.0),
            decoration: fields
                .text_decoration()
                .map_or_else(Decoration::default, decoration_of),
            case: fields.text_case().map_or_else(Case::default, case_of),
            paragraphs: Paragraphs::read(fields, data),
            ranges,
            characters,
        })
    }

    /// The largest size any of the text is set in.
    #[must_use]
    pub fn largest_size(&self) -> f32 {
        self.ranges
            .iter()
            .flat_map(|ranges| &ranges.styles)
            .filter_map(|(_, style)| style.size)
            .fold(self.size, f32::max)
    }

    /// The characters as they are shown, their case applied, and how each stretch of them is
    /// set. No stretches when the layer's style sets all of them.
    #[must_use]
    pub fn shown(&self) -> (Cow<'_, str>, Vec<Segment<'_>>) {
        let segments = self.segments();
        let cased = self.case != Case::Original
            || segments
                .iter()
                .any(|s| s.style.and_then(|style| style.case).is_some());
        if !cased {
            return (Cow::Borrowed(&self.characters), segments);
        }
        let whole = [Segment {
            range: 0..self.characters.len(),
            style: None,
        }];
        let mut shown = String::with_capacity(self.characters.len());
        let mut placed = Vec::with_capacity(segments.len());
        let mut word_starts = true;
        for segment in if segments.is_empty() {
            &whole[..]
        } else {
            &segments
        } {
            let case = segment
                .style
                .and_then(|style| style.case)
                .unwrap_or(self.case);
            let start = shown.len();
            for character in self.characters[segment.range.clone()].chars() {
                match case {
                    Case::Upper => shown.extend(character.to_uppercase()),
                    Case::Lower => shown.extend(character.to_lowercase()),
                    Case::Title if word_starts => shown.extend(character.to_uppercase()),
                    Case::Title | Case::Original | Case::SmallCaps | Case::SmallCapsForced => {
                        shown.push(character);
                    }
                }
                word_starts = character.is_whitespace();
            }
            placed.push(Segment {
                range: start..shown.len(),
                style: segment.style,
            });
        }
        if segments.is_empty() {
            placed.clear();
        }
        (Cow::Owned(shown), placed)
    }

    /// The stretches of the characters as typed.
    fn segments(&self) -> Vec<Segment<'_>> {
        let Some(ranges) = &self.ranges else {
            return Vec::new();
        };
        // An edited text keeps the styles as saving it will.
        let ids = if ranges.characters == self.characters {
            Cow::Borrowed(&ranges.ids)
        } else {
            Cow::Owned(splice(&ranges.characters, &ranges.ids, &self.characters))
        };
        let style = |id: u32| {
            ranges
                .styles
                .iter()
                .find(|(of, _)| *of == id)
                .map(|(_, style)| style)
        };
        let mut segments: Vec<Segment<'_>> = Vec::new();
        let (mut unit, mut current) = (0, 0);
        for (at, character) in self.characters.char_indices() {
            let id = ids.get(unit).copied().unwrap_or(0);
            unit += character.len_utf16();
            let end = at + character.len_utf8();
            match segments.last_mut() {
                Some(last) if id == current => last.range.end = end,
                _ => segments.push(Segment {
                    range: at..end,
                    style: style(id),
                }),
            }
            current = id;
        }
        if segments.iter().all(|segment| segment.style.is_none()) {
            segments.clear();
        }
        segments
    }
}

/// The style IDs of `new`, a text that replaces `old`, per UTF-16 unit: what the two share at
/// their start and end keeps its styles, and what is put between takes the style of what it
/// replaces, else of the character before it.
#[must_use]
pub fn splice(old: &str, ids: &[u32], new: &str) -> Vec<u32> {
    let old: Vec<u16> = old.encode_utf16().collect();
    let new: Vec<u16> = new.encode_utf16().collect();
    let start = old.iter().zip(&new).take_while(|(a, b)| a == b).count();
    let end = old
        .iter()
        .rev()
        .zip(new.iter().rev())
        .take(old.len().min(new.len()) - start)
        .take_while(|(a, b)| a == b)
        .count();
    let id = |at: usize| ids.get(at).copied().unwrap_or(0);
    let replaced = old.len() > start + end;
    let between = id(if replaced {
        start
    } else {
        start.saturating_sub(1)
    });
    let mut spliced: Vec<u32> = (0..start)
        .map(id)
        .chain(std::iter::repeat_n(between, new.len() - start - end))
        .chain((old.len() - end..old.len()).map(id))
        .collect();
    // Trailing units of the layer's own style need no entry.
    while spliced.last() == Some(&0) {
        spliced.pop();
    }
    spliced
}

fn ranges_of(data: &TextData, characters: &str, size: f32) -> Option<Arc<Ranges>> {
    let ids = data.character_style_ids.as_ref()?;
    if ids.iter().all(|&id| id == 0) {
        return None;
    }
    let styles = data
        .style_override_table
        .iter()
        .flatten()
        .filter_map(|entry| Some((entry.style_id()?, style_of(entry, size))))
        .filter(|(_, style)| *style != Style::default())
        .collect::<Vec<_>>();
    (!styles.is_empty()).then(|| {
        Arc::new(Ranges {
            characters: characters.to_owned(),
            ids: ids.clone(),
            styles,
        })
    })
}

fn style_of(entry: &NodeChange, layer_size: f32) -> Style {
    #[expect(clippy::cast_possible_truncation, reason = "font sizes are small")]
    let size = entry.font_size().map(|size| size as f32);
    Style {
        font: font_of(entry),
        size,
        // Text paints are drawn flat, so an image paint needs no image.
        color: entry.fill_paints().map(|paints| {
            fills_of(Some(paints), &mut |_| None)
                .first()
                .map_or(Rgba([0.0; 4]), crate::paint::Fill::representative)
        }),
        letter_spacing: entry
            .letter_spacing()
            .and_then(|n| pixels_of(n, size.unwrap_or(layer_size))),
        decoration: entry.text_decoration().map(decoration_of),
        case: entry.text_case().map(case_of),
        line_height: entry.line_height().and_then(line_height_of),
    }
}

fn font_of(fields: &NodeChange) -> Option<Font> {
    let name = fields.font_name()?;
    let style = name.style.to_ascii_lowercase();
    Some(Font {
        family: name.family.clone(),
        weight: weight_of(&name.style),
        italic: style.contains("italic") || style.contains("oblique"),
    })
}

fn decoration_of(decoration: &TextDecoration) -> Decoration {
    match decoration {
        TextDecoration::Underline => Decoration::Underline,
        TextDecoration::Strikethrough => Decoration::Strikethrough,
        _ => Decoration::None,
    }
}

fn case_of(case: &TextCase) -> Case {
    match case {
        TextCase::Upper => Case::Upper,
        TextCase::Lower => Case::Lower,
        TextCase::Title => Case::Title,
        TextCase::SmallCaps => Case::SmallCaps,
        TextCase::SmallCapsForced => Case::SmallCapsForced,
        _ => Case::Original,
    }
}

#[expect(clippy::cast_possible_truncation, reason = "font metrics are small")]
fn line_height_of(number: &Number) -> Option<LineHeight> {
    match number.units {
        NumberUnits::Pixels => Some(LineHeight::Pixels(number.value as f32)),
        NumberUnits::Percent => Some(LineHeight::OfFont(number.value as f32)),
        _ => None,
    }
}

/// A letter spacing in pixels from a Figma number in pixels or percent of the font size; none
/// for a raw or unlisted unit.
#[expect(clippy::cast_possible_truncation, reason = "font metrics are small")]
fn pixels_of(number: &Number, size: f32) -> Option<f32> {
    match number.units {
        NumberUnits::Pixels => Some(number.value as f32),
        NumberUnits::Percent => Some(number.value as f32 / 100.0 * size),
        _ => None,
    }
}

/// The font's cap height per em, from the first baseline of a trimmed text, which stands that
/// far below the box's top where the box starts where the lines do: aligned to the top, or
/// sized to them.
#[expect(clippy::cast_possible_truncation, reason = "font metrics are small")]
fn cap_height_of(fields: &NodeChange, size: f32, align: VerticalAlign) -> Option<f32> {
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

/// The size the first line Figma laid out is as tall as: the largest one set in it.
fn first_line_size(fields: &NodeChange, ranges: Option<&Ranges>, layer_size: f32) -> f32 {
    let Some((ranges, line)) = ranges.zip(
        fields
            .derived_text_data()
            .and_then(|data| data.baselines.as_ref()?.first()),
    ) else {
        return layer_size;
    };
    let units = line.first_character.unwrap_or(0)..line.end_character.unwrap_or(1);
    units
        .map(|unit| {
            let id = ranges.ids.get(unit as usize).copied().unwrap_or(0);
            ranges
                .styles
                .iter()
                .find(|(of, _)| *of == id)
                .and_then(|(_, style)| style.size)
                .unwrap_or(layer_size)
        })
        .reduce(f32::max)
        .unwrap_or(layer_size)
}

/// The font's own line height per em, from the height of the first line Figma laid out.
#[expect(clippy::cast_possible_truncation, reason = "font metrics are small")]
fn natural_line_height_of(
    fields: &NodeChange,
    size: f32,
    stated: Option<LineHeight>,
) -> Option<f32> {
    let of_font = match stated {
        Some(LineHeight::Pixels(_)) => return None,
        Some(LineHeight::OfFont(percent)) => percent / 100.0,
        None => 1.0,
    };
    let laid = fields
        .derived_text_data()?
        .baselines
        .as_ref()?
        .first()?
        .line_height? as f32;
    let em = laid / size / of_font;
    (em.is_finite() && em > 0.0).then_some(em)
}

/// The CSS weight a Figma font style names; `Regular` and anything unrecognized is 400.
fn weight_of(style: &str) -> f32 {
    const WEIGHTS: [(&str, f32); 8] = [
        ("thin", 100.0),
        ("extralight", 200.0),
        ("light", 300.0),
        ("medium", 500.0),
        ("semibold", 600.0),
        ("extrabold", 800.0),
        ("bold", 700.0),
        ("black", 900.0),
    ];
    let style = style.to_ascii_lowercase().replace([' ', '-'], "");
    WEIGHTS
        .iter()
        .find(|(name, _)| style.contains(name))
        .map_or(400.0, |&(_, weight)| weight)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bold() -> Style {
        Style {
            font: Some(Font {
                family: "Inter".into(),
                weight: 700.0,
                italic: false,
            }),
            ..Style::default()
        }
    }

    /// A text whose characters were `read` with the units `ids` marks bold, now `typed`.
    fn text(read: &str, ids: &[u32], typed: &str) -> Text {
        Text {
            characters: typed.into(),
            size: 12.0,
            align: Align::Left,
            vertical_align: VerticalAlign::Top,
            trim: None,
            auto_width: false,
            font: Font {
                family: "Inter".into(),
                weight: 400.0,
                italic: false,
            },
            line_height: None,
            natural_line_height: None,
            letter_spacing: 0.0,
            decoration: Decoration::None,
            case: Case::Original,
            paragraphs: Paragraphs::default(),
            ranges: Some(Arc::new(Ranges {
                characters: read.into(),
                ids: ids.into(),
                styles: vec![(1, bold())],
            })),
        }
    }

    fn bolded(text: &Text) -> Vec<String> {
        let (shown, segments) = text.shown();
        segments
            .iter()
            .filter(|segment| segment.style.is_some())
            .map(|segment| shown[segment.range.clone()].to_owned())
            .collect()
    }

    #[test]
    fn a_style_stays_on_its_word_when_text_is_typed_before_or_after_it() {
        // "bold" of "a bold word".
        let ids = [0, 0, 1, 1, 1, 1];
        for typed in [
            "a bold word",
            "such a bold word",
            "a bold words",
            "bold word",
        ] {
            assert_eq!(
                bolded(&text("a bold word", &ids, typed)),
                ["bold"],
                "{typed}"
            );
        }
        // Typed inside the word, it takes the word's style; replacing the word, its own.
        assert_eq!(
            bolded(&text("a bold word", &ids, "a boXld word")),
            ["boXld"]
        );
        assert_eq!(bolded(&text("a bold word", &ids, "a loud word")), ["loud"]);
        assert!(bolded(&text("a bold word", &ids, "a word")).is_empty());
    }

    #[test]
    fn reads_a_font_style_as_a_css_weight() {
        let weights = [
            "Regular",
            "Medium",
            "Semi Bold",
            "ExtraLight",
            "Bold Italic",
            "Black",
        ]
        .map(weight_of);
        assert_eq!(weights, [400.0, 500.0, 600.0, 200.0, 700.0, 900.0]);
    }

    #[test]
    fn ranges_count_utf16_units_and_are_given_in_bytes() {
        // The bolded "é🙂" is three units and six bytes.
        let read = "né🙂x";
        let ids = [0, 1, 1, 1];
        assert_eq!(bolded(&text(read, &ids, read)), ["é🙂"]);
        // Two units typed after the plain "n" are plain, and the bold ones move past them.
        assert_eq!(splice(read, &ids, "n🙂é🙂x"), [0, 0, 0, 1, 1, 1]);
    }

    #[test]
    fn case_changes_what_is_shown_and_moves_the_ranges_with_it() {
        let mut text = text("straße ok", &[0, 0, 0, 0, 0, 0, 0, 1, 1], "straße ok");
        text.case = Case::Upper;
        assert_eq!(text.shown().0, "STRASSE OK");
        assert_eq!(bolded(&text), ["OK"]);
        text.case = Case::Title;
        assert_eq!(text.shown().0, "Straße Ok");
    }
}
