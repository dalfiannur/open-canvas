//! Which of the file's effects each of a layer's effects comes from.

use std::mem::discriminant;

use crate::paint::Effect;

/// The effect of the file a layer's effect is written over, by its place among the shown ones.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum EffectSource {
    Kept(usize),
    /// Kept, but for what differs from how it was.
    Changed(usize, Effect),
    New,
}

/// Each effect of `now` with where it comes from among those of `was`: the next one like it, or
/// else the next of its kind, which it changed.
pub(super) fn sources(now: &[Effect], was: &[Effect]) -> Vec<(Effect, EffectSource)> {
    let mut next = 0;
    now.iter()
        .map(|&effect| {
            let found =
                |same: &dyn Fn(&Effect) -> bool| (next..was.len()).find(|&at| same(&was[at]));
            let source = found(&|old| *old == effect)
                .map(EffectSource::Kept)
                .or_else(|| {
                    let at = found(&|old| discriminant(old) == discriminant(&effect))?;
                    Some(EffectSource::Changed(at, was[at]))
                })
                .unwrap_or(EffectSource::New);
            if let EffectSource::Kept(at) | EffectSource::Changed(at, _) = source {
                next = at + 1;
            }
            (effect, source)
        })
        .collect()
}
