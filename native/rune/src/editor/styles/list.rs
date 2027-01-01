//! The file's list of styles, and the popover that edits one of them.

use open_pencil_native_model::{
    styles::{StyleKind, StyleSlot},
    text::{AUTO, Font, LineHeight, Spacing, TextStyle, style_name, weights},
};
use rune::{El, col, el, row, text_input};
use rune_kit_core::{Combobox, ComboboxOption, Menu, MenuItem, Placement};

use super::preview;
use crate::editor::{
    Editor,
    chrome::{Popup, icon_button, menu::Command, title},
    icons,
    inspector::{HALF, Picked, WIDE, label, number, pair, section},
};

/// The kinds of style the list groups them by, in Figma's order.
const KINDS: [(StyleKind, &str); 4] = [
    (StyleKind::Text, "Text styles"),
    (StyleKind::Paint, "Color styles"),
    (StyleKind::Effect, "Effect styles"),
    (StyleKind::Grid, "Layout guide styles"),
];

impl Editor {
    /// The `Styles` section of the file, shown with nothing selected.
    pub(in crate::editor) fn styles_section(&self, overlays: &mut Vec<El>) -> El {
        let add = self.dropdown(
            Popup::AddStyle,
            icon_button(self, &icons::PLUS, "Add style", false),
            &[
                (("Text style", "", Command::AddStyle(StyleSlot::Text)), None),
                (
                    ("Color style", "", Command::AddStyle(StyleSlot::Fill)),
                    None,
                ),
                (
                    ("Effect style", "", Command::AddStyle(StyleSlot::Effect)),
                    None,
                ),
                (
                    ("Layout guide style", "", Command::AddStyle(StyleSlot::Grid)),
                    None,
                ),
            ],
            Placement::BottomEnd,
            overlays,
        );
        let mut rows = Vec::new();
        for (kind, heading) in KINDS {
            let listed = self.listed(kind, "");
            if listed.is_empty() {
                continue;
            }
            rows.push(
                row()
                    .w_full()
                    .h(28.0)
                    .center_y()
                    .child(label(heading, self)),
            );
            self.foldered(&listed, &mut rows, |style| {
                let guid = style.guid;
                self.named_row(style, format!("style-{guid}"))
                    .on_press(move |editor: &mut Self| editor.open_style(guid))
                    .on_secondary_press(move |editor: &mut Self, press, _| {
                        editor.chrome.menu_at = [press.x, press.y];
                        editor.chrome.popup = Some(Popup::Style(guid));
                    })
            });
        }
        if let Some(popup @ Popup::Style(guid)) = self.chrome.popup {
            let [x, y] = self.chrome.menu_at;
            Menu::new("style-menu")
                .open(true)
                .min_width(160.0)
                .item(MenuItem::new("Edit style").key("edit-style").on_select(
                    move |editor: &mut Self| {
                        editor.styles.editing = None;
                        editor.open_style(guid);
                    },
                ))
                .item(
                    MenuItem::new("Delete style")
                        .key("delete-style")
                        .on_select(move |editor: &mut Self| editor.delete_style(guid)),
                )
                .at(x, y)
                .on_close(move |editor: &mut Self| {
                    if editor.chrome.popup == Some(popup) {
                        editor.chrome.popup = None;
                    }
                })
                .build_overlay(&self.menu_kit, overlays);
        }
        self.style_popover(overlays);
        let list = if rows.is_empty() {
            Vec::new()
        } else {
            vec![col().w_full().children(rows)]
        };
        section(self, "Styles", vec![add], list)
    }

    /// The popover that edits the style open, beside its row.
    fn style_popover(&self, overlays: &mut Vec<El>) {
        let t = self.tokens();
        let Some(style) = self
            .styles
            .editing
            .and_then(|guid| self.document.as_ref()?.style(guid))
            .filter(|style| !style.removed)
        else {
            return;
        };
        let guid = style.guid;
        let header = row()
            .w_full()
            .h(24.0)
            .gap(8.0)
            .center_y()
            .child(preview(self, style))
            .child(title("Edit style", t.text))
            .child(el().grow(1.0))
            .child(
                icon_button(self, &icons::MINUS, "Delete style", false)
                    .on_press(move |editor: &mut Self| editor.delete_style(guid)),
            );
        let name = row()
            .w_full()
            .h(24.0)
            .px(8.0)
            .radius(5.0)
            .center_y()
            .fill(t.field)
            .child(
                text_input(&self.styles.name, self.kit().ty.ui_compact)
                    .key("style-name")
                    .label("Style name")
                    .color(t.text)
                    .w_full()
                    .on_edit(|editor: &mut Self| &mut editor.styles.name)
                    .on_submit(move |editor: &mut Self, tx| {
                        tx.blur();
                        editor.rename_style(guid);
                    })
                    .on_focus_change(move |editor: &mut Self, focused, _| {
                        if !focused {
                            editor.rename_style(guid);
                        }
                    }),
            );
        let mut body = col().w_full().gap(8.0).child(header).child(name);
        if matches!(self.inspector.picker, Some((Picked::Style(open), _)) if open == guid) {
            body = self.color_picker("Style color", body);
        }
        if let Some(text) = &style.text {
            body = body.children(self.style_type_fields(guid, text, overlays));
        }
        if style.kind == StyleKind::Effect {
            let add = icon_button(self, &icons::PLUS, "Add style effect", false)
                .on_press(move |editor: &mut Self| editor.add_effect(Some(guid)));
            body = body
                .child(
                    row()
                        .w_full()
                        .h(24.0)
                        .center_y()
                        .child(label("Effects", self))
                        .child(el().grow(1.0))
                        .child(add),
                )
                .children(self.effect_rows(Some(guid), &style.effects, overlays));
        }
        if style.kind == StyleKind::Grid {
            let add = icon_button(self, &icons::PLUS, "Add style guide", false)
                .on_press(move |editor: &mut Self| editor.add_grid(Some(guid)));
            body = body
                .child(
                    row()
                        .w_full()
                        .h(24.0)
                        .center_y()
                        .child(label("Layout guides", self))
                        .child(el().grow(1.0))
                        .child(add),
                )
                .children(self.grid_rows(Some(guid), &style.grids, overlays));
        }
        self.floating(
            "style-editor",
            format!("style-{guid}"),
            body,
            Self::close_style,
            overlays,
        );
    }

    /// The font, size, and spacing of a text style.
    fn style_type_fields(&self, guid: u64, text: &TextStyle, overlays: &mut Vec<El>) -> Vec<El> {
        let kit = self.kit();
        let panel = &self.styles;
        let family = if text.font.family.is_empty() {
            "Inter"
        } else {
            &text.font.family
        };
        let families = if panel.family.is_open() {
            self.families()
        } else {
            Vec::new()
        };
        let family_picker = Combobox::new("style-family", &panel.family, &families, |editor| {
            let editor: &mut Self = editor;
            &mut editor.styles.family
        })
        .label("Font")
        .current(Some(family))
        .current_label(Some(family))
        .width(WIDE)
        .on_choose(move |editor: &mut Self, chosen, _| {
            let family = chosen.to_owned();
            editor.retype(true, guid, |text| {
                text.font = Font {
                    family,
                    ..text.font.clone()
                };
            });
        })
        .build(kit, overlays);
        let options: Vec<ComboboxOption> = [false, true]
            .into_iter()
            .flat_map(|italic| {
                weights().map(move |weight| {
                    let font = Font {
                        family: family.to_owned(),
                        weight,
                        italic,
                    };
                    ComboboxOption::new(
                        format!("{weight:.0}{}", if italic { "i" } else { "" }),
                        style_name(&font),
                    )
                })
            })
            .collect();
        let now = format!(
            "{:.0}{}",
            text.font.weight,
            if text.font.italic { "i" } else { "" }
        );
        let weight_picker = Combobox::new("style-weight", &panel.weight, &options, |editor| {
            let editor: &mut Self = editor;
            &mut editor.styles.weight
        })
        .label("Style")
        .current(Some(&now))
        .width(HALF)
        .on_choose(move |editor: &mut Self, chosen, _| {
            let italic = chosen.ends_with('i');
            let Ok(weight) = chosen.trim_end_matches('i').parse::<f32>() else {
                return;
            };
            editor.retype(true, guid, |text| {
                text.font.weight = weight;
                text.font.italic = italic;
            });
        })
        .build(kit, overlays);
        let size = number("Size", &panel.size)
            .label("Style size")
            .min(1.0)
            .on_edit(|editor: &mut Self| &mut editor.styles.size)
            .on_change(move |editor: &mut Self, value| {
                if let Some(value) = value {
                    #[expect(clippy::cast_possible_truncation, reason = "a size is small")]
                    editor.retype(false, guid, |text| text.size = value as f32);
                }
            })
            .build(kit)
            .key("style-size");
        let line = number("LH", &panel.line)
            .label("Style line height")
            .placeholder("Auto")
            .min(0.0)
            .on_edit(|editor: &mut Self| &mut editor.styles.line)
            .on_commit(move |editor: &mut Self, value| {
                #[expect(clippy::cast_possible_truncation, reason = "line heights are small")]
                let line = value.map_or(AUTO, |height| LineHeight::Pixels(height as f32));
                editor.retype(true, guid, |text| {
                    // Nothing to set where the field was only passed through.
                    if value.is_some() || matches!(text.line_height, Some(LineHeight::Pixels(_))) {
                        text.line_height = Some(line);
                    }
                });
            })
            .build(kit)
            .key("style-line-height");
        let percent = matches!(text.letter_spacing, Spacing::Percent(_));
        let spacing = number("LS", &panel.spacing)
            .label("Style letter spacing")
            .suffix(if percent { "%" } else { "" })
            .on_edit(|editor: &mut Self| &mut editor.styles.spacing)
            .on_change(move |editor: &mut Self, value| {
                if let Some(value) = value {
                    #[expect(clippy::cast_possible_truncation, reason = "spacings are small")]
                    let value = value as f32;
                    editor.retype(false, guid, |text| {
                        text.letter_spacing = match text.letter_spacing {
                            Spacing::Pixels(_) => Spacing::Pixels(value),
                            Spacing::Percent(_) => Spacing::Percent(value),
                        };
                    });
                }
            })
            .build(kit)
            .key("style-letter-spacing");
        vec![
            family_picker,
            pair(weight_picker, size, None),
            pair(line, spacing, None),
        ]
    }
}
