//! Grouping the selected layers, ungrouping them, and flattening them.

use open_pencil_native_model::{document::Document, group::Grouping, remove::Refusal};
use rune::Tx;

use super::{Editor, layers};
use crate::scene::TextMeasure;

impl Editor {
    /// Groups the selected layers and selects the group, or says why it cannot.
    pub(super) fn group(&mut self, tx: &mut Tx) {
        self.gather(tx, Document::group);
    }

    /// Puts the selected layers into the layer `make` readies for them, and selects it.
    pub(super) fn gather(
        &mut self,
        tx: &mut Tx,
        make: impl FnOnce(&mut Document, usize, &[u32]) -> Result<Grouping, Refusal>,
    ) {
        self.stop_writing();
        let Some(document) = &mut self.document else {
            return;
        };
        if self.selection.is_empty() {
            return;
        }
        let grouping = match make(document, self.page, &self.selection) {
            Ok(grouping) => grouping,
            Err(refusal) => {
                self.notice = Some(refusal.to_string());
                return;
            }
        };
        let id = grouping.id();
        self.history.seal();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        if !self
            .history
            .group(&mut document.pages, self.page, grouping, &mut measure)
        {
            return;
        }
        self.restructure();
        self.choose(vec![id]);
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    /// Makes the selected layers one vector and selects it, or says why it cannot.
    pub(super) fn flatten(&mut self, tx: &mut Tx) {
        self.stop_writing();
        if self.selection.is_empty() {
            return;
        }
        let Some(document) = &mut self.document else {
            return;
        };
        let flattening = match document.flatten(self.page, &self.selection) {
            Ok(flattening) => flattening,
            Err(refusal) => {
                self.notice = Some(refusal.to_string());
                return;
            }
        };
        let id = flattening.id();
        self.history.seal();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        if !self
            .history
            .flatten(&mut document.pages, self.page, flattening, &mut measure)
        {
            return;
        }
        self.restructure();
        self.choose(vec![id]);
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    /// Puts what the selected groups, frames, and sections hold in their places, as one step,
    /// and selects it; says why where one cannot be.
    pub(super) fn ungroup(&mut self, tx: &mut Tx) {
        self.stop_writing();
        let Some(document) = &mut self.document else {
            return;
        };
        self.history.seal();
        let mark = self.history.mark();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        let mut selected = Vec::new();
        let mut refused = None;
        for &id in &self.selection {
            match document.ungroupable(self.page, id) {
                Ok(()) => selected.extend(self.history.ungroup(
                    &mut document.pages,
                    self.page,
                    id,
                    &mut measure,
                )),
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

    /// Puts the selected layers into a new frame and selects it, or says why it cannot.
    pub(super) fn frame_selection(&mut self, tx: &mut Tx) {
        self.stop_writing();
        if self.selection.is_empty() {
            return;
        }
        let Some(document) = &mut self.document else {
            return;
        };
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        match self
            .history
            .wrap(document, self.page, &self.selection, &mut measure)
        {
            Ok(id) => {
                self.restructure();
                self.choose(vec![id]);
                layers::follow(&mut self.tree, &self.selection, tx);
            }
            Err(refusal) => self.notice = Some(refusal.to_string()),
        }
    }
}
