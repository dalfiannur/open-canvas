//! The `Effects` section: the selected layer's shadows and blurs, added, removed, and set in a
//! popover beside the panel.

use open_pencil_native_model::{
    document::Layer,
    history::{Property, effect_entries},
    paint::{Effect, Rgba, Shadow},
};
use rune::{El, col, icon, row};
use rune_kit_core::{NumberField, NumberFieldState, SegmentedControl};

use super::{
    Editor,
    chrome::{icon_button, words},
    icons,
    inspector::{CONTENT, Picked, WIDE, number, pair, section},
};

/// The effect a `+` adds, as Figma's: a soft shadow just below the layer.
const ADDED: Effect = Effect::DropShadow {
    shadow: Shadow {
        offset: [0.0, 4.0],
        radius: 4.0,
        spread: 0.0,
        color: Rgba([0.0, 0.0, 0.0, 0.25]),
    },
    behind: false,
};

/// The kinds of effect, as their buttons name them and as the list does.
const KINDS: [(&str, &str); 4] = [
    ("Drop", "Drop shadow"),
    ("Inner", "Inner shadow"),
    ("Blur", "Layer blur"),
    ("Back", "Background blur"),
];

fn kind(effect: Effect) -> usize {
    match effect {
        Effect::DropShadow { .. } => 0,
        Effect::InnerShadow(_) => 1,
        Effect::LayerBlur(_) => 2,
        Effect::BackgroundBlur(_) => 3,
    }
}

pub(super) fn shadow_of(effect: Effect) -> Option<Shadow> {
    match effect {
        Effect::DropShadow { shadow, .. } | Effect::InnerShadow(shadow) => Some(shadow),
        Effect::LayerBlur(_) | Effect::BackgroundBlur(_) => None,
    }
}

fn radius_of(effect: Effect) -> f32 {
    match effect {
        Effect::DropShadow { shadow, .. } | Effect::InnerShadow(shadow) => shadow.radius,
        Effect::LayerBlur(radius) | Effect::BackgroundBlur(radius) => radius,
    }
}

/// `effect` of another kind, keeping what both kinds have.
fn of_kind(effect: Effect, kind: usize) -> Effect {
    let shadow = shadow_of(effect)
        .or_else(|| shadow_of(ADDED))
        .map(|cast| Shadow {
            radius: radius_of(effect),
            ..cast
        });
    match (kind, shadow) {
        (0, Some(shadow)) => Effect::DropShadow {
            shadow,
            behind: false,
        },
        (1, Some(shadow)) => Effect::InnerShadow(shadow),
        (2, _) => Effect::LayerBlur(radius_of(effect)),
        (3, _) => Effect::BackgroundBlur(radius_of(effect)),
        _ => effect,
    }
}

pub(super) fn with_shadow(effect: Effect, change: impl FnOnce(&mut Shadow)) -> Effect {
    let mut effect = effect;
    match &mut effect {
        Effect::DropShadow { shadow, .. } | Effect::InnerShadow(shadow) => change(shadow),
        Effect::LayerBlur(_) | Effect::BackgroundBlur(_) => {}
    }
    effect
}

/// A number of the open effect.
#[derive(Debug, Clone, Copy)]
enum Measure {
    X,
    Y,
    Blur,
    Spread,
}

/// Which effect is open, and what its fields hold.
#[derive(Default)]
pub(super) struct EffectFields {
    pub(super) open: Option<usize>,
    fields: [NumberFieldState; 4],
}

impl Editor {
    /// The selected layer's effect at `index` among all of them, those switched off too.
    pub(super) fn effect(&self, index: usize) -> Option<Effect> {
        let entries = effect_entries(self.selected_layer()?);
        entries.get(index).map(|&(effect, _)| effect)
    }

    /// Gives the selected layer these effects, each shown or not.
    fn set_effects(&mut self, change: impl FnOnce(&mut Vec<(Effect, bool)>)) {
        let Some(mut effects) = self.selected_layer().map(effect_entries) else {
            return;
        };
        change(&mut effects);
        self.edit(|_| Property::Effects(effects));
    }

    /// Changes the effect at `index`.
    pub(super) fn set_effect(&mut self, index: usize, change: impl FnOnce(Effect) -> Effect) {
        self.set_effects(|effects| {
            if let Some((effect, _)) = effects.get_mut(index) {
                *effect = change(*effect);
            }
        });
    }

    /// Opens the settings of the effect at `index`, or closes them where they are open.
    fn toggle_effect(&mut self, index: usize) {
        if self.inspector.effects.open == Some(index) {
            self.inspector.effects.open = None;
            self.inspector.picker = None;
        } else {
            self.open_effect(index);
        }
    }

    fn open_effect(&mut self, index: usize) {
        let Some(effect) = self.effect(index) else {
            return;
        };
        let cast = shadow_of(effect);
        let [x, y] = cast.map_or([0.0; 2], |cast| cast.offset);
        let spread = cast.map_or(0.0, |cast| cast.spread);
        self.inspector.effects = EffectFields {
            open: Some(index),
            fields: [x, y, radius_of(effect), spread]
                .map(|value| NumberFieldState::new(Some(f64::from(value)))),
        };
        self.inspector.picker = None;
        if let Some(cast) = cast {
            self.show_color(Picked::Shadow(index), cast.color);
        }
    }

    /// Adds a drop shadow over the selected layer's effects, and opens it.
    fn add_effect(&mut self) {
        let Some(index) = self
            .selected_layer()
            .map(|layer| effect_entries(layer).len())
        else {
            return;
        };
        self.history.seal();
        self.set_effects(|effects| effects.push((ADDED, true)));
        self.history.seal();
        self.inspect();
        self.open_effect(index);
    }

    fn show_effect(&mut self, index: usize, shown: bool) {
        self.history.seal();
        self.set_effects(|effects| {
            if let Some(effect) = effects.get_mut(index) {
                effect.1 = shown;
            }
        });
        self.history.seal();
        self.inspect();
    }

    fn remove_effect(&mut self, index: usize) {
        self.history.seal();
        self.set_effects(|effects| {
            if index < effects.len() {
                effects.remove(index);
            }
        });
        self.history.seal();
        self.inspect();
    }

    fn set_effect_kind(&mut self, index: usize, kind: usize) {
        self.history.seal();
        self.set_effect(index, |effect| of_kind(effect, kind));
        self.history.seal();
        self.open_effect(index);
    }

    fn effect_field(&self, index: usize, measure: Measure) -> NumberField {
        let at = measure as usize;
        let (prefix, name) = match measure {
            Measure::X => ("X", "Shadow x"),
            Measure::Y => ("Y", "Shadow y"),
            Measure::Blur => ("Blur", "Blur radius"),
            Measure::Spread => ("Spread", "Shadow spread"),
        };
        let field = number(prefix, &self.inspector.effects.fields[at])
            .label(name)
            .on_edit(move |editor: &mut Self| &mut editor.inspector.effects.fields[at])
            .on_change(move |editor: &mut Self, value| {
                if let Some(value) = value {
                    editor.measure_effect(index, measure, value);
                }
            });
        match measure {
            Measure::Blur => field.min(0.0),
            Measure::X | Measure::Y | Measure::Spread => field,
        }
    }

    #[expect(
        clippy::cast_possible_truncation,
        reason = "a layer's measures are f32"
    )]
    fn measure_effect(&mut self, index: usize, measure: Measure, value: f64) {
        let value = value as f32;
        self.set_effect(index, |effect| match measure {
            Measure::X => with_shadow(effect, |cast| cast.offset[0] = value),
            Measure::Y => with_shadow(effect, |cast| cast.offset[1] = value),
            Measure::Spread => with_shadow(effect, |cast| cast.spread = value),
            Measure::Blur => match effect {
                Effect::LayerBlur(_) => Effect::LayerBlur(value.max(0.0)),
                Effect::BackgroundBlur(_) => Effect::BackgroundBlur(value.max(0.0)),
                shadow => with_shadow(shadow, |cast| cast.radius = value.max(0.0)),
            },
        });
    }

    fn effect_settings(&self, index: usize, effect: Effect) -> El {
        let labels = KINDS.map(|(short, _)| short);
        let kinds = SegmentedControl::new(&labels, Some(kind(effect)))
            .label("Effect kind")
            .width(Some(WIDE))
            .on_pick(move |editor: &mut Self, picked, _| editor.set_effect_kind(index, picked));
        let field = |measure: Measure, key: &str| {
            self.effect_field(index, measure).build(self.kit()).key(key)
        };
        let mut settings = col()
            .key(format!("effect-settings-{index}"))
            .gap(6.0)
            .child(kinds.build(self.kit()).key("effect-kind"));
        if shadow_of(effect).is_none() {
            return settings.child(field(Measure::Blur, "effect-blur"));
        }
        settings = settings
            .child(pair(
                field(Measure::X, "effect-x"),
                field(Measure::Y, "effect-y"),
                None,
            ))
            .child(pair(
                field(Measure::Blur, "effect-blur"),
                field(Measure::Spread, "effect-spread"),
                None,
            ));
        self.color_picker("Shadow", settings)
    }

    /// The `Effects` section of `layer`, the bottom effect first.
    pub(super) fn effect_section(&self, layer: &Layer, overlays: &mut Vec<El>) -> El {
        let t = self.tokens();
        let styles = self.dummy(&icons::STYLES, "Effect styles", "Styles");
        let add = icon_button(self, &icons::PLUS, "Add Effect", false)
            .on_press(|editor: &mut Self| editor.add_effect());
        let mut body = Vec::new();
        for (index, (effect, shown)) in effect_entries(layer).into_iter().enumerate() {
            let named = KINDS[kind(effect)].1;
            let opened = self.inspector.effects.open == Some(index);
            let open = row()
                .key(format!("effect-{index}"))
                .w(CONTENT - 24.0)
                .h(24.0)
                .px(4.0)
                .gap(8.0)
                .radius(5.0)
                .center_y()
                .fill(if opened { t.toggled } else { t.field })
                .label(format!("{named} settings"))
                .on_press(move |editor: &mut Self| editor.toggle_effect(index))
                .child(icon(&icons::STYLES, 16.0).color(t.muted))
                .child(words(named, if shown { t.text } else { t.faint }))
                .child(rune::el().grow(1.0))
                .child(icon(&icons::CHEVRON, 14.0).color(t.muted));
            let (glyph, does) = if shown {
                (&icons::EYE, "Hide")
            } else {
                (&icons::EYE_OFF, "Show")
            };
            let eye = icon_button(self, glyph, &format!("{does} Effect {index}"), false)
                .on_press(move |editor: &mut Self| editor.show_effect(index, !shown));
            let remove = icon_button(
                self,
                &icons::MINUS,
                &format!("Remove Effect {index}"),
                false,
            )
            .on_press(move |editor: &mut Self| editor.remove_effect(index));
            body.push(
                row()
                    .key(format!("effect-row-{index}"))
                    .center_y()
                    .child(open)
                    .child(eye)
                    .child(remove),
            );
            if opened {
                let settings = col().w_full().child(self.effect_settings(index, effect));
                self.floating(
                    "effect-popover",
                    format!("effect-{index}"),
                    settings,
                    |editor| {
                        editor.inspector.effects.open = None;
                        editor.inspector.picker = None;
                    },
                    overlays,
                );
            }
        }
        section(self, "Effects", vec![styles, add], body)
    }
}
