//! The pages of a document: their names and colors, one added, and whether one can be deleted.
//! A page keeps its place in [`Document::pages`] while the document is open, deleted or not, so
//! that the history can name it.

use std::collections::HashSet;

use open_pencil_fig::{
    index::{RecordFlags, RecordId},
    model::NodeChange,
};

use crate::{
    document::{Document, LayerIds, Page},
    history::History,
    paint::Rgba,
    remove::{Refusal, placed_by, records_of, records_under},
    save::{order_between_two, order_kept},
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

    /// The pages to show, in their order, by where each is in [`Document::pages`].
    #[must_use]
    pub fn page_order(&self) -> Vec<usize> {
        let mut order: Vec<usize> = (0..self.pages.len())
            .filter(|&at| self.pages[at].listed())
            .collect();
        order.sort_by(|&one, &other| self.pages[one].position.cmp(&self.pages[other].position));
        order
    }

    /// Whether the page `one` comes before `other`, shown or not.
    #[must_use]
    pub fn comes_before(&self, one: usize, other: usize) -> bool {
        let place = |at: usize| self.pages.get(at).map(|page| &page.position);
        place(one) < place(other)
    }

    /// The position after the shown page `after`, or after them all.
    fn position_after(&self, after: Option<usize>) -> Vec<u8> {
        let order = self.page_order();
        let low = after
            .or_else(|| order.last().copied())
            .map_or(&[][..], |at| &self.pages[at].position);
        // Under whatever comes next, shown or not.
        let high = self
            .pages
            .iter()
            .map(|page| page.position.as_slice())
            .filter(|&position| position > low)
            .min();
        order_between_two(low, high)
    }

    /// The positions that put the page `moved` before the page `before` among those shown, or
    /// else after them all, by where each page that takes one is in [`Document::pages`]. None
    /// where it stands there. [`History::order_pages`] gives them.
    #[must_use]
    pub fn page_moves(&self, moved: usize, before: Option<usize>) -> Vec<(usize, Vec<u8>)> {
        let shown = self.page_order();
        let mut order = shown.clone();
        order.retain(|&at| at != moved);
        let to = before
            .and_then(|before| order.iter().position(|&at| at == before))
            .unwrap_or(order.len());
        order.insert(to, moved);
        if order == shown || before == Some(moved) {
            return Vec::new();
        }
        // Those not shown stay after the shown ones.
        let mut rest: Vec<usize> = (0..self.pages.len())
            .filter(|&at| !self.pages[at].removed && self.pages[at].internal)
            .collect();
        rest.sort_by(|&one, &other| self.pages[one].position.cmp(&self.pages[other].position));
        order.extend(rest);
        let positions: Vec<&[u8]> = order
            .iter()
            .map(|&at| self.pages[at].position.as_slice())
            .collect();
        order_kept(&positions)
            .into_iter()
            .map(|(at, position)| (order[at], position))
            .collect()
    }

    /// Adds an empty page after the others, painted as the first is, and returns where it is in
    /// [`Document::pages`]. [`History::add_page`] records it.
    ///
    /// # Errors
    /// Why none can be added.
    pub fn add_page(&mut self) -> Result<usize, Refusal> {
        let failed = |error: &dyn std::fmt::Display| Refusal::Failed(error.to_string());
        self.restore_file().map_err(|error| failed(&error))?;
        let &first = self
            .page_order()
            .first()
            .ok_or_else(|| failed(&"the file has no page"))?;
        let like = self
            .page_record(first)
            .ok_or_else(|| failed(&"the file has no such page"))?;
        let holder = self.fig.index.records[like].parent;
        let position = self.position_after(None);
        let names: HashSet<&str> = self
            .pages
            .iter()
            .filter(|page| !page.removed)
            .map(|page| page.name.as_str())
            .collect();
        let mut number = self.page_order().len() + 1;
        while names.contains(format!("Page {number}").as_str()) {
            number += 1;
        }
        let name = format!("Page {number}");
        let background = self.pages[first].background;
        let guid = self
            .add_page_record(holder, &position, like, &name, false)
            .map_err(|error| failed(&error))?;
        let page = Page::new(guid, name, background, position, Some(LayerIds::default()));
        self.pages.push(page);
        Ok(self.pages.len() - 1)
    }

    /// Adds a copy of a page and all it holds after it, and returns where it is in
    /// [`Document::pages`]. Its components are others, which the instances copied with them
    /// place. [`History::add_page`] records it.
    ///
    /// # Errors
    /// Why it cannot be copied.
    pub fn duplicate_page(&mut self, page: usize) -> Result<usize, Refusal> {
        let failed = |error: &dyn std::fmt::Display| Refusal::Failed(error.to_string());
        // The copy is of the records, which take the edits first.
        self.commit_edits().map_err(|error| failed(&error))?;
        let record = self
            .page_record(page)
            .ok_or_else(|| failed(&"the file has no such page"))?;
        let index = &self.fig.index;
        let shown = &self.pages[page];
        if records_under(index, record).iter().any(|&held| {
            index.records[held]
                .flags
                .contains(RecordFlags::SLOT_CONTENT)
        }) {
            return Err(Refusal::SlotContent(shown.name.clone()));
        }
        let holder = index.records[record].parent;
        let (name, background) = (format!("Copy of {}", shown.name), shown.background);
        let position = self.position_after(Some(page));
        let records = self.records(record);
        let guids = self
            .add_copies(&records, holder, &position)
            .map_err(|error| failed(&error))?;
        let guid = guids[&records.root()];
        self.relink_page(guid, &name, &guids)
            .map_err(|error| failed(&error))?;
        self.pages
            .push(Page::new(guid, name, background, position, None));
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
        if self.pages.iter().filter(|page| page.listed()).count() < 2 {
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
