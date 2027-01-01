//! How layers combine with what is under them: blend modes, and the masks among siblings.

use open_pencil_fig::model::{BlendMode, MaskType};

use crate::document::Layer;

/// How a layer or a paint lands on what is under it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Blend {
    #[default]
    Normal,
    Multiply,
    Screen,
    Lighten,
    /// Figma's linear dodge.
    Add,
    Darken,
    ColorBurn,
    LinearBurn,
    ColorDodge,
    Overlay,
    SoftLight,
    HardLight,
    Difference,
    Exclusion,
    Hue,
    Saturation,
    Color,
    Luminosity,
}

impl Blend {
    /// The name a `.fig` file gives the mode.
    pub(crate) fn mode(self) -> &'static str {
        match self {
            Self::Normal => "NORMAL",
            Self::Multiply => "MULTIPLY",
            Self::Screen => "SCREEN",
            Self::Lighten => "LIGHTEN",
            Self::Add => "LINEAR_DODGE",
            Self::Darken => "DARKEN",
            Self::ColorBurn => "COLOR_BURN",
            Self::LinearBurn => "LINEAR_BURN",
            Self::ColorDodge => "COLOR_DODGE",
            Self::Overlay => "OVERLAY",
            Self::SoftLight => "SOFT_LIGHT",
            Self::HardLight => "HARD_LIGHT",
            Self::Difference => "DIFFERENCE",
            Self::Exclusion => "EXCLUSION",
            Self::Hue => "HUE",
            Self::Saturation => "SATURATION",
            Self::Color => "COLOR",
            Self::Luminosity => "LUMINOSITY",
        }
    }

    #[must_use]
    pub fn of(mode: Option<&BlendMode>) -> Self {
        match mode {
            // A mode the format gains later lands as normal.
            None
            | Some(
                BlendMode::PassThrough
                | BlendMode::Normal
                | BlendMode::Unset
                | BlendMode::Unlisted(_),
            ) => Self::Normal,
            Some(BlendMode::Multiply) => Self::Multiply,
            Some(BlendMode::Screen) => Self::Screen,
            Some(BlendMode::Lighten) => Self::Lighten,
            Some(BlendMode::LinearDodge) => Self::Add,
            Some(BlendMode::Darken) => Self::Darken,
            Some(BlendMode::ColorBurn) => Self::ColorBurn,
            Some(BlendMode::LinearBurn) => Self::LinearBurn,
            Some(BlendMode::ColorDodge) => Self::ColorDodge,
            Some(BlendMode::Overlay) => Self::Overlay,
            Some(BlendMode::SoftLight) => Self::SoftLight,
            Some(BlendMode::HardLight) => Self::HardLight,
            Some(BlendMode::Difference) => Self::Difference,
            Some(BlendMode::Exclusion) => Self::Exclusion,
            Some(BlendMode::Hue) => Self::Hue,
            Some(BlendMode::Saturation) => Self::Saturation,
            Some(BlendMode::Color) => Self::Color,
            Some(BlendMode::Luminosity) => Self::Luminosity,
        }
    }
}

/// What of a mask layer lets the layers it masks through.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mask {
    /// How opaque it paints.
    Alpha,
    /// Its shape, however opaque its fills are.
    Outline,
    /// How light and how opaque it paints.
    Luminance,
}

impl Mask {
    pub const ALL: [Self; 3] = [Self::Alpha, Self::Outline, Self::Luminance];

    /// As Figma names it.
    #[must_use]
    pub fn label(self) -> &'static str {
        match self {
            Self::Alpha => "Alpha",
            Self::Outline => "Vector",
            Self::Luminance => "Luminance",
        }
    }

    /// The member of a `.fig` file's `maskType`.
    pub(crate) fn filed(self) -> &'static str {
        match self {
            Self::Alpha => "ALPHA",
            Self::Outline => "OUTLINE",
            Self::Luminance => "LUMINANCE",
        }
    }

    #[must_use]
    pub fn of(kind: Option<&MaskType>) -> Self {
        match kind {
            Some(MaskType::Outline) => Self::Outline,
            Some(MaskType::Luminance) => Self::Luminance,
            _ => Self::Alpha,
        }
    }
}

/// Where masks act among siblings, as indices into them: the masks are `[start, masked)` and
/// what they mask `[masked, end)`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MaskRun {
    pub start: usize,
    pub masked: usize,
    pub end: usize,
}

/// The runs of siblings listed bottom to top. A shown mask, with the shown masks right after it,
/// masks every sibling after them up to the next shown mask; a hidden mask masks nothing, and
/// siblings below the first mask are in no run (`maskRuns` in the scene graph).
#[must_use]
pub fn mask_runs(siblings: &[Layer]) -> Vec<MaskRun> {
    let masks = |layer: &Layer| layer.visible && layer.mask.is_some();
    let mut runs = Vec::new();
    let mut index = 0;
    while index < siblings.len() {
        if !masks(&siblings[index]) {
            index += 1;
            continue;
        }
        let start = index;
        while siblings.get(index).is_some_and(masks) {
            index += 1;
        }
        let masked = index;
        while siblings.get(index).is_some_and(|layer| !masks(layer)) {
            index += 1;
        }
        runs.push(MaskRun {
            start,
            masked,
            end: index,
        });
    }
    runs
}

#[cfg(test)]
mod tests {
    use super::*;

    fn layer(mask: bool) -> Layer {
        Layer {
            mask: mask.then_some(Mask::Alpha),
            ..Layer::for_test(0)
        }
    }

    #[test]
    fn consecutive_masks_share_a_run_that_ends_at_the_next_mask() {
        let siblings = [false, true, true, false, false, true, false].map(layer);
        assert_eq!(
            mask_runs(&siblings),
            [
                MaskRun {
                    start: 1,
                    masked: 3,
                    end: 5
                },
                MaskRun {
                    start: 5,
                    masked: 6,
                    end: 7
                },
            ]
        );
    }

    #[test]
    fn a_hidden_mask_is_masked_like_any_sibling() {
        let mut siblings = [true, true, false].map(layer);
        siblings[1].visible = false;
        assert_eq!(
            mask_runs(&siblings),
            [MaskRun {
                start: 0,
                masked: 1,
                end: 3
            }]
        );
    }
}
