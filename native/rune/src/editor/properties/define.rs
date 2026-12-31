//! What a component or a set defines: its properties and their popover, what a layer in one
//! is bound to, and the variants.

use super::{defines, field, kind_name, named_row, switch};
use crate::editor::Editor;
use crate::editor::chrome::Popup;
use crate::editor::chrome::icon_button;
use crate::editor::chrome::words;
use crate::editor::icons;
use crate::editor::inspector::WIDE;
use crate::editor::inspector::section;
use open_pencil_native_model::document::Layer;
use open_pencil_native_model::props::BindField;
use open_pencil_native_model::props::PropDef;
use open_pencil_native_model::props::PropKind;
use open_pencil_native_model::props::PropValue;
use open_pencil_native_model::remove::Refusal;
use rune::El;
use rune::TextEdit;
use rune::col;
use rune::el;
use rune::row;
use rune_kit_core::MenuItem;
use rune_kit_core::Placement;

impl Editor {
    /// Opens or closes the popover of a property of the selected component or set.
    fn open_property(&mut self, def: &PropDef) {
        if self.properties.editing == Some(def.id) {
            self.properties.editing = None;
            return;
        }
        self.properties.editing = Some(def.id);
        self.properties.name = TextEdit::new(def.name.as_str());
        self.properties.initial = match &def.initial {
            Some(PropValue::Text(text)) => TextEdit::new(text.as_str()),
            _ => TextEdit::default(),
        };
        self.properties.values = self
            .variant_values(def)
            .into_iter()
            .map(TextEdit::new)
            .collect();
    }

    /// The values a variant property of the selected set has.
    fn variant_values(&self, def: &PropDef) -> Vec<String> {
        self.selected_layer()
            .and_then(|layer| layer.props.as_ref())
            .and_then(|props| props.orders.iter().find(|(name, _)| *name == def.name))
            .map(|(_, values)| values.clone())
            .unwrap_or_default()
    }

    /// Whether a component or a set has a property of a name.
    fn has_property(&self, owner: u32, name: &str) -> bool {
        self.document.as_ref().is_some_and(|document| {
            document
                .definitions(self.page, owner)
                .iter()
                .any(|def| def.name == name)
        })
    }

    /// Adds a property of a kind to the selected component or set, and opens it.
    pub(in crate::editor) fn add_property(&mut self, kind: PropKind) {
        let Some(owner) = self.selected() else {
            return;
        };
        let name = (1..)
            .map(|number| format!("Property {number}"))
            .find(|name| !self.has_property(owner, name))
            .unwrap_or_default();
        let initial = match kind {
            PropKind::Variant | PropKind::Boolean => PropValue::Bool(true),
            PropKind::Text => PropValue::Text("Text".to_owned()),
            PropKind::Swap => match self.listed_components().first() {
                Some(&(guid, _)) => PropValue::Swap(guid),
                None => {
                    self.notice = Some("The file has no component to swap in".to_owned());
                    return;
                }
            },
        };
        self.edit_components(|document, history, page, measure| {
            document.add_property(history, page, owner, kind, &name, initial, measure)?;
            Ok(None)
        });
        let added = self
            .document
            .iter()
            .flat_map(|document| document.definitions(self.page, owner))
            .find(|def| def.name == name);
        if let Some(def) = added {
            self.open_property(&def);
        }
    }

    fn edit_property(&mut self, def: u64, name: Option<String>, initial: Option<PropValue>) {
        let Some(owner) = self.selected() else {
            return;
        };
        let held = self
            .document
            .iter()
            .flat_map(|document| document.definitions(self.page, owner))
            .find(|held| held.id == def);
        let Some(held) = held else {
            return;
        };
        let name = name.filter(|name| !name.is_empty() && *name != held.name);
        let initial = initial.filter(|initial| held.initial.as_ref() != Some(initial));
        if name.is_none() && initial.is_none() {
            return;
        }
        self.edit_components(|document, history, page, measure| {
            document.edit_property(
                history,
                page,
                owner,
                def,
                name.as_deref(),
                initial.as_ref(),
                measure,
            )?;
            Ok(None)
        });
        self.properties.editing = Some(def);
    }

    fn delete_property(&mut self, def: u64) {
        let Some(owner) = self.selected() else {
            return;
        };
        self.properties.editing = None;
        self.edit_components(|document, history, page, measure| {
            document.delete_property(history, page, owner, def, measure)?;
            Ok(None)
        });
    }

    fn rename_value(&mut self, def: u64, at: usize) {
        let Some(set) = self.selected() else {
            return;
        };
        let Some(held) = self
            .document
            .iter()
            .flat_map(|document| document.definitions(self.page, set))
            .find(|held| held.id == def)
        else {
            return;
        };
        let (Some(old), Some(new)) = (
            self.variant_values(&held).get(at).cloned(),
            self.properties
                .values
                .get(at)
                .map(|edit| edit.text.trim().replace([',', '='], " ")),
        ) else {
            return;
        };
        if new.is_empty() || new == old {
            return;
        }
        self.edit_components(|document, history, page, measure| {
            document.rename_value(history, page, set, def, &old, &new, measure)?;
            Ok(None)
        });
        self.properties.editing = Some(def);
    }

    /// The properties the selected component or set defines, with `+` to add one.
    pub(in crate::editor) fn definitions_section(
        &self,
        layer: &Layer,
        overlays: &mut Vec<El>,
    ) -> El {
        let t = self.tokens();
        let set = layer.props.as_ref().is_some_and(|props| props.set);
        let mut menu = self.opened(
            Popup::AddProperty,
            icon_button(self, &icons::PLUS, "Add property", false),
            Placement::BottomEnd,
        );
        let kinds = [
            PropKind::Variant,
            PropKind::Boolean,
            PropKind::Text,
            PropKind::Swap,
        ];
        for kind in kinds {
            if kind == PropKind::Variant && !set {
                continue;
            }
            menu = menu.item(
                MenuItem::new(kind_name(kind))
                    .key(format!("add-{}", kind_name(kind)))
                    .on_select(move |editor: &mut Self| editor.add_property(kind)),
            );
        }
        let add = menu.build(&self.menu_kit, overlays);
        let defs = self.document.as_ref().map_or_else(Vec::new, |document| {
            document.definitions(self.page, layer.id)
        });
        let mut body = Vec::new();
        for def in defs {
            let shown = match &def.initial {
                Some(PropValue::Bool(on)) => on.to_string(),
                Some(PropValue::Text(text)) => text.clone(),
                Some(PropValue::Swap(component)) => self
                    .document
                    .as_ref()
                    .and_then(|document| document.component_name(*component))
                    .unwrap_or_default(),
                None => self.variant_values(&def).join(", "),
            };
            let id = def.id;
            let held = def.clone();
            let mut entry = row()
                .key(format!("def-{id}"))
                .w_full()
                .h(24.0)
                .gap(8.0)
                .px(4.0)
                .radius(5.0)
                .center_y()
                .hover(t.hover)
                .label(format!("Property {}", def.name))
                .on_press(move |editor: &mut Self| editor.open_property(&held))
                .child(words(def.name.clone(), t.text).truncate())
                .child(words(kind_name(def.kind), t.muted))
                .child(el().grow(1.0))
                .child(words(shown, t.muted).truncate());
            if self.properties.editing == Some(id) {
                entry = entry.fill(t.toggled);
                self.property_popover(&def, overlays);
            }
            body.push(entry);
        }
        section(self, "Properties", vec![add], body)
    }

    /// The popover that names a property, sets its default, and deletes it.
    fn property_popover(&self, def: &PropDef, overlays: &mut Vec<El>) {
        let id = def.id;
        let header = row()
            .w_full()
            .h(24.0)
            .center_y()
            .child(words(kind_name(def.kind), self.tokens().text))
            .child(el().grow(1.0))
            .child(
                icon_button(self, &icons::MINUS, "Delete property", false)
                    .on_press(move |editor: &mut Self| editor.delete_property(id)),
            );
        let name = field(
            self,
            &self.properties.name,
            "property-name".to_owned(),
            "Property name",
            |editor| &mut editor.properties.name,
            move |editor| {
                let name = editor.properties.name.text.trim().to_owned();
                editor.edit_property(id, Some(name), None);
            },
        );
        let mut body = col()
            .w_full()
            .gap(8.0)
            .child(header)
            .child(named_row(self, "Name", name));
        match &def.initial {
            Some(PropValue::Bool(on)) => {
                let on = *on;
                let toggle = switch(self, "property-default".to_owned(), "Default", on).on_press(
                    move |editor: &mut Self| {
                        editor.edit_property(id, None, Some(PropValue::Bool(!on)));
                    },
                );
                body = body.child(named_row(self, "Default", toggle));
            }
            Some(PropValue::Text(_)) => {
                let typed = field(
                    self,
                    &self.properties.initial,
                    "property-default".to_owned(),
                    "Default",
                    |editor| &mut editor.properties.initial,
                    move |editor| {
                        let text = editor.properties.initial.text.clone();
                        editor.edit_property(id, None, Some(PropValue::Text(text)));
                    },
                );
                body = body.child(named_row(self, "Default", typed));
            }
            Some(PropValue::Swap(_)) | None => {}
        }
        for (at, edit) in self.properties.values.iter().enumerate() {
            let typed = field(
                self,
                edit,
                format!("property-value-{at}"),
                "Value",
                move |editor| &mut editor.properties.values[at],
                move |editor| editor.rename_value(id, at),
            );
            body = body.child(named_row(self, if at == 0 { "Values" } else { "" }, typed));
        }
        self.floating(
            "property-editor",
            format!("def-{id}"),
            body.w(WIDE),
            |editor| editor.properties.editing = None,
            overlays,
        );
    }

    /// The button that binds a part of a layer in a component to a property; none for a layer
    /// in none.
    pub(in crate::editor) fn bind_button(
        &self,
        layer: &Layer,
        field: BindField,
        overlays: &mut Vec<El>,
    ) -> Option<El> {
        let document = self.document.as_ref()?;
        if layer.in_instance || defines(layer) {
            return None;
        }
        let parent = document.pages.get(self.page)?.parent_of(layer.id)?;
        let owner = document.property_owner(self.page, parent.id)?;
        let bound = layer
            .bindings
            .iter()
            .find(|binding| binding.field == field)
            .map(|binding| binding.def);
        let (name, popup) = match field {
            BindField::Visible => ("Apply boolean property", Popup::Bind(0)),
            BindField::Text => ("Apply text property", Popup::Bind(1)),
            BindField::Swap => ("Apply instance swap property", Popup::Bind(2)),
        };
        let mut menu = self.opened(
            popup,
            icon_button(self, &icons::PROPERTY, name, bound.is_some()),
            Placement::BottomEnd,
        );
        for def in document.definitions(self.page, owner) {
            if def.kind != field.kind() {
                continue;
            }
            let id = def.id;
            menu = menu.item(
                MenuItem::new(def.name.clone())
                    .key(format!("bind-{id}"))
                    .radio(bound == Some(id))
                    .on_select(move |editor: &mut Self| editor.bind(field, Some(id))),
            );
        }
        menu = menu.item(
            MenuItem::new("Create property")
                .key("bind-new")
                .on_select(move |editor: &mut Self| editor.bind_new(field)),
        );
        if bound.is_some() {
            menu = menu.item(
                MenuItem::new("Remove property")
                    .key("bind-none")
                    .on_select(move |editor: &mut Self| editor.bind(field, None)),
            );
        }
        Some(menu.build(&self.menu_kit, overlays))
    }

    fn bind(&mut self, field: BindField, def: Option<u64>) {
        let Some(id) = self.selected() else {
            return;
        };
        self.edit_components(|document, history, page, measure| {
            document.bind(history, page, id, field, def, measure)?;
            Ok(None)
        });
    }

    /// Makes a property of what the selected layer shows, and binds the layer to it.
    fn bind_new(&mut self, field: BindField) {
        let Some(layer) = self.selected_layer() else {
            return;
        };
        let (id, mut name) = (layer.id, layer.name.clone());
        // One layer can be bound by a property of each sort, each named apart.
        let owner = self.document.as_ref().and_then(|document| {
            let parent = document.pages.get(self.page)?.parent_of(id)?;
            document.property_owner(self.page, parent.id)
        });
        if let Some(owner) = owner {
            let base = name.clone();
            let mut number = 2;
            while self.has_property(owner, &name) {
                name = format!("{base} {number}");
                number += 1;
            }
        }
        let initial = match field {
            BindField::Visible => Some(PropValue::Bool(layer.visible)),
            BindField::Text => layer
                .text
                .as_ref()
                .map(|text| PropValue::Text(text.characters.clone())),
            BindField::Swap => layer.component.map(PropValue::Swap),
        };
        let Some(initial) = initial else {
            return;
        };
        self.edit_components(|document, history, page, measure| {
            let parent = document.pages[page].parent_of(id).map(|parent| parent.id);
            let owner = parent
                .and_then(|parent| document.property_owner(page, parent))
                .ok_or_else(|| Refusal::Failed("it is in no component".to_owned()))?;
            let mark = history.mark();
            let def = document.add_property(
                history,
                page,
                owner,
                field.kind(),
                &name,
                initial,
                measure,
            )?;
            document.bind(history, page, id, field, Some(def), measure)?;
            history.join(mark, false);
            history.seal();
            Ok(None)
        });
    }

    /// Adds a variant to the selected component or its set, and selects it.
    pub(in crate::editor) fn add_variant(&mut self) {
        let Some(mut id) = self.selected() else {
            return;
        };
        // From a set, after its last variant.
        if let Some(last) = self
            .selected_layer()
            .filter(|layer| layer.props.as_ref().is_some_and(|props| props.set))
            .and_then(|set| set.children.iter().rfind(|child| child.kind == "Symbol"))
        {
            id = last.id;
        }
        self.edit_components(|document, history, page, measure| {
            document.add_variant(history, page, id, measure).map(Some)
        });
    }

    /// The button that combines the selected components into a set, where they all are.
    pub(in crate::editor) fn combine_button(&self) -> Option<El> {
        let page = self.current_page()?;
        let components = self
            .selection
            .iter()
            .all(|&id| page.layer(id).is_some_and(|layer| layer.kind == "Symbol"));
        components.then(|| {
            icon_button(self, &icons::ADD_VARIANT, "Combine as variants", false)
                .on_press(|editor: &mut Self| editor.combine_as_variants())
        })
    }

    /// Makes a set of variants of the selected components.
    pub(in crate::editor) fn combine_as_variants(&mut self) {
        let ids = self.selection.clone();
        self.edit_components(|document, history, page, measure| {
            document
                .combine_as_variants(history, page, &ids, measure)
                .map(Some)
        });
    }
}
