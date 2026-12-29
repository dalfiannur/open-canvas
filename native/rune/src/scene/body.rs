//! A layer's fills and strokes.

use open_pencil_native_model::{
    compose::Blend,
    document::{Layer, Shape as Body, StrokeSide},
    paint::Fill,
};
use rune::{FillRule, LineCap, LineJoin, Path, Shape, StrokeStyle};

use super::{
    Builder, Item, WHITE,
    compose::blended,
    cull::painted,
    geometry::{
        Frame, body_paths, bounds_of, ellipse_path, f, outline_path, outline_subpaths, rect_path,
        strokes_inside_outlines,
    },
    paint::{color, gradient_of},
};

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
                blended(blend, painted(layer, frame), vec![raster], out);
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
                blended(blend, painted(layer, frame), paint, out);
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
            let paths: Vec<Path> = match layer.body() {
                Body::Rectangle => vec![rect_path(frame, w, h, radii, grow)],
                Body::Ellipse => vec![ellipse_path(frame, w, h, grow)],
                Body::Outlines => {
                    if grow != 0.0 {
                        self.notes.note(
                            "inside/outside stroke on a vector without the file's outline for it: drawn centered on its shape",
                        );
                    }
                    let shaped = frame.shaped(layer);
                    layer
                        .shape_outlines()
                        .iter()
                        .map(|o| outline_path(&shaped, o))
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
                blended(stroke_blend, painted(layer, frame), vec![stroke], out);
            }
        }
        if !run.is_empty() {
            blended(
                stroke_blend,
                painted(layer, frame),
                vec![Item::Run(run)],
                out,
            );
        }
    }
}
