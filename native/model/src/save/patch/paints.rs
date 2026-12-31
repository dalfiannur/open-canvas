//! Writes the solid colors of a layer's paints, and which paints a list of them has.

use super::{super::new::choice, *};
use crate::{
    history::{PaintList, Source as From},
    paint::Fill,
    styles::StyleSlot,
};

/// The field a list of paints is in, and the one that names a style that decides it.
pub(in crate::save) fn fields_of(list: PaintList) -> (&'static str, &'static str) {
    match list {
        PaintList::Fills => ("fillPaints", "styleIdForFill"),
        PaintList::Strokes => ("strokePaints", "styleIdForStrokeFill"),
    }
}

/// Makes a paint a solid color, its alpha as the paint's opacity.
pub(in crate::save) fn color(paint: &mut Fields<'_>, Rgba([r, g, b, a]): Rgba) -> Result<()> {
    paint.set("color", floats(&[r, g, b, 1.0]))?;
    paint.set("opacity", floats(&[a]))?;
    paint.remove("colorVar");
    Ok(())
}

impl<'d> Patch<'d> {
    /// Gives the paint at `index` among all of a list a solid color.
    pub(super) fn paint(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        list: PaintList,
        index: usize,
        rgba: Rgba,
    ) -> Result<()> {
        let slot = StyleSlot::of(list);
        if let Some(style) = target.layer.styles.get(slot) {
            return self.copy_style(fields, slot, style);
        }
        let (name, style) = fields_of(list);
        let mut holder = fields.clone();
        holder.set(name, self.effective(target, name)?.ok_or(Malformed)?)?;
        let mut paints = holder.list(name)?;
        color(paints.get_mut(index).ok_or(Malformed)?, rgba)?;
        fields.set_list(name, &paints)?;
        self.detach(fields, target, style)
    }

    /// Writes a layer's paints as it has them, keeping those of the file it still has, each
    /// switched on or off as it is now.
    pub(super) fn repaint(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        list: PaintList,
        sources: &[From],
    ) -> Result<()> {
        let slot = StyleSlot::of(list);
        if let Some(style) = target.layer.styles.get(slot) {
            return self.copy_style(fields, slot, style);
        }
        let (name, style) = fields_of(list);
        let mut holder = fields.clone();
        if let Some(value) = self.effective(target, name)? {
            holder.set(name, value)?;
        }
        let file = holder.list(name)?;
        let mut written = Vec::new();
        for (entry, &source) in list.entries(target.layer).iter().zip(sources) {
            let mut paint = match source {
                From::Kept(at) | From::Recolored(at) => file.get(at).ok_or(Malformed)?.clone(),
                From::New => {
                    let mut paint = holder.blank(name)?;
                    paint.set("type", choice(&paint, "type", "SOLID")?)?;
                    let blend = entry.blend.mode();
                    paint.set("blendMode", choice(&paint, "blendMode", blend)?)?;
                    paint
                }
            };
            paint.set("visible", boolean(entry.shown))?;
            if !matches!(source, From::Kept(_)) {
                let Fill::Solid(rgba) = entry.fill else {
                    return Err(Malformed);
                };
                color(&mut paint, rgba)?;
            }
            written.push(paint);
        }
        fields.set_list(name, &written)?;
        self.detach(fields, target, style)
    }
}
