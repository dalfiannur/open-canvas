//! Document paints as Rune colors and gradients, and as images where Rune has no paint.

use open_pencil_native_model::{
    document::{Affine, Layer},
    paint::{Fill, GradientKind, Rgba},
    view::corners,
};
use rune::{Color, Pixels, Shape, ShapeGradient};

use super::{
    Builder, Item, WHITE,
    geometry::{Frame, body_paths, f},
};
use crate::raster;

/// The largest side of the image a paint is rasterized into.
const MAX_RASTER_SIDE: f64 = 4096.0;

/// The sRGB transfer function's inverse: an encoded channel in 0..=1 as light.
pub(super) fn srgb_decode(c: f32) -> f32 {
    if c <= 0.040_45 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

/// A document color, in sRGB, as the linear-light `Color` Rune takes; alpha is not encoded.
/// A color of the file as Rune takes it.
pub(crate) fn scene_color(c: Rgba) -> Color {
    color(c, 1.0)
}

pub(super) fn color(c: Rgba, opacity: f32) -> Color {
    let [r, g, b, a] = c.0;
    Color {
        r: srgb_decode(r),
        g: srgb_decode(g),
        b: srgb_decode(b),
        a: a * opacity,
    }
}

/// Whether Rune has no paint for this one, so it is drawn as an image of itself.
fn needs_raster(fill: &Fill) -> bool {
    matches!(
        fill,
        Fill::Image(_)
            | Fill::Gradient {
                kind: GradientKind::Angular | GradientKind::Diamond,
                ..
            }
    )
}

impl Builder<'_> {
    /// A paint Rune has none for, sampled at every pixel of the layer's box and kept where the
    /// layer's body covers.
    pub(super) fn rastered(
        &mut self,
        layer: &Layer,
        frame: &Frame,
        (index, fill): (usize, &Fill),
        opacity: f32,
    ) -> Option<Item> {
        if !needs_raster(fill) {
            return None;
        }
        // The box about the layer's own origin, so the image does not depend on where it is.
        let unplaced = Affine {
            tx: 0.0,
            ty: 0.0,
            ..frame.world
        };
        let box_corners = corners(layer, &unplaced);
        let (left, top) = box_corners
            .iter()
            .fold((f64::MAX, f64::MAX), |(l, t), &(x, y)| (l.min(x), t.min(y)));
        let (right, bottom) = box_corners
            .iter()
            .fold((f64::MIN, f64::MIN), |(r, b), &(x, y)| (r.max(x), b.max(y)));
        let resolution = self.resolution;
        let side = |length: f64| (length * resolution).ceil().clamp(1.0, MAX_RASTER_SIDE);
        let (w, h) = (side(right - left), side(bottom - top));
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "clamped to 1..=MAX_RASTER_SIDE"
        )]
        let (columns, rows) = (w as u32, h as u32);
        // Past the largest side, the image is stretched over the box at less than the resolution.
        let (step_x, step_y) = ((right - left) / w, (bottom - top) / h);
        let pixels = if let Some(pixels) = self.rasters.get(&(layer.id, index)) {
            pixels.clone()
        } else {
            // A pixel of the image, by its center, to the layer.
            let pixel_to_box = Affine {
                a: step_x,
                d: step_y,
                tx: left + step_x / 2.0,
                ty: top + step_y / 2.0,
                ..Affine::IDENTITY
            };
            let pixel_to_layer = unplaced.inverse()?.then_after(&pixel_to_box);
            let rgba = raster::pixels(fill, layer.size, &pixel_to_layer, [columns, rows], opacity)?;
            let pixels = Pixels::from_rgba(columns, rows, rgba);
            self.rasters.insert((layer.id, index), pixels.clone());
            pixels
        };
        let (x, y) = (
            frame.world.tx + left - frame.origin.0,
            frame.world.ty + top - frame.origin.1,
        );
        let local = Frame {
            world: frame.world,
            origin: (frame.origin.0 + x, frame.origin.1 + y),
        };
        let mask = body_paths(layer, &local)
            .iter()
            .fold(Shape::new(), |mask, (path, rule)| {
                mask.fill_path_with(path, *rule, WHITE)
            });
        let size = [f(right - left), f(bottom - top)];
        Some(Item::Masked {
            rect: [f(x), f(y), size[0], size[1]],
            content: vec![Item::Raster { size, pixels }],
            mask: vec![Item::Run(mask)],
        })
    }
}

/// The gradient of a paint, or none for a flat one. Rune's linear gradient has no transform of
/// its own: its bands stay perpendicular to the line from start to end, where Figma's skew with a
/// layer that is not square. Its radial one is an ellipse that rotates but does not shear, so a
/// sheared gradient space is drawn as the ellipse on the axes the transform gives.
pub(super) fn gradient_of(
    fill: &Fill,
    frame: &Frame,
    size: [f64; 2],
    opacity: f32,
) -> Option<ShapeGradient> {
    let Fill::Gradient {
        kind: kind @ (GradientKind::Linear | GradientKind::Radial),
        stops,
        to_gradient,
    } = fill
    else {
        return None;
    };
    let inverse = to_gradient.inverse()?;
    // A point of gradient space as a point of the run.
    let at = |gx: f64, gy: f64| {
        let (nx, ny) = inverse.apply(gx, gy);
        frame.point(f(nx * size[0]), f(ny * size[1]))
    };
    let stops: Vec<(f32, Color)> = stops
        .iter()
        .map(|s| (s.position, color(s.color, opacity)))
        .collect();
    if *kind == GradientKind::Linear {
        return Some(ShapeGradient::linear(at(0.0, 0.5), at(1.0, 0.5), stops));
    }
    let center = at(0.5, 0.5);
    let (right, down) = (at(1.0, 0.5), at(0.5, 1.0));
    let axis = |end: [f32; 2]| [end[0] - center[0], end[1] - center[1]];
    let (a, b) = (axis(right), axis(down));
    let radii = [a[0].hypot(a[1]), b[0].hypot(b[1])];
    if radii.iter().any(|r| *r <= 0.0) {
        return None;
    }
    Some(ShapeGradient::radial(center, radii, stops).rotated(a[1].atan2(a[0]), center))
}
