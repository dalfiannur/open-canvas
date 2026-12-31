//! The paints of a layer's fills or strokes: one put in or taken out, and which of the file's
//! paints each of them comes from.

use std::mem::discriminant;

use crate::{
    compose::Blend,
    document::Layer,
    paint::{Fill, Rgba, merged, split},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PaintList {
    Fills,
    Strokes,
}

impl PaintList {
    /// The layer's visible paints of this list, the bottom one first.
    #[must_use]
    pub fn of(self, layer: &Layer) -> &[Fill] {
        match self {
            Self::Fills => &layer.fills,
            Self::Strokes => &layer.strokes,
        }
    }

    /// Every paint of this list, those switched off too, the bottom one first, each with its
    /// blend and whether it shows.
    #[must_use]
    pub fn entries(self, layer: &Layer) -> Vec<Entry> {
        let (shown, blends, off) = match self {
            Self::Fills => (&layer.fills, &layer.fill_blends, &layer.hidden.fills),
            Self::Strokes => (&layer.strokes, &layer.stroke_blends, &layer.hidden.strokes),
        };
        let shown: Vec<_> = shown
            .iter()
            .enumerate()
            .map(|(at, fill)| (fill.clone(), blends.get(at).copied().unwrap_or_default()))
            .collect();
        merged(&shown, off)
            .into_iter()
            .map(|((fill, blend), shown)| Entry { fill, blend, shown })
            .collect()
    }

    /// Gives the layer these paints in this list, each with its blend and whether it shows.
    pub(crate) fn set_entries(
        self,
        layer: &mut Layer,
        entries: impl IntoIterator<Item = ((Fill, Blend), bool)>,
    ) {
        let (shown, off) = split(entries);
        let (fills, blends, hidden) = match self {
            Self::Fills => (
                &mut layer.fills,
                &mut layer.fill_blends,
                &mut layer.hidden.fills,
            ),
            Self::Strokes => (
                &mut layer.strokes,
                &mut layer.stroke_blends,
                &mut layer.hidden.strokes,
            ),
        };
        (*fills, *blends) = shown.into_iter().unzip();
        *hidden = off;
    }

    /// Changes the list's paints as one list, those switched off among them.
    fn change(self, layer: &mut Layer, change: impl FnOnce(&mut Vec<Entry>) -> bool) -> bool {
        let mut entries = self.entries(layer);
        let changed = change(&mut entries);
        if changed {
            let entries = entries
                .into_iter()
                .map(|entry| ((entry.fill, entry.blend), entry.shown));
            self.set_entries(layer, entries);
        }
        changed
    }

    /// Gives the solid paint at `index` among all of the list another color, leaving `color` the
    /// one it had. False where there is no solid paint there.
    pub(super) fn recolor(self, layer: &mut Layer, index: usize, color: &mut Rgba) -> bool {
        self.change(layer, |entries| {
            let Some(Entry {
                fill: Fill::Solid(current),
                ..
            }) = entries.get_mut(index)
            else {
                return false;
            };
            std::mem::swap(color, current);
            true
        })
    }

    /// Switches the paint at `index` among all of the list on or off, leaving `shown` what it
    /// was.
    pub(super) fn show(self, layer: &mut Layer, index: usize, shown: &mut bool) -> bool {
        self.change(layer, |entries| {
            entries
                .get_mut(index)
                .map(|entry| std::mem::swap(shown, &mut entry.shown))
                .is_some()
        })
    }

    /// Whether the paints of `layer` are not those of `other` one for one, so that a change of
    /// colors does not tell them apart.
    pub(super) fn rearranged(self, layer: &Layer, other: &Layer) -> bool {
        let (now, was) = (self.entries(layer), self.entries(other));
        now.len() != was.len()
            || now.iter().zip(&was).any(|(now, was)| {
                discriminant(&now.fill) != discriminant(&was.fill)
                    || now.blend != was.blend
                    || now.shown != was.shown
            })
    }

    /// Where each paint of `layer` comes from among those of `other`, all of each list. Only
    /// solid paints are put in and taken out, so the others pair off in their order; a solid one
    /// keeps the paint of its color, or else takes the next one over.
    pub(super) fn sources(self, layer: &Layer, other: &Layer) -> Vec<Source> {
        let was = self.entries(other);
        let mut others = (0..was.len()).filter(|&at| !matches!(was[at].fill, Fill::Solid(_)));
        let mut next = 0;
        self.entries(layer)
            .iter()
            .map(|entry| {
                let &Fill::Solid(color) = &entry.fill else {
                    return others.next().map_or(Source::New, Source::Kept);
                };
                let solid = |at: usize| match was[at].fill {
                    Fill::Solid(old) if was[at].blend == entry.blend => Some(old),
                    _ => None,
                };
                let bits = |Rgba(color): Rgba| color.map(f32::to_bits);
                let kept = (next..was.len())
                    .find(|&at| solid(at).is_some_and(|old| bits(old) == bits(color)));
                let found = kept
                    .map(Source::Kept)
                    .or_else(|| {
                        let at = (next..was.len()).find(|&at| solid(at).is_some())?;
                        Some(Source::Recolored(at))
                    })
                    .unwrap_or(Source::New);
                if let Source::Kept(at) | Source::Recolored(at) = found {
                    next = at + 1;
                }
                found
            })
            .collect()
    }
}

/// A paint of a list.
#[derive(Debug, Clone, PartialEq)]
pub struct Entry {
    pub fill: Fill,
    pub blend: Blend,
    pub shown: bool,
}

/// The paint of the file a layer's paint is written over, by its place among all of them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    Kept(usize),
    /// Kept, but for its color.
    Recolored(usize),
    New,
}

/// A solid paint put into a list, or taken out of it.
#[derive(Debug, Clone, PartialEq)]
pub struct PaintSlot {
    pub list: PaintList,
    /// Its place among all the paints of the list, those switched off too.
    pub index: usize,
    /// The paint to put in, with its blend and whether it shows; none takes out the one at
    /// `index`.
    pub held: Option<(Rgba, Blend, bool)>,
}

impl PaintSlot {
    /// Puts the paint in or takes it out, holding what undoes that. False where the layer has no
    /// solid paint to take, or no such place to put one.
    pub(super) fn swap(&mut self, layer: &mut Layer) -> bool {
        let (index, held) = (self.index, &mut self.held);
        self.list.change(layer, |entries| {
            match *held {
                Some((color, blend, shown)) if index <= entries.len() => {
                    let fill = Fill::Solid(color);
                    entries.insert(index, Entry { fill, blend, shown });
                    *held = None;
                }
                Some(_) => return false,
                None => {
                    let Some(&Entry {
                        fill: Fill::Solid(color),
                        blend,
                        shown,
                    }) = entries.get(index)
                    else {
                        return false;
                    };
                    entries.remove(index);
                    *held = Some((color, blend, shown));
                }
            }
            true
        })
    }
}
