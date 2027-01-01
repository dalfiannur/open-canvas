//! The steps that have layers follow styles, and those that edit a style, which every layer that
//! follows it takes.

use super::{History, NO_LAYER, Property, revert};
use crate::{
    document::{Layer, Page},
    layout::Measure,
    styles::{Style, StyleSlot, follow, library_of},
};

/// What following `style` gives a layer's `slot`, its lengths multiplied by `scales`.
fn values(style: &Style, slot: StyleSlot, layer: &Layer, scales: Option<&[f32]>) -> Vec<Property> {
    let paints = |list| vec![Property::Paints(list, style.paints.clone())];
    match slot {
        StyleSlot::Effect => {
            vec![Property::Effects(style.scaled_effects(scales))]
        }
        StyleSlot::Grid => vec![Property::Grids(style.grids.clone())],
        StyleSlot::Fill => paints(super::PaintList::Fills),
        StyleSlot::Stroke => paints(super::PaintList::Strokes),
        StyleSlot::Text => match (&style.text, &layer.text) {
            (Some(style), Some(text)) => {
                let style = style.scaled(scales.unwrap_or_default());
                vec![
                    Property::Look(Box::new(style.look_over(&text.look()))),
                    Property::FontSize(style.size),
                    Property::Typeset(Box::new(style.finish.clone())),
                ]
            }
            _ => Vec::new(),
        },
    }
}

/// The style a layer's `slot` is no longer true of once it takes `value`.
pub(super) fn loosened(layer: &Layer, value: &Property) -> Option<StyleSlot> {
    let slot = match value {
        Property::Fill(..)
        | Property::Paint(super::PaintSlot {
            list: super::PaintList::Fills,
            ..
        })
        | Property::Shown(super::PaintList::Fills, ..)
        | Property::Paints(super::PaintList::Fills, _) => StyleSlot::Fill,
        Property::Stroke(..)
        | Property::Paint(super::PaintSlot {
            list: super::PaintList::Strokes,
            ..
        })
        | Property::Shown(super::PaintList::Strokes, ..)
        | Property::Paints(super::PaintList::Strokes, _) => StyleSlot::Stroke,
        Property::FontSize(_) | Property::Typeset(_) => StyleSlot::Text,
        Property::Effects(_) => StyleSlot::Effect,
        Property::Grids(_) => StyleSlot::Grid,
        // Alignment is the layer's own.
        Property::Look(look) => {
            let own = layer.text.as_ref()?.look();
            let mut aligned = (**look).clone();
            aligned.align = own.align;
            aligned.vertical_align = own.vertical_align;
            if aligned.says(&own) {
                return None;
            }
            StyleSlot::Text
        }
        _ => return None,
    };
    layer.styles.get(slot).map(|_| slot)
}

/// The layers of `layers` that follow the style, and by which of their parts.
fn followers(layers: &[Layer], guid: u64, found: &mut Vec<(u32, StyleSlot)>) {
    for layer in layers {
        for slot in StyleSlot::ALL {
            if layer.styles.get(slot) == Some(guid) {
                found.push((layer.id, slot));
            }
        }
        followers(&layer.children, guid, found);
    }
}

/// Gives the layers of the pages that follow styles the values these have now: a layer put
/// back or copied may have been taken from a style before an edit of it.
pub(super) fn follow_all(pages: &mut [Page]) {
    let library = library_of(pages);
    let Some(page) = pages.get_mut(library) else {
        return;
    };
    let styles = std::mem::take(&mut page.styles);
    for page in pages.iter_mut() {
        for layer in &mut page.layers {
            follow(layer, &styles);
        }
    }
    pages[library].styles = styles;
}

impl History {
    /// Gives a layer the values of a style and has it follow it.
    fn take_on(
        &mut self,
        pages: &mut [Page],
        page: usize,
        (id, slot): (u32, StyleSlot),
        style: &Style,
        anew: bool,
        measure: &mut dyn Measure,
    ) {
        let Some(layer) = pages.get(page).and_then(|page| page.layer(id)) else {
            return;
        };
        if slot == StyleSlot::Text && layer.text.is_none() {
            return;
        }
        // A reference written anew stands on the outermost instance, which scales no length
        // of the instances within.
        let scales = layer.scales.clone().filter(|_| !anew);
        for value in values(style, slot, layer, scales.as_deref()) {
            self.set(pages, page, id, &value, measure);
        }
        let link = Property::Linked(slot, Some(style.guid));
        self.set(pages, page, id, &link, measure);
    }

    /// Has these layers of a page follow the style `style` by their `slot`, or none, as one
    /// step. A layer taken off a style keeps its values. False where nothing changes.
    pub fn link(
        &mut self,
        pages: &mut [Page],
        page: usize,
        layers: &[u32],
        slot: StyleSlot,
        style: Option<u64>,
        measure: &mut dyn Measure,
    ) -> bool {
        let found = match style {
            Some(guid) => {
                let library = &pages[library_of(pages)];
                let style = library.styles.iter().find(|style| {
                    style.guid == guid && !style.removed && style.kind == slot.kind()
                });
                let Some(style) = style else {
                    return false;
                };
                Some(style.clone())
            }
            None => None,
        };
        self.seal();
        let mark = self.mark();
        for &id in layers {
            match &found {
                Some(style) => self.take_on(pages, page, (id, slot), style, true, measure),
                None => {
                    self.set(pages, page, id, &Property::Linked(slot, None), measure);
                }
            }
            self.seal();
        }
        let changed = self.mark() > mark;
        self.join(mark, false);
        self.seal();
        changed
    }

    /// Gives a style other values, or deletes it, and every layer of the pages that are read
    /// that follows it those values too, as one step. Edits of one style make one step until
    /// [`History::seal`].
    pub fn edit_style(
        &mut self,
        pages: &mut [Page],
        style: &Style,
        measure: &mut dyn Measure,
    ) -> bool {
        let library = library_of(pages);
        // What was typed or dragged so far is taken back, and made anew with the last value.
        if self.open
            && let Some(mut step) = self.done.pop_if(|step| {
                step.layer == NO_LAYER
                    && matches!(&step.value, Property::Style(held) if held.guid == style.guid)
            })
        {
            revert(pages, &mut step);
            self.open = false;
            self.undone.clear();
        }
        let mark = self.mark();
        self.seal();
        if !self.set_page(pages, library, &Property::Style(Box::new(style.clone()))) {
            return false;
        }
        for page in 0..pages.len() {
            let mut found = Vec::new();
            followers(&pages[page].layers, style.guid, &mut found);
            for follower in found {
                // A step of its own, so that no value of it joins the one before.
                self.seal();
                if style.removed {
                    let link = Property::Linked(follower.1, None);
                    self.set(pages, page, follower.0, &link, measure);
                } else {
                    self.take_on(pages, page, follower, style, false, measure);
                }
            }
        }
        self.join(mark, true);
        true
    }

    /// Takes in a style [`Document::create_style`] added, as a step that deletes it.
    ///
    /// [`Document::create_style`]: crate::document::Document::create_style
    pub fn add_style(&mut self, pages: &mut [Page], guid: u64) {
        let library = library_of(pages);
        let Some(style) = pages
            .get(library)
            .and_then(|page| page.styles.iter().find(|style| style.guid == guid))
        else {
            return;
        };
        let mut gone = style.clone();
        gone.removed = true;
        // Holds the style deleted, which undoing puts in its place.
        self.record_added(library, Property::Style(Box::new(gone)));
    }
}
