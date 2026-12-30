//! Copying, cutting, and pasting the selected layers within the window.

use open_pencil_native_model::{
    clipboard::{Clip, in_order},
    view::corners,
};
use rune::Tx;

use super::{Editor, layers};
use crate::scene::TextMeasure;

/// Where pasted layers go: into this layer or the page, over this sibling or on top.
struct Spot {
    parent: Option<u32>,
    after: Option<u32>,
}

impl Editor {
    /// Keeps the selected layers to paste. False where there are none or they cannot be.
    pub(super) fn copy(&mut self) -> bool {
        self.stop_writing();
        let Some(document) = &mut self.document else {
            return false;
        };
        if self.selection.is_empty() {
            return false;
        }
        match document.copy(self.page, &self.selection) {
            Ok(clip) => {
                self.notice = Some(match clip.len() {
                    1 => "1 layer copied".to_owned(),
                    count => format!("{count} layers copied"),
                });
                self.clip = Some(clip);
                true
            }
            Err(refusal) => {
                self.notice = Some(refusal.to_string());
                false
            }
        }
    }

    /// Copies the selected layers and deletes those that can be.
    pub(super) fn cut(&mut self, tx: &mut Tx) {
        if self.copy() {
            self.delete(tx);
        }
    }

    /// Adds the copied layers and selects them, as one step, or says why they cannot go there.
    ///
    /// They go into the selected frame, component, or section, unless it is one of those
    /// copied; else over the topmost selected layer; else on top of the page. They keep their
    /// place on the page where that shows, and else come to the middle of what they go into.
    pub(super) fn paste(&mut self, tx: &mut Tx) {
        self.stop_writing();
        let Some(clip) = &self.clip else {
            return;
        };
        let spot = self.spot(clip);
        let shift = self.shift_into(clip, spot.parent);
        let Some(document) = &mut self.document else {
            return;
        };
        let pasted = match document.paste(self.page, clip, spot.parent, shift, &self.history) {
            Ok(layers) => layers,
            Err(refusal) => {
                self.notice = Some(refusal.to_string());
                return;
            }
        };
        self.history.seal();
        let mark = self.history.mark();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        let mut after = spot.after;
        let mut made = Vec::with_capacity(pasted.len());
        for layer in pasted {
            let id = layer.id;
            let pages = &mut document.pages;
            let added = match after {
                Some(after) => self
                    .history
                    .insert(pages, self.page, after, layer, &mut measure),
                None => self
                    .history
                    .append(pages, self.page, spot.parent, layer, &mut measure),
            };
            if added {
                after = Some(id);
                made.push(id);
            }
        }
        if self.history.mark() > mark {
            self.history.join(mark, false);
            self.restructure();
            self.choose(made);
            layers::follow(&mut self.tree, &self.selection, tx);
        }
    }

    fn spot(&self, clip: &Clip) -> Spot {
        let page_spot = Spot {
            parent: None,
            after: None,
        };
        let Some(page) = self.current_page() else {
            return page_spot;
        };
        if let Some(id) = self.selected()
            && !clip.holds(id)
            && page.layer(id).is_some_and(|layer| {
                !layer.in_instance
                    && !layer.fits_children
                    && matches!(layer.kind.as_str(), "Frame" | "Symbol" | "Section")
            })
        {
            return Spot {
                parent: Some(id),
                after: None,
            };
        }
        let Some(&top) = in_order(page, &self.selection).last() else {
            return page_spot;
        };
        let mut after = top;
        // Nothing is added to an instance: beside it, then.
        while let Some(parent) = page.parent_of(after)
            && (parent.in_instance || parent.kind == "Instance")
        {
            after = parent.id;
        }
        Spot {
            parent: page.parent_of(after).map(|parent| parent.id),
            after: Some(after),
        }
    }

    /// How far on the page the copied layers move when pasted into `parent`: nowhere where they
    /// then show, and else so that they stand in its middle, or the view's.
    fn shift_into(&self, clip: &Clip, parent: Option<u32>) -> [f64; 2] {
        let overlaps =
            |a: [f64; 4], b: [f64; 4]| a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
        let copied = clip.bounds();
        let [left, top] = self.view.to_page([0.0, 0.0]);
        let [right, bottom] = self.view.to_page(self.size);
        let view = [left, top, right, bottom];
        let frame = parent.and_then(|id| {
            let (layer, world) = self.current_page()?.with_world(id)?;
            let points = corners(layer, &world);
            let least =
                |of: fn((f64, f64)) -> f64| points.map(of).into_iter().fold(f64::MAX, f64::min);
            let most =
                |of: fn((f64, f64)) -> f64| points.map(of).into_iter().fold(f64::MIN, f64::max);
            Some([least(|p| p.0), least(|p| p.1), most(|p| p.0), most(|p| p.1)])
        });
        if overlaps(copied, view) && frame.is_none_or(|frame| overlaps(copied, frame)) {
            return [0.0, 0.0];
        }
        let [left, top, right, bottom] = frame.unwrap_or(view);
        [
            f64::midpoint(left, right) - f64::midpoint(copied[0], copied[2]),
            f64::midpoint(top, bottom) - f64::midpoint(copied[1], copied[3]),
        ]
        .map(f64::round)
    }
}
