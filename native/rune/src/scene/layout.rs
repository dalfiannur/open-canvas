//! Setting a text as elements. One does for most; lists, paragraph spacing or indent, and line
//! heights that do not follow the sizes are set a paragraph at a time, and a line at a time where
//! one paragraph has several line heights, as Figma lays them out.

use std::{ops::Range, sync::LazyLock};

use open_pencil_native_model::{
    document::Layer,
    paint::{Fill, Rgba},
    text::{Item as ListItem, Items, LineHeight, ListType, Segment, Style, Text, VerticalAlign},
};
use rune::{
    Color, LineCap, LineHeightMode, Shape, TextStyle,
    text::{RichLayoutOptions, measure, measure_line_metrics_styled, measure_styled},
};
use skrifa::{
    FontRef, MetadataProvider,
    instance::{LocationRef, Size},
};

use super::{
    Builder, INTER, Item,
    geometry::{Frame, f},
    paint::color,
    rich::{Rich, small_caps},
};

/// A list item's indent per level, in ems of its group's first character.
const LIST_INDENT_EMS: f32 = 1.5;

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
        let fill = layer
            .fills
            .first()
            .map_or(Rgba([0.0, 0.0, 0.0, 1.0]), Fill::representative);
        let [x, y] = frame.point(0.0, 0.0);
        let (characters, segments) = t.shown();
        let mut setting = Setting {
            text: t,
            style: TextStyle {
                family: self.family(&t.font),
                italic: t.font.italic && segments.is_empty(),
                tracking: t.letter_spacing * scale,
                features: if segments.is_empty() {
                    small_caps(t.case)
                } else {
                    ""
                },
                ..TextStyle::new(t.size * scale, t.font.weight)
            },
            color: color(fill, opacity),
            opacity,
            scale,
            natural: t.natural_line_height.unwrap_or_else(natural_line_height),
            x,
            width: f(layer.size[0]) * scale,
            wrap: false,
        };
        let line_height = setting.line_step(None);
        setting.style.line_height = line_height * scale;
        // A box that does not take its width from the text holds more than one line where it is
        // taller than one of the largest size, and a text set apart into paragraphs may anyway.
        let apart = t.paragraphs.any() || setting.uneven(&segments);
        setting.wrap = !t.auto_width
            && (apart || f(layer.size[1]) > line_height * t.largest_size() / t.size * 1.5);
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
            };
            let rich = self.rich(t, characters.len(), &segments, scale, opacity);
            lines.push(Self::element(&setting, &block, rich));
        }
        let blend = layer.fill_blends.first().copied().unwrap_or_default();
        self.blended(blend, lines, out);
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
        let above = trim.map_or(0.0, |(baseline, cap)| baseline - cap);
        if t.vertical_align == VerticalAlign::Top {
            return -above;
        }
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
        // Trimmed, the lines end at the last baseline, not the last line's bottom.
        if let Some((_, cap)) = trim {
            content -= step - cap;
        }
        let spare = height - content;
        let offset = if t.vertical_align == VerticalAlign::Center {
            spare / 2.0
        } else {
            spare
        };
        offset - above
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
        }
    }

    /// Sets each paragraph below the last, with its space, indent, and marker, and returns how
    /// tall they are.
    fn paragraphs(
        &mut self,
        setting: &Setting<'_>,
        top: f32,
        characters: &str,
        segments: &[Segment<'_>],
        out: &mut Vec<Item>,
    ) -> f32 {
        let t = setting.text;
        let ranges: Vec<Range<usize>> = characters
            .split('\n')
            .scan(0, |start, paragraph| {
                let range = *start..*start + paragraph.len();
                *start = range.end + 1;
                Some(range)
            })
            .collect();
        let items = t.paragraphs.items(ranges.len());
        let mut y = top;
        for (index, range) in ranges.iter().enumerate() {
            let paragraph = t.paragraphs.get(index);
            let item = items.items[index].as_ref();
            if let Some(before) = index.checked_sub(1) {
                let above = t.paragraphs.get(before);
                let space = if item.is_some() && items.items[before].is_some() {
                    above.list_spacing.unwrap_or(t.paragraphs.list_spacing)
                } else {
                    above.spacing.unwrap_or(t.paragraphs.spacing)
                };
                y += space * setting.scale;
            }
            let inset = item.map_or(0.0, |item| {
                self.inset(setting, &items, item, &ranges, segments)
            });
            // Only a plain paragraph has a first-line indent.
            let indent = match item {
                Some(_) => 0.0,
                None => paragraph.indent.unwrap_or(t.paragraphs.indent).max(0.0),
            };
            let own = within(segments, range);
            let place = Place {
                x: setting.x + inset * setting.scale,
                y,
                width: setting.width - inset * setting.scale,
                indent: indent * setting.scale,
            };
            let first = style_at(segments, range.start);
            if let Some(item) = item {
                self.marker(setting, item, &ranges, segments, &place, first, out);
            }
            y += self.paragraph(
                setting,
                &characters[range.clone()],
                &own,
                &place,
                first,
                out,
            );
        }
        y - top
    }

    /// How far a list item's text stands from the box's start, in the layer's units.
    fn inset(
        &mut self,
        setting: &Setting<'_>,
        items: &Items,
        item: &ListItem,
        ranges: &[Range<usize>],
        segments: &[Segment<'_>],
    ) -> f32 {
        let lead = style_at(segments, ranges[item.group].start);
        let em = lead.and_then(|s| s.size).unwrap_or(setting.text.size);
        let unit = em * LIST_INDENT_EMS;
        let mut inset = f32::from(item.level) * unit;
        if item.list == ListType::Ordered && items.digits > 1 {
            // Figma widens by a glyph's advance per digit past the first; a digit's is close.
            let style = TextStyle::new(em * setting.scale, setting.text.font.weight);
            let digit = measure("0", &[], style, None).0 / setting.scale;
            #[expect(clippy::cast_precision_loss, reason = "a list has few digits")]
            let extra = (items.digits - 1) as f32;
            inset += extra * digit;
        }
        if setting.text.paragraphs.hanging_list {
            inset -= unit;
        }
        inset
    }

    /// Adds a list item's marker, in the style of its group's first character.
    #[expect(clippy::too_many_arguments, reason = "one marker's whole placement")]
    fn marker(
        &mut self,
        setting: &Setting<'_>,
        item: &ListItem,
        ranges: &[Range<usize>],
        segments: &[Segment<'_>],
        place: &Place,
        first: Option<&Style>,
        out: &mut Vec<Item>,
    ) {
        let t = setting.text;
        let lead = style_at(segments, ranges[item.group].start);
        let font = lead.and_then(|s| s.font.as_ref()).unwrap_or(&t.font);
        let em = lead.and_then(|s| s.size).unwrap_or(t.size) * setting.scale;
        let ink = lead
            .and_then(|s| s.color)
            .map_or(setting.color, |fill| color(fill, setting.opacity));
        // The marker's line is the item's first, so their baselines meet.
        let line_height = setting.line_step(first) * setting.scale;
        if item.list == ListType::Checklist {
            let side = em * 0.72;
            let rect = [
                place.x - em * 0.75 - side / 2.0,
                place.y + (line_height - side) / 2.0,
                side,
                side,
            ];
            let [left, top, ..] = rect;
            let shape = if item.checked {
                Shape::new().rounded_rect(rect, side * 0.15, ink)
            } else {
                let corners = vec![
                    [left, top],
                    [left + side, top],
                    [left + side, top + side],
                    [left, top + side],
                ];
                Shape::new().stroke_with(corners, true, side * 0.1, LineCap::Butt, ink)
            };
            out.push(Item::Run(shape));
            return;
        }
        let style = TextStyle {
            family: self.family(font),
            italic: font.italic,
            features: if item.list == ListType::Ordered {
                "'tnum' 1"
            } else {
                ""
            },
            line_height,
            tracking: setting.style.tracking,
            ..TextStyle::new(em, font.weight)
        };
        let width = measure(&item.marker, &[], style, None).0;
        // A bullet centres on the middle of the indent; a number ends a third of an em before the
        // text, so numbers of any width line up on their periods.
        let x = if item.list == ListType::Ordered {
            place.x - em / 3.0 - width
        } else {
            place.x - em * 0.75 - width / 2.0
        };
        out.push(Item::Text {
            at: [x, place.y],
            width,
            wrap: false,
            align: open_pencil_native_model::text::Align::Left,
            style,
            fixed_lines: true,
            largest: em,
            color: ink,
            characters: item.marker.clone(),
            rich: None,
        });
    }

    /// Adds one paragraph at `place`, and returns its height.
    fn paragraph(
        &mut self,
        setting: &Setting<'_>,
        characters: &str,
        segments: &[Segment<'_>],
        place: &Place,
        first: Option<&Style>,
        out: &mut Vec<Item>,
    ) -> f32 {
        let scale = setting.scale;
        if characters.is_empty() {
            return setting.line_step(first) * scale;
        }
        let uneven = setting.uneven(segments);
        let steps: Vec<f32> = segments
            .iter()
            .map(|s| setting.line_step(s.style))
            .collect();
        let step = steps.first().copied().unwrap_or(setting.line_step(None));
        let mixed = uneven && steps.iter().any(|&other| (other - step).abs() > 0.01);
        let block = Block {
            characters,
            segments,
            at: [place.x, place.y],
            width: place.width,
            wrap: setting.wrap,
            // Sizes in proportion to the layer's line height Rune spaces by itself.
            line_height: if uneven {
                step
            } else {
                setting.line_step(None)
            },
            fixed: uneven,
        };
        if !mixed && place.indent == 0.0 {
            return self.block(setting, &block, out);
        }
        // Set line by line: each as tall as the tallest set in it, the first after the indent.
        let mut height = 0.0;
        let mut from = 0;
        let mut indent = place.indent;
        while from < characters.len() {
            let rest = from..characters.len();
            let own = within(segments, &rest);
            // Past the first line, the rest wraps as one where its lines are all alike.
            if indent == 0.0 && !mixed {
                let block = Block {
                    characters: &characters[rest],
                    segments: &own,
                    at: [place.x, place.y + height],
                    ..block
                };
                return height + self.block(setting, &block, out);
            }
            let width = place.width - indent;
            let spans = self
                .rich(setting.text, rest.len(), &own, scale, setting.opacity)
                .map(|rich| rich.spans)
                .unwrap_or_default();
            let Some(first_line) = measure_line_metrics_styled(
                &characters[from..],
                &spans,
                setting.style,
                setting.wrap.then_some(width),
                Setting::options(LineHeightMode::Relative),
            )
            .into_iter()
            .next() else {
                break;
            };
            let range = from + first_line.range.start..from + first_line.range.end;
            let own = within(segments, &range);
            let tallest = own
                .iter()
                .map(|s| setting.line_step(s.style))
                .reduce(f32::max)
                .unwrap_or(block.line_height);
            let line = Block {
                characters: &characters[range.clone()],
                segments: &own,
                at: [place.x + indent, place.y + height],
                width,
                wrap: false,
                line_height: if uneven { tallest } else { block.line_height },
                fixed: uneven,
            };
            height += self.block(setting, &line, out);
            indent = 0.0;
            // The space a line broke at belongs to neither.
            from = range.end;
            from += characters[from..].len() - characters[from..].trim_start_matches(' ').len();
        }
        height
    }

    /// Adds a block's element, and returns its height.
    fn block(&mut self, setting: &Setting<'_>, block: &Block<'_, '_>, out: &mut Vec<Item>) -> f32 {
        let rich = self.rich(
            setting.text,
            block.characters.len(),
            block.segments,
            setting.scale,
            setting.opacity,
        );
        let mode = if block.fixed {
            LineHeightMode::Absolute
        } else {
            LineHeightMode::Relative
        };
        let style = TextStyle {
            line_height: block.line_height * setting.scale,
            ..setting.style
        };
        let (spans, styles) = rich
            .as_ref()
            .map_or((&[][..], &[][..]), |rich| (&rich.spans, &rich.styles));
        let height = measure_styled(
            block.characters,
            spans,
            styles,
            style,
            block.wrap.then_some(block.width),
            Setting::options(mode),
        )
        .1;
        out.push(Self::element(setting, block, rich));
        height
    }
}

/// Where a paragraph goes, in the scene's units.
struct Place {
    x: f32,
    y: f32,
    width: f32,
    indent: f32,
}
