//! The words over the canvas: the name above each frame of the page, and the size under the
//! selection.

use open_pencil_native_model::view::corners;
use rune::{Color, El, row};

use super::{SELECTION, boxed};
use crate::editor::{Editor, chrome::words};

/// How far above a frame its name stands, and under the selection its size.
const ABOVE: f32 = 18.0;
const BELOW: f32 = 8.0;
const BADGE_WIDTH: f32 = 120.0;

impl Editor {
    /// The names of the page's frames, sections, and components, where Figma writes them.
    pub(super) fn frame_names(&self) -> Vec<El> {
        let Some(page) = self.current_page() else {
            return Vec::new();
        };
        let on_canvas = self.view.transform([0.0, 0.0]);
        let t = self.tokens();
        page.layers
            .iter()
            .filter(|layer| {
                layer.visible
                    && !layer.fits_children
                    && matches!(
                        layer.kind.as_str(),
                        "Frame" | "Symbol" | "Instance" | "Section"
                    )
            })
            .filter_map(|layer| {
                let points = corners(layer, &on_canvas.then_after(&layer.transform));
                #[expect(clippy::cast_possible_truncation, reason = "a place on the canvas")]
                let [left, top] = points
                    .into_iter()
                    .fold([f64::MAX; 2], |[left, top], (x, y)| {
                        [left.min(x), top.min(y)]
                    })
                    .map(|at| at as f32);
                let ink = if self.selection.contains(&layer.id) {
                    t.brand
                } else if matches!(layer.kind.as_str(), "Symbol" | "Instance") {
                    t.component
                } else {
                    t.muted
                };
                let [width, height] = self.size;
                (left < width && top - ABOVE < height && top > 0.0).then(|| {
                    words(layer.name.as_str(), ink)
                        .key(format!("name-{}", layer.id))
                        .absolute(left, top - ABOVE)
                })
            })
            .collect()
    }

    /// The selected layer's size in a blue label under it.
    pub(super) fn size_badge(&self) -> Option<El> {
        let page = self.current_page()?;
        let id = self.selected().filter(|_| self.writing.is_none())?;
        let on_canvas = self.view.transform([0.0, 0.0]);
        let (layer, points) = boxed(page, &on_canvas, id)?;
        let [low_x, high_x] = points
            .iter()
            .fold([f32::MAX, f32::MIN], |[low, high], &[x, _]| {
                [low.min(x), high.max(x)]
            });
        let bottom = points.iter().fold(f32::MIN, |low, &[_, y]| low.max(y));
        let [width, height] = layer.size;
        Some(
            row()
                .absolute(
                    f32::midpoint(low_x, high_x) - BADGE_WIDTH / 2.0,
                    bottom + BELOW,
                )
                .w(BADGE_WIDTH)
                .center()
                .child(
                    row()
                        .key("size-badge")
                        .px(4.0)
                        .radius(3.0)
                        .fill(SELECTION)
                        .child(words(
                            format!("{} \u{d7} {}", trimmed(width), trimmed(height)),
                            Color::WHITE,
                        )),
                ),
        )
    }
}

/// A side as Figma writes it: two decimals at most.
fn trimmed(side: f64) -> f64 {
    (side * 100.0).round() / 100.0
}
