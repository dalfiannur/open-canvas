//! Main components and their instances: making one, placing instances from the Assets panel,
//! making an instance a frame again, going to its component, and keeping instances up to date.

use open_pencil_native_model::{history::Property, remove::Refusal, view::frame_at};
use rune::Tx;

use super::{Editor, layers};
use crate::scene::TextMeasure;

/// What a drag from the Assets panel carries: a component to place.
pub(super) struct CarriedComponent(pub(super) u64);

/// The share of the canvas a component shown from an instance fills at most.
const SHOWN: f32 = 0.6;

impl Editor {
    /// An edit was made: the document differs from its file, and instances may be out of date.
    pub(super) fn edited(&mut self) {
        self.unsaved = true;
        self.follow = true;
    }

    /// Shows edits of components in their instances, once a drag or what is typed is done.
    pub(super) fn follow_components(&mut self, tx: &mut Tx) -> bool {
        if !self.follow || self.drag.is_some() || tx.text_focused() && self.history.is_open() {
            return false;
        }
        self.follow = false;
        let Some(document) = &mut self.document else {
            return false;
        };
        if !document.instances_stale() {
            return false;
        }
        match document.propagate() {
            Ok(()) => self.reread(),
            Err(error) => self.notice = Some(format!("Instances not updated: {error}")),
        }
        true
    }

    /// Makes the selected layers a main component: a frame as it is, anything else grouped into
    /// one, and says why where it cannot.
    pub(super) fn create_component(&mut self, tx: &mut Tx) {
        self.stop_writing();
        if self.selection.is_empty() {
            return;
        }
        let Some(document) = &mut self.document else {
            return;
        };
        if let Err(refusal) = document.componentable(self.page, &self.selection) {
            self.notice = Some(refusal.to_string());
            return;
        }
        let Some(page) = document.pages.get(self.page) else {
            return;
        };
        let framed = match self.selection[..] {
            [id] => page
                .layer(id)
                .is_some_and(|layer| layer.kind == "Frame")
                .then_some(id),
            _ => None,
        };
        // A component made of one layer is named as it is.
        let name = match self.selection[..] {
            [id] => page.layer(id).map(|layer| layer.name.clone()),
            _ => None,
        }
        .unwrap_or_else(|| format!("Component {}", document.components(&self.history).len() + 1));
        self.history.seal();
        let mark = self.history.mark();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        let id = if let Some(id) = framed {
            id
        } else {
            let grouping = match document.group(self.page, &self.selection) {
                Ok(grouping) => grouping,
                Err(refusal) => {
                    self.notice = Some(refusal.to_string());
                    return;
                }
            };
            let id = grouping.id();
            if !self
                .history
                .group(&mut document.pages, self.page, grouping, &mut measure)
            {
                return;
            }
            let name = Property::Name(name);
            self.history
                .set(&mut document.pages, self.page, id, &name, &mut measure);
            id
        };
        self.history
            .make_component(&mut document.pages, self.page, id);
        self.history.join(mark, false);
        self.restructure();
        self.choose(vec![id]);
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    /// Places an instance of a component centred on a canvas point, and selects it. `or_page`
    /// puts it on the page itself where the frame there cannot take it.
    pub(super) fn place_component(
        &mut self,
        guid: u64,
        point: [f32; 2],
        or_page: bool,
        tx: &mut Tx,
    ) {
        self.stop_writing();
        let press = self.view.to_page(point);
        let Some(document) = &mut self.document else {
            return;
        };
        let Some(page) = document.pages.get(self.page) else {
            return;
        };
        let mut parent = frame_at(page, press);
        let mut made = document.instantiate(self.page, guid, parent, [0.0, 0.0], &self.history);
        if or_page && parent.is_some() && matches!(made, Err(Refusal::PlacesItself(_))) {
            parent = None;
            made = document.instantiate(self.page, guid, None, [0.0, 0.0], &self.history);
        }
        let mut layer = match made {
            Ok(layer) => layer,
            Err(refusal) => {
                self.notice = Some(refusal.to_string());
                return;
            }
        };
        let [x, y] = parent
            .and_then(|id| document.pages[self.page].with_world(id))
            .and_then(|(_, world)| world.inverse())
            .map_or(press, |into| {
                let (x, y) = into.apply(press[0], press[1]);
                [x, y]
            });
        // Whole units, as Figma places them.
        layer.transform.tx = (x - layer.size[0] / 2.0).round();
        layer.transform.ty = (y - layer.size[1] / 2.0).round();
        let id = layer.id;
        self.history.seal();
        let mark = self.history.mark();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        self.history
            .append(&mut document.pages, self.page, parent, layer, &mut measure);
        self.enter_flow(id, press);
        self.history.join(mark, false);
        self.restructure();
        self.select(Some(id));
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    /// Places an instance at the middle of what the canvas shows.
    pub(super) fn insert_component(&mut self, guid: u64, tx: &mut Tx) {
        let [width, height] = self.size;
        self.place_component(guid, [width / 2.0, height / 2.0], true, tx);
    }

    /// Makes frames of the selected instances, as one step, and says why where one cannot be.
    pub(super) fn detach_instances(&mut self, tx: &mut Tx) {
        self.stop_writing();
        self.history.seal();
        let mark = self.history.mark();
        let mut selected = Vec::with_capacity(self.selection.len());
        let mut refused = None;
        for id in self.selection.clone() {
            let Some(document) = &mut self.document else {
                return;
            };
            let instance = document
                .pages
                .get(self.page)
                .and_then(|page| page.layer(id));
            if instance.is_none_or(|layer| layer.kind != "Instance") {
                selected.push(id);
                continue;
            }
            match document.detach(self.page, id) {
                Ok(frame) => {
                    selected.push(frame.id);
                    let mut measure = TextMeasure {
                        fonts: &self.web_fonts,
                    };
                    self.history
                        .detach(&mut document.pages, self.page, id, frame, &mut measure);
                }
                Err(refusal) => {
                    refused = Some(refusal);
                    selected.push(id);
                }
            }
        }
        if self.history.mark() > mark {
            self.history.join(mark, false);
            self.restructure();
            self.choose(selected);
            layers::follow(&mut self.tree, &self.selection, tx);
        }
        self.notice = refused.map(|refusal| refusal.to_string());
    }

    /// Shows and selects the main component of the selected instance.
    pub(super) fn go_to_main(&mut self, tx: &mut Tx) {
        let Some(guid) = self.selected_layer().and_then(|layer| layer.component) else {
            return;
        };
        let Some(home) = self
            .document
            .as_ref()
            .and_then(|document| document.home_of(guid))
        else {
            self.notice = Some("The main component was deleted".to_owned());
            return;
        };
        let library = self
            .document
            .as_ref()
            .and_then(|document| document.pages.get(home))
            .is_some_and(|page| page.internal);
        if library {
            self.notice = Some("The main component is in a library".to_owned());
            return;
        }
        self.show_page(home);
        let main = self
            .document
            .as_ref()
            .and_then(|document| document.layer_of(home, guid));
        let Some(id) = main.filter(|_| self.page == home) else {
            return;
        };
        self.choose(vec![id]);
        layers::follow(&mut self.tree, &self.selection, tx);
        self.show_layer(id);
    }

    /// Pans a layer of the page to the middle of the canvas, zoomed out where it would not fit.
    fn show_layer(&mut self, id: u32) {
        let Some((layer, world)) = self.current_page().and_then(|page| page.with_world(id)) else {
            return;
        };
        let [width, height] = layer.size;
        let (x, y) = world.apply(width / 2.0, height / 2.0);
        #[expect(clippy::cast_possible_truncation, reason = "canvas coordinates")]
        let [x, y, width, height] = [x, y, width, height].map(|value| value as f32);
        let [canvas_width, canvas_height] = self.size;
        let fits =
            (canvas_width * SHOWN / width.max(1.0)).min(canvas_height * SHOWN / height.max(1.0));
        self.fitted = false;
        self.view.zoom = self.view.zoom.min(fits);
        self.view.pan = [
            canvas_width / 2.0 - self.view.zoom * x,
            canvas_height / 2.0 - self.view.zoom * y,
        ];
        self.follow_zoom();
    }
}
