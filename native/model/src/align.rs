//! Aligning layers to an edge or a middle, and spacing them evenly, by the boxes around them.

use crate::{
    document::{Affine, Layer, Page},
    view::corners,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Edge {
    Start,
    Middle,
    End,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Arrangement {
    /// To the left, middle, or right across (axis 0), or the top, middle, or bottom down (1).
    Align(usize, Edge),
    /// With equal gaps along an axis.
    Distribute(usize),
}

/// The box around a layer under `world`: its low and high corners.
pub(crate) fn bounds(layer: &Layer, world: &Affine) -> [[f64; 2]; 2] {
    let points = corners(layer, world);
    points[1..]
        .iter()
        .fold([points[0].into(); 2], |[low, high], &(x, y)| {
            [
                [low[0].min(x), low[1].min(y)],
                [high[0].max(x), high[1].max(y)],
            ]
        })
}

/// How far a box moves along an axis to stand at an edge of another.
fn toward(edge: Edge, axis: usize, of: [[f64; 2]; 2], within: [[f64; 2]; 2]) -> f64 {
    let at = |[low, high]: [[f64; 2]; 2]| match edge {
        Edge::Start => low[axis],
        Edge::Middle => f64::midpoint(low[axis], high[axis]),
        Edge::End => high[axis],
    };
    at(within) - at(of)
}

/// The one layer moved to an edge of what holds it; a layer of the page has nothing to stand by.
fn within_parent(page: &Page, id: u32, axis: usize, edge: Edge) -> Option<[f64; 2]> {
    let parent = page.parent_of(id)?;
    let layer = page.layer(id)?;
    let held = bounds(layer, &layer.transform);
    let mut local = [0.0; 2];
    local[axis] = toward(edge, axis, held, [[0.0; 2], parent.size]);
    // Into page units, however the parent is turned or scaled.
    let (_, world) = page.with_world(parent.id)?;
    let [x, y] = local;
    Some([world.a * x + world.c * y, world.b * x + world.d * y])
}

/// How far each layer of `movable` goes, in page units, to arrange the layers of `selection`.
///
/// Several align to the box around all of them, and one alone to what holds it. Spacing keeps the
/// first and the last where they are, and takes three or more that can all move.
#[must_use]
pub fn arranged(
    page: &Page,
    selection: &[u32],
    movable: &[u32],
    arrangement: Arrangement,
) -> Vec<(u32, [f64; 2])> {
    let on_page = |&id: &u32| {
        let (layer, world) = page.with_world(id)?;
        Some((id, bounds(layer, &world)))
    };
    let mut moves: Vec<(u32, [f64; 2])> = match arrangement {
        Arrangement::Align(axis, edge) => match selection {
            &[id] => movable
                .contains(&id)
                .then(|| within_parent(page, id, axis, edge))
                .flatten()
                .map(|by| (id, by))
                .into_iter()
                .collect(),
            _ => {
                let all = selection
                    .iter()
                    .filter_map(on_page)
                    .map(|(_, held)| held)
                    .reduce(|[low, high], [from, to]| {
                        [
                            [low[0].min(from[0]), low[1].min(from[1])],
                            [high[0].max(to[0]), high[1].max(to[1])],
                        ]
                    });
                let Some(all) = all else {
                    return Vec::new();
                };
                movable
                    .iter()
                    .filter_map(on_page)
                    .map(|(id, held)| {
                        let mut by = [0.0; 2];
                        by[axis] = toward(edge, axis, held, all);
                        (id, by)
                    })
                    .collect()
            }
        },
        Arrangement::Distribute(axis) => {
            if selection.len() < 3 || movable.len() != selection.len() {
                return Vec::new();
            }
            let mut held: Vec<_> = movable.iter().filter_map(on_page).collect();
            held.sort_by(|(a, one), (b, other)| {
                one[0][axis].total_cmp(&other[0][axis]).then(a.cmp(b))
            });
            let (Some(&(_, first)), Some(&(_, last))) = (held.first(), held.last()) else {
                return Vec::new();
            };
            let side = |[low, high]: [[f64; 2]; 2]| high[axis] - low[axis];
            let taken: f64 = held.iter().map(|&(_, held)| side(held)).sum();
            let spaces = u32::try_from(held.len() - 1).map_or(f64::MAX, f64::from);
            let gap = (last[1][axis] - first[0][axis] - taken) / spaces;
            let mut next = first[0][axis];
            held.into_iter()
                .map(|(id, held)| {
                    let mut by = [0.0; 2];
                    by[axis] = next - held[0][axis];
                    next += side(held) + gap;
                    (id, by)
                })
                .collect()
        }
    };
    moves.retain(|(_, by)| by.iter().any(|far| far.abs() > 1e-6));
    moves
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A layer of the page at a place, with a size.
    fn layer(id: u32, at: [f64; 2], size: [f64; 2]) -> Layer {
        let mut layer = Layer::for_test(id);
        layer.transform = Affine {
            tx: at[0],
            ty: at[1],
            ..Affine::IDENTITY
        };
        layer.size = size;
        layer
    }

    fn row() -> Page {
        Page::for_test(vec![
            layer(1, [0.0, 0.0], [10.0, 10.0]),
            layer(2, [15.0, 4.0], [20.0, 30.0]),
            layer(3, [90.0, 8.0], [10.0, 10.0]),
        ])
    }

    #[test]
    fn several_align_to_the_box_around_them() {
        let all = [1, 2, 3];
        let align = |axis, edge| arranged(&row(), &all, &all, Arrangement::Align(axis, edge));

        assert_eq!(
            align(0, Edge::Start),
            [(2, [-15.0, 0.0]), (3, [-90.0, 0.0])]
        );
        assert_eq!(align(1, Edge::End), [(1, [0.0, 24.0]), (3, [0.0, 16.0])]);
        assert_eq!(
            align(0, Edge::Middle),
            [(1, [45.0, 0.0]), (2, [25.0, 0.0]), (3, [-45.0, 0.0])]
        );
    }

    #[test]
    fn what_cannot_move_stays_and_still_counts() {
        let moves = arranged(&row(), &[1, 2, 3], &[2], Arrangement::Align(0, Edge::End));
        assert_eq!(moves, [(2, [65.0, 0.0])]);
    }

    #[test]
    fn spacing_keeps_the_ends_and_evens_the_gaps() {
        let all = [1, 2, 3];
        let spread = arranged(&row(), &all, &all, Arrangement::Distribute(0));
        // Gaps of 30: 100 wide, 40 of it taken.
        assert_eq!(spread, [(2, [25.0, 0.0])]);
        assert_eq!(
            arranged(&row(), &[1, 2], &[1, 2], Arrangement::Distribute(0)),
            []
        );
    }

    #[test]
    fn one_alone_aligns_to_what_holds_it_and_one_of_the_page_stays() {
        let mut frame = layer(1, [100.0, 100.0], [50.0, 40.0]);
        frame.children = vec![layer(2, [5.0, 5.0], [10.0, 10.0])];
        let page = Page::for_test(vec![frame]);
        let align = |id, edge| arranged(&page, &[id], &[id], Arrangement::Align(0, edge));

        assert_eq!(align(2, Edge::End), [(2, [35.0, 0.0])]);
        assert_eq!(align(1, Edge::End), []);
    }
}
