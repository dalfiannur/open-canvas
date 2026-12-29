//! Setting a text's paragraphs one below the last, with their space, indent, and list markers,
//! and a line at a time where one paragraph has several line heights.

use std::ops::Range;

use open_pencil_native_model::text::{Item as ListItem, Items, ListType, Segment, Style};
use rune::{
    LineCap, LineHeightMode, Shape, TextStyle,
    text::{measure, measure_line_metrics_styled, measure_styled},
};

use super::{Block, ELLIPSIS, Setting, style_at, within};
use crate::scene::{Builder, Item, paint::color};

/// A list item's indent per level, in ems of its group's first character.
const LIST_INDENT_EMS: f32 = 1.5;

impl Builder<'_> {
    /// Sets each paragraph below the last, with its space, indent, and marker, and returns how
    /// tall they are.
    pub(super) fn paragraphs(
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
        setting.left.set(setting.lines.unwrap_or(usize::MAX));
        for (index, range) in ranges.iter().enumerate() {
            if setting.left.get() == 0 {
                // The paragraphs left out show in the last line set.
                if let Some(Item::Text {
                    characters,
                    max_lines: max_lines @ None,
                    ..
                }) = out.last_mut()
                    && !characters.ends_with(ELLIPSIS)
                {
                    characters.push(ELLIPSIS);
                    *max_lines = Some(setting.last.get());
                }
                break;
            }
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
            max_lines: None,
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
            max_lines: None,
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
        while from < characters.len() && setting.left.get() > 0 {
            let rest = from..characters.len();
            let own = within(segments, &rest);
            // Past the first line, the rest wraps as one where its lines are all alike, as does
            // the rest of a text cut after this line.
            if (indent == 0.0 && !mixed) || setting.left.get() == 1 {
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
                max_lines: None,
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
        let width = block.wrap.then_some(block.width);
        let mut height = measure_styled(
            block.characters,
            spans,
            styles,
            style,
            width,
            Setting::options(mode),
        )
        .1;
        let mut max_lines = block.max_lines;
        if setting.lines.is_some() {
            let left = setting.left.get();
            let count = measure_line_metrics_styled(
                block.characters,
                spans,
                style,
                width,
                Setting::options(mode),
            )
            .len()
            .max(1);
            if count > left {
                max_lines = Some(left);
                #[expect(clippy::cast_precision_loss, reason = "a screenful of lines")]
                let shown = left as f32 * style.line_height;
                height = shown;
            }
            setting.left.set(left.saturating_sub(count));
            setting.last.set(count.min(left));
        }
        let block = Block {
            max_lines,
            ..*block
        };
        out.push(Self::element(setting, &block, rich));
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
