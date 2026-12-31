//! Snapping a dragged box to the layers around it: its edges to their edges and its middle to
//! theirs, as `packages/scene-graph/src/snap.ts` pairs them.

use crate::{
    align::bounds,
    document::{Affine, Layer, Page},
};

/// The low and high corners of a box in page space.
pub type Area = [[f64; 2]; 2];

/// How near in window points an edge comes to a line before it is drawn to it.
pub const REACH: f64 = 5.0;

/// How far apart two lines are still one.
const SAME: f64 = 1e-6;

/// A line that shows what lined up: at `at` along `axis`, from `from` to `to` across it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Guide {
    pub axis: usize,
    pub at: f64,
    pub from: f64,
    pub to: f64,
}

/// Where a box along one axis can line up.
#[derive(Debug, Clone, Copy)]
pub enum Anchor {
    Low,
    Middle,
    High,
}

impl Anchor {
    fn of(self, area: Area, axis: usize) -> f64 {
        let [low, high] = area;
        match self {
            Self::Low => low[axis],
            Self::Middle => f64::midpoint(low[axis], high[axis]),
            Self::High => high[axis],
        }
    }

    /// The anchors of another box this one lines up with.
    fn partners(self) -> &'static [Self] {
        match self {
            Self::Low | Self::High => &[Self::Low, Self::High],
            Self::Middle => &[Self::Middle],
        }
    }
}

/// How far to move along each axis to line up, where anything is near enough.
pub type Correction = [Option<f64>; 2];

/// The nearest line within `reach` for any of `anchors` of `moving` along each axis.
#[must_use]
pub fn correction(
    moving: Area,
    anchors: [&[Anchor]; 2],
    targets: &[Area],
    reach: f64,
) -> Correction {
    std::array::from_fn(|axis| {
        let mut best: Option<f64> = None;
        for anchor in anchors[axis] {
            for &target in targets {
                for partner in anchor.partners() {
                    let by = partner.of(target, axis) - anchor.of(moving, axis);
                    if by.abs() < reach && best.is_none_or(|best| by.abs() < best.abs()) {
                        best = Some(by);
                    }
                }
            }
        }
        best
    })
}

/// The lines through `anchors` of `moving`, as it lies, that targets share.
#[must_use]
pub fn guides(moving: Area, anchors: [&[Anchor]; 2], targets: &[Area]) -> Vec<Guide> {
    let mut guides: Vec<Guide> = Vec::new();
    for (axis, along) in anchors.into_iter().enumerate() {
        let across = 1 - axis;
        for anchor in along {
            let at = anchor.of(moving, axis);
            for &target in targets {
                let shared = anchor
                    .partners()
                    .iter()
                    .any(|partner| (partner.of(target, axis) - at).abs() < SAME);
                if !shared {
                    continue;
                }
                let from = moving[0][across].min(target[0][across]);
                let to = moving[1][across].max(target[1][across]);
                match guides
                    .iter_mut()
                    .find(|guide| guide.axis == axis && (guide.at - at).abs() < SAME)
                {
                    Some(guide) => {
                        guide.from = guide.from.min(from);
                        guide.to = guide.to.max(to);
                    }
                    None => guides.push(Guide { axis, at, from, to }),
                }
            }
        }
    }
    guides
}

/// The box around a layer of the page.
#[must_use]
pub fn area_of(page: &Page, id: u32) -> Option<Area> {
    page.with_world(id)
        .map(|(layer, world)| bounds(layer, &world))
}

/// The box around several boxes.
#[must_use]
pub fn around(areas: impl IntoIterator<Item = Area>) -> Option<Area> {
    areas.into_iter().reduce(|[low, high], [from, to]| {
        [
            [low[0].min(from[0]), low[1].min(from[1])],
            [high[0].max(to[0]), high[1].max(to[1])],
        ]
    })
}

/// What `moving` can line up with: the shown layers beside the first of them, and the frame that
/// holds them. A group is not one, as it follows what it holds.
#[must_use]
pub fn targets(page: &Page, moving: &[u32]) -> Vec<Area> {
    let Some(&first) = moving.first() else {
        return Vec::new();
    };
    let parent = page
        .parent_of(first)
        .and_then(|parent| page.with_world(parent.id));
    let (siblings, to_page): (&[Layer], Affine) = match &parent {
        Some((parent, world)) => (&parent.children, *world),
        None => (&page.layers, Affine::IDENTITY),
    };
    let mut targets: Vec<Area> = siblings
        .iter()
        .filter(|layer| layer.visible && !moving.contains(&layer.id))
        .map(|layer| bounds(layer, &to_page.then_after(&layer.transform)))
        .collect();
    if let Some((parent, world)) = parent
        && !parent.fits_children
    {
        targets.push(bounds(parent, &world));
    }
    targets
}

#[cfg(test)]
mod tests {
    use super::*;

    const EDGES: &[Anchor] = &[Anchor::Low, Anchor::Middle, Anchor::High];
    const BOTH: [&[Anchor]; 2] = [EDGES, EDGES];

    #[test]
    fn the_nearest_edge_or_middle_within_reach_wins_each_axis_on_its_own() {
        let target = [[100.0, 100.0], [200.0, 140.0]];
        // Left edge 3 past the target's right one; middles 4 apart down.
        let moving = [[203.0, 104.0], [243.0, 144.0]];
        assert_eq!(
            correction(moving, BOTH, &[target], 5.0),
            [Some(-3.0), Some(-4.0)]
        );
        // A middle does not line up with an edge.
        let across = [[180.0, 300.0], [220.0, 340.0]];
        assert_eq!(correction(across, BOTH, &[target], 5.0), [None, None]);
    }

    #[test]
    fn one_guide_spans_all_that_share_a_line() {
        let targets = [[[0.0, 0.0], [10.0, 10.0]], [[0.0, 90.0], [10.0, 100.0]]];
        let moving = [[0.0, 40.0], [30.0, 50.0]];
        assert_eq!(
            guides(moving, BOTH, &targets),
            [Guide {
                axis: 0,
                at: 0.0,
                from: 0.0,
                to: 100.0
            }]
        );
    }
}
