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
