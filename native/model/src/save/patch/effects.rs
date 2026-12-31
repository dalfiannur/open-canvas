//! Writes a layer's shadows and blurs.

use super::{super::new::choice, *};
use crate::{history::EffectSource as From, paint::Effect};

/// The kinds of effect a layer shows, by the names the file gives them.
const KINDS: [&str; 4] = [
    "DROP_SHADOW",
    "INNER_SHADOW",
    "FOREGROUND_BLUR",
    "BACKGROUND_BLUR",
];

fn kind(effect: &Effect) -> &'static str {
    let [drop, inner, layer, background] = KINDS;
    match effect {
        Effect::DropShadow { .. } => drop,
        Effect::InnerShadow(_) => inner,
        Effect::LayerBlur(_) => layer,
        Effect::BackgroundBlur(_) => background,
    }
}

/// Whether the file's effect is none of the layer's: switched off, or of a kind not drawn.
fn unshown(effect: &Fields<'_>) -> bool {
    let drawn = KINDS.iter().any(|name| {
        effect.member("type", name).is_some_and(|member| {
            let mut bytes = Vec::new();
            varuint(&mut bytes, member);
            effect.get("type") == Some(&bytes[..])
        })
    });
    effect.get("visible") == Some(&[0][..]) || !drawn
}

/// Writes what of `effect` differs from `was`, or all of it, each taken off its variable.
fn write(entry: &mut Fields<'_>, effect: Effect, was: Option<Effect>) -> Result<()> {
    let mut set = |name: &str, values: &[f32], old: Option<&[f32]>, variables: &[&str]| {
        let same = old.is_some_and(|old| {
            old.iter()
                .zip(values)
                .all(|(a, b)| a.to_bits() == b.to_bits())
        });
        if same {
            return Ok(());
        }
        for variable in variables {
            entry.remove(variable);
        }
        entry.set(name, floats(values))
    };
    let shadow = |effect| match effect {
        Effect::DropShadow { shadow, .. } | Effect::InnerShadow(shadow) => Some(shadow),
        Effect::LayerBlur(_) | Effect::BackgroundBlur(_) => None,
    };
    let radius = |effect| match effect {
        Effect::DropShadow { shadow, .. } | Effect::InnerShadow(shadow) => shadow.radius,
        Effect::LayerBlur(radius) | Effect::BackgroundBlur(radius) => radius,
    };
    let old = was.map(|was| [radius(was)]);
    set(
        "radius",
        &[radius(effect)],
        old.as_ref().map(<[f32; 1]>::as_slice),
        &["radiusVar"],
    )?;
    let Some(cast) = shadow(effect) else {
        return Ok(());
    };
    let was = was.and_then(shadow);
    set(
        "offset",
        &cast.offset,
        was.as_ref().map(|was| &was.offset[..]),
        &["xVar", "yVar"],
    )?;
    set(
        "spread",
        &[cast.spread],
        was.as_ref().map(|was| std::slice::from_ref(&was.spread)),
        &["spreadVar"],
    )?;
    set(
        "color",
        &cast.color.0,
        was.as_ref().map(|was| &was.color.0[..]),
        &["colorVar"],
    )
}

impl<'d> Patch<'d> {
    /// Writes a layer's effects as it has them, keeping those of the file it still has, and the
    /// unshown ones in their places among them.
    pub(super) fn recast(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        effects: &[(Effect, From)],
    ) -> Result<()> {
        let name = "effects";
        let mut holder = fields.clone();
        if let Some(value) = self.effective(target, name)? {
            holder.set(name, value)?;
        }
        // The shown effects by their place among them, and each other with how many of those
        // come before it.
        let (mut shown, mut others) = (Vec::new(), Vec::new());
        for effect in holder.list(name)? {
            if unshown(&effect) {
                others.push((shown.len(), effect));
            } else {
                shown.push(effect);
            }
        }
        let mut others = others.into_iter().peekable();
        let mut written = Vec::new();
        for (index, &(effect, source)) in effects.iter().enumerate() {
            let entry = match source {
                From::Kept(at) | From::Changed(at, _) => {
                    while let Some((_, before)) = others.next_if(|&(place, _)| place <= at) {
                        written.push(before);
                    }
                    let mut entry = shown.get(at).ok_or(Malformed)?.clone();
                    if let From::Changed(_, was) = source {
                        write(&mut entry, effect, Some(was))?;
                    }
                    entry
                }
                From::New => {
                    // One after every effect the file had comes after the unshown ones too.
                    if effects[index..].iter().all(|&(_, from)| from == From::New) {
                        written.extend(others.by_ref().map(|(_, other)| other));
                    }
                    let mut entry = holder.blank(name)?;
                    entry.set("type", choice(&entry, "type", kind(&effect))?)?;
                    entry.set("visible", boolean(true))?;
                    entry.set("blendMode", choice(&entry, "blendMode", "NORMAL")?)?;
                    write(&mut entry, effect, None)?;
                    entry
                }
            };
            written.push(entry);
        }
        written.extend(others.map(|(_, other)| other));
        fields.set_list(name, &written)?;
        self.detach(fields, target, "styleIdForEffect")
    }
}
