//! Turning and mirroring layers, about the middle of what is turned.

use crate::{
    document::{Affine, Layer, Page},
    view::corners,
};

/// What is done to a selection as it shows on the page.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Turn {
    /// By degrees, counterclockwise on screen, as Figma counts them.
    Rotate(f64),
    FlipHorizontal,
    FlipVertical,
}

/// How far a transform turns its layer, in degrees counterclockwise on screen.
#[must_use]
pub fn angle(transform: &Affine) -> f64 {
    // Not `-0`.
    -transform.b.atan2(transform.a).to_degrees() + 0.0
}

/// A turn of `degrees` counterclockwise on a screen, whose y runs down.
fn rotation(degrees: f64) -> Affine {
    let (sin, cos) = degrees.to_radians().sin_cos();
    Affine {
        a: cos,
        b: -sin,
        c: sin,
        d: cos,
        ..Affine::IDENTITY
    }
}

/// `linear` applied about the point `[x, y]` instead of the corner.
fn about(linear: Affine, [x, y]: [f64; 2]) -> Affine {
    let (moved_x, moved_y) = linear.apply(x, y);
    Affine {
        tx: x - moved_x,
        ty: y - moved_y,
        ..linear
    }
}

/// `transform` with what a turn's sines leave of whole numbers taken off.
fn settled(transform: Affine) -> Affine {
    let settle = |value: f64| {
        if (value - value.round()).abs() < 1e-9 {
            value.round()
        } else {
            value
        }
    };
    Affine {
        a: settle(transform.a),
        b: settle(transform.b),
        c: settle(transform.c),
        d: settle(transform.d),
        tx: settle(transform.tx),
        ty: settle(transform.ty),
    }
}

/// The transform of `layer` turned to `degrees` in its parent, its middle where it was.
#[must_use]
pub fn rotated_to(layer: &Layer, degrees: f64) -> Affine {
    let held = layer.transform;
    let (x, y) = held.apply(layer.size[0] / 2.0, layer.size[1] / 2.0);
    let turn = about(rotation(degrees - angle(&held)), [x, y]);
    settled(turn.then_after(&held))
}

/// The transforms that turn the layers `ids` of `page`, none inside another, about the middle of
/// the box around them. A layer inside an instance keeps its component's transform and is left
/// out.
#[must_use]
pub fn turned(page: &Page, ids: &[u32], turn: Turn) -> Vec<(u32, Affine)> {
    let placed: Vec<(&Layer, Affine)> = ids
        .iter()
        .filter_map(|&id| page.with_world(id))
        .filter(|(layer, _)| !layer.in_instance)
        .collect();
    let bounds = placed
        .iter()
        .flat_map(|(layer, world)| corners(layer, world))
        .fold(None, |bounds: Option<[f64; 4]>, (x, y)| {
            let [left, top, right, bottom] = bounds.unwrap_or([x, y, x, y]);
            Some([left.min(x), top.min(y), right.max(x), bottom.max(y)])
        });
    let Some([left, top, right, bottom]) = bounds else {
        return Vec::new();
    };
    let middle = [f64::midpoint(left, right), f64::midpoint(top, bottom)];
    let linear = match turn {
        Turn::Rotate(degrees) => rotation(degrees),
        Turn::FlipHorizontal => Affine {
            a: -1.0,
            ..Affine::IDENTITY
        },
        Turn::FlipVertical => Affine {
            d: -1.0,
            ..Affine::IDENTITY
        },
    };
    let on_page = about(linear, middle);
    placed
        .into_iter()
        .filter_map(|(layer, world)| {
            let parent = match page.parent_of(layer.id) {
                Some(parent) => page.with_world(parent.id)?.1,
                None => Affine::IDENTITY,
            };
            let local = parent.inverse()?.then_after(&on_page.then_after(&world));
            Some((layer.id, settled(local)))
        })
        .collect()
}
