//! A layer's effects with those switched off among them, and which of the file's effects each
//! comes from.

use std::mem::discriminant;

use crate::{
    document::Layer,
    paint::{Effect, merged, split},
};

/// Every effect of a layer, the bottom one first, and whether it shows.
#[must_use]
pub fn effect_entries(layer: &Layer) -> Vec<(Effect, bool)> {
    merged(&layer.effects, &layer.hidden.effects)
}

/// Gives a layer these effects, each shown or not.
pub(crate) fn set_effect_entries(layer: &mut Layer, entries: &[(Effect, bool)]) {
    (layer.effects, layer.hidden.effects) = split(entries.iter().copied());
}

/// The effect of the file a layer's effect is written over, by its place among all of them.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum EffectSource {
    Kept(usize),
    /// Kept, but for what differs from how it was.
    Changed(usize, Effect),
    New,
}

/// Each effect of `now` with where it comes from among those of `was`: the next one like it, or
/// else the next of its kind, which it changed.
pub(crate) fn sources(
    now: &[(Effect, bool)],
    was: &[(Effect, bool)],
) -> Vec<(Effect, bool, EffectSource)> {
    let mut next = 0;
    now.iter()
        .map(|&(effect, shown)| {
            let found =
                |same: &dyn Fn(&Effect) -> bool| (next..was.len()).find(|&at| same(&was[at].0));
            let source = found(&|old| *old == effect)
                .map(EffectSource::Kept)
                .or_else(|| {
                    let at = found(&|old| discriminant(old) == discriminant(&effect))?;
                    Some(EffectSource::Changed(at, was[at].0))
                })
                .unwrap_or(EffectSource::New);
            if let EffectSource::Kept(at) | EffectSource::Changed(at, _) = source {
                next = at + 1;
            }
            (effect, shown, source)
        })
        .collect()
}
