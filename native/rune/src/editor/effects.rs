//! The `Effects` section: the selected layer's shadows and blurs, added, removed, and set in a
//! popover beside the panel. The popover of an effect style edits its effects the same way.

use open_pencil_native_model::{
    document::Layer,
    history::{Property, effect_entries},
    paint::{ADDED, Effect, Shadow},
    styles::StyleSlot,
};
use rune::{El, col, icon, row};
use rune_kit_core::{NumberField, NumberFieldState, SegmentedControl};

use super::{
    Editor,
    chrome::{icon_button, words},
    icons,
    inspector::{CONTENT, Picked, WIDE, number, pair, section},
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
    /// The effect style whose effects are set, in its popover; else the selected layer's.
    pub(super) style: Option<u64>,
    fields: [NumberFieldState; 4],
}

impl Editor {
    /// Every effect of what is edited, those switched off too.
    fn edited_effects(&self) -> Option<Vec<(Effect, bool)>> {
        match self.inspector.effects.style {
            Some(guid) => Some(self.document.as_ref()?.style(guid)?.effects.clone()),
            None => self.selected_layer().map(effect_entries),
        }
    }

    /// The effect at `index` among all of those edited.
    pub(super) fn effect(&self, index: usize) -> Option<Effect> {
        let entries = self.edited_effects()?;
        entries.get(index).map(|&(effect, _)| effect)
    }

    /// Gives what is edited these effects, each shown or not.
    fn set_effects(&mut self, change: impl FnOnce(&mut Vec<(Effect, bool)>)) {
        let Some(mut effects) = self.edited_effects() else {
            return;
        };
        change(&mut effects);
        match self.inspector.effects.style {
            Some(guid) => self.edit_style(false, guid, |style| style.effects = effects),
            None => self.edit(|_| Property::Effects(effects)),
        }
    }

    /// Changes the effect at `index`.
    pub(super) fn set_effect(&mut self, index: usize, change: impl FnOnce(Effect) -> Effect) {
        self.set_effects(|effects| {
            if let Some((effect, _)) = effects.get_mut(index) {
                *effect = change(*effect);
            }
        });
    }

    /// Adds, removes, or switches an effect of `style`, or of the selected layer, as a step of
    /// its own.
    fn step_effects(&mut self, style: Option<u64>, change: impl FnOnce(&mut Vec<(Effect, bool)>)) {
        if self.inspector.effects.style != style {
            self.close_effect();
            self.inspector.effects.style = style;
        }
        self.history.seal();
        self.set_effects(change);
        self.history.seal();
        // The layer's fields hold what was; a style's popover keeps none.
        if style.is_none() {
            self.inspect();
        }
    }

    pub(super) fn close_effect(&mut self) {
        self.inspector.effects = EffectFields::default();
        self.inspector.picker = None;
    }

    /// Opens the settings of the effect at `index`, or closes them where they are open.
    fn toggle_effect(&mut self, style: Option<u64>, index: usize) {
        let open =
            self.inspector.effects.style == style && self.inspector.effects.open == Some(index);
        self.close_effect();
        self.close_grid();
        if !open {
            self.open_effect(style, index);
        }
    }

    fn open_effect(&mut self, style: Option<u64>, index: usize) {
        self.inspector.effects.style = style;
        let Some(effect) = self.effect(index) else {
            return;
        };
        let cast = shadow_of(effect);
        let [x, y] = cast.map_or([0.0; 2], |cast| cast.offset);
        let spread = cast.map_or(0.0, |cast| cast.spread);
        self.inspector.effects = EffectFields {
            open: Some(index),
            style,
            fields: [x, y, radius_of(effect), spread]
                .map(|value| NumberFieldState::new(Some(f64::from(value)))),
        };
        self.inspector.picker = None;
        if let Some(cast) = cast {
            self.show_color(Picked::Shadow(index), cast.color);
        }
    }

    /// Adds a drop shadow over the effects, and opens it.
    pub(super) fn add_effect(&mut self, style: Option<u64>) {
        let index = match style {
            Some(guid) => self
                .document
                .as_ref()
                .and_then(|document| Some(document.style(guid)?.effects.len())),
            None => self
                .selected_layer()
                .map(|layer| effect_entries(layer).len()),
        };
        let Some(index) = index else {
            return;
        };
        self.close_grid();
        self.step_effects(style, |effects| effects.push((ADDED, true)));
        self.open_effect(style, index);
    }

    fn show_effect(&mut self, style: Option<u64>, index: usize, shown: bool) {
        self.step_effects(style, |effects| {
            if let Some(effect) = effects.get_mut(index) {
                effect.1 = shown;
            }
        });
    }

    fn remove_effect(&mut self, style: Option<u64>, index: usize) {
        self.close_effect();
        self.step_effects(style, |effects| {
            if index < effects.len() {
                effects.remove(index);
            }
        });
    }

    fn set_effect_kind(&mut self, index: usize, kind: usize) {
        let style = self.inspector.effects.style;
        self.history.seal();
        self.set_effect(index, |effect| of_kind(effect, kind));
        self.history.seal();
        self.open_effect(style, index);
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

    /// A row for each effect of `style`, or of the selected layer: its kind, whether it
    /// shows, and its removal. The layer's open one is set in a popover, a style's under its
    /// row.
    pub(super) fn effect_rows(
        &self,
        style: Option<u64>,
        entries: &[(Effect, bool)],
        overlays: &mut Vec<El>,
    ) -> Vec<El> {
        let t = self.tokens();
        let fields = &self.inspector.effects;
        let (key, named_as) = if style.is_some() {
            ("style-effect", "style effect")
        } else {
            ("effect", "Effect")
        };
        let mut body = Vec::new();
        for (index, &(effect, shown)) in entries.iter().enumerate() {
            let named = KINDS[kind(effect)].1;
            let opened = fields.style == style && fields.open == Some(index);
            let open = row()
                .key(format!("{key}-{index}"))
                .w(CONTENT - 24.0)
                .h(24.0)
                .px(4.0)
                .gap(8.0)
                .radius(5.0)
                .center_y()
                .fill(if opened { t.toggled } else { t.field })
                .label(format!("{named} settings"))
                .on_press(move |editor: &mut Self| editor.toggle_effect(style, index))
                .child(icon(&icons::STYLES, 16.0).color(t.muted))
                .child(words(named, if shown { t.text } else { t.faint }))
                .child(rune::el().grow(1.0))
                .child(icon(&icons::CHEVRON, 14.0).color(t.muted));
            let (glyph, does) = if shown {
                (&icons::EYE, "Hide")
            } else {
                (&icons::EYE_OFF, "Show")
            };
            let eye = icon_button(self, glyph, &format!("{does} {named_as} {index}"), false)
                .on_press(move |editor: &mut Self| editor.show_effect(style, index, !shown));
            let remove = icon_button(
                self,
                &icons::MINUS,
                &format!("Remove {named_as} {index}"),
                false,
            )
            .on_press(move |editor: &mut Self| editor.remove_effect(style, index));
            body.push(
                row()
                    .key(format!("{key}-row-{index}"))
                    .center_y()
                    .child(open)
                    .child(eye)
                    .child(remove),
            );
            if !opened {
                continue;
            }
            let settings = col().w_full().child(self.effect_settings(index, effect));
            if style.is_some() {
                body.push(settings);
            } else {
                self.floating(
                    "effect-popover",
                    format!("effect-{index}"),
                    settings,
                    Self::close_effect,
                    overlays,
                );
            }
        }
        body
    }

    /// The `Effects` section of `layer`, the bottom effect first.
    pub(super) fn effect_section(&self, layer: &Layer, overlays: &mut Vec<El>) -> El {
        let styles = self.style_button(StyleSlot::Effect, overlays);
        let add = icon_button(self, &icons::PLUS, "Add Effect", false)
            .on_press(|editor: &mut Self| editor.add_effect(None));
        // A followed style stands for the effects it gives.
        let body = match self.followed_style(layer, StyleSlot::Effect) {
            Some(style) => vec![self.style_row(StyleSlot::Effect, style)],
            None => self.effect_rows(None, &effect_entries(layer), overlays),
        };
        section(self, "Effects", vec![styles, add], body)
    }
}
