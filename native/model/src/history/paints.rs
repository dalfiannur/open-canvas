//! The paints of a layer's fills or strokes: one put in or taken out, and which of the file's
//! paints each of them comes from.

use std::mem::discriminant;

use crate::{
    compose::Blend,
    document::Layer,
    paint::{Fill, Rgba},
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

    pub(crate) fn blend(self, layer: &Layer, index: usize) -> Blend {
        let blends = match self {
            Self::Fills => &layer.fill_blends,
            Self::Strokes => &layer.stroke_blends,
        };
        blends.get(index).copied().unwrap_or_default()
    }

    fn both(self, layer: &mut Layer) -> (&mut Vec<Fill>, &mut Vec<Blend>) {
        match self {
            Self::Fills => (&mut layer.fills, &mut layer.fill_blends),
            Self::Strokes => (&mut layer.strokes, &mut layer.stroke_blends),
        }
    }

    /// Whether the paints of `layer` are not those of `other` one for one, so that a change of
    /// colors does not tell them apart.
    pub(super) fn rearranged(self, layer: &Layer, other: &Layer) -> bool {
        let (now, was) = (self.of(layer), self.of(other));
        now.len() != was.len()
            || now.iter().zip(was).enumerate().any(|(index, (now, was))| {
                discriminant(now) != discriminant(was)
                    || self.blend(layer, index) != self.blend(other, index)
            })
    }

    /// Where each paint of `layer` comes from among those of `other`. Only solid paints are put
    /// in and taken out, so the others pair off in their order; a solid one keeps the paint of
    /// its color, or else takes the next one over.
    pub(super) fn sources(self, layer: &Layer, other: &Layer) -> Vec<Source> {
        let was = self.of(other);
        let mut others = (0..was.len()).filter(|&at| !matches!(was[at], Fill::Solid(_)));
        let mut next = 0;
        self.of(layer)
            .iter()
            .enumerate()
            .map(|(index, paint)| {
                let &Fill::Solid(color) = paint else {
                    return others.next().map_or(Source::New, Source::Kept);
                };
                let blend = self.blend(layer, index);
                let solid = |at: usize| match was[at] {
                    Fill::Solid(old) if self.blend(other, at) == blend => Some(old),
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

/// The paint of the file a layer's paint is written over, by its place among the visible ones.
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
    pub index: usize,
    /// The paint to put in; none takes out the one at `index`.
    pub held: Option<(Rgba, Blend)>,
}

impl PaintSlot {
    /// Puts the paint in or takes it out, holding what undoes that. False where the layer has no
    /// solid paint to take, or no such place to put one.
    pub(super) fn swap(&mut self, layer: &mut Layer) -> bool {
        let (paints, blends) = self.list.both(layer);
        blends.resize(paints.len(), Blend::default());
        match self.held {
            Some((color, blend)) if self.index <= paints.len() => {
                paints.insert(self.index, Fill::Solid(color));
                blends.insert(self.index, blend);
                self.held = None;
            }
            Some(_) => return false,
            None => {
                let Some(&Fill::Solid(color)) = paints.get(self.index) else {
                    return false;
                };
                paints.remove(self.index);
                self.held = Some((color, blends.remove(self.index)));
            }
        }
        true
    }
}
