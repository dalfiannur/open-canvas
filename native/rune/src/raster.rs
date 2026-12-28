//! The pixels of a paint Rune has none for: angular and diamond gradients, and images placed
//! by their scale mode.

use open_pencil_native_model::{
    bitmap::{Bitmap, Level, ScaleMode, straight},
    document::Affine,
    paint::{Fill, GradientKind, color_at},
};

/// The straight-alpha pixels of `fill` over a `columns` × `rows` image, whose pixel centers
/// `pixel_to_layer` takes from their column and row to the space of a layer of `size`; none for a
/// paint Rune draws itself.
pub fn pixels(
    fill: &Fill,
    size: [f64; 2],
    pixel_to_layer: &Affine,
    [columns, rows]: [u32; 2],
    opacity: f32,
) -> Option<Vec<u8>> {
    let sampled = |sample: &dyn Fn(f64, f64) -> [f32; 4]| {
        let mut rgba = Vec::with_capacity(columns as usize * rows as usize * 4);
        for row in 0..rows {
            for column in 0..columns {
                let [r, g, b, a] = sample(column.into(), row.into());
                rgba.extend(straight([
                    r * opacity,
                    g * opacity,
                    b * opacity,
                    a * opacity,
                ]));
            }
        }
        rgba
    };
    match fill {
        Fill::Gradient {
            kind: kind @ (GradientKind::Angular | GradientKind::Diamond),
            stops,
            to_gradient,
        } => {
            let normalize = Affine {
                a: 1.0 / size[0].max(1.0),
                d: 1.0 / size[1].max(1.0),
                ..Affine::IDENTITY
            };
            let to_gradient = to_gradient.then_after(&normalize.then_after(pixel_to_layer));
            Some(sampled(&|column, row| {
                let (x, y) = to_gradient.apply(column, row);
                let [r, g, b, a] = color_at(stops, kind.position(x, y)).0;
                [r * a, g * a, b * a, a]
            }))
        }
        Fill::Image(image) => {
            let to_texel = image.to_layer(size).inverse()?.then_after(pixel_to_layer);
            // How many texels one pixel of the picture spans.
            let span = (to_texel.a * to_texel.d - to_texel.b * to_texel.c)
                .abs()
                .sqrt();
            let [width, height] = image.bitmap.size();
            let repeats = image.mode == ScaleMode::Tile;
            let ends_at_edge = image.mode == ScaleMode::Fit;
            Some(sampled(&|column, row| {
                let (x, y) = to_texel.apply(column, row);
                if ends_at_edge && !((0.0..=width).contains(&x) && (0.0..=height).contains(&y)) {
                    return [0.0; 4];
                }
                let [r, g, b, a] = sample(&image.bitmap, x, y, span, repeats);
                let a_own = image.opacity;
                [r * a_own, g * a_own, b * a_own, a * a_own]
            }))
        }
        Fill::Solid(_) | Fill::Gradient { .. } | Fill::Approximate(_) => None,
    }
}

/// The premultiplied color at `(x, y)` in texels of the image, where one output pixel spans
/// `span` texels: blended between the two halvings nearest that span.
fn sample(bitmap: &Bitmap, x: f64, y: f64, span: f64, repeats: bool) -> [f32; 4] {
    let top = bitmap.levels.len() - 1;
    #[expect(clippy::cast_precision_loss, reason = "a few levels")]
    let detail = span.max(1.0).log2().min(top as f64);
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "held to 0..=top"
    )]
    let fine = detail as usize;
    let [width, height] = bitmap.size();
    let at = |level: &Level| {
        let x = x * f64::from(level.width) / width;
        let y = y * f64::from(level.height) / height;
        bilinear(level, x, y, repeats)
    };
    let near = at(&bitmap.levels[fine]);
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_precision_loss,
        reason = "a share in 0..1"
    )]
    let k = (detail - fine as f64) as f32;
    if k <= 0.0 {
        return near;
    }
    let far = at(&bitmap.levels[fine + 1]);
    [0, 1, 2, 3].map(|i| near[i] + (far[i] - near[i]) * k)
}

/// The premultiplied color at `(x, y)` in texels of a level, blended from the four around it,
/// taking texels past an edge from the edge or, when `repeats`, from the other side.
fn bilinear(level: &Level, x: f64, y: f64, repeats: bool) -> [f32; 4] {
    let (x, y) = (x - 0.5, y - 0.5);
    let (left, top) = (x.floor(), y.floor());
    #[expect(clippy::cast_possible_truncation, reason = "a share in 0..1")]
    let (kx, ky) = ((x - left) as f32, (y - top) as f32);
    let index = |v: f64, size: u32| {
        let size = f64::from(size);
        let v = if repeats {
            v.rem_euclid(size)
        } else {
            v.clamp(0.0, size - 1.0)
        };
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "held to 0..size"
        )]
        {
            v as u32
        }
    };
    let (x0, x1) = (index(left, level.width), index(left + 1.0, level.width));
    let (y0, y1) = (index(top, level.height), index(top + 1.0, level.height));
    let [a, b, c, d] = [
        level.texel(x0, y0),
        level.texel(x1, y0),
        level.texel(x0, y1),
        level.texel(x1, y1),
    ];
    [0, 1, 2, 3].map(|i| {
        let upper = a[i] + (b[i] - a[i]) * kx;
        let lower = c[i] + (d[i] - c[i]) * kx;
        upper + (lower - upper) * ky
    })
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use open_pencil_native_model::{
        bitmap::ImagePaint,
        paint::{Rgba, Stop},
    };

    use super::*;

    const RED: [u8; 4] = [255, 0, 0, 255];
    const GREEN: [u8; 4] = [0, 255, 0, 255];
    const CLEAR: [u8; 4] = [0; 4];

    /// A red texel beside a green one.
    fn image(mode: ScaleMode, opacity: f32) -> Fill {
        let level = Level {
            width: 2,
            height: 1,
            rgba: [RED, GREEN].concat(),
        };
        Fill::Image(ImagePaint {
            bitmap: Arc::new(Bitmap {
                hash: Vec::new(),
                levels: vec![level],
            }),
            mode,
            transform: None,
            rotation: 0.0,
            scale: 1.0,
            opacity,
        })
    }

    /// The pixels of `fill` over a layer of `size`, one for each unit of it.
    fn painted(fill: &Fill, size: [u32; 2]) -> Vec<[u8; 4]> {
        let centers = Affine {
            tx: 0.5,
            ty: 0.5,
            ..Affine::IDENTITY
        };
        let rgba = pixels(fill, size.map(f64::from), &centers, size, 1.0).unwrap();
        rgba.as_chunks().0.to_vec()
    }

    #[test]
    fn a_fit_image_leaves_the_rest_of_the_box_clear() {
        assert_eq!(
            painted(&image(ScaleMode::Fit, 1.0), [2, 3]),
            [CLEAR, CLEAR, RED, GREEN, CLEAR, CLEAR]
        );
    }

    #[test]
    fn a_tiled_image_repeats_across_the_box() {
        assert_eq!(
            painted(&image(ScaleMode::Tile, 1.0), [4, 2]),
            [RED, GREEN, RED, GREEN, RED, GREEN, RED, GREEN]
        );
    }

    #[test]
    fn an_image_paint_opacity_thins_its_pixels_without_darkening_them() {
        assert_eq!(
            painted(&image(ScaleMode::Tile, 0.5), [2, 1]),
            [[255, 0, 0, 128], [0, 255, 0, 128]]
        );
    }

    /// The gray of a black to white ramp at a point of a 200 by 100 layer.
    fn gray(kind: GradientKind, x: f64, y: f64) -> u8 {
        let stop = |position, value| Stop {
            position,
            color: Rgba([value, value, value, 1.0]),
        };
        let fill = Fill::Gradient {
            kind,
            stops: vec![stop(0.0, 0.0), stop(1.0, 1.0)],
            to_gradient: Affine::IDENTITY,
        };
        let at = Affine {
            tx: x,
            ty: y,
            ..Affine::IDENTITY
        };
        pixels(&fill, [200.0, 100.0], &at, [1, 1], 1.0).unwrap()[0]
    }

    #[test]
    fn an_angular_ramp_turns_about_the_middle_of_the_box() {
        assert_eq!(gray(GradientKind::Angular, 100.0, 75.0), 64);
        assert_eq!(gray(GradientKind::Angular, 50.0, 50.0), 128);
        assert_eq!(gray(GradientKind::Angular, 100.0, 25.0), 191);
    }

    #[test]
    fn a_diamond_ramp_ends_at_the_middles_of_the_sides() {
        assert_eq!(gray(GradientKind::Diamond, 100.0, 50.0), 0);
        assert_eq!(gray(GradientKind::Diamond, 200.0, 50.0), 255);
        assert_eq!(gray(GradientKind::Diamond, 100.0, 100.0), 255);
        assert_eq!(gray(GradientKind::Diamond, 150.0, 50.0), 128);
    }
}
