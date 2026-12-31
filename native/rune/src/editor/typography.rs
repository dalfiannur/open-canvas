//! A text's own style in the properties panel: its family and weight, its alignment, its line
//! height, and its letter spacing.

use std::collections::BTreeSet;

use open_pencil_native_model::{
    document::Layer,
    history::Property,
    text::{AUTO, Align, Font, LineHeight, Look, Spacing, VerticalAlign, style_name, weights},
};
use rune::{El, col, row};
use rune_kit_core::{Combobox, ComboboxOption, ComboboxState, NumberFieldState, SegmentedControl};

use super::{
    Editor,
    inspector::{CONTENT, number},
};

const ALIGNS: [(&str, Align); 3] = [
    ("Left", Align::Left),
    ("Center", Align::Center),
    ("Right", Align::Right),
];
const VERTICALS: [(&str, VerticalAlign); 3] = [
    ("Top", VerticalAlign::Top),
    ("Middle", VerticalAlign::Center),
    ("Bottom", VerticalAlign::Bottom),
];

#[derive(Default)]
pub(super) struct TypeFields {
    /// The pickers, which stay open while the panel is filled again.
    family: ComboboxState,
    style: ComboboxState,
    /// The line height in pixels, empty where it follows the font.
    line: NumberFieldState,
    spacing: NumberFieldState,
}

impl TypeFields {
    /// The fields of `layer`, its pickers as `previous` had them.
    pub(super) fn new(layer: Option<&Layer>, previous: &Self) -> Self {
        let text = layer.and_then(|layer| layer.text.as_ref());
        let line = text.and_then(|text| match text.line_height {
            Some(LineHeight::Pixels(height)) => Some(f64::from(height)),
            _ => None,
        });
        Self {
            family: previous.family.clone(),
            style: previous.style.clone(),
            line: NumberFieldState::new(line),
            spacing: NumberFieldState::new(text.map(|text| match text.letter_spacing {
                Spacing::Pixels(value) | Spacing::Percent(value) => f64::from(value),
            })),
        }
    }
}

/// A style as the picker knows it: its weight, and `i` for a slanted one.
fn style_id(weight: f32, italic: bool) -> String {
    format!("{weight:.0}{}", if italic { "i" } else { "" })
}

impl Editor {
    /// Changes the selected text's own style, as a step of its own where `chosen`.
    fn restyle(&mut self, chosen: bool, change: impl FnOnce(&mut Look)) {
        let Some(text) = self.selected_layer().and_then(|layer| layer.text.as_ref()) else {
            return;
        };
        let mut look = text.look();
        change(&mut look);
        if chosen {
            self.history.seal();
        }
        self.edit(|_| Property::Look(Box::new(look)));
        if chosen {
            self.history.seal();
        }
        // A text that sizes to its characters changes with how they are set.
        self.inspect_geometry();
        self.rebuild();
    }

    /// The families to choose from: Inter, those of this machine, and those the document names.
    fn families(&self) -> Vec<ComboboxOption> {
        fn named(layers: &[Layer], found: &mut BTreeSet<String>) {
            for layer in layers {
                if let Some(text) = &layer.text
                    && !text.font.family.is_empty()
                {
                    found.insert(text.font.family.clone());
                }
                named(&layer.children, found);
            }
        }
        let mut families: BTreeSet<String> = rune::text::installed_families()
            .iter()
            .map(|family| family.name().to_owned())
            .collect();
        families.insert("Inter".to_owned());
        for page in self.document.iter().flat_map(|document| &document.pages) {
            named(&page.layers, &mut families);
        }
        families
            .into_iter()
            .map(|family| ComboboxOption::new(family.clone(), family))
            .collect()
    }

    fn line_field(&self, font_line: Option<LineHeight>) -> El {
        // A share of the font's own line height other than all of it is shown, not typed.
        let unset = match font_line {
            Some(LineHeight::OfFont(percent)) if (percent - 100.0).abs() > f32::EPSILON => {
                format!("{percent:.0}%")
            }
            _ => "Auto".to_owned(),
        };
        number("Line", &self.inspector.typography.line)
            .label("Line height")
            .placeholder(unset)
            .min(0.0)
            .on_edit(|editor: &mut Self| &mut editor.inspector.typography.line)
            // Typed, a height holds only once it is whole.
            .on_commit(|editor: &mut Self, value| {
                #[expect(clippy::cast_possible_truncation, reason = "line heights are small")]
                let line = value.map_or(AUTO, |height| LineHeight::Pixels(height as f32));
                let held = editor
                    .selected_layer()
                    .and_then(|layer| layer.text.as_ref())
                    .and_then(|text| text.line_height);
                // Nothing to set where the field was only passed through.
                if value.is_some() || matches!(held, Some(LineHeight::Pixels(_))) {
                    editor.restyle(true, |look| look.line_height = Some(line));
                }
            })
            .build(&self.kit)
            .key("line-height")
    }

    /// The text's font, alignment, and spacing added to the panel.
    pub(super) fn type_rows(&self, layer: &Layer, panel: El, overlays: &mut Vec<El>) -> El {
        let Some(text) = &layer.text else {
            return panel;
        };
        let (kit, fields) = (&self.kit, &self.inspector.typography);
        let family = if text.font.family.is_empty() {
            "Inter"
        } else {
            &text.font.family
        };
        // Listed only while open: a machine has hundreds.
        let families = if fields.family.is_open() {
            self.families()
        } else {
            Vec::new()
        };
        let family_picker = Combobox::new(
            "text-family",
            &fields.family,
            &families,
            |editor: &mut Self| &mut editor.inspector.typography.family,
        )
        .label("Font")
        .current(Some(family))
        .current_label(Some(family))
        .width(CONTENT)
        .on_choose(|editor: &mut Self, chosen, _| {
            let family = chosen.to_owned();
            editor.restyle(true, |look| {
                let font = Font {
                    family,
                    ..look.font.clone()
                };
                look.set_font(font);
            });
        })
        .build(kit, overlays);

        let styles: Vec<ComboboxOption> = [false, true]
            .into_iter()
            .flat_map(|italic| {
                weights().map(move |weight| {
                    let font = Font {
                        family: family.to_owned(),
                        weight,
                        italic,
                    };
                    ComboboxOption::new(style_id(weight, italic), style_name(&font))
                })
            })
            .collect();
        let now = style_id(text.font.weight, text.font.italic);
        let style_picker =
            Combobox::new("text-style", &fields.style, &styles, |editor: &mut Self| {
                &mut editor.inspector.typography.style
            })
            .label("Style")
            .current(Some(&now))
            .width(CONTENT)
            .on_choose(|editor: &mut Self, chosen, _| {
                let italic = chosen.ends_with('i');
                let Ok(weight) = chosen.trim_end_matches('i').parse::<f32>() else {
                    return;
                };
                editor.restyle(true, |look| {
                    let font = Font {
                        weight,
                        italic,
                        ..look.font.clone()
                    };
                    look.set_font(font);
                });
            })
            .build(kit, overlays);

        let labels = ALIGNS.map(|(name, _)| name);
        let align = SegmentedControl::new(
            &labels,
            ALIGNS.iter().position(|&(_, align)| align == text.align),
        )
        .label("Text alignment")
        .width(Some(CONTENT))
        .key("text-align")
        .on_pick(|editor: &mut Self, at, _| {
            editor.restyle(true, |look| look.align = ALIGNS[at].1);
        });
        let labels = VERTICALS.map(|(name, _)| name);
        let vertical = SegmentedControl::new(
            &labels,
            VERTICALS
                .iter()
                .position(|&(_, align)| align == text.vertical_align),
        )
        .label("Vertical alignment")
        .width(Some(CONTENT))
        .key("text-vertical")
        .on_pick(|editor: &mut Self, at, _| {
            editor.restyle(true, |look| look.vertical_align = VERTICALS[at].1);
        });
        // In the unit the layer states it in, which a typed value keeps.
        let percent = matches!(text.letter_spacing, Spacing::Percent(_));
        let spacing = number("Spacing", &fields.spacing)
            .label("Letter spacing")
            .suffix(if percent { "%" } else { "" })
            .on_edit(|editor: &mut Self| &mut editor.inspector.typography.spacing)
            .on_change(|editor: &mut Self, value| {
                if let Some(value) = value {
                    #[expect(clippy::cast_possible_truncation, reason = "spacings are small")]
                    let value = value as f32;
                    editor.restyle(false, |look| {
                        look.letter_spacing = match look.letter_spacing {
                            Spacing::Pixels(_) => Spacing::Pixels(value),
                            Spacing::Percent(_) => Spacing::Percent(value),
                        };
                    });
                }
            });

        panel.child(
            col()
                .key("typography")
                .gap(6.0)
                .child(family_picker)
                .child(style_picker)
                .child(
                    row()
                        .gap(8.0)
                        .child(self.line_field(text.line_height))
                        .child(spacing.build(kit).key("letter-spacing")),
                )
                .child(align.build(kit))
                .child(vertical.build(kit)),
        )
    }
}
