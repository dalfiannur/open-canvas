//! A layer's fills, strokes, and text.

use std::sync::LazyLock;

use open_pencil_native_model::{
    compose::Blend,
    document::{Layer, Shape as Body, StrokeSide},
    paint::{Fill, Rgba},
    text::{LineHeight, Text},
};
use rune::{FillRule, LineCap, LineJoin, Path, Shape, StrokeStyle, TextStyle};
use skrifa::{
    FontRef, MetadataProvider,
    instance::{LocationRef, Size},
};

use super::{
    Builder, INTER, Item, WHITE,
    geometry::{
        Frame, body_paths, bounds_of, ellipse_path, f, outline_path, outline_subpaths, rect_path,
        strokes_inside_outlines,
    },
    paint::{color, gradient_of},
};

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

impl Builder<'_> {
    /// A vector's inside stroke: the outline Figma saves for it, twice as wide, kept where the
    /// vector's own outline covers.
    pub(super) fn masked_stroke(
        &mut self,
        layer: &Layer,
        frame: &Frame,
        opacity: f32,
    ) -> Option<Item> {
        if !strokes_inside_outlines(layer) {
            return None;
        }
        let pad = f64::from(layer.stroke_weight * frame.scale());
        let [x, y, w, h] = bounds_of(layer, frame, pad);
        let local = Frame {
            world: frame.world,
            origin: (frame.origin.0 + x, frame.origin.1 + y),
        };
        let mut content = Shape::new();
        for stroke in &layer.strokes {
            let gradient = gradient_of(stroke, &local, layer.size, opacity);
            for outline in &layer.stroke_outlines {
                let rule = if outline.even_odd {
                    FillRule::EvenOdd
                } else {
                    FillRule::NonZero
                };
                for path in outline_subpaths(&local, outline) {
                    content = match &gradient {
                        Some(g) => content.fill_path_gradient_with(&path, rule, g.clone()),
                        None => content.fill_path_with(
                            &path,
                            rule,
                            color(stroke.representative(), opacity),
                        ),
                    };
                }
            }
        }
        let mask = layer
            .shape_outlines()
            .iter()
            .fold(Shape::new(), |mask, outline| {
                let rule = if outline.even_odd {
                    FillRule::EvenOdd
                } else {
                    FillRule::NonZero
                };
                mask.fill_path_with(&outline_path(&local, outline), rule, WHITE)
            });
        Some(Item::Masked {
            rect: [f(x), f(y), f(w), f(h)],
            content: vec![Item::Run(content)],
            mask: vec![Item::Run(mask)],
        })
    }

    pub(super) fn body(&mut self, layer: &Layer, frame: &Frame, opacity: f32, out: &mut Vec<Item>) {
        let (w, h) = (f(layer.size[0]), f(layer.size[1]));
        let radii = layer.corner_radii;
        let flat_rect = layer.shape == Body::Rectangle && frame.axis_aligned();
        let body = if flat_rect {
            Vec::new()
        } else {
            body_paths(layer, frame)
        };
        let mut run = Shape::new();
        for (index, fill) in layer.fills.iter().enumerate() {
            let gradient = gradient_of(fill, frame, layer.size, opacity);
            if matches!(fill, Fill::Approximate(_)) {
                self.notes.note("pattern or missing image fill: drawn flat");
            }
            // A paint with a blend of its own is composited by itself.
            let blend = layer.fill_blends.get(index).copied().unwrap_or_default();
            let raster = self.rastered(layer, frame, (index, fill), opacity);
            if (raster.is_some() || blend != Blend::Normal) && !run.is_empty() {
                out.push(Item::Run(std::mem::take(&mut run)));
            }
            if let Some(raster) = raster {
                self.blended(blend, vec![raster], out);
                continue;
            }
            if flat_rect {
                let rect = {
                    let [x, y] = frame.point(0.0, 0.0);
                    [x, y, w * frame.scale(), h * frame.scale()]
                };
                let corner = radii.map(|r| r * frame.scale());
                match &gradient {
                    None => {
                        run = std::mem::take(&mut run).rounded_rect_corners(
                            rect,
                            corner,
                            color(fill.representative(), opacity),
                        );
                    }
                    Some(g) => {
                        let path = rect_path(frame, w, h, radii, 0.0);
                        run = std::mem::take(&mut run).fill_path_gradient(&path, g.clone());
                    }
                }
            }
            for (path, rule) in &body {
                run = match &gradient {
                    Some(g) => {
                        std::mem::take(&mut run).fill_path_gradient_with(path, *rule, g.clone())
                    }
                    None => std::mem::take(&mut run).fill_path_with(
                        path,
                        *rule,
                        color(fill.representative(), opacity),
                    ),
                };
            }
            if blend != Blend::Normal && !run.is_empty() {
                let paint = vec![Item::Run(std::mem::take(&mut run))];
                self.blended(blend, paint, out);
            }
        }
        // The strokes are drawn together, with the blend of the lowest.
        let stroke_blend = layer.stroke_blends.first().copied().unwrap_or_default();
        if stroke_blend != Blend::Normal && !run.is_empty() {
            out.push(Item::Run(std::mem::take(&mut run)));
        }
        if layer.strokes_from_outlines() {
            // The file's own stroke, as an outline, with its joins, caps, and dashes.
            for stroke in &layer.strokes {
                let gradient = gradient_of(stroke, frame, layer.size, opacity);
                if matches!(stroke, Fill::Approximate(_)) {
                    self.notes
                        .note("stroke paint the document model does not read: drawn flat");
                }
                for outline in &layer.stroke_outlines {
                    let rule = if outline.even_odd {
                        FillRule::EvenOdd
                    } else {
                        FillRule::NonZero
                    };
                    for path in outline_subpaths(frame, outline) {
                        run = match &gradient {
                            Some(g) => std::mem::take(&mut run).fill_path_gradient_with(
                                &path,
                                rule,
                                g.clone(),
                            ),
                            None => std::mem::take(&mut run).fill_path_with(
                                &path,
                                rule,
                                color(stroke.representative(), opacity),
                            ),
                        };
                    }
                }
            }
        } else if layer.stroke_weight > 0.0
            && !layer.strokes.is_empty()
            && !strokes_inside_outlines(layer)
        {
            let grow = match layer.stroke_side {
                StrokeSide::Center => 0.0,
                StrokeSide::Inside => -layer.stroke_weight / 2.0,
                StrokeSide::Outside => layer.stroke_weight / 2.0,
            };
            let paths: Vec<Path> = match layer.shape {
                Body::Rectangle => vec![rect_path(frame, w, h, radii, grow)],
                Body::Ellipse => vec![ellipse_path(frame, w, h, grow)],
                Body::Outlines => {
                    if grow != 0.0 {
                        self.notes.note(
                            "inside/outside stroke on a vector without the file's outline for it: drawn centered on its shape",
                        );
                    }
                    layer
                        .shape_outlines()
                        .iter()
                        .map(|o| outline_path(frame, o))
                        .collect()
                }
                Body::None => Vec::new(),
            };
            let style = StrokeStyle::new()
                .with_cap(LineCap::Butt)
                .with_join(LineJoin::Miter);
            let width = layer.stroke_weight * frame.scale();
            let mut lines = Shape::new();
            for stroke in &layer.strokes {
                if !matches!(stroke, Fill::Solid(_)) {
                    self.notes
                        .note("gradient or image stroke without the file's outline: drawn flat");
                }
                for path in &paths {
                    lines = lines.stroke_path_styled(
                        path,
                        width,
                        &style,
                        color(stroke.representative(), opacity),
                    );
                }
            }
            if !lines.is_empty() {
                // The fills stay under the strokes, and are drawn whatever their width.
                if !run.is_empty() {
                    out.push(Item::Run(std::mem::take(&mut run)));
                }
                let stroke = Item::Stroke {
                    width,
                    shape: lines,
                };
                self.blended(stroke_blend, vec![stroke], out);
            }
        }
        if !run.is_empty() {
            self.blended(stroke_blend, vec![Item::Run(run)], out);
        }
    }

    pub(super) fn text(
        &mut self,
        layer: &Layer,
        t: &Text,
        frame: &Frame,
        opacity: f32,
        out: &mut Vec<Item>,
    ) {
        let scale = frame.scale();
        let largest = t.largest_size();
        if largest * scale < 1.0 {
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
        let width = f(layer.size[0]) * scale;
        // No line height, or a percentage, is of the font's own: 100 is Figma's automatic one.
        let natural = t.natural_line_height.unwrap_or_else(natural_line_height);
        let line_height = match t.line_height {
            Some(LineHeight::Pixels(h)) => h,
            Some(LineHeight::OfFont(p)) => t.size * natural * p / 100.0,
            None => t.size * natural,
        };
        // A box that does not take its width from the text, and is taller than one line of the
        // largest size, holds more than one.
        let wrap = !t.auto_width && f(layer.size[1]) > line_height * largest / t.size * 1.5;
        let (characters, segments) = t.shown();
        let rich = self.rich(t, characters.len(), &segments, scale, opacity);
        let line = Item::Text {
            at: [x, y],
            width,
            wrap,
            align: t.align,
            style: TextStyle {
                family: self.family(&t.font.family),
                italic: t.font.italic && segments.is_empty(),
                line_height: line_height * scale,
                tracking: t.letter_spacing * scale,
                ..TextStyle::new(t.size * scale, t.font.weight)
            },
            largest: largest * scale,
            color: color(fill, opacity),
            characters: characters.into_owned(),
            rich,
        };
        let blend = layer.fill_blends.first().copied().unwrap_or_default();
        self.blended(blend, vec![line], out);
    }
}
