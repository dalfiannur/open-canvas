//! Masks among siblings, and blend modes: what is drawn on a layer of its own and composited.

use open_pencil_native_model::{
    compose::{Blend, Mask, mask_runs},
    document::{Affine, Layer},
    paint::{Effect, Fill},
    view::corners,
};
use rune::BlendMode;

use super::{
    Builder, Item,
    cull::{Bounds, union},
    geometry::f,
};

impl Builder<'_> {
    /// Draws siblings bottom to top, those above a mask kept where it covers, and returns the
    /// box they paint in.
    pub(super) fn siblings(
        &mut self,
        layers: &[Layer],
        parent: &Affine,
        origin: (f64, f64),
        opacity: f32,
        out: &mut Vec<Item>,
    ) -> Option<Bounds> {
        let mut bounds = None;
        let mut next = 0;
        for run in mask_runs(layers) {
            for layer in &layers[next..run.start] {
                bounds = union(bounds, self.layer(layer, parent, origin, opacity, out));
            }
            next = run.end;
            if run.masked < run.end {
                let masks = &layers[run.start..run.masked];
                let masked = &layers[run.masked..run.end];
                bounds = union(
                    bounds,
                    self.masked(masks, masked, parent, origin, opacity, out),
                );
            }
        }
        for layer in &layers[next..] {
            bounds = union(bounds, self.layer(layer, parent, origin, opacity, out));
        }
        bounds
    }

    fn masked(
        &mut self,
        masks: &[Layer],
        masked: &[Layer],
        parent: &Affine,
        origin: (f64, f64),
        opacity: f32,
        out: &mut Vec<Item>,
    ) -> Option<Bounds> {
        // Nothing shows past the masks, so their box bounds what is drawn.
        let mut covered = None;
        for mask in masks {
            extend(&mut covered, mask, parent);
        }
        let [left, top, right, bottom] = covered?;
        let inner = (left, top);
        let mut content = Vec::new();
        for layer in masked {
            self.layer(layer, parent, inner, opacity, &mut content);
        }
        let mut mask_items = Vec::new();
        for mask in masks {
            // The masked layers carry what they inherit; a mask counts for its own opacity.
            match mask.mask {
                Some(Mask::Outline) => {
                    self.layer(&shape_of(mask), parent, inner, 1.0, &mut mask_items);
                }
                kind => {
                    if kind == Some(Mask::Luminance) {
                        self.notes.note("luminance mask: masks by opacity alone");
                    }
                    self.layer(mask, parent, inner, 1.0, &mut mask_items);
                }
            }
        }
        let rect = [
            f(left - origin.0),
            f(top - origin.1),
            f(right - left),
            f(bottom - top),
        ];
        out.push(Item::Masked {
            rect,
            content,
            mask: mask_items,
        });
        Some([rect[0], rect[1], rect[0] + rect[2], rect[1] + rect[3]])
    }

    /// `items` landing on what is under them as `blend` says.
    pub(super) fn blended(&mut self, blend: Blend, mut items: Vec<Item>, out: &mut Vec<Item>) {
        match self.mode(blend) {
            Some(mode) if !items.is_empty() => out.push(Item::Blended { mode, items }),
            _ => out.append(&mut items),
        }
    }

    /// Rune's mode for a blend; none for one that lands as normal.
    pub(super) fn mode(&mut self, blend: Blend) -> Option<BlendMode> {
        match blend {
            Blend::Normal => None,
            Blend::Multiply => Some(BlendMode::Multiply),
            Blend::Screen => Some(BlendMode::Screen),
            Blend::Lighten => Some(BlendMode::Lighten),
            Blend::Add => Some(BlendMode::PlusLighter),
            Blend::Unsupported => {
                self.notes
                    .note("blend mode Rune does not draw: shown as normal");
                None
            }
        }
    }
}

/// An outline mask as it masks: its shape alone, however opaque its fills are.
fn shape_of(mask: &Layer) -> Layer {
    let mut shape = mask.clone();
    for fill in &mut shape.fills {
        match fill {
            Fill::Solid(color) | Fill::Approximate(color) => color.0[3] = 1.0,
            Fill::Gradient { stops, .. } => {
                for stop in stops {
                    stop.color.0[3] = 1.0;
                }
            }
            Fill::Image(image) => image.opacity = 1.0,
        }
    }
    shape
}

/// Grows `bounds`, as `[left, top, right, bottom]`, to hold what a mask paints.
fn extend(bounds: &mut Option<[f64; 4]>, layer: &Layer, parent: &Affine) {
    if !layer.visible {
        return;
    }
    let world = parent.then_after(&layer.transform);
    // A blur spreads past the box by about three standard deviations.
    let reach = layer
        .effects
        .iter()
        .fold(0.0, |reach, effect| match *effect {
            Effect::LayerBlur(sigma) => f64::from(sigma * 3.0),
            _ => reach,
        });
    if layer.size[0] > 0.0 && layer.size[1] > 0.0 {
        for (x, y) in corners(layer, &world) {
            let [left, top, right, bottom] = bounds.unwrap_or([x, y, x, y]);
            *bounds = Some([
                left.min(x - reach),
                top.min(y - reach),
                right.max(x + reach),
                bottom.max(y + reach),
            ]);
        }
    }
    if !layer.clips {
        for child in &layer.children {
            extend(bounds, child, &world);
        }
    }
}
