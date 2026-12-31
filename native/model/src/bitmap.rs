//! A decoded image with its halvings, and the way a paint places it on a layer.

use std::{io::Cursor, sync::Arc};

use image::{ImageReader, Limits};

use crate::document::Affine;

/// The most memory decoding one image may take; a larger one is not drawn.
const MAX_DECODED_BYTES: u64 = 256 * 1024 * 1024;

/// One size of an image: straight-alpha RGBA rows.
pub struct Level {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

impl Level {
    /// The premultiplied color, in 0..=1, of the texel at `(x, y)`.
    #[must_use]
    pub fn texel(&self, x: u32, y: u32) -> [f32; 4] {
        let at = (y as usize * self.width as usize + x as usize) * 4;
        let [r, g, b, a] = [0, 1, 2, 3].map(|i| f32::from(self.rgba[at + i]) / 255.0);
        [r * a, g * a, b * a, a]
    }

    /// The image at half the size, each texel the mean of up to four of this one's.
    fn halved(&self) -> Self {
        let (width, height) = ((self.width / 2).max(1), (self.height / 2).max(1));
        let mut rgba = Vec::with_capacity(width as usize * height as usize * 4);
        for y in 0..height {
            for x in 0..width {
                let (right, below) = (
                    (x * 2 + 1).min(self.width - 1),
                    (y * 2 + 1).min(self.height - 1),
                );
                let four = [
                    self.texel(x * 2, y * 2),
                    self.texel(right, y * 2),
                    self.texel(x * 2, below),
                    self.texel(right, below),
                ];
                let sum = [0, 1, 2, 3].map(|i| four.iter().map(|t| t[i]).sum::<f32>() / 4.0);
                rgba.extend(straight(sum));
            }
        }
        Self {
            width,
            height,
            rgba,
        }
    }
}

/// A premultiplied color as straight-alpha bytes.
#[must_use]
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "clamped to 0..=255"
)]
pub fn straight([r, g, b, a]: [f32; 4]) -> [u8; 4] {
    let un = if a > 0.0 { 1.0 / a } else { 0.0 };
    [r * un, g * un, b * un, a].map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8)
}

/// An image of a document, at its own size and at every halving down to one texel.
pub struct Bitmap {
    /// The hash the document names it by, in bytes.
    pub hash: Vec<u8>,
    /// Never empty; the first is the image itself.
    pub levels: Vec<Level>,
}

/// Images of one hash are one image.
impl PartialEq for Bitmap {
    fn eq(&self, other: &Self) -> bool {
        self.hash == other.hash
    }
}

impl std::fmt::Debug for Bitmap {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let Level { width, height, .. } = self.levels[0];
        write!(f, "Bitmap({width}x{height})")
    }
}

impl Bitmap {
    /// Decodes a PNG, JPEG, GIF, or WebP file; none when it is none of those or too large.
    #[must_use]
    pub fn decode(hash: Vec<u8>, bytes: &[u8]) -> Option<Self> {
        let mut reader = ImageReader::new(Cursor::new(bytes))
            .with_guessed_format()
            .ok()?;
        let mut limits = Limits::default();
        limits.max_alloc = Some(MAX_DECODED_BYTES);
        reader.limits(limits);
        let image = reader.decode().ok()?.into_rgba8();
        let (width, height) = image.dimensions();
        if width == 0 || height == 0 {
            return None;
        }
        let mut levels = vec![Level {
            width,
            height,
            rgba: image.into_raw(),
        }];
        while let Some(last) = levels.last().filter(|l| l.width > 1 || l.height > 1) {
            let next = last.halved();
            levels.push(next);
        }
        Some(Self { hash, levels })
    }

    #[must_use]
    pub fn size(&self) -> [f64; 2] {
        [self.levels[0].width.into(), self.levels[0].height.into()]
    }
}

/// How an image paint lays its image out in a layer's box.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScaleMode {
    /// Covers the box, cropping what overflows.
    Fill,
    /// Shows the whole image inside the box.
    Fit,
    /// Places the image by the paint's transform.
    Crop,
    /// Repeats the image from the box's corner.
    Tile,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ImagePaint {
    pub bitmap: Arc<Bitmap>,
    pub mode: ScaleMode,
    /// A crop's: the layer's size-normalized space to the image's.
    pub transform: Option<Affine>,
    /// Degrees clockwise, for every mode but a crop.
    pub rotation: f64,
    /// A tile's size against the image's own.
    pub scale: f64,
    pub opacity: f32,
}

impl ImagePaint {
    /// Texels of the image to the space of a layer of `size`, as `imageFillMatrix` in
    /// `@open-pencil/scene-graph/images` places them.
    #[must_use]
    pub fn to_layer(&self, [width, height]: [f64; 2]) -> Affine {
        let [image_width, image_height] = self.bitmap.size();
        let scaled = |x, y| Affine {
            a: x,
            d: y,
            ..Affine::IDENTITY
        };
        if self.mode == ScaleMode::Crop
            && let Some(inverse) = self.transform.and_then(|t| t.inverse())
        {
            return scaled(width, height)
                .then_after(&inverse.then_after(&scaled(1.0 / image_width, 1.0 / image_height)));
        }
        let (sin, cos) = self.rotation.to_radians().sin_cos();
        let turned_width = image_width * cos.abs() + image_height * sin.abs();
        let turned_height = image_width * sin.abs() + image_height * cos.abs();
        // Turned about its middle, then moved so its bounds start at the corner.
        let turned = Affine {
            a: cos,
            b: sin,
            c: -sin,
            d: cos,
            tx: turned_width / 2.0 - (cos * image_width - sin * image_height) / 2.0,
            ty: turned_height / 2.0 - (sin * image_width + cos * image_height) / 2.0,
        };
        if self.mode == ScaleMode::Tile {
            let scale = if self.scale > 0.0 { self.scale } else { 1.0 };
            return scaled(scale, scale).then_after(&turned);
        }
        let (across, down) = (width / turned_width, height / turned_height);
        let scale = if self.mode == ScaleMode::Fit {
            across.min(down)
        } else {
            across.max(down)
        };
        Affine {
            a: scale,
            d: scale,
            tx: (width - turned_width * scale) / 2.0,
            ty: (height - turned_height * scale) / 2.0,
            ..Affine::IDENTITY
        }
        .then_after(&turned)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paint(mode: ScaleMode) -> ImagePaint {
        let level = Level {
            width: 200,
            height: 100,
            rgba: vec![0; 200 * 100 * 4],
        };
        ImagePaint {
            bitmap: Arc::new(Bitmap {
                hash: Vec::new(),
                levels: vec![level],
            }),
            mode,
            transform: None,
            rotation: 0.0,
            scale: 0.5,
            opacity: 1.0,
        }
    }

    fn close((x, y): (f64, f64), (u, v): (f64, f64)) -> bool {
        (x - u).abs() < 1e-9 && (y - v).abs() < 1e-9
    }

    #[test]
    fn fill_covers_the_box_and_fit_stays_inside_it() {
        let fill = paint(ScaleMode::Fill).to_layer([100.0, 100.0]);
        assert!(close(fill.apply(0.0, 0.0), (-50.0, 0.0)));
        assert!(close(fill.apply(200.0, 100.0), (150.0, 100.0)));
        let fit = paint(ScaleMode::Fit).to_layer([100.0, 100.0]);
        assert!(close(fit.apply(0.0, 0.0), (0.0, 25.0)));
        assert!(close(fit.apply(200.0, 100.0), (100.0, 75.0)));
    }

    #[test]
    fn a_tile_keeps_its_scale_and_a_turn_keeps_the_image_covering() {
        let tile = paint(ScaleMode::Tile).to_layer([300.0, 300.0]);
        assert!(close(tile.apply(200.0, 100.0), (100.0, 50.0)));
        let mut turned = paint(ScaleMode::Fill);
        turned.rotation = 90.0;
        // Turned clockwise, the image's left edge is at the top of the box.
        let placed = turned.to_layer([100.0, 200.0]);
        assert!(close(placed.apply(0.0, 100.0), (0.0, 0.0)));
        assert!(close(placed.apply(200.0, 0.0), (100.0, 200.0)));
    }

    #[test]
    fn a_crop_takes_the_part_of_the_image_its_transform_names() {
        let mut crop = paint(ScaleMode::Crop);
        // The box shows the image's right half.
        crop.transform = Some(Affine {
            a: 0.5,
            tx: 0.5,
            ..Affine::IDENTITY
        });
        let placed = crop.to_layer([100.0, 100.0]);
        assert!(close(placed.apply(100.0, 0.0), (0.0, 0.0)));
        assert!(close(placed.apply(200.0, 100.0), (100.0, 100.0)));
    }

    #[test]
    fn a_distant_sample_averages_the_image_without_bleeding_clear_texels() {
        let red = [255, 0, 0, 255];
        let clear_green = [0, 255, 0, 0];
        let level = Level {
            width: 2,
            height: 2,
            rgba: [red, clear_green, red, clear_green].concat(),
        };
        let small = level.halved();
        assert_eq!(small.rgba, [255, 0, 0, 128]);
    }
}
