//! The pages of a document: their names and colors, one added, and whether one can be deleted.
//! A page keeps its place in [`Document::pages`] while the document is open, deleted or not, so
//! that the history can name it.

use std::collections::HashSet;

use open_pencil_fig::{index::RecordId, model::NodeChange};

use crate::{
    document::{Document, LayerIds, Page},
    history::History,
    paint::Rgba,
    remove::{Refusal, placed_by, records_of, records_under},
    save::order_between_two,
};

/// What the canvas of a page is painted, where it says.
#[expect(clippy::cast_possible_truncation, reason = "colors are 0..=1")]
pub(crate) fn background_of(canvas: &NodeChange) -> Option<Rgba> {
    if canvas.background_enabled() == Some(false) {
        return None;
    }
    let painted = canvas
        .background_paints()
        .into_iter()
        .flatten()
        .find(|paint| paint.visible != Some(false))
        .and_then(|paint| Some((paint.color.as_ref()?, paint.opacity.unwrap_or(1.0))));
    let (color, opacity) = painted.or_else(|| {
        let color = canvas.background_color()?;
        Some((color, canvas.background_opacity().unwrap_or(1.0)))
    })?;
    Some(Rgba([
        color.r as f32,
        color.g as f32,
        color.b as f32,
        (color.a * opacity) as f32,
    ]))
}

impl Document {
    /// The record of the page at `page` of [`Document::pages`].
    pub(crate) fn page_record(&self, page: usize) -> Option<RecordId> {
        self.fig.index.find(self.pages.get(page)?.guid)
    }

    /// Adds an empty page after the others, painted as the first is, and returns where it is in
    /// [`Document::pages`]. [`History::add_page`] records it.
    ///
    /// # Errors
    /// Why none can be added.
    pub fn add_page(&mut self) -> Result<usize, Refusal> {
        let failed = |error: &dyn std::fmt::Display| Refusal::Failed(error.to_string());
        self.restore_file().map_err(|error| failed(&error))?;
        let index = &self.fig.index;
        let message = &self.fig.message;
        let shown = |at: usize| !self.pages[at].internal && !self.pages[at].removed;
        let position = |record: RecordId| &message[index.records[record].position.range()];
        let records = &index.pages;
        let last = records
            .iter()
            .rposition(|&record| {
                self.pages
                    .iter()
                    .position(|page| page.guid == index.records[record].guid)
                    .is_some_and(shown)
            })
            .ok_or_else(|| failed(&"the file has no page"))?;
        let between = order_between_two(
            position(records[last]),
            records.get(last + 1).map(|&next| position(next)),
        );
        let first = records[last];
        let holder = index.records[first].parent;
        let names: HashSet<&str> = self
            .pages
            .iter()
            .filter(|page| !page.removed)
            .map(|page| page.name.as_str())
            .collect();
        let mut number = (0..self.pages.len()).filter(|&at| shown(at)).count() + 1;
        while names.contains(format!("Page {number}").as_str()) {
            number += 1;
        }
        let name = format!("Page {number}");
        let background = self
            .pages
            .iter()
            .find(|page| !page.internal && !page.removed)
            .and_then(|page| page.background);
        let guid = self
            .add_page_record(holder, &between, first, &name)
            .map_err(|error| failed(&error))?;
        self.pages
            .push(Page::new(guid, name, background, LayerIds::default()));
        Ok(self.pages.len() - 1)
    }

    /// Whether a page can be deleted, with what `history` has already deleted gone.
    ///
    /// # Errors
    /// Why it cannot.
    pub fn removable_page(&self, page: usize, history: &History) -> Result<(), Refusal> {
        let Some(shown) = self.pages.get(page) else {
            return Ok(());
        };
        if self
            .pages
            .iter()
            .filter(|page| !page.internal && !page.removed)
            .count()
            < 2
        {
            return Err(Refusal::LastPage);
        }
        let Some(record) = self.page_record(page) else {
            return Ok(());
        };
        let index = &self.fig.index;
        let leaving: HashSet<RecordId> = records_under(index, record).into_iter().collect();
        let components: HashSet<u64> = leaving
            .iter()
            .map(|&record| &index.records[record])
            .filter(|record| record.ty == index.ids.symbol)
            .map(|record| record.guid)
            .collect();
        if components.is_empty() {
            return Ok(());
        }
        let gone: HashSet<RecordId> = history
            .removed()
            .flat_map(|layer| records_of(index, layer))
            .collect();
        let placed = (0..index.records.len()).map(RecordId::from).any(|at| {
            !leaving.contains(&at)
                && !gone.contains(&at)
                && placed_by(index, at).any(|component| components.contains(&component))
        });
        if placed {
            Err(Refusal::ComponentInUse(shown.name.clone()))
        } else {
            Ok(())
        }
    }
}
