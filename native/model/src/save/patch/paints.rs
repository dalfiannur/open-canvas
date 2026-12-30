//! Writes the solid colors of a layer's paints, and which paints a list of them has.

use super::{super::new::choice, *};
use crate::{
    history::{PaintList, Source as From},
    paint::Fill,
};

/// The field a list of paints is in, and the one that names a style that decides it.
pub(in crate::save) fn fields_of(list: PaintList) -> (&'static str, &'static str) {
    match list {
        PaintList::Fills => ("fillPaints", "styleIdForFill"),
        PaintList::Strokes => ("strokePaints", "styleIdForStrokeFill"),
    }
}

/// Makes a paint a solid color, its alpha as the paint's opacity.
fn color(paint: &mut Fields<'_>, Rgba([r, g, b, a]): Rgba) -> Result<()> {
    paint.set("color", floats(&[r, g, b, 1.0]))?;
    paint.set("opacity", floats(&[a]))?;
    paint.remove("colorVar");
    Ok(())
}

fn hidden(paint: &Fields<'_>) -> bool {
    paint.get("visible") == Some(&[0][..])
}

impl<'d> Patch<'d> {
    /// Gives the paint shown at `index` a solid color.
    pub(super) fn paint(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        list: PaintList,
        index: usize,
        rgba: Rgba,
    ) -> Result<()> {
        let (name, style) = fields_of(list);
        let mut holder = fields.clone();
        holder.set(name, self.effective(target, name)?.ok_or(Malformed)?)?;
        let mut paints = holder.list(name)?;
        // The layer's paints are the visible ones, in the file's order.
        let paint = paints
            .iter_mut()
            .filter(|paint| !hidden(paint))
            .nth(index)
            .ok_or(Malformed)?;
        color(paint, rgba)?;
        fields.set_list(name, &paints)?;
        self.detach(fields, target, style)
    }

    /// Writes a layer's visible paints as it has them, keeping those of the file it still has,
    /// and the hidden ones in their places among them.
    pub(super) fn repaint(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        list: PaintList,
        sources: &[From],
    ) -> Result<()> {
        let (name, style) = fields_of(list);
        let mut holder = fields.clone();
        if let Some(value) = self.effective(target, name)? {
            holder.set(name, value)?;
        }
        // The visible paints by their place among them, and each hidden one with how many of
        // those lie under it.
        let (mut shown, mut unseen) = (Vec::new(), Vec::new());
        for paint in holder.list(name)? {
            if hidden(&paint) {
                unseen.push((shown.len(), paint));
            } else {
                shown.push(paint);
            }
        }
        let mut unseen = unseen.into_iter().peekable();
        let layer = target.layer;
        let mut written = Vec::new();
        for (index, (fill, &source)) in list.of(layer).iter().zip(sources).enumerate() {
            let mut paint = match source {
                From::Kept(at) | From::Recolored(at) => {
                    while let Some((_, below)) = unseen.next_if(|&(under, _)| under <= at) {
                        written.push(below);
                    }
                    shown.get(at).ok_or(Malformed)?.clone()
                }
                From::New => {
                    // One over every paint the file had goes over the hidden ones too.
                    if sources[index..].iter().all(|&source| source == From::New) {
                        written.extend(unseen.by_ref().map(|(_, paint)| paint));
                    }
                    let mut paint = holder.blank(name)?;
                    paint.set("type", choice(&paint, "type", "SOLID")?)?;
                    paint.set("visible", boolean(true))?;
                    let blend = list.blend(layer, index).mode();
                    paint.set("blendMode", choice(&paint, "blendMode", blend)?)?;
                    paint
                }
            };
            if !matches!(source, From::Kept(_)) {
                let &Fill::Solid(rgba) = fill else {
                    return Err(Malformed);
                };
                color(&mut paint, rgba)?;
            }
            written.push(paint);
        }
        written.extend(unseen.map(|(_, paint)| paint));
        fields.set_list(name, &written)?;
        self.detach(fields, target, style)
    }
}
