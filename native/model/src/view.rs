//! Where a canvas looks at a page, and what of the page is under a point.

use crate::document::{Affine, Layer, Page, Shape};

const MIN_ZOOM: f32 = 0.01;
const MAX_ZOOM: f32 = 256.0;
/// The share of the canvas a page fitted into it takes.
const FIT_MARGIN: f32 = 0.9;
/// Fitting a small page stops here rather than filling the canvas with it.
const FIT_MAX_ZOOM: f32 = 4.0;

/// Where the page sits in the canvas: `canvas = pan + zoom · page`, from the canvas's corner.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct View {
    pub pan: [f32; 2],
    pub zoom: f32,
}

impl Default for View {
    fn default() -> Self {
        Self {
            pan: [40.0, 40.0],
            zoom: 1.0,
        }
    }
}

impl View {
    /// Page space to the space the canvas's corner is at `origin` in.
    #[must_use]
    pub fn transform(self, [x, y]: [f32; 2]) -> Affine {
        let zoom = f64::from(self.zoom);
        Affine {
            a: zoom,
            d: zoom,
            tx: f64::from(x + self.pan[0]),
            ty: f64::from(y + self.pan[1]),
            ..Affine::IDENTITY
        }
    }

    /// The page point under a point of the canvas.
    #[must_use]
    pub fn to_page(self, [x, y]: [f32; 2]) -> [f64; 2] {
        [
            f64::from((x - self.pan[0]) / self.zoom),
            f64::from((y - self.pan[1]) / self.zoom),
        ]
    }

    /// Zooms by `factor`, keeping the page point under the canvas point `anchor` where it is.
    pub fn zoom_at(&mut self, anchor: [f32; 2], factor: f32) {
        let zoom = (self.zoom * factor).clamp(MIN_ZOOM, MAX_ZOOM);
        let factor = zoom / self.zoom;
        self.pan = [0, 1].map(|i| anchor[i] - (anchor[i] - self.pan[i]) * factor);
        self.zoom = zoom;
    }

    /// The view that centers `bounds`, a page box as `page_bounds` gives it, in a canvas of
    /// `size`.
    #[must_use]
    #[expect(clippy::cast_possible_truncation, reason = "a page is screen-scale")]
    pub fn fit([left, top, right, bottom]: [f64; 4], [width, height]: [f32; 2]) -> Self {
        let (w, h) = ((right - left) as f32, (bottom - top) as f32);
        let zoom = ((width / w.max(1.0)).min(height / h.max(1.0)) * FIT_MARGIN)
            .clamp(MIN_ZOOM, FIT_MAX_ZOOM);
        let middle = [((left + right) / 2.0) as f32, ((top + bottom) / 2.0) as f32];
        Self {
            pan: [
                width / 2.0 - middle[0] * zoom,
                height / 2.0 - middle[1] * zoom,
            ],
            zoom,
        }
    }
}

fn has_body(layer: &Layer) -> bool {
    layer.shape != Shape::None || layer.text.is_some()
}

/// The corners of a layer's box, clockwise from its own top left, under `world`.
#[must_use]
pub fn corners(layer: &Layer, world: &Affine) -> [(f64, f64); 4] {
    let [w, h] = layer.size;
    [(0.0, 0.0), (w, 0.0), (w, h), (0.0, h)].map(|(x, y)| world.apply(x, y))
}

/// The topmost layer whose box holds the page point, searching deepest first; none off every
/// layer.
#[must_use]
pub fn hit_test(page: &Page, [x, y]: [f64; 2]) -> Option<u32> {
    fn walk(layers: &[Layer], parent: &Affine, x: f64, y: f64) -> Option<u32> {
        for layer in layers.iter().rev() {
            if !layer.visible {
                continue;
            }
            let world = parent.then_after(&layer.transform);
            if let Some(found) = walk(&layer.children, &world, x, y) {
                return Some(found);
            }
            let Some(inverse) = world.inverse() else {
                continue;
            };
            let (lx, ly) = inverse.apply(x, y);
            if has_body(layer)
                && (0.0..=layer.size[0]).contains(&lx)
                && (0.0..=layer.size[1]).contains(&ly)
            {
                return Some(layer.id);
            }
        }
        None
    }
    walk(&page.layers, &Affine::IDENTITY, x, y)
}

/// Whether a drag from a page point takes the layer `selected` with it, where `hit` is what lies
/// on top there: the point is inside the layer's box, and what is on top is the layer, something
/// it holds, something that holds it, or nothing.
#[must_use]
pub fn drags_selection(page: &Page, selected: u32, hit: Option<u32>, [x, y]: [f64; 2]) -> bool {
    /// The layer `id` and what holds it, outermost first, with its place on the page.
    fn walk<'a>(
        layers: &'a [Layer],
        parent: &Affine,
        id: u32,
        chain: &mut Vec<&'a Layer>,
    ) -> Option<Affine> {
        for layer in layers {
            let world = parent.then_after(&layer.transform);
            chain.push(layer);
            if layer.id == id {
                return Some(world);
            }
            if let Some(found) = walk(&layer.children, &world, id, chain) {
                return Some(found);
            }
            chain.pop();
        }
        None
    }
    let mut chain = Vec::new();
    let Some(world) = walk(&page.layers, &Affine::IDENTITY, selected, &mut chain) else {
        return false;
    };
    let (Some(layer), Some(inverse)) = (chain.last(), world.inverse()) else {
        return false;
    };
    let (x, y) = inverse.apply(x, y);
    chain.iter().all(|layer| layer.visible)
        && (0.0..=layer.size[0]).contains(&x)
        && (0.0..=layer.size[1]).contains(&y)
        && hit.is_none_or(|hit| {
            chain.iter().any(|holder| holder.id == hit) || layer.find(hit).is_some()
        })
}

/// The box that holds every layer of a page, as `[left, top, right, bottom]` in page space.
#[must_use]
pub fn page_bounds(page: &Page) -> Option<[f64; 4]> {
    fn walk(layers: &[Layer], parent: &Affine, bounds: &mut Option<[f64; 4]>) {
        for layer in layers {
            let world = parent.then_after(&layer.transform);
            if layer.visible && has_body(layer) {
                for (x, y) in corners(layer, &world) {
                    let [l, t, r, b] = bounds.unwrap_or([x, y, x, y]);
                    *bounds = Some([l.min(x), t.min(y), r.max(x), b.max(y)]);
                }
            }
            // A frame that clips shows nothing of its children past its own box.
            if !(layer.visible && layer.clips) {
                walk(&layer.children, &world, bounds);
            }
        }
    }
    let mut bounds = None;
    walk(&page.layers, &Affine::IDENTITY, &mut bounds);
    bounds
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rectangle(id: u32, x: f64, y: f64, size: f64, children: Vec<Layer>) -> Layer {
        Layer {
            transform: Affine {
                tx: x,
                ty: y,
                ..Affine::IDENTITY
            },
            size: [size, size],
            children,
            ..Layer::for_test(id)
        }
    }

    #[test]
    fn a_click_picks_the_deepest_topmost_layer() {
        let inner = rectangle(2, 10.0, 10.0, 20.0, vec![]);
        let outer = rectangle(1, 100.0, 100.0, 100.0, vec![inner]);
        let above = rectangle(3, 90.0, 90.0, 30.0, vec![]);
        let page = Page::for_test(vec![outer, above]);
        // Inside `above`, which is later in the order and so drawn on top of the others.
        assert_eq!(hit_test(&page, [105.0, 105.0]), Some(3));
        // Inside `inner` but outside `above`.
        assert_eq!(hit_test(&page, [125.0, 125.0]), Some(2));
        // Inside `outer` only.
        assert_eq!(hit_test(&page, [180.0, 180.0]), Some(1));
        assert_eq!(hit_test(&page, [500.0, 500.0]), None);
    }

    #[test]
    fn a_drag_takes_the_selection_from_inside_it_unless_another_layer_covers_the_point() {
        let inner = rectangle(2, 10.0, 10.0, 20.0, vec![]);
        let selected = rectangle(1, 100.0, 100.0, 100.0, vec![inner]);
        let outer = rectangle(4, 0.0, 0.0, 400.0, vec![selected]);
        let above = rectangle(3, 90.0, 90.0, 30.0, vec![]);
        let mut page = Page::for_test(vec![outer, above]);
        let drags = |page: &Page, point| drags_selection(page, 1, hit_test(page, point), point);

        // On what it holds, and on itself.
        assert!(drags(&page, [125.0, 125.0]));
        assert!(drags(&page, [180.0, 180.0]));
        // Under a layer that is none of its own, and outside it.
        assert!(!drags(&page, [105.0, 105.0]));
        assert!(!drags(&page, [300.0, 300.0]));
        // Where it paints nothing, what holds it or nothing at all is on top.
        assert!(drags_selection(&page, 1, Some(4), [180.0, 180.0]));
        assert!(drags_selection(&page, 1, None, [180.0, 180.0]));
        page.layers[0].children[0].visible = false;
        assert!(!drags(&page, [180.0, 180.0]));
    }

    #[test]
    fn a_hidden_layer_is_not_picked_or_fitted() {
        let mut hidden = rectangle(1, 0.0, 0.0, 50.0, vec![]);
        hidden.visible = false;
        let page = Page::for_test(vec![hidden, rectangle(2, 200.0, 300.0, 10.0, vec![])]);
        assert_eq!(hit_test(&page, [10.0, 10.0]), None);
        assert_eq!(page_bounds(&page), Some([200.0, 300.0, 210.0, 310.0]));
    }

    #[test]
    fn what_a_clipping_frame_cuts_off_does_not_widen_the_page() {
        let mut frame = rectangle(
            1,
            0.0,
            0.0,
            100.0,
            vec![rectangle(2, -500.0, 0.0, 50.0, vec![])],
        );
        assert_eq!(
            page_bounds(&Page::for_test(vec![frame.clone()])),
            Some([-500.0, 0.0, 100.0, 100.0])
        );
        frame.clips = true;
        assert_eq!(
            page_bounds(&Page::for_test(vec![frame])),
            Some([0.0, 0.0, 100.0, 100.0])
        );
    }

    #[test]
    fn zooming_keeps_the_anchored_point_fixed() {
        let mut view = View::default();
        let anchor = [700.0, 400.0];
        let before = view.to_page(anchor);
        view.zoom_at(anchor, 2.5);
        let after = view.to_page(anchor);
        assert!((before[0] - after[0]).abs() < 1e-3 && (before[1] - after[1]).abs() < 1e-3);
    }

    #[test]
    fn fitting_centers_the_box_and_holds_a_small_one_at_the_most_zoom() {
        let view = View::fit([100.0, 0.0, 300.0, 100.0], [1000.0, 1000.0]);
        assert!((view.zoom - 4.0).abs() < 1e-6);
        let [x, y] = view.to_page([500.0, 500.0]);
        assert!((x - 200.0).abs() < 1e-3 && (y - 50.0).abs() < 1e-3);
    }
}
