//! Using layers as masks, choosing what of a mask lets through, and taking masks off.

use open_pencil_native_model::{compose::Mask, document::Layer, history::Property};
use rune::{El, Tx, col, el, icon, row};
use rune_kit_core::Placement;

use super::{
    Editor,
    chrome::{Popup, icon_button, menu::Command, words},
    icons,
    inspector::{CONTENT, section},
    layers,
};
use crate::scene::TextMeasure;

impl Editor {
    /// The selected layers, where there are some and each of them is a mask.
    fn selected_masks(&self) -> Option<Vec<u32>> {
        let page = self.current_page()?;
        let all = !self.selection.is_empty()
            && self
                .selection
                .iter()
                .all(|&id| page.layer(id).is_some_and(|layer| layer.mask.is_some()));
        all.then(|| self.selection.clone())
    }

    /// Makes the selected layer a mask of the ones above it, or several a group whose bottom
    /// layer masks the rest; takes the masks off a selection of masks.
    pub(super) fn toggle_mask(&mut self, tx: &mut Tx) {
        self.stop_writing();
        if self.selection.is_empty() {
            return;
        }
        let held = self.selected_masks();
        let Some(document) = &mut self.document else {
            return;
        };
        if let Err(refusal) = document.maskable(self.page, &self.selection) {
            self.notice = Some(refusal.to_string());
            return;
        }
        self.history.seal();
        let mark = self.history.mark();
        let chosen = if let Some(masks) = held {
            for &id in &masks {
                self.record(id, &Property::Mask(None));
            }
            masks
        } else if let [id] = self.selection[..] {
            self.record(id, &Property::Mask(Some(Mask::Alpha)));
            vec![id]
        } else {
            let grouping = match document.group(self.page, &self.selection) {
                Ok(grouping) => grouping,
                Err(refusal) => {
                    self.notice = Some(refusal.to_string());
                    return;
                }
            };
            let group = grouping.id();
            let mut measure = TextMeasure {
                fonts: &self.web_fonts,
            };
            if !self
                .history
                .group(&mut document.pages, self.page, grouping, &mut measure)
            {
                return;
            }
            let bottom = document.pages[self.page]
                .layer(group)
                .and_then(|layer| layer.children.first())
                .map(|layer| layer.id);
            self.record(group, &Property::Name("Mask group".to_owned()));
            if let Some(bottom) = bottom {
                self.record(bottom, &Property::Mask(Some(Mask::Alpha)));
            }
            vec![group]
        };
        self.history.join(mark, false);
        self.restructure();
        self.choose(chosen);
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    pub(super) fn set_mask_kind(&mut self, kind: Mask) {
        self.chrome.popup = None;
        self.history.seal();
        self.edit(|_| Property::Mask(Some(kind)));
        self.history.seal();
    }

    /// The button of the panel's header.
    pub(super) fn mask_button(&self) -> El {
        let on = self.selected_masks().is_some();
        let name = if on { "Remove mask" } else { "Use as mask" };
        icon_button(self, &icons::MASK, name, on)
            .on_press(|editor: &mut Self, tx: &mut Tx| editor.toggle_mask(tx))
    }

    /// What of a selected mask lets the layers above it through.
    pub(super) fn mask_section(&self, layer: &Layer, overlays: &mut Vec<El>) -> Option<El> {
        let held = layer.mask.filter(|_| !layer.in_instance)?;
        let t = self.tokens();
        let trigger = row()
            .key("mask-kind")
            .w(CONTENT)
            .h(24.0)
            .px(8.0)
            .radius(5.0)
            .center_y()
            .fill(t.field)
            .label("Mask type")
            .child(words(held.label(), t.text))
            .child(el().grow(1.0))
            .child(icon(&icons::CHEVRON, 14.0).color(t.muted));
        let items = Mask::ALL.map(|kind| ((kind.label(), "", Command::MaskKind(kind)), None));
        let picker = self.dropdown(
            Popup::MaskKind,
            trigger,
            &items,
            Placement::BottomStart,
            overlays,
        );
        Some(section(
            self,
            "Mask",
            Vec::new(),
            vec![col().w_full().child(picker)],
        ))
    }
}
