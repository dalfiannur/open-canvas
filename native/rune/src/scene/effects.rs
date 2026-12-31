//! What a layer's shadows and blurs add around its body.

use open_pencil_native_model::{
    document::{Layer, Shape as Body},
    paint::{Effect, blur_sigma},
};
use rune::Shadow;

use super::{
    Builder, Item,
    geometry::{Frame, bounds_of, f},
    paint::color,
};

/// The largest layer blur Rune draws, in pixels of standard deviation.
const MAX_BLUR_SIGMA: f32 = 64.0;

/// What a layer's effects add around it: boxes under and over its body, and what its pixels as a
/// whole are drawn through.
#[derive(Default)]
pub(super) struct Effects {
    pub(super) under: Vec<Item>,
    pub(super) over: Vec<Item>,
    pub(super) blur: f32,
    pub(super) casts: Vec<Shadow>,
}

impl Builder<'_> {
    /// A box casts an upright rectangle's or circle's shadows exactly, spread and inner shadows
    /// included; anything else casts its outer shadows from the pixels it paints.
    pub(super) fn effects(&mut self, layer: &Layer, frame: &Frame, opacity: f32) -> Effects {
        let mut effects = Effects::default();
        if layer.effects.is_empty() {
            return effects;
        }
        let scale = frame.scale();
        let [x, y, w, h] = bounds_of(layer, frame, 0.0).map(f);
        let radii = match layer.body() {
            Body::Rectangle => Some(layer.corner_radii.map(|r| r * scale)),
            Body::Ellipse if (w - h).abs() < 0.5 => Some([w / 2.0; 4]),
            _ => None,
        }
        .filter(|_| frame.axis_aligned());
        // A box without a fill casts from its children, not from its own shape.
        let filled = radii.filter(|_| !layer.fills.is_empty());
        let mut backdrops = Vec::new();
        for effect in &layer.effects {
            match *effect {
                Effect::LayerBlur(radius) => {
                    let sigma = blur_sigma(radius);
                    if sigma * scale > MAX_BLUR_SIGMA {
                        self.notes.note("layer blur wider than Rune draws: capped");
                    }
                    effects.blur = sigma * scale;
                }
                Effect::BackgroundBlur(radius) => match radii {
                    Some(radii) => backdrops.push(Item::Box {
                        rect: [x, y, w, h],
                        radii,
                        shadow: None,
                        knockout: false,
                        backdrop: blur_sigma(radius) * scale,
                    }),
                    None => self
                        .notes
                        .note("background blur on a shape that is not a box or circle: not drawn"),
                },
                Effect::DropShadow { shadow, behind } => {
                    let cast = Shadow {
                        x: shadow.offset[0] * scale,
                        y: shadow.offset[1] * scale,
                        blur: blur_sigma(shadow.radius) * scale * 2.0,
                        spread: shadow.spread * scale,
                        color: color(shadow.color, opacity),
                        inset: false,
                    };
                    match filled {
                        Some(radii) => effects.under.push(Item::Box {
                            rect: [x, y, w, h],
                            radii,
                            shadow: Some(cast),
                            knockout: !behind,
                            backdrop: 0.0,
                        }),
                        None => {
                            if shadow.spread != 0.0 {
                                self.notes.note(
                                    "shadow spread on a shape that is not a filled box: ignored",
                                );
                            }
                            effects.casts.push(cast);
                        }
                    }
                }
                Effect::InnerShadow(shadow) => match radii {
                    Some(radii) => effects.over.push(Item::Box {
                        rect: [x, y, w, h],
                        radii,
                        shadow: Some(Shadow {
                            x: shadow.offset[0] * scale,
                            y: shadow.offset[1] * scale,
                            blur: blur_sigma(shadow.radius) * scale * 2.0,
                            spread: shadow.spread * scale,
                            color: color(shadow.color, opacity),
                            inset: true,
                        }),
                        knockout: false,
                        backdrop: 0.0,
                    }),
                    None => self
                        .notes
                        .note("inner shadow on a shape that is not a box or circle: not drawn"),
                },
            }
        }
        // What is behind the layer is blurred before the layer's shadows fall on it.
        backdrops.append(&mut effects.under);
        effects.under = backdrops;
        effects
    }
}
