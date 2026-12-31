//! Component properties and variants in the panel: what an instance is set to, what a component
//! or a set defines, and which of a layer in one a property decides.

mod define;

use open_pencil_native_model::{
    document::{Document, Layer},
    history::History,
    layout::Measure,
    props::{PropKind, PropValue},
    remove::Refusal,
    variants::InstanceProps,
};
use rune::{El, TextEdit, el, icon, row, text_input};
use rune_kit_core::{MenuItem, Placement};

use super::{
    Editor,
    chrome::{Popup, words},
    icons,
    inspector::{label, section},
};
use crate::scene::TextMeasure;

/// The width of a property's name beside its value.
const NAMED: f32 = 88.0;

/// What the panel's property rows and popover hold.
#[derive(Default)]
pub(super) struct PropertyPanel {
    /// What the selected instance can be set to, and the text typed for each text property.
    instance: Option<InstanceProps>,
    texts: Vec<TextEdit>,
    /// The property of the selected component whose popover is open, and its fields.
    pub(super) editing: Option<u64>,
    name: TextEdit,
    initial: TextEdit,
    values: Vec<TextEdit>,
}

fn kind_name(kind: PropKind) -> &'static str {
    match kind {
        PropKind::Variant => "Variant",
        PropKind::Boolean => "Boolean",
        PropKind::Text => "Text",
        PropKind::Swap => "Instance swap",
    }
}

/// Whether a layer defines properties: a main component, or a set of variants.
pub(super) fn defines(layer: &Layer) -> bool {
    !layer.in_instance
        && (layer.kind == "Symbol" || layer.props.as_ref().is_some_and(|props| props.set))
}

/// An on and off switch.
fn switch(editor: &Editor, key: String, name: &str, on: bool) -> El {
    let t = editor.tokens();
    let knob = el().size(12.0, 12.0).radius(6.0).fill(t.panel);
    row()
        .key(key)
        .w(28.0)
        .h(16.0)
        .px(2.0)
        .radius(8.0)
        .center_y()
        .fill(if on { t.brand } else { t.faint })
        .label(name)
        .child(if on { el().grow(1.0) } else { el() })
        .child(knob)
}

/// A boxed text field.
fn field(
    editor: &Editor,
    edit: &TextEdit,
    key: String,
    name: &str,
    held: impl Fn(&mut Editor) -> &mut TextEdit + Copy + 'static,
    commit: impl Fn(&mut Editor) + Copy + 'static,
) -> El {
    let t = editor.tokens();
    row()
        .grow(1.0)
        .h(24.0)
        .px(8.0)
        .radius(5.0)
        .center_y()
        .fill(t.field)
        .child(
            text_input(edit, editor.kit().ty.ui_compact)
                .key(key)
                .label(name)
                .color(t.text)
                .w_full()
                .on_edit(held)
                .on_submit(move |editor: &mut Editor, tx| {
                    tx.blur();
                    commit(editor);
                })
                .on_focus_change(move |editor: &mut Editor, focused, _| {
                    if !focused {
                        commit(editor);
                    }
                }),
        )
}

fn named_row(editor: &Editor, name: &str, value: El) -> El {
    row()
        .w_full()
        .min_h(24.0)
        .gap(8.0)
        .center_y()
        .child(label(name, editor).w(NAMED).truncate())
        .child(value)
}

impl Editor {
    /// Fills the property rows of the selected layer.
    pub(super) fn inspect_properties(&mut self) {
        let instance = self
            .selected_layer()
            .and_then(|layer| self.document.as_ref()?.instance_props(layer));
        self.properties.texts = instance
            .iter()
            .flat_map(|props| &props.props)
            .map(|(_, value)| match value {
                PropValue::Text(text) => TextEdit::new(text.as_str()),
                _ => TextEdit::default(),
            })
            .collect();
        self.properties.instance = instance;
    }

    /// Runs an edit of components on the document, then draws the page again with what it
    /// selects, or says why it was not done.
    fn edit_components(
        &mut self,
        run: impl FnOnce(
            &mut Document,
            &mut History,
            usize,
            &mut dyn Measure,
        ) -> Result<Option<u32>, Refusal>,
    ) {
        self.chrome.popup = None;
        self.stop_writing();
        let page = self.page;
        let Some(document) = &mut self.document else {
            return;
        };
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        match run(document, &mut self.history, page, &mut measure) {
            Ok(selected) => {
                self.restructure();
                let selection = selected.map_or_else(|| self.selection.clone(), |id| vec![id]);
                self.choose(selection);
            }
            Err(refusal) => self.notice = Some(refusal.to_string()),
        }
    }

    fn set_property(&mut self, def: u64, value: PropValue) {
        let Some(id) = self.selected() else {
            return;
        };
        let held = self
            .properties
            .instance
            .iter()
            .flat_map(|props| &props.props)
            .any(|(held, now)| held.id == def && *now == value);
        if held {
            return;
        }
        self.edit_components(|document, history, page, measure| {
            document.set_property(history, page, id, def, value, measure)?;
            Ok(None)
        });
    }

    fn set_variant(&mut self, def: u64, value: &str) {
        let Some(id) = self.selected() else {
            return;
        };
        self.edit_components(|document, history, page, measure| {
            document.set_variant(history, page, id, def, value, measure)?;
            Ok(None)
        });
    }

    /// The properties of the selected instance, one row each.
    pub(super) fn instance_section(&self, overlays: &mut Vec<El>) -> Option<El> {
        let props = self.properties.instance.as_ref()?;
        if props.variants.is_empty() && props.props.is_empty() {
            return None;
        }
        let t = self.tokens();
        let trigger = |key: String, name: &str, shown: &str| {
            row()
                .key(key)
                .grow(1.0)
                .h(24.0)
                .px(8.0)
                .radius(5.0)
                .center_y()
                .fill(t.field)
                .label(name)
                .child(words(shown, t.text).truncate())
                .child(el().grow(1.0))
                .child(icon(&icons::CHEVRON, 14.0).color(t.muted))
        };
        let mut body = Vec::new();
        for (at, variant) in props.variants.iter().enumerate() {
            let mut menu = self.opened(
                Popup::Variant(at),
                trigger(
                    format!("variant-{}", variant.def),
                    &variant.name,
                    &variant.current,
                ),
                Placement::BottomStart,
            );
            for value in &variant.options {
                let (def, chosen) = (variant.def, value.clone());
                menu = menu.item(
                    MenuItem::new(value.clone())
                        .key(format!("value-{value}"))
                        .radio(*value == variant.current)
                        .on_select(move |editor: &mut Self| {
                            editor.set_variant(def, &chosen);
                        }),
                );
            }
            let dropdown = menu.build(&self.menu_kit, overlays);
            body.push(named_row(self, &variant.name, dropdown));
        }
        for (at, (def, value)) in props.props.iter().enumerate() {
            let id = def.id;
            let control = match value {
                PropValue::Bool(on) => {
                    let on = *on;
                    switch(self, format!("prop-{id}"), &def.name, on).on_press(
                        move |editor: &mut Self| editor.set_property(id, PropValue::Bool(!on)),
                    )
                }
                PropValue::Text(_) => {
                    let Some(edit) = self.properties.texts.get(at) else {
                        continue;
                    };
                    field(
                        self,
                        edit,
                        format!("prop-{id}"),
                        &def.name,
                        move |editor| &mut editor.properties.texts[at],
                        move |editor| {
                            if let Some(edit) = editor.properties.texts.get(at) {
                                let text = edit.text.clone();
                                editor.set_property(id, PropValue::Text(text));
                            }
                        },
                    )
                }
                PropValue::Swap(component) => {
                    let name = self
                        .document
                        .as_ref()
                        .and_then(|document| document.component_name(*component))
                        .unwrap_or_default();
                    let mut menu = self.opened(
                        Popup::Swap(at),
                        trigger(format!("prop-{id}"), &def.name, &name),
                        Placement::BottomStart,
                    );
                    for held in self.listed_components() {
                        let guid = held.0;
                        menu = menu.item(
                            MenuItem::new(held.1)
                                .key(format!("swap-{guid}"))
                                .radio(guid == *component)
                                .on_select(move |editor: &mut Self| {
                                    editor.set_property(id, PropValue::Swap(guid));
                                }),
                        );
                    }
                    menu.build(&self.menu_kit, overlays)
                }
            };
            body.push(named_row(self, &def.name, control));
        }
        Some(section(self, "Properties", Vec::new(), body))
    }

    /// The components of the file, by GUID and name.
    fn listed_components(&self) -> Vec<(u64, String)> {
        self.document
            .iter()
            .flat_map(|document| document.components(&self.history))
            .map(|component| (component.guid, component.name))
            .collect()
    }
}
