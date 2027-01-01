//! Color and text styles: the row a fill, stroke, or text that follows one shows, the picker that
//! applies and makes them, and what edits, makes, and deletes one.

mod list;

use open_pencil_native_model::{
    document::{Document, Layer},
    history::History,
    layout::Measure,
    paint::{Fill, Rgba},
    styles::{Style, StyleKind, StyleSlot},
    text::{AUTO, LineHeight, Spacing, TextStyle},
};
use rune::{El, ScrollSpec, TextEdit, Tx, col, el, icon, row, text_input};
use rune_kit_core::{ComboboxState, Hsv, NumberFieldState};

use super::{
    Editor,
    chrome::{icon_button, title, words},
    icons,
    inspector::{CONTENT, Picked, label},
};
use crate::scene::TextMeasure;

/// The most a list of styles takes before it scrolls.
const PICKER_HEIGHT: f32 = 320.0;

/// What the style picker and popover hold.
#[derive(Default)]
pub(super) struct StylePanel {
    /// The part of the selected layer the open picker gives a style.
    pub(super) picking: Option<StyleSlot>,
    search: TextEdit,
    /// The name typed for a new style of the picker's kind.
    naming: Option<TextEdit>,
    /// The style the popover edits, and its fields.
    pub(super) editing: Option<u64>,
    name: TextEdit,
    family: ComboboxState,
    weight: ComboboxState,
    size: NumberFieldState,
    line: NumberFieldState,
    spacing: NumberFieldState,
}

fn section_of(slot: StyleSlot) -> &'static str {
    match slot {
        StyleSlot::Fill => "Fill",
        StyleSlot::Stroke => "Stroke",
        StyleSlot::Text => "Typography",
        StyleSlot::Effect => "Effects",
        StyleSlot::Grid => "Layout guide",
    }
}

fn button_of(slot: StyleSlot) -> &'static str {
    match slot {
        StyleSlot::Fill => "Fill styles",
        StyleSlot::Stroke => "Stroke styles",
        StyleSlot::Text => "Text styles",
        StyleSlot::Effect => "Effect styles",
        StyleSlot::Grid => "Layout guide styles",
    }
}

/// A text style's size and line height, as Figma writes them beside its name.
fn measures(text: &TextStyle) -> String {
    let line = match text.line_height.unwrap_or(AUTO) {
        LineHeight::Pixels(height) => format!("{height:.0}"),
        LineHeight::OfFont(percent) if (percent - 100.0).abs() < f32::EPSILON => "Auto".into(),
        LineHeight::OfFont(percent) => format!("{percent:.0}%"),
    };
    format!("{:.0}/{line}", text.size)
}

/// What stands before a style's name: its color, `Ag` for a text, or an effect's mark.
fn preview(editor: &Editor, style: &Style) -> El {
    let t = editor.tokens();
    match style.kind {
        StyleKind::Paint => {
            let color = style
                .paints
                .iter()
                .rev()
                .find(|entry| entry.shown)
                .map_or(Rgba([0.0; 4]), |entry| entry.fill.representative());
            let Rgba([r, g, b, a]) = color;
            let mut shown = Hsv::from_srgb([r, g, b]).to_color();
            shown.a = a;
            el().size(16.0, 16.0)
                .radius(8.0)
                .border(1.0, t.border)
                .fill(shown)
        }
        StyleKind::Text => row().size(16.0, 16.0).center().child(words("Ag", t.text)),
        StyleKind::Effect => row()
            .size(16.0, 16.0)
            .center()
            .child(icon(&icons::DROPLET, 14.0).color(t.muted)),
        StyleKind::Grid => row()
            .size(16.0, 16.0)
            .center()
            .child(icon(&icons::SQUARES, 16.0).color(t.muted)),
    }
}

impl Editor {
    /// The style the selected layer's `slot` follows.
    pub(super) fn followed_style(&self, layer: &Layer, slot: StyleSlot) -> Option<&Style> {
        self.document.as_ref()?.style(layer.styles.get(slot)?)
    }

    /// Opens or closes the picker of a part of the selected layer.
    fn pick_style(&mut self, slot: StyleSlot) {
        self.inspector.picker = None;
        self.styles.naming = None;
        self.styles.search = TextEdit::default();
        self.styles.picking = (self.styles.picking != Some(slot)).then_some(slot);
    }

    /// The button of a section's header that opens its style picker.
    pub(super) fn style_button(&self, slot: StyleSlot, overlays: &mut Vec<El>) -> El {
        let open = self.styles.picking == Some(slot);
        if open {
            self.style_picker(slot, overlays);
        }
        icon_button(self, &icons::STYLES, button_of(slot), open)
            .on_press(move |editor: &mut Self| editor.pick_style(slot))
    }

    /// The row that stands for the values of a followed style, and takes the layer off it.
    pub(super) fn style_row(&self, slot: StyleSlot, style: &Style) -> El {
        let t = self.tokens();
        let section = section_of(slot);
        let mut entry = row()
            .key(format!("{section}-style"))
            .w(CONTENT)
            .h(24.0)
            .px(4.0)
            .gap(8.0)
            .radius(5.0)
            .center_y()
            .fill(t.field)
            .label(format!("{section} style {}", style.name))
            .on_press(move |editor: &mut Self| editor.pick_style(slot))
            .child(preview(self, style))
            .child(words(style.name.clone(), t.text).truncate())
            .child(el().grow(1.0));
        if let Some(text) = &style.text {
            entry = entry.child(words(measures(text), t.muted));
        }
        let detach = format!("Detach {section} style");
        row().gap(0.0).center_y().child(entry).child(
            icon_button(self, &icons::UNLINK, &detach, false)
                .on_press(move |editor: &mut Self| editor.follow_style(slot, None)),
        )
    }

    /// Has the selected layer's `slot` follow a style, or none.
    pub(super) fn follow_style(&mut self, slot: StyleSlot, style: Option<u64>) {
        self.styles.picking = None;
        let (Some(id), page) = (self.selected(), self.page) else {
            return;
        };
        let changed = self.style_history(|history, pages, measure| {
            history.link(pages, page, &[id], slot, style, measure)
        });
        if changed {
            self.refresh(id);
        }
        self.inspect();
    }

    /// Records what `change` does to the pages with the history, and draws it.
    fn style_history(
        &mut self,
        change: impl FnOnce(
            &mut History,
            &mut Vec<open_pencil_native_model::document::Page>,
            &mut dyn Measure,
        ) -> bool,
    ) -> bool {
        let Some(document) = &mut self.document else {
            return false;
        };
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        let changed = change(&mut self.history, &mut document.pages, &mut measure);
        if changed {
            self.edited();
            self.rasters.clear();
        }
        changed
    }

    /// Makes a style of the selected layer's `slot`, named as typed, and has the layer follow it.
    fn create_style_of_layer(&mut self, slot: StyleSlot) {
        let name = self
            .styles
            .naming
            .take()
            .map(|edit| edit.text.trim().to_owned())
            .unwrap_or_default();
        self.styles.picking = None;
        let (Some(id), page) = (self.selected(), self.page) else {
            return;
        };
        if name.is_empty() {
            return;
        }
        self.stop_writing();
        let Some(document) = &mut self.document else {
            return;
        };
        let style = match document.create_style(&name, slot, Some((page, id))) {
            Ok(style) => style,
            Err(error) => {
                self.notice = Some(format!("Style not made: {error}"));
                return;
            }
        };
        self.history.seal();
        let mark = self.history.mark();
        self.history.add_style(&mut document.pages, style);
        let linked = self.style_history(|history, pages, measure| {
            history.link(pages, page, &[id], slot, Some(style), measure)
        });
        // Made and followed, one step.
        self.history.join(mark, false);
        self.history.seal();
        if !linked {
            self.edited();
        }
        self.refresh(id);
        self.inspect();
    }

    /// Adds a plain style of the file's own, named apart from the others, and opens it.
    pub(super) fn add_style(&mut self, slot: StyleSlot) {
        self.chrome.popup = None;
        self.stop_writing();
        let Some(document) = &mut self.document else {
            return;
        };
        let kind = match slot.kind() {
            StyleKind::Text => "Text style",
            StyleKind::Paint => "Color style",
            StyleKind::Effect => "Effect style",
            StyleKind::Grid => "Layout guide style",
        };
        let named = |name: &str| document.styles().any(|style| style.name == name);
        let mut number = 1;
        while named(&format!("{kind} {number}")) {
            number += 1;
        }
        let name = format!("{kind} {number}");
        match document.create_style(&name, slot, None) {
            Ok(style) => {
                self.history.seal();
                self.history.add_style(&mut document.pages, style);
                self.history.seal();
                self.edited();
                self.open_style(style);
            }
            Err(error) => self.notice = Some(format!("Style not made: {error}")),
        }
    }

    /// Opens the popover of a style, or closes it.
    pub(super) fn open_style(&mut self, guid: u64) {
        self.chrome.popup = None;
        self.close_effect();
        self.close_grid();
        if self.styles.editing == Some(guid) {
            self.styles.editing = None;
            return;
        }
        let Some(style) = self.document.as_ref().and_then(|doc| doc.style(guid)) else {
            return;
        };
        let color = match style.paints.first().map(|entry| &entry.fill) {
            Some(&Fill::Solid(color)) => Some(color),
            _ => None,
        };
        let text = style.text.as_ref();
        let line = text.and_then(|text| match text.line_height {
            Some(LineHeight::Pixels(height)) => Some(f64::from(height)),
            _ => None,
        });
        self.styles.name = TextEdit::new(style.name.as_str());
        self.styles.size = NumberFieldState::new(text.map(|text| f64::from(text.size)));
        self.styles.line = NumberFieldState::new(line);
        self.styles.spacing = NumberFieldState::new(text.map(|text| match text.letter_spacing {
            Spacing::Pixels(value) | Spacing::Percent(value) => f64::from(value),
        }));
        self.styles.editing = Some(guid);
        if let Some(color) = color {
            self.show_color(Picked::Style(guid), color);
        }
    }

    fn close_style(&mut self) {
        self.styles.editing = None;
        if self.inspector.effects.style.is_some() {
            self.close_effect();
        }
        if self.inspector.grids.style.is_some() {
            self.close_grid();
        }
        if matches!(self.inspector.picker, Some((Picked::Style(_), _))) {
            self.inspector.picker = None;
        }
        self.history.seal();
    }

    /// Gives a style other values, which every layer that follows it takes, as a step of its
    /// own where `chosen`.
    pub(super) fn edit_style(&mut self, chosen: bool, guid: u64, change: impl FnOnce(&mut Style)) {
        let Some(style) = self.document.as_ref().and_then(|doc| doc.style(guid)) else {
            return;
        };
        let mut style = style.clone();
        change(&mut style);
        if chosen {
            self.history.seal();
        }
        let changed = self
            .style_history(|history, pages, measure| history.edit_style(pages, &style, measure));
        if chosen {
            self.history.seal();
        }
        if changed {
            if let Some(id) = self.selected() {
                self.refresh(id);
                self.inspect_geometry();
            }
            self.rebuild();
        }
    }

    fn rename_style(&mut self, guid: u64) {
        let name = self.styles.name.text.trim().to_owned();
        if !name.is_empty() {
            self.edit_style(true, guid, |style| style.name = name);
        }
    }

    fn delete_style(&mut self, guid: u64) {
        self.chrome.popup = None;
        self.close_style();
        self.edit_style(true, guid, |style| style.removed = true);
    }

    /// Sets a text style in other settings.
    fn retype(&mut self, chosen: bool, guid: u64, change: impl FnOnce(&mut TextStyle)) {
        self.edit_style(chosen, guid, |style| {
            if let Some(text) = &mut style.text {
                change(text);
            }
        });
    }

    /// One row of a style's name under its folder.
    fn named_row(&self, style: &Style, key: String) -> El {
        let t = self.tokens();
        let (folder, name) = style.folder_and_name();
        let mut entry = row()
            .key(key)
            .w_full()
            .h(28.0)
            .px(8.0)
            .gap(8.0)
            .radius(5.0)
            .center_y()
            .hover(t.hover)
            .label(style.name.as_str())
            .child(preview(self, style))
            .child(words(name, t.text).truncate())
            .child(el().grow(1.0));
        if let Some(text) = &style.text {
            entry = entry.child(words(measures(text), t.muted));
        }
        if folder.is_empty() {
            entry
        } else {
            entry.pl(20.0)
        }
    }

    /// Rows of styles, those of one folder under its name.
    fn foldered(&self, styles: &[&Style], rows: &mut Vec<El>, entry: impl Fn(&Style) -> El) {
        let t = self.tokens();
        let mut folders: Vec<&str> = Vec::new();
        for style in styles {
            let folder = style.folder_and_name().0;
            if !folders.contains(&folder) {
                folders.push(folder);
            }
        }
        for folder in folders {
            if !folder.is_empty() {
                rows.push(
                    row()
                        .w_full()
                        .h(24.0)
                        .px(8.0)
                        .center_y()
                        .child(words(folder, t.muted)),
                );
            }
            rows.extend(
                styles
                    .iter()
                    .filter(|style| style.folder_and_name().0 == folder)
                    .map(|style| entry(style)),
            );
        }
    }

    /// The styles of a kind the file has of its own, whose name holds `sought`.
    fn listed(&self, kind: StyleKind, sought: &str) -> Vec<&Style> {
        let sought = sought.to_lowercase();
        self.document
            .iter()
            .flat_map(Document::styles)
            .filter(|style| {
                style.kind == kind && style.local && style.name.to_lowercase().contains(&sought)
            })
            .collect()
    }

    /// The popover that gives the selected layer a style, or makes one of it.
    fn style_picker(&self, slot: StyleSlot, overlays: &mut Vec<El>) {
        let t = self.tokens();
        let panel = &self.styles;
        // A stroke picks from the same color styles as a fill.
        let heading = match slot {
            StyleSlot::Fill | StyleSlot::Stroke => "Color styles",
            StyleSlot::Text | StyleSlot::Effect | StyleSlot::Grid => button_of(slot),
        };
        let header = row()
            .w_full()
            .h(24.0)
            .center_y()
            .child(title(heading, t.text))
            .child(el().grow(1.0))
            .child(
                icon_button(self, &icons::PLUS, "New style", panel.naming.is_some()).on_press(
                    |editor: &mut Self, tx: &mut Tx| {
                        editor.styles.naming = Some(TextEdit::default());
                        tx.focus("style-new-name", false);
                    },
                ),
            );
        let mut body = col().w_full().gap(8.0).child(header);
        if let Some(naming) = &panel.naming {
            body = body.child(
                row()
                    .w_full()
                    .h(24.0)
                    .px(8.0)
                    .radius(5.0)
                    .center_y()
                    .fill(t.field)
                    .child(
                        text_input(naming, self.kit().ty.ui_compact)
                            .key("style-new-name")
                            .label("Style name")
                            .placeholder("Style name", t.faint)
                            .color(t.text)
                            .w_full()
                            .on_edit(|editor: &mut Self| {
                                editor.styles.naming.get_or_insert_with(TextEdit::default)
                            })
                            .on_submit(move |editor: &mut Self, tx| {
                                tx.blur();
                                editor.create_style_of_layer(slot);
                            }),
                    ),
            );
        }
        body = body.child(
            row()
                .w_full()
                .h(24.0)
                .px(8.0)
                .gap(8.0)
                .radius(5.0)
                .center_y()
                .fill(t.field)
                .child(icon(&icons::SEARCH, 14.0).color(t.muted))
                .child(
                    text_input(&panel.search, self.kit().ty.ui_compact)
                        .key("style-search")
                        .label("Search styles")
                        .placeholder("Search", t.faint)
                        .color(t.text)
                        .w_full()
                        .on_edit(|editor: &mut Self| &mut editor.styles.search),
                ),
        );
        let followed = self.selected_layer().and_then(|l| l.styles.get(slot));
        let mut rows = Vec::new();
        let listed = self.listed(slot.kind(), &panel.search.text);
        self.foldered(&listed, &mut rows, |style| {
            let guid = style.guid;
            let mut entry = self
                .named_row(style, format!("pick-{guid}"))
                .on_press(move |editor: &mut Self| editor.follow_style(slot, Some(guid)));
            if followed == Some(guid) {
                entry = entry.fill(t.toggled);
            }
            entry
        });
        if listed.is_empty() {
            rows.push(label("No styles", self));
        }
        body = body.child(
            col()
                .key("style-list")
                .w_full()
                .max_h(PICKER_HEIGHT)
                .scroll(ScrollSpec::default())
                .children(rows),
        );
        self.floating(
            "style-picker",
            format!("section-{}", section_of(slot)),
            body,
            |editor| editor.styles.picking = None,
            overlays,
        );
    }
}
