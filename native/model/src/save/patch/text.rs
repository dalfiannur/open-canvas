//! Writes a text's own style where it is not as the file has it.

use super::{
    super::{new::choice, values::unbind},
    *,
};
use crate::text::{
    AUTO, Align, Case, Decoration, Finish, Font, LineHeight, Look, Spacing, VerticalAlign,
    style_name,
};

/// A struct of a value and its unit, as line heights and letter spacings are.
fn measure(fields: &Fields<'_>, name: &str, value: f32, units: &str) -> Result<Vec<u8>> {
    let mut bytes = floats(&[value]);
    bytes.extend(choice(&fields.blank(name)?, "units", units)?);
    Ok(bytes)
}

pub(in crate::save) fn set_font(fields: &mut Fields<'_>, font: &Font) -> Result<()> {
    let mut name = Vec::new();
    for part in [&font.family, &style_name(font), ""] {
        name.extend(string(part));
    }
    fields.set("fontName", name)?;
    unbind(fields, &["FONT_FAMILY", "FONT_STYLE"])
}

pub(in crate::save) fn set_size(fields: &mut Fields<'_>, size: f32) -> Result<()> {
    fields.set("fontSize", floats(&[size]))?;
    unbind(fields, &["FONT_SIZE"])
}

pub(in crate::save) fn set_line(fields: &mut Fields<'_>, line: Option<LineHeight>) -> Result<()> {
    let (value, units) = match line.unwrap_or(AUTO) {
        LineHeight::Pixels(height) => (height, "PIXELS"),
        LineHeight::OfFont(percent) => (percent, "PERCENT"),
    };
    fields.set("lineHeight", measure(fields, "lineHeight", value, units)?)?;
    unbind(fields, &["LINE_HEIGHT"])
}

pub(in crate::save) fn set_spacing(fields: &mut Fields<'_>, spacing: Spacing) -> Result<()> {
    let (value, units) = match spacing {
        Spacing::Pixels(pixels) => (pixels, "PIXELS"),
        Spacing::Percent(percent) => (percent, "PERCENT"),
    };
    let value = measure(fields, "letterSpacing", value, units)?;
    fields.set("letterSpacing", value)?;
    unbind(fields, &["LETTER_SPACING"])
}

/// Writes the case, decoration, trim, and paragraph spacing of a text.
pub(in crate::save) fn set_finish(fields: &mut Fields<'_>, finish: &Finish) -> Result<()> {
    let case = match finish.case {
        Case::Original => "ORIGINAL",
        Case::Upper => "UPPER",
        Case::Lower => "LOWER",
        Case::Title => "TITLE",
        Case::SmallCaps => "SMALL_CAPS",
        Case::SmallCapsForced => "SMALL_CAPS_FORCED",
    };
    fields.set("textCase", choice(fields, "textCase", case)?)?;
    let decoration = match finish.decoration {
        Decoration::None => "NONE",
        Decoration::Underline => "UNDERLINE",
        Decoration::Strikethrough => "STRIKETHROUGH",
    };
    let decoration = choice(fields, "textDecoration", decoration)?;
    fields.set("textDecoration", decoration)?;
    let trim = if finish.trim.is_some() {
        "CAP_HEIGHT"
    } else {
        "NONE"
    };
    fields.set("leadingTrim", choice(fields, "leadingTrim", trim)?)?;
    let names = ["paragraphSpacing", "paragraphIndent", "listSpacing"];
    for (name, value) in names.into_iter().zip(finish.spacing) {
        fields.set(name, floats(&[value]))?;
    }
    unbind(fields, &["PARAGRAPH_SPACING", "PARAGRAPH_INDENT"])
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
        // A text style gives the rest, written as the style has it.
        let styled = target.layer.styles.text.is_some();
        let font = !styled && look.font != was.font;
        let line = !styled && look.line_height.unwrap_or(AUTO) != was.line_height.unwrap_or(AUTO);
        let spacing = !styled && look.letter_spacing != was.letter_spacing;
        // Alignment is the layer's even where a text style sets the rest.
        if font || line || spacing {
            self.unstyle(fields, target, StyleSlot::Text)?;
        }
        if font {
            set_font(fields, &look.font)?;
        }
        if line {
            set_line(fields, look.line_height)?;
        }
        if spacing {
            set_spacing(fields, look.letter_spacing)?;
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
