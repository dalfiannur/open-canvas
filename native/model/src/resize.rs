//! Giving a layer another size: what a dragged handle makes of its box, and which layers can be
//! drawn at a size other than the one the file has them at.

use crate::document::{Affine, Layer, Shape};

/// Which sides of a box a handle drags: across then down, `-1` the left or top one, `1` the right
/// or bottom one, `0` neither.
pub type Handle = [i8; 2];

/// The position and size a layer of this transform and size takes as `handle` travels `delta`,
/// in the layer's own units. The sides the handle does not drag stay where they are, unless the
/// box is resized `centered` on its middle or `proportional`ly, which grows a side from its
/// middle. A dragged side is a whole number of at least one, and a side of no length stays so.
#[must_use]
pub fn resized(
    transform: &Affine,
    size: [f64; 2],
    handle: Handle,
    delta: [f64; 2],
    proportional: bool,
    centered: bool,
) -> ([f64; 2], [f64; 2]) {
    let pull = if centered { 2.0 } else { 1.0 };
    let dragged = handle.map(|side| side != 0);
    let mut next = size;
    for axis in 0..2 {
        if dragged[axis] && size[axis] > 0.0 {
            let by = f64::from(handle[axis]) * delta[axis] * pull;
            next[axis] = (size[axis] + by).round().max(1.0);
        }
    }
    if proportional && size[0] > 0.0 && size[1] > 0.0 {
        let factor = [next[0] / size[0], next[1] / size[1]];
        // The side pulled further, by its share of the box, leads.
        let lead = usize::from(
            !dragged[0] || (dragged[1] && (factor[1] - 1.0).abs() > (factor[0] - 1.0).abs()),
        );
        let other = 1 - lead;
        next[other] = size[other] * factor[lead];
    }
    let shift: [f64; 2] = std::array::from_fn(|axis| {
        let grown = size[axis] - next[axis];
        if centered || !dragged[axis] {
            grown / 2.0
        } else if handle[axis] < 0 {
            grown
        } else {
            0.0
        }
    });
    let position = [
        transform.tx + transform.a * shift[0] + transform.c * shift[1],
        transform.ty + transform.b * shift[0] + transform.d * shift[1],
    ];
    (position, next)
}

impl Layer {
    /// How far the saved outlines are to be stretched to fit the size the layer has now.
    #[must_use]
    pub fn outline_scale(&self) -> [f64; 2] {
        std::array::from_fn(|axis| {
            if self.drawn[axis] > 0.0 {
                self.size[axis] / self.drawn[axis]
            } else {
                1.0
            }
        })
    }

    /// Whether the layer has another size than its saved outlines were made at.
    #[must_use]
    pub fn reshaped(&self) -> bool {
        self.outline_scale()
            .iter()
            .any(|scale| (scale - 1.0).abs() > 1e-9)
    }

    /// What draws the layer's body: a whole ellipse of another size than its saved outlines is
    /// drawn from the size, as it is once saved.
    #[must_use]
    pub fn body(&self) -> Shape {
        if self.full_ellipse && self.reshaped() {
            Shape::Ellipse
        } else {
            self.shape
        }
    }

    /// Whether the layer can be given another size by hand. The component says how large a layer
    /// inside an instance is, and an outline the file only holds drawn, as a boolean operation's
    /// or a polygon's, cannot be made again at another size.
    #[must_use]
    pub fn resizable(&self) -> bool {
        !self.in_instance && self.follows_size()
    }

    fn follows_size(&self) -> bool {
        match self.shape {
            // A group's size is that of what it holds, which is scaled with it; a boolean
            // operation's outline is computed from what it holds.
            _ if self.fits_children => self.children.iter().all(Self::follows_size),
            Shape::Outlines => {
                !self.network_outlines.is_empty() || self.full_ellipse || self.regular.is_some()
            }
            _ => true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const AT: Affine = Affine {
        tx: 100.0,
        ty: 50.0,
        ..Affine::IDENTITY
    };

    #[test]
    fn a_side_moves_and_the_opposite_one_stays() {
        let size = [200.0, 100.0];
        assert_eq!(
            resized(&AT, size, [1, 0], [30.0, 99.0], false, false),
            ([100.0, 50.0], [230.0, 100.0])
        );
        assert_eq!(
            resized(&AT, size, [-1, -1], [30.0, -20.0], false, false),
            ([130.0, 30.0], [170.0, 120.0])
        );
    }

    #[test]
    fn a_centered_resize_keeps_the_middle() {
        assert_eq!(
            resized(&AT, [200.0, 100.0], [1, 1], [10.0, 5.0], false, true),
            ([90.0, 45.0], [220.0, 110.0])
        );
    }

    #[test]
    fn a_proportional_resize_follows_the_side_pulled_further() {
        let size = [200.0, 100.0];
        assert_eq!(
            resized(&AT, size, [1, 1], [20.0, 50.0], true, false),
            ([100.0, 50.0], [300.0, 150.0])
        );
        // An edge grows the other side from its middle.
        assert_eq!(
            resized(&AT, size, [1, 0], [100.0, 0.0], true, false),
            ([100.0, 25.0], [300.0, 150.0])
        );
    }

    #[test]
    fn a_box_does_not_turn_inside_out_and_a_line_keeps_no_height() {
        assert_eq!(
            resized(&AT, [20.0, 0.0], [-1, -1], [50.0, -8.0], false, false),
            ([119.0, 50.0], [1.0, 0.0])
        );
    }

    #[test]
    fn a_turned_layer_moves_its_origin_along_its_own_sides() {
        // A quarter turn: the layer's own right is the page's down.
        let turned = Affine {
            a: 0.0,
            b: 1.0,
            c: -1.0,
            d: 0.0,
            tx: 0.0,
            ty: 0.0,
        };
        assert_eq!(
            resized(&turned, [40.0, 20.0], [-1, 0], [10.0, 0.0], false, false),
            ([0.0, 10.0], [30.0, 20.0])
        );
    }
}
