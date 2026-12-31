//! What paints a layer and what it casts: fills, gradients, and effects as the canvas draws them.

use std::sync::Arc;

use open_pencil_fig::model::{
    Color, Effect as FigEffect, EffectType, Image, ImageScaleMode, Paint, PaintType,
};

use crate::{
    bitmap::{Bitmap, ImagePaint, ScaleMode},
    compose::Blend,
    document::Affine,
};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rgba(pub [f32; 4]);

#[derive(Debug, Clone, PartialEq)]
pub struct Stop {
    pub position: f32,
    pub color: Rgba,
}

/// The color of a ramp at `t`, held at its ends past them.
#[must_use]
pub fn color_at(stops: &[Stop], t: f32) -> Rgba {
    let (Some(first), Some(last)) = (stops.first(), stops.last()) else {
        return Rgba([0.0; 4]);
    };
    if t <= first.position {
        return first.color;
    }
    if t >= last.position {
        return last.color;
    }
    for pair in stops.windows(2) {
        let (a, b) = (&pair[0], &pair[1]);
        if t <= b.position {
            let span = (b.position - a.position).max(f32::EPSILON);
            let k = (t - a.position) / span;
            let mix = |i: usize| a.color.0[i] + (b.color.0[i] - a.color.0[i]) * k;
            return Rgba([mix(0), mix(1), mix(2), mix(3)]);
        }
    }
    last.color
}

/// How a gradient lays its ramp out in gradient space, whose unit square is the layer's box
/// before the paint's transform.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GradientKind {
    /// Along the first axis.
    Linear,
    /// Along the distance from (0.5, 0.5), ending at a circle of radius one half.
    Radial,
    /// Around (0.5, 0.5), from the first axis towards the second.
    Angular,
    /// Along the Manhattan distance from (0.5, 0.5), ending at the diamond through the middles
    /// of the unit square's sides.
    Diamond,
}

impl GradientKind {
    /// Where along the ramp a point of gradient space lies, not held to 0..=1.
    #[must_use]
    #[expect(clippy::cast_possible_truncation, reason = "a position near 0..=1")]
    pub fn position(self, x: f64, y: f64) -> f32 {
        let (dx, dy) = (x - 0.5, y - 0.5);
        (match self {
            Self::Linear => x,
            Self::Radial => dx.hypot(dy) * 2.0,
            Self::Angular => (dy.atan2(dx) / std::f64::consts::TAU).rem_euclid(1.0),
            Self::Diamond => (dx.abs() + dy.abs()) * 2.0,
        }) as f32
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Fill {
    Solid(Rgba),
    Gradient {
        kind: GradientKind,
        stops: Vec<Stop>,
        /// The layer's size-normalized space to gradient space.
        to_gradient: Affine,
    },
    Image(ImagePaint),
    /// A paint the window does not draw yet: a pattern, or an image the file does not hold or
    /// that does not decode. Shown as a neutral grey.
    Approximate(Rgba),
}

impl Fill {
    #[must_use]
    pub fn representative(&self) -> Rgba {
        match self {
            Self::Solid(c) | Self::Approximate(c) => *c,
            Self::Gradient { stops, .. } => stops.first().map_or(Rgba([0.5; 4]), |s| s.color),
            Self::Image(image) => Rgba([0.5, 0.5, 0.5, image.opacity]),
        }
    }
}

/// Finds and decodes the image a paint names.
pub type LoadImage<'a> = dyn FnMut(&Image) -> Option<Arc<Bitmap>> + 'a;

/// The effect a `+` adds, as Figma's: a soft shadow just below the layer.
pub const ADDED: Effect = Effect::DropShadow {
    shadow: Shadow {
        offset: [0.0, 4.0],
        radius: 4.0,
        spread: 0.0,
        color: Rgba([0.0, 0.0, 0.0, 0.25]),
    },
    behind: false,
};

/// A shadow a layer casts, in the layer's units.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Shadow {
    pub offset: [f32; 2],
    /// The blur radius, as Figma states it.
    pub radius: f32,
    pub spread: f32,
    pub color: Rgba,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Effect {
    /// `behind` shows the shadow through the layer's own translucent or missing fill.
    DropShadow {
        shadow: Shadow,
        behind: bool,
    },
    InnerShadow(Shadow),
    /// A Gaussian blur of the layer and its children, by its radius.
    LayerBlur(f32),
    /// A Gaussian blur of what lies behind the layer, inside its shape, by its radius.
    BackgroundBlur(f32),
}

/// The Gaussian standard deviation that draws a Figma blur radius as Figma does, as
/// `blurSigma` in `@open-pencil/scene-graph/blur` measured it.
#[must_use]
pub fn blur_sigma(radius: f32) -> f32 {
    radius.max(0.0) * 0.43
}

#[expect(clippy::cast_possible_truncation, reason = "colors are 0..=1")]
fn rgba(color: &Color, opacity: f64) -> Rgba {
    Rgba([
        color.r as f32,
        color.g as f32,
        color.b as f32,
        (color.a * opacity) as f32,
    ])
}

/// Where each paint or effect of a list that is switched off stands among all of them, the
/// bottom one first.
pub type Off<T> = Vec<(usize, T)>;

/// The paints and effects of a layer that are switched off, which it neither draws nor loses.
#[derive(Debug, Clone, Default)]
pub struct Hidden {
    pub fills: Off<(Fill, Blend)>,
    pub strokes: Off<(Fill, Blend)>,
    pub effects: Off<Effect>,
}

/// Splits a list into what of it shows and what does not.
pub(crate) fn split<T>(all: impl IntoIterator<Item = (T, bool)>) -> (Vec<T>, Off<T>) {
    let (mut shown, mut off) = (Vec::new(), Vec::new());
    for (at, (entry, on)) in all.into_iter().enumerate() {
        if on {
            shown.push(entry);
        } else {
            off.push((at, entry));
        }
    }
    (shown, off)
}

/// The whole list [`split`] took apart, each entry with whether it shows.
pub(crate) fn merged<T: Clone>(shown: &[T], off: &[(usize, T)]) -> Vec<(T, bool)> {
    let mut shown = shown.iter();
    let mut off = off.iter().peekable();
    let mut all = Vec::with_capacity(shown.len() + off.len());
    loop {
        if let Some((_, entry)) = off.next_if(|(at, _)| *at <= all.len()) {
            all.push((entry.clone(), false));
        } else if let Some(entry) = shown.next() {
            all.push((entry.clone(), true));
        } else if let Some((_, entry)) = off.next() {
            all.push((entry.clone(), false));
        } else {
            return all;
        }
    }
}

/// Every paint of a layer's fills or strokes with its blend, and whether it shows.
pub(crate) fn every_paint<'p>(
    paints: Option<&'p Vec<Paint>>,
    load: &'p mut LoadImage<'_>,
) -> impl Iterator<Item = ((Fill, Blend), bool)> + 'p {
    paints.into_iter().flatten().map(|paint| {
        let blend = Blend::of(paint.blend_mode.as_ref());
        ((fill_of(paint, load), blend), paint.visible != Some(false))
    })
}

/// The visible paints of a layer's fills or strokes.
#[must_use]
pub fn fills_of(paints: Option<&Vec<Paint>>, load: &mut LoadImage<'_>) -> Vec<Fill> {
    paints
        .into_iter()
        .flatten()
        .filter(|paint| paint.visible != Some(false))
        .map(|paint| fill_of(paint, load))
        .collect()
}

/// An image paint, or a video's, which shows its poster frame.
#[expect(clippy::cast_possible_truncation, reason = "opacity is 0..=1")]
fn image_of(paint: &Paint, load: &mut LoadImage<'_>) -> Option<Fill> {
    let bitmap = load(paint.image.as_deref()?)?;
    let mode = match paint.image_scale_mode {
        Some(ImageScaleMode::Fit) => ScaleMode::Fit,
        Some(ImageScaleMode::Stretch) => ScaleMode::Crop,
        Some(ImageScaleMode::Tile) => ScaleMode::Tile,
        _ => ScaleMode::Fill,
    };
    Some(Fill::Image(ImagePaint {
        bitmap,
        mode,
        transform: paint.transform.as_ref().map(Affine::from_matrix),
        rotation: paint.rotation.unwrap_or(0.0),
        scale: paint.scale.unwrap_or(1.0),
        opacity: paint.opacity.unwrap_or(1.0) as f32,
    }))
}

fn fill_of(paint: &Paint, load: &mut LoadImage<'_>) -> Fill {
    let opacity = paint.opacity.unwrap_or(1.0);
    #[expect(clippy::cast_possible_truncation, reason = "opacity is 0..=1")]
    let neutral = Fill::Approximate(Rgba([0.5, 0.5, 0.5, opacity as f32]));
    let kind = match paint.r#type {
        Some(PaintType::Solid) => {
            return paint
                .color
                .as_ref()
                .map_or(neutral, |c| Fill::Solid(rgba(c, opacity)));
        }
        Some(PaintType::GradientLinear) => GradientKind::Linear,
        Some(PaintType::GradientRadial) => GradientKind::Radial,
        Some(PaintType::GradientAngular) => GradientKind::Angular,
        Some(PaintType::GradientDiamond) => GradientKind::Diamond,
        Some(PaintType::Image | PaintType::Video) => {
            return image_of(paint, load).unwrap_or(neutral);
        }
        _ => return neutral,
    };
    let stops: Vec<Stop> = paint
        .stops
        .iter()
        .flatten()
        .map(|stop| Stop {
            #[expect(clippy::cast_possible_truncation, reason = "0..=1")]
            position: stop.position as f32,
            color: rgba(&stop.color, opacity),
        })
        .collect();
    match &paint.transform {
        Some(m) if !stops.is_empty() => Fill::Gradient {
            kind,
            stops,
            to_gradient: Affine::from_matrix(m),
        },
        _ => neutral,
    }
}

/// The shadows and blurs of a layer, each with whether it shows. Other effects, such as noise
/// and glass, are left out.
pub fn effects_of(effects: Option<&Vec<FigEffect>>) -> impl Iterator<Item = (Effect, bool)> + '_ {
    effects
        .into_iter()
        .flatten()
        .filter_map(|effect| Some((effect_of(effect)?, effect.visible != Some(false))))
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "offsets, radii, and spreads are small"
)]
fn effect_of(effect: &FigEffect) -> Option<Effect> {
    let radius = effect.radius.unwrap_or(0.0) as f32;
    let shadow = || {
        let offset = effect.offset.as_ref();
        Shadow {
            offset: offset.map_or([0.0; 2], |v| [v.x as f32, v.y as f32]),
            radius,
            spread: effect.spread.unwrap_or(0.0) as f32,
            color: effect
                .color
                .as_ref()
                .map_or(Rgba([0.0; 4]), |c| rgba(c, 1.0)),
        }
    };
    match effect.r#type {
        Some(EffectType::DropShadow) => Some(Effect::DropShadow {
            shadow: shadow(),
            behind: effect.show_shadow_behind_node == Some(true),
        }),
        Some(EffectType::InnerShadow) => Some(Effect::InnerShadow(shadow())),
        Some(EffectType::ForegroundBlur) => Some(Effect::LayerBlur(radius)),
        Some(EffectType::BackgroundBlur) => Some(Effect::BackgroundBlur(radius)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_angular_ramp_turns_from_the_first_axis_towards_the_second() {
        let at = |x, y| GradientKind::Angular.position(x, y);
        assert!(at(1.0, 0.5).abs() < 1e-6);
        assert!((at(0.5, 1.0) - 0.25).abs() < 1e-6);
        assert!((at(0.0, 0.5) - 0.5).abs() < 1e-6);
        assert!((at(0.5, 0.0) - 0.75).abs() < 1e-6);
    }

    #[test]
    fn a_diamond_ramp_ends_on_the_diamond_through_the_sides() {
        let at = |x, y| GradientKind::Diamond.position(x, y);
        assert!(at(0.5, 0.5).abs() < 1e-6);
        assert!((at(1.0, 0.5) - 1.0).abs() < 1e-6);
        assert!((at(0.75, 0.75) - 1.0).abs() < 1e-6);
        assert!((at(1.0, 1.0) - 2.0).abs() < 1e-6);
    }
}
