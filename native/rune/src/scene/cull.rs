//! What a view can leave undrawn: layers that paint outside it, and layers too small to see.

use open_pencil_native_model::{
    document::{Layer, Shape as Body},
    paint::{Effect, blur_sigma},
};

use super::geometry::{Frame, bounds_of, f};

/// A box as `[left, top, right, bottom]`, in the coordinates of the items it bounds.
pub(super) type Bounds = [f32; 4];

/// A layer smaller than this on screen, both ways, is not drawn.
const SMALLEST: f32 = 0.5;
/// The narrowest stroke drawn, in screen points. A thinner one tints a pixel by a twentieth at
/// most, and Rune expands and triangulates every stroke again on each frame.
const THINNEST: f32 = 0.05;

/// The part of a container that shows, and how large it shows.
#[derive(Clone, Copy)]
pub(super) struct Viewport {
    pub(super) visible: Bounds,
    /// Screen points to one unit of the scene.
    pub(super) zoom: f32,
}

impl Viewport {
    pub(super) fn shows(self, [left, top, right, bottom]: Bounds) -> bool {
        let [from_x, from_y, to_x, to_y] = self.visible;
        left <= to_x
            && right >= from_x
            && top <= to_y
            && bottom >= from_y
            && ((right - left) * self.zoom >= SMALLEST || (bottom - top) * self.zoom >= SMALLEST)
    }

    /// Whether a stroke of `width` is wide enough here to be seen.
    pub(super) fn draws(&self, width: f32) -> bool {
        width * self.zoom >= THINNEST
    }

    /// The viewport in the coordinates of a container whose corner is at `(x, y)` in these.
    pub(super) fn within(self, x: f32, y: f32) -> Self {
        let [left, top, right, bottom] = self.visible;
        Self {
            visible: [left - x, top - y, right - x, bottom - y],
            zoom: self.zoom,
        }
    }
}

pub(super) fn union(a: Option<Bounds>, b: Option<Bounds>) -> Option<Bounds> {
    match (a, b) {
        (Some(a), Some(b)) => Some([
            a[0].min(b[0]),
            a[1].min(b[1]),
            a[2].max(b[2]),
            a[3].max(b[3]),
        ]),
        (a, b) => a.or(b),
    }
}

/// The box a layer's own paint stays in: its box, with room for what goes past it.
pub(super) fn painted(layer: &Layer, frame: &Frame) -> Bounds {
    let scale = f64::from(frame.scale());
    // A miter join reaches past half the stroke, and a vector's outline may too.
    let mut pad = 2.0 + f64::from(layer.stroke_weight) * 4.0 * scale;
    if let Some(text) = &layer.text {
        // Text set in another font than the file's runs past the box it was measured for.
        pad += f64::from(text.largest_size()) * 2.0 * scale;
        if layer.shape == Body::None {
            pad += layer.size[0] * 0.25 * scale;
        }
    }
    let [x, y, w, h] = bounds_of(layer, frame, pad).map(f);
    [x, y, x + w, y + h]
}

/// `bounds` grown by how far a layer's shadows and blur carry what is inside it.
pub(super) fn reach(layer: &Layer, frame: &Frame, bounds: Option<Bounds>) -> Bounds {
    let scale = frame.scale();
    let far = layer.effects.iter().fold(0.0_f32, |far, effect| {
        far.max(match *effect {
            Effect::LayerBlur(radius) => blur_sigma(radius) * 3.0,
            Effect::DropShadow { shadow, .. } => {
                shadow.offset[0].abs().max(shadow.offset[1].abs())
                    + shadow.spread.max(0.0)
                    + blur_sigma(shadow.radius) * 3.0
            }
            Effect::InnerShadow(_) | Effect::BackgroundBlur(_) => 0.0,
        })
    }) * scale;
    let [left, top, right, bottom] = bounds.unwrap_or_default();
    [left - far, top - far, right + far, bottom + far]
}

#[cfg(test)]
mod tests {
    use super::*;

    const VIEW: Viewport = Viewport {
        visible: [0.0, 0.0, 100.0, 100.0],
        zoom: 0.1,
    };

    #[test]
    fn a_box_shows_where_it_meets_the_view_and_is_large_enough_to_see() {
        assert!(VIEW.shows([90.0, 90.0, 200.0, 200.0]));
        assert!(!VIEW.shows([101.0, 0.0, 200.0, 100.0]));
        assert!(!VIEW.shows([0.0, -50.0, 100.0, -1.0]));
        // Four units are 0.4 of a screen point; a line that thin still shows along its length.
        assert!(!VIEW.shows([10.0, 10.0, 14.0, 14.0]));
        assert!(VIEW.shows([0.0, 10.0, 90.0, 11.0]));
    }

    #[test]
    fn a_stroke_is_drawn_while_it_would_show() {
        // A tenth of a screen point to a unit.
        assert!(VIEW.draws(1.0));
        assert!(!VIEW.draws(0.4));
    }

    #[test]
    fn a_container_takes_the_view_to_its_own_coordinates() {
        let inside = VIEW.within(60.0, 40.0);
        assert!(inside.shows([30.0, 0.0, 50.0, 20.0]));
        assert!(!inside.shows([50.0, 0.0, 80.0, 20.0]));
    }
}
