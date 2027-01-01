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

/// What of the file a value of a list is written over, by its place in the file's list.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Source<T> {
    Kept(usize),
    /// Kept, but for what differs from how it was.
    Changed(usize, T),
    New,
}

pub type EffectSource = Source<Effect>;

/// Each entry of `now` with where it comes from among those of `was`: the next one equal to it,
/// or else the next `alike`, which it changed.
pub(crate) fn sources<T: Copy + PartialEq>(
    now: &[(T, bool)],
    was: &[(T, bool)],
    alike: fn(&T, &T) -> bool,
) -> Vec<(T, bool, Source<T>)> {
    let mut next = 0;
    now.iter()
        .map(|&(value, shown)| {
            let found = |same: &dyn Fn(&T) -> bool| (next..was.len()).find(|&at| same(&was[at].0));
            let source = found(&|old| *old == value)
                .map(Source::Kept)
                .or_else(|| {
                    let at = found(&|old| alike(old, &value))?;
                    Some(Source::Changed(at, was[at].0))
                })
                .unwrap_or(Source::New);
            if let Source::Kept(at) | Source::Changed(at, _) = source {
                next = at + 1;
            }
            (value, shown, source)
        })
        .collect()
}

/// Whether two effects are of one kind, so that one can be written over the other.
pub(crate) fn same_effect(one: &Effect, other: &Effect) -> bool {
    discriminant(one) == discriminant(other)
}
