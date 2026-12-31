//! Setting a text as elements. One does for most; lists, paragraph spacing or indent, and line
//! heights that do not follow the sizes are set a paragraph at a time, and a line at a time where
//! one paragraph has several line heights, as Figma lays them out.

use std::{borrow::Cow, cell::Cell, ops::Range, sync::LazyLock};

use open_pencil_native_model::{
    document::Layer,
    paint::{Fill, Rgba},
    text::{Align, LineHeight, Segment, Style, Text, Truncation, VerticalAlign},
};
use rune::{
    Color, LineHeightMode, OpticalSize, TextStyle,
    text::{RichLayoutOptions, measure, measure_line_metrics_styled, measure_styled},
};
use skrifa::{
    FontRef, MetadataProvider,
    instance::{LocationRef, Size},
};

mod paragraphs;

use super::{
    Builder, Field, INTER, Item,
    compose::blended,
    cull::painted,
    geometry::{Frame, f},
    paint::color,
    rich::{Rich, small_caps},
};

const ELLIPSIS: char = '\u{2026}';

/// The bundled Inter's own line height per em, its ascent, descent, and line gap: what a layer's
/// automatic line height and its percentages are of where the file keeps no layout.
#[expect(
    clippy::expect_used,
    reason = "the font is compiled in, so it parses or the build is wrong"
)]
fn natural_line_height() -> f32 {
    static EM: LazyLock<f32> = LazyLock::new(|| {
        let font = FontRef::new(INTER).expect("the bundled Inter is a font");
        let metrics = font.metrics(Size::unscaled(), LocationRef::default());
        // In font units, the descent negative.
        (metrics.ascent - metrics.descent + metrics.leading) / f32::from(metrics.units_per_em)
    });
    *EM
}

/// The bundled Inter's cap height per em, for a trimmed text whose file does not tell its own.
fn cap_height() -> f32 {
    static EM: LazyLock<f32> = LazyLock::new(|| {
        FontRef::new(INTER).map_or(0.7, |font| {
            let metrics = font.metrics(Size::unscaled(), LocationRef::default());
            metrics
                .cap_height
                .map_or(0.7, |height| height / f32::from(metrics.units_per_em))
        })
    });
    *EM
}

/// What every element of one text shares.
struct Setting<'t> {
    text: &'t Text,
    /// The layer's own style, scaled, with its line height.
    style: TextStyle,
    color: Color,
    opacity: f32,
    scale: f32,
    natural: f32,
    /// Where the text's box starts, and how wide it is.
    x: f32,
    width: f32,
    wrap: bool,
    /// The most lines a truncated text shows.
    lines: Option<usize>,
    /// The lines still to be shown, counted down as paragraphs are set.
    left: Cell<usize>,
    /// The lines of the block set last.
    last: Cell<usize>,
}

impl Setting<'_> {
    /// The line height of characters set as `style` says, in the layer's units.
    fn line_step(&self, style: Option<&Style>) -> f32 {
        let size = style.and_then(|s| s.size).unwrap_or(self.text.size);
        match style.and_then(|s| s.line_height).or(self.text.line_height) {
            Some(LineHeight::Pixels(height)) => height,
            // A percentage is of the font's own: 100 is Figma's automatic one.
            Some(LineHeight::OfFont(percent)) => size * self.natural * percent / 100.0,
            None => size * self.natural,
        }
    }

    /// Whether some range's line height is not the layer's in proportion to its size, which is
    /// all Rune gives a resized range by itself.
    fn uneven(&self, segments: &[Segment<'_>]) -> bool {
        let own = self.line_step(None) / self.text.size;
        segments.iter().any(|segment| {
            let size = segment.style.and_then(|s| s.size).unwrap_or(self.text.size);
            (self.line_step(segment.style) / size - own).abs() > 0.01
        })
    }

    fn options(mode: LineHeightMode) -> RichLayoutOptions {
        RichLayoutOptions::new().line_height_mode(mode)
    }
}

/// A layer's text made ready to set.
struct Prepared<'t> {
    setting: Setting<'t>,
    characters: Cow<'t, str>,
    segments: Vec<Segment<'t>>,
    /// Set a paragraph at a time.
    apart: bool,
    line_height: f32,
}

/// How far right the widest of the elements' lines reaches.
fn widest(items: &[Item]) -> f32 {
    items
        .iter()
        .map(|item| match item {
            Item::Text {
                at,
                style,
                characters,
                rich,
                ..
            } => {
                let spans = rich.as_ref().map_or(&[][..], |rich| &rich.spans);
                at[0] + measure(characters, spans, *style, None).0
            }
            _ => 0.0,
        })
        .fold(0.0, f32::max)
}

/// A paragraph or a line of one, to set as an element.
struct Block<'a, 't> {
    characters: &'a str,
    segments: &'a [Segment<'t>],
    at: [f32; 2],
    width: f32,
    wrap: bool,
    /// In the layer's units.
    line_height: f32,
    /// Every line takes `line_height`, whatever its sizes.
    fixed: bool,
    /// The line it is cut short after, with an ellipsis.
    max_lines: Option<usize>,
}

/// The characters up to the end of the `lines`th of those the text breaks itself, with an
/// ellipsis where more follow; wrapping is cut as it is drawn.
fn cut<'a, 't>(
    characters: Cow<'a, str>,
    segments: Vec<Segment<'t>>,
    lines: usize,
) -> (Cow<'a, str>, Vec<Segment<'t>>) {
    let Some((end, _)) = characters.match_indices('\n').nth(lines - 1) else {
        return (characters, segments);
    };
    let mut shown = characters[..end].to_owned();
    shown.push(ELLIPSIS);
    let mut kept = within(&segments, &(0..end));
    // The ellipsis is set as the character before it.
    if let Some(last) = kept.last_mut()
        && last.range.end == end
    {
        last.range.end = shown.len();
    }
    (Cow::Owned(shown), kept)
}

/// The stretches of `segments` within `range`, counted from its start.
fn within<'a>(segments: &[Segment<'a>], range: &Range<usize>) -> Vec<Segment<'a>> {
    segments
        .iter()
        .filter(|s| s.range.start < range.end && s.range.end > range.start)
        .map(|s| Segment {
            range: s.range.start.max(range.start) - range.start
                ..s.range.end.min(range.end) - range.start,
            style: s.style,
        })
        .collect()
}

/// How the character at `byte` is set.
fn style_at<'a>(segments: &[Segment<'a>], byte: usize) -> Option<&'a Style> {
    segments
        .iter()
        .find(|s| s.range.contains(&byte))
        .and_then(|s| s.style)
}

impl Builder<'_> {
    pub(super) fn text(
        &mut self,
        layer: &Layer,
        t: &Text,
        frame: &Frame,
        opacity: f32,
        out: &mut Vec<Item>,
    ) {
        let scale = frame.scale();
        if t.largest_size() * scale < 1.0 {
            return;
        }
        if !frame.axis_aligned() {
            self.notes
                .note("text on a rotated or flipped layer: drawn upright");
        }
        let [x, y] = frame.point(0.0, 0.0);
        let Prepared {
            setting,
            characters,
            segments,
            apart,
            line_height,
        } = self.prepare(layer, t, scale, opacity, x);
        let y = y + self.lift(
            &setting,
            f(layer.size[1]) * scale,
            &characters,
            &segments,
            apart,
        );
        let mut lines = Vec::new();
        if apart {
            self.paragraphs(&setting, y, &characters, &segments, &mut lines);
        } else {
            let block = Block {
                characters: &characters,
                segments: &segments,
                at: [x, y],
                width: setting.width,
                wrap: setting.wrap,
                line_height,
                fixed: false,
                // A box as wide as its characters is not cut by its width, which another font
                // than the file's would not keep to.
                max_lines: setting.lines.filter(|_| !t.auto_width),
            };
            let rich = self.rich(t, characters.len(), &segments, scale, opacity);
            lines.push(Self::element(&setting, &block, rich));
        }
        let blend = layer.fill_blends.first().copied().unwrap_or_default();
        blended(blend, painted(layer, frame), lines, out);
    }

    /// Where a field writing a layer's text stands, set as [`Builder::text`] sets the text, so
    /// that its characters stand where the drawn ones do. It is one block: paragraph spacing,
    /// list markers, and styled ranges show again once it is left.
    pub(super) fn field_of(
        &mut self,
        layer: &Layer,
        t: &Text,
        frame: &Frame,
        opacity: f32,
    ) -> Field {
        let scale = frame.scale();
        // From the scene's corner, not a clip's: the field stands over everything.
        let (x, y) = frame.world.apply(0.0, 0.0);
        let Prepared {
            setting,
            characters,
            segments,
            apart,
            ..
        } = self.prepare(layer, t, scale, opacity, f(x));
        let y = f(y)
            + self.lift(
                &setting,
                f(layer.size[1]) * scale,
                &characters,
                &segments,
                apart,
            );
        let (mut x, mut width) = (f(x), setting.width);
        if !setting.wrap {
            // Room to grow by, on the side the alignment leaves open, so that typing does not
            // wrap a line that the drawn text does not.
            let room = measure(&characters, &[], setting.style, None).0.max(width)
                + 2.0 * setting.style.size;
            x -= (room - width)
                * match t.align {
                    Align::Left => 0.0,
                    Align::Center => 0.5,
                    Align::Right => 1.0,
                };
            width = room;
        }
        Field {
            at: [x, y],
            width,
            align: t.align,
            style: setting.style,
            color: setting.color,
        }
    }

    /// What every element of a layer's text shares, drawn at `scale` from `x`.
    fn prepare<'t>(
        &mut self,
        layer: &Layer,
        t: &'t Text,
        scale: f32,
        opacity: f32,
        x: f32,
    ) -> Prepared<'t> {
        let fill = layer
            .fills
            .first()
            .map_or(Rgba([0.0, 0.0, 0.0, 1.0]), Fill::representative);
        let (characters, segments) = t.shown();
        let mut setting = Setting {
            text: t,
            style: TextStyle {
                family: self.family(&t.font),
                italic: t.font.italic && segments.is_empty(),
                tracking: t.letter_spacing.pixels(t.size) * scale,
                features: if segments.is_empty() {
                    small_caps(t.case)
                } else {
                    ""
                },
                // A variable font keeps the optical size it has on its own, as CanvasKit
                // draws it, not one that follows the text's size.
                optical_size: OpticalSize::FontDefault,
                ..TextStyle::new(t.size * scale, t.font.weight)
            },
            color: color(fill, opacity),
            opacity,
            scale,
            natural: t.natural_line_height.unwrap_or_else(natural_line_height),
            x,
            width: f(layer.size[0]) * scale,
            wrap: false,
            lines: None,
            left: Cell::new(usize::MAX),
            last: Cell::new(0),
        };
        let line_height = setting.line_step(None);
        setting.style.line_height = line_height * scale;
        setting.lines = t.truncation.map(|truncation| match truncation {
            Truncation::Lines(lines) => usize::try_from(lines).unwrap_or(usize::MAX),
            // A box's last line may reach a pixel past it.
            #[expect(
                clippy::cast_possible_truncation,
                clippy::cast_sign_loss,
                reason = "a box holds a screenful of lines"
            )]
            Truncation::Box => (((f(layer.size[1]) + 1.0) / line_height).floor() as usize).max(1),
        });
        let (characters, segments) = match setting.lines {
            Some(lines) => cut(characters, segments, lines),
            None => (characters, segments),
        };
        // A box that does not take its width from the text holds more than one line where it is
        // taller than one of the largest size, and a text set apart into paragraphs may anyway.
        let apart = t.paragraphs.any() || setting.uneven(&segments);
        let tall = apart || f(layer.size[1]) > line_height * t.largest_size() / t.size * 1.5;
        // A text cut after one line never wraps, and one cut after more does.
        setting.wrap = !t.auto_width && setting.lines.map_or(tall, |lines| lines > 1);
        Prepared {
            setting,
            characters,
            segments,
            apart,
            line_height,
        }
    }

    /// The size a layer's text takes, in page units: wrapping at `width`, or as wide as its own
    /// lines without one.
    pub(super) fn text_size(&mut self, layer: &Layer, t: &Text, width: Option<f64>) -> [f64; 2] {
        let mut prepared = self.prepare(layer, t, 1.0, 1.0, 0.0);
        prepared.setting.wrap = width.is_some();
        if let Some(width) = width {
            prepared.setting.width = f(width);
        }
        let Prepared {
            setting,
            characters,
            segments,
            apart,
            ..
        } = &prepared;
        let (_, trim) = self.trim(setting, characters, segments);
        let mut height = self.content(setting, characters, segments, *apart);
        if let Some(cut) = trim {
            height -= cut;
        }
        let width = width.unwrap_or_else(|| {
            let mut lines = Vec::new();
            if *apart {
                self.paragraphs(setting, 0.0, characters, segments, &mut lines);
            } else {
                let block = Block {
                    characters,
                    segments,
                    at: [0.0, 0.0],
                    width: setting.width,
                    wrap: false,
                    line_height: prepared.line_height,
                    fixed: false,
                    max_lines: None,
                };
                let rich = self.rich(t, characters.len(), segments, 1.0, 1.0);
                lines.push(Self::element(setting, &block, rich));
            }
            f64::from(widest(&lines)).ceil()
        });
        // Figma sizes a text in whole pixels: up, and to the nearest once trimmed.
        let height = f64::from(height);
        let height = if trim.is_some() {
            height.round()
        } else {
            height.ceil()
        };
        [width, height]
    }

    /// How far below the box's top the first line's top goes: down by what the vertical
    /// alignment leaves of a box `height` tall, and up by what leading trim cuts off above the
    /// first line's capitals.
    fn lift(
        &mut self,
        setting: &Setting<'_>,
        height: f32,
        characters: &str,
        segments: &[Segment<'_>],
        apart: bool,
    ) -> f32 {
        let t = setting.text;
        if t.vertical_align == VerticalAlign::Top && t.trim.is_none() {
            return 0.0;
        }
        let (above, cut) = self.trim(setting, characters, segments);
        if t.vertical_align == VerticalAlign::Top {
            return -above;
        }
        let mut content = self.content(setting, characters, segments, apart);
        // Trimmed, the lines end at the last baseline, not the last line's bottom.
        if let Some(cut) = cut {
            content -= cut;
        }
        let spare = height - content;
        let offset = if t.vertical_align == VerticalAlign::Center {
            spare / 2.0
        } else {
            spare
        };
        offset - above
    }

    /// What leading trim cuts off above the first line's capitals, and below a text's last
    /// baseline; none where the text is not trimmed.
    fn trim(
        &mut self,
        setting: &Setting<'_>,
        characters: &str,
        segments: &[Segment<'_>],
    ) -> (f32, Option<f32>) {
        let t = setting.text;
        let step = setting.line_step(style_at(segments, 0)) * setting.scale;
        // The first baseline below its line's top, and the capitals' height above it.
        let trim = t.trim.map(|trim| {
            let first = characters.split('\n').next().unwrap_or_default();
            let own = within(segments, &(0..first.len()));
            let spans = self
                .rich(t, first.len(), &own, setting.scale, setting.opacity)
                .map(|rich| rich.spans)
                .unwrap_or_default();
            let style = TextStyle {
                line_height: step,
                ..setting.style
            };
            let baseline = measure_line_metrics_styled(
                if first.is_empty() { " " } else { first },
                &spans,
                style,
                setting.wrap.then_some(setting.width),
                Setting::options(LineHeightMode::Relative),
            )
            .first()
            .map_or(0.0, |line| line.baseline);
            let size = style_at(segments, 0).and_then(|s| s.size).unwrap_or(t.size);
            let cap = trim.cap_height.unwrap_or_else(cap_height) * size * setting.scale;
            (baseline, cap)
        });
        trim.map_or((0.0, None), |(baseline, cap)| {
            (baseline - cap, Some(step - cap))
        })
    }

    /// How tall the lines are, from the first one's top to the last one's bottom.
    fn content(
        &mut self,
        setting: &Setting<'_>,
        characters: &str,
        segments: &[Segment<'_>],
        apart: bool,
    ) -> f32 {
        let t = setting.text;
        let step = setting.line_step(style_at(segments, 0)) * setting.scale;
        let mut content = if apart {
            // Laid out once to learn how tall it is.
            self.paragraphs(setting, 0.0, characters, segments, &mut Vec::new())
        } else if setting.wrap || !segments.is_empty() {
            let spans = self.rich(
                t,
                characters.len(),
                segments,
                setting.scale,
                setting.opacity,
            );
            let (spans, styles) = spans
                .as_ref()
                .map_or((&[][..], &[][..]), |rich| (&rich.spans, &rich.styles));
            measure_styled(
                characters,
                spans,
                styles,
                setting.style,
                setting.wrap.then_some(setting.width),
                Setting::options(LineHeightMode::Relative),
            )
            .1
        } else {
            #[expect(clippy::cast_precision_loss, reason = "a text has few lines")]
            let lines = characters.split('\n').count() as f32;
            lines * step
        };
        if let Some(lines) = setting.lines
            && !apart
        {
            #[expect(
                clippy::cast_precision_loss,
                reason = "a box holds a screenful of lines"
            )]
            let most = lines as f32 * step;
            content = content.min(most);
        }
        content
    }

    fn element(setting: &Setting<'_>, block: &Block<'_, '_>, rich: Option<Box<Rich>>) -> Item {
        Item::Text {
            at: block.at,
            width: block.width,
            wrap: block.wrap,
            align: setting.text.align,
            style: TextStyle {
                line_height: block.line_height * setting.scale,
                ..setting.style
            },
            fixed_lines: block.fixed,
            largest: setting.text.largest_size() * setting.scale,
            color: setting.color,
            characters: block.characters.to_owned(),
            rich,
            max_lines: block.max_lines,
        }
    }
}
