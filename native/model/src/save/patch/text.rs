//! Writes a text's own style where it is not as the file has it.

use super::{
    super::{new::choice, values::unbind},
    *,
};
use crate::text::{AUTO, Align, LineHeight, Look, Spacing, VerticalAlign, style_name};

/// A struct of a value and its unit, as line heights and letter spacings are.
fn measure(fields: &Fields<'_>, name: &str, value: f32, units: &str) -> Result<Vec<u8>> {
    let mut bytes = floats(&[value]);
    bytes.extend(choice(&fields.blank(name)?, "units", units)?);
    Ok(bytes)
}

impl<'d> Patch<'d> {
    /// Writes what of `look` differs from `was`.
    pub(super) fn look(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        look: &Look,
        was: &Look,
    ) -> Result<()> {
        let font = look.font != was.font;
        let line = look.line_height.unwrap_or(AUTO) != was.line_height.unwrap_or(AUTO);
        let spacing = look.letter_spacing != was.letter_spacing;
        // Alignment is the layer's even where a text style sets the rest.
        if font || line || spacing {
            self.unstyle(fields, target)?;
        }
        if font {
            let mut name = Vec::new();
            for part in [&look.font.family, &style_name(&look.font), ""] {
                name.extend(string(part));
            }
            fields.set("fontName", name)?;
            unbind(fields, &["FONT_FAMILY", "FONT_STYLE"])?;
        }
        if line {
            let (value, units) = match look.line_height.unwrap_or(AUTO) {
                LineHeight::Pixels(height) => (height, "PIXELS"),
                LineHeight::OfFont(percent) => (percent, "PERCENT"),
            };
            fields.set("lineHeight", measure(fields, "lineHeight", value, units)?)?;
            unbind(fields, &["LINE_HEIGHT"])?;
        }
        if spacing {
            let (value, units) = match look.letter_spacing {
                Spacing::Pixels(pixels) => (pixels, "PIXELS"),
                Spacing::Percent(percent) => (percent, "PERCENT"),
            };
            let value = measure(fields, "letterSpacing", value, units)?;
            fields.set("letterSpacing", value)?;
            unbind(fields, &["LETTER_SPACING"])?;
        }
        if look.align != was.align {
            let align = match look.align {
                Align::Left => "LEFT",
                Align::Center => "CENTER",
                Align::Right => "RIGHT",
            };
            let value = choice(fields, "textAlignHorizontal", align)?;
            fields.set("textAlignHorizontal", value)?;
        }
        if look.vertical_align != was.vertical_align {
            let align = match look.vertical_align {
                VerticalAlign::Top => "TOP",
                VerticalAlign::Center => "CENTER",
                VerticalAlign::Bottom => "BOTTOM",
            };
            let value = choice(fields, "textAlignVertical", align)?;
            fields.set("textAlignVertical", value)?;
        }
        fields.remove("derivedTextData");
        Ok(())
    }
}
