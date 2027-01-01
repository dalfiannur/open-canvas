//! What grouping layers takes: the group, made in the file, and where it goes. And which layers
//! can be ungrouped.

use crate::{
    boolean::BooleanOp,
    clipboard::in_order,
    create::NewLayer,
    document::{Document, Layer, Page},
    remove::Refusal,
    view::corners,
};

/// A group ready to take its layers.
#[derive(Debug)]
pub struct Grouping {
    pub(crate) group: Layer,
    /// Where it goes: into this layer or the page, under this sibling or on top.
    pub(crate) parent: Option<u32>,
    pub(crate) before: Option<u32>,
    /// The layers it takes, in the order the page has them.
    pub(crate) layers: Vec<u32>,
}

impl Grouping {
    #[must_use]
    pub fn id(&self) -> u32 {
        self.group.id
    }
}

impl Document {
    /// A group for layers of a page, none held by another, which [`History::group`] puts them
    /// into. It goes where the topmost of them is, and holds their boxes.
    ///
    /// # Errors
    /// Why they cannot be grouped.
    ///
    /// [`History::group`]: crate::history::History::group
    pub fn group(&mut self, page: usize, ids: &[u32]) -> Result<Grouping, Refusal> {
        self.gather(page, ids, None)
    }

    /// A boolean operation for layers of a page, which [`History::group`] puts into it: at least
    /// two, each with a shape. It is painted as the topmost of them is, or as the bottom one
    /// where the others are cut from it.
    ///
    /// # Errors
    /// Why they cannot be combined.
    ///
    /// [`History::group`]: crate::history::History::group
    pub fn combine(
        &mut self,
        page: usize,
        ids: &[u32],
        op: BooleanOp,
    ) -> Result<Grouping, Refusal> {
        let missing = || Refusal::Failed("there is no such layer".into());
        // The operation's paint is copied from a record, which has to hold the edits of it.
        self.commit_edits()
            .map_err(|error| Refusal::Failed(error.to_string()))?;
        let shown = self.pages.get(page).ok_or_else(missing)?;
        let layers = in_order(shown, ids);
        if layers.len() < 2 {
            return Err(Refusal::Failed("combining takes two layers".into()));
        }
        for &id in &layers {
            let layer = shown.layer(id).ok_or_else(missing)?;
            if layer.text.is_some() || layer.kind == "Section" {
                return Err(Refusal::Failed(format!(
                    "{} has no shape to combine",
                    layer.name
                )));
            }
        }
        self.gather(page, ids, Some(op))
    }

    fn gather(
        &mut self,
        page: usize,
        ids: &[u32],
        op: Option<BooleanOp>,
    ) -> Result<Grouping, Refusal> {
        let missing = || Refusal::Failed("there is no such layer".into());
        let shown = self.pages.get(page).ok_or_else(missing)?;
        let layers = in_order(shown, ids);
        let &top = layers.last().ok_or_else(missing)?;
        let holder = shown.parent_of(top);
        let parent = holder.map(|holder| holder.id);
        // As a move into the group's parent, which the layers not there make; the group then
        // takes one cell of a grid, not one for each.
        match self.movable(page, &layers, parent) {
            Ok(()) | Err(Refusal::GridFull(_)) => {}
            Err(refusal) => return Err(refusal),
        }
        if let Some(holder) = holder {
            self.keeps_layers(holder)?;
        }
        let (top, _) = shown.with_world(top).ok_or_else(missing)?;
        let place = top.place;
        let siblings = holder.map_or(&shown.layers, |holder| &holder.children);
        let before = siblings
            .iter()
            .skip_while(|layer| layer.id != top.id)
            .find(|layer| !layers.contains(&layer.id))
            .map(|layer| layer.id);
        let [left, upper, right, lower] = bounds(shown, parent, &layers).ok_or_else(missing)?;
        let kind = match op {
            Some(op) => {
                let source = match op {
                    BooleanOp::Subtract => layers.first(),
                    _ => layers.last(),
                };
                let source = source.and_then(|&id| shown.layer(id)).ok_or_else(missing)?;
                NewLayer::Boolean {
                    op,
                    paints: source.guid,
                }
            }
            None => NewLayer::Group,
        };
        // Where the topmost stands in its parent's layout, the group does.
        let group = self.create_standing(
            page,
            parent,
            kind,
            [left, upper],
            Some([right - left, lower - upper]),
            Some(place),
            0.0,
            None,
            &mut crate::layout::Unmeasured,
        )?;
        Ok(Grouping {
            group,
            parent,
            before,
            layers,
        })
    }

    /// Whether layers of a page can be made masks, or stop being them: those inside an instance
    /// mask as its component's layers do.
    ///
    /// # Errors
    /// Why they cannot.
    pub fn maskable(&self, page: usize, ids: &[u32]) -> Result<(), Refusal> {
        let missing = || Refusal::Failed("there is no such layer".into());
        let shown = self.pages.get(page).ok_or_else(missing)?;
        for &id in ids {
            if shown.layer(id).ok_or_else(missing)?.in_instance {
                return Err(Refusal::InsideInstance);
            }
        }
        Ok(())
    }

    /// Whether a layer of a page is a group, a frame, or a section whose layers can be put in
    /// its place.
    ///
    /// # Errors
    /// Why it cannot be ungrouped.
    pub fn ungroupable(&self, page: usize, id: u32) -> Result<(), Refusal> {
        let missing = || Refusal::Failed("there is no such layer".into());
        let shown = self.pages.get(page).ok_or_else(missing)?;
        let layer = shown.layer(id).ok_or_else(missing)?;
        if layer.in_instance {
            return Err(Refusal::InsideInstance);
        }
        let holds = matches!(layer.kind.as_str(), "Frame" | "Section") || layer.boolean.is_some();
        if !holds || layer.children.is_empty() {
            return Err(Refusal::NotGrouped(layer.name.clone()));
        }
        self.keeps_layers(layer)?;
        let held: Vec<u32> = layer.children.iter().map(|child| child.id).collect();
        let parent = shown.parent_of(id).map(|parent| parent.id);
        self.movable(page, &held, parent)
    }
}

/// The box around the layers, `[left, top, right, bottom]` in the space of `parent`.
pub(crate) fn bounds(page: &Page, parent: Option<u32>, ids: &[u32]) -> Option<[f64; 4]> {
    let into = match parent {
        Some(parent) => page.with_world(parent)?.1.inverse()?,
        None => crate::document::Affine::IDENTITY,
    };
    let mut found = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
    for &id in ids {
        let (layer, world) = page.with_world(id)?;
        for (x, y) in corners(layer, &into.then_after(&world)) {
            found = [
                found[0].min(x),
                found[1].min(y),
                found[2].max(x),
                found[3].max(y),
            ];
        }
    }
    (found[0] <= found[2]).then_some(found)
}
