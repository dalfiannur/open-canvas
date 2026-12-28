//! The stretches of a text set otherwise than its layer, as Rune's spans and lines.

use open_pencil_native_model::text::{Case, Decoration, Segment, Text};
use rune::{Span, SpanStyle, TextDecoration};

use super::{Builder, paint::color};

/// The OpenType features that draw a case in small capitals, which only a font with them shows.
pub(super) fn small_caps(case: Case) -> &'static str {
    match case {
        Case::SmallCaps => "'smcp' 1",
        Case::SmallCapsForced => "'smcp' 1, 'c2sc' 1",
        Case::Original | Case::Upper | Case::Lower | Case::Title => "",
    }
}

/// What Rune needs beside a text element's own style.
#[derive(Default)]
pub(super) struct Rich {
    /// Weight, italic, size, and color.
    pub spans: Vec<Span>,
    /// Family and letter spacing.
    pub styles: Vec<SpanStyle>,
    /// Underlines and strikethroughs.
    pub lines: Vec<TextDecoration>,
}

impl Builder<'_> {
    /// How the `length` bytes of a text's shown characters differ from the element's style, none
    /// where they do not. With `segments`, the element is upright and italic is each span's.
    pub(super) fn rich(
        &mut self,
        t: &Text,
        length: usize,
        segments: &[Segment<'_>],
        scale: f32,
        opacity: f32,
    ) -> Option<Box<Rich>> {
        let mut rich = Rich::default();
        if segments.is_empty() {
            line(&mut rich.lines, 0..length, t.decoration);
        }
        for Segment { range, style } in segments {
            let font = style.and_then(|s| s.font.as_ref()).unwrap_or(&t.font);
            if style.is_some() || font.italic {
                let mut span = Span::new(range.start, range.end).weight(font.weight);
                span.italic = font.italic;
                span.size = style.and_then(|s| s.size).map(|size| size * scale);
                span.color = style.and_then(|s| s.color).map(|fill| color(fill, opacity));
                rich.spans.push(span);
            }
            // Every face the range names is looked up, so that one to fetch is noted.
            let own = style
                .is_some_and(|s| s.font.is_some())
                .then(|| self.family(font));
            let family = own.filter(|_| font.family != t.font.family);
            let spacing = style.and_then(|s| s.letter_spacing);
            let features = small_caps(style.and_then(|s| s.case).unwrap_or(t.case));
            if family.is_some() || spacing.is_some() || !features.is_empty() {
                let mut own = SpanStyle::new(range.start, range.end);
                if let Some(family) = family {
                    own = own.family(family);
                }
                if let Some(spacing) = spacing {
                    own = own.letter_spacing(spacing * scale);
                }
                if !features.is_empty() {
                    own = own.features_css(features);
                }
                rich.styles.push(own);
            }
            let decoration = style.and_then(|s| s.decoration).unwrap_or(t.decoration);
            line(&mut rich.lines, range.clone(), decoration);
        }
        let plain = rich.spans.is_empty() && rich.styles.is_empty() && rich.lines.is_empty();
        (!plain).then(|| Box::new(rich))
    }
}

fn line(lines: &mut Vec<TextDecoration>, range: std::ops::Range<usize>, decoration: Decoration) {
    match decoration {
        Decoration::None => {}
        Decoration::Underline => lines.push(TextDecoration::underline(range)),
        Decoration::Strikethrough => lines.push(TextDecoration::strikethrough(range)),
    }
}
