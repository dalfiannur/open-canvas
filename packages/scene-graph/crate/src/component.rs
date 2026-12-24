//! What a layer says about the component it belongs to or is an instance of, as
//! `nodeChangeToProps` gives it (`packages/fig/src/node-change/convert.ts`): the component an
//! instance copies, the properties a component defines, which layer fields they drive, the values
//! an instance gives them, a variant's values, and the keys and flags of a published component.
//! The TypeScript stays the reference, and `packages/fig/tests/crate/layers.test.ts` compares the
//! two.

use std::collections::{BTreeMap, HashMap};

use open_pencil_fig::model::{
    ComponentPropAssignment, ComponentPropDef, ComponentPropValue, GUID, NodeChange, SymbolLink,
    VariantPropSpec,
};
use serde::Serialize;

use crate::records::{id_of, kiwi_name};

/// The GUID a record carries where it names nothing (`UNSET_GUID`).
const UNSET: GUID = GUID {
    session_id: u32::MAX,
    local_id: u32::MAX,
};

/// What an instance of a slot property may hold.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotSettings {
    allow_preferred_values_only: bool,
    display_empty_by_default: bool,
    stretch_child_on_insert: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    min_children: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_children: Option<u32>,
}

/// A property a component defines.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PropertyDefinition {
    id: String,
    name: String,
    #[serde(rename = "type")]
    kind: &'static str,
    default_value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    variant_options: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    preferred_values: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    slot_settings: Option<SlotSettings>,
}

/// A layer field a property drives.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PropertyReference {
    property_id: String,
    field: &'static str,
}

/// A variant property's value, by the property's id.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VariantSpec {
    prop_def_id: String,
    value: String,
}

/// A link a component's description carries.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Link {
    uri: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    display_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    display_text: Option<String>,
}

/// A layer's component settings, by the scene graph's names for them.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComponentSettings {
    component_id: Option<String>,
    component_property_definitions: Vec<PropertyDefinition>,
    component_property_references: Vec<PropertyReference>,
    component_property_assignments: BTreeMap<String, String>,
    component_property_values: BTreeMap<String, String>,
    component_key: Option<String>,
    source_library_key: Option<String>,
    publish_id: Option<String>,
    override_key: Option<String>,
    shared_symbol_version: Option<String>,
    published_version: Option<String>,
    is_publishable: bool,
    is_symbol_publishable: bool,
    is_exposed_instance: bool,
    symbol_description: String,
    symbol_links: Vec<Link>,
    variant_prop_specs: Vec<VariantSpec>,
}

/// A value as a string: a boolean, a text's characters, or a layer's id (`componentPropValueToString`).
fn value_string(value: &ComponentPropValue) -> String {
    if let Some(flag) = value.bool_value {
        return flag.to_string();
    }
    if let Some(text) = &value.text_value {
        return text.characters.clone().unwrap_or_default();
    }
    value
        .guid_value
        .as_ref()
        .map_or_else(String::new, |guid| id_of(guid).to_string())
}

fn slot_settings(def: &ComponentPropDef) -> Option<SlotSettings> {
    let config = def.slot_prop_config.as_deref()?;
    Some(SlotSettings {
        allow_preferred_values_only: config.allow_preferred_values_only.unwrap_or(false),
        display_empty_by_default: config.display_by_default.unwrap_or(false),
        stretch_child_on_insert: config.stretch_child_on_insert.unwrap_or(false),
        min_children: config.min_children,
        max_children: config.max_children,
    })
}

/// The properties a record defines (`extractComponentPropertyDefs`).
fn definitions(record: &NodeChange) -> Vec<PropertyDefinition> {
    let mut result = Vec::new();
    for def in record.component_prop_defs().into_iter().flatten() {
        let (Some(id), Some(name)) = (&def.id, def.name.as_ref().filter(|name| !name.is_empty()))
        else {
            continue;
        };
        let kind = match def.r#type.as_ref().map(kiwi_name).as_deref() {
            Some("TEXT") => "TEXT",
            Some("BOOL" | "BOOLEAN") => "BOOLEAN",
            Some("INSTANCE_SWAP") => "INSTANCE_SWAP",
            Some("SLOT") => "SLOT",
            _ => "VARIANT",
        };
        let preferred = def.preferred_values.as_deref();
        // A set saved without its values keeps their order apart, which Figma reads them in.
        let value_order = || {
            record
                .state_group_property_value_orders()
                .into_iter()
                .flatten()
                .find(|order| order.property.as_ref() == Some(name))
                .and_then(|order| order.values.clone())
        };
        let swaps = matches!(kind, "INSTANCE_SWAP" | "SLOT");
        result.push(PropertyDefinition {
            id: id_of(id).to_string(),
            name: name.clone(),
            kind,
            default_value: def
                .initial_value
                .as_deref()
                .map_or_else(String::new, value_string),
            variant_options: (kind == "VARIANT")
                .then(|| {
                    preferred
                        .and_then(|values| values.string_values.clone())
                        .or_else(value_order)
                })
                .flatten(),
            preferred_values: if swaps {
                preferred
                    .and_then(|values| values.instance_swap_values.as_ref())
                    .map(|values| {
                        values
                            .iter()
                            .filter_map(|value| value.key.clone())
                            .collect()
                    })
            } else {
                None
            },
            description: def.description.clone().filter(|text| !text.is_empty()),
            slot_settings: if kind == "SLOT" {
                slot_settings(def)
            } else {
                None
            },
        });
    }
    result
}

/// The layer fields properties drive (`extractComponentPropertyRefs`).
fn references(record: &NodeChange) -> Vec<PropertyReference> {
    record
        .component_prop_refs()
        .into_iter()
        .flatten()
        .filter_map(|reference| {
            let id = reference.def_id.as_ref()?;
            let name = reference
                .component_prop_node_field
                .as_ref()
                .map(kiwi_name)
                .unwrap_or_default();
            let field = match name.as_str() {
                "0" | "VISIBLE" => "VISIBLE",
                "1" | "TEXT_DATA" => "TEXT",
                "2" | "OVERRIDDEN_SYMBOL_ID" => "INSTANCE_SWAP",
                "4" | "SLOT_CONTENT_ID" => "SLOT_CONTENT",
                _ => return None,
            };
            (reference.is_deleted != Some(true)).then(|| PropertyReference {
                property_id: id_of(id).to_string(),
                field,
            })
        })
        .collect()
}

/// A property's assigned value (`componentPropertyAssignmentValue`).
fn assignment_value(assignment: &ComponentPropAssignment) -> String {
    if let Some(value) = assignment.value.as_deref()
        && (value.bool_value.is_some() || value.text_value.is_some() || value.guid_value.is_some())
    {
        return value_string(value);
    }
    let Some(value) = assignment
        .var_value
        .as_deref()
        .and_then(|data| data.value.as_deref())
    else {
        return String::new();
    };
    if let Some(guid) = value
        .symbol_id_value
        .as_deref()
        .and_then(|symbol| symbol.guid.as_ref())
    {
        return id_of(guid).to_string();
    }
    if let Some(flag) = value.bool_value {
        return flag.to_string();
    }
    if let Some(text) = &value.text_value {
        return text.clone();
    }
    value
        .text_data_value
        .as_deref()
        .and_then(|data| data.characters.clone())
        .unwrap_or_default()
}

fn assignments(record: &NodeChange) -> BTreeMap<String, String> {
    record
        .component_prop_assignments()
        .into_iter()
        .flatten()
        .filter_map(|assignment| {
            let id = assignment.def_id.as_ref()?;
            Some((id_of(id).to_string(), assignment_value(assignment)))
        })
        .collect()
}

fn variant_specs(record: &NodeChange) -> Vec<VariantSpec> {
    record
        .variant_prop_specs()
        .into_iter()
        .flatten()
        .filter_map(|spec: &VariantPropSpec| {
            Some(VariantSpec {
                prop_def_id: id_of(spec.prop_def_id.as_ref()?).to_string(),
                value: spec.value.clone().unwrap_or_default(),
            })
        })
        .collect()
}

/// What `String.prototype.trim` strips: white space as JavaScript has it, which keeps U+0085 and
/// adds the byte order mark.
fn trimmed(text: &str) -> &str {
    text.trim_matches(|ch: char| (ch.is_whitespace() && ch != '\u{85}') || ch == '\u{feff}')
}

/// A variant's values from its name, `Size=Large, State=Hover` (`parseVariantName`).
fn values_of_name(name: &str) -> BTreeMap<String, String> {
    name.split(',')
        .filter_map(|part| {
            let part = trimmed(part);
            let at = part.find('=')?;
            Some((
                trimmed(&part[..at]).to_owned(),
                trimmed(&part[at + 1..]).to_owned(),
            ))
        })
        .collect()
}

/// A variant's value for each property, by the property's name where the record defines it
/// (`extractComponentPropertyValues`).
fn values(
    record: &NodeChange,
    specs: &[VariantSpec],
    defs: &[PropertyDefinition],
) -> BTreeMap<String, String> {
    if !specs.is_empty() && !defs.is_empty() {
        let names: HashMap<&str, &str> = defs
            .iter()
            .map(|def| (def.id.as_str(), def.name.as_str()))
            .collect();
        return specs
            .iter()
            .map(|spec| {
                let key = names
                    .get(spec.prop_def_id.as_str())
                    .copied()
                    .unwrap_or(&spec.prop_def_id);
                (key.to_owned(), spec.value.clone())
            })
            .collect();
    }
    match record.name() {
        Some(name) if name.contains('=') => values_of_name(name),
        _ => BTreeMap::new(),
    }
}

/// A GUID as an id, or none for a missing one and the unset one, which many layers share and
/// which names none (`guidToStringOrNull`).
fn guid_or_none(guid: Option<&GUID>) -> Option<String> {
    guid.filter(|guid| **guid != UNSET)
        .map(|guid| id_of(guid).to_string())
}

fn links(record: &NodeChange) -> Vec<Link> {
    record
        .symbol_links()
        .into_iter()
        .flatten()
        .filter_map(|link: &SymbolLink| {
            Some(Link {
                uri: link.uri.clone()?,
                display_name: link.display_name.clone(),
                display_text: link.display_text.clone(),
            })
        })
        .collect()
}

/// The component settings a record gives its layer; an instance defines no properties of its own.
#[must_use]
pub fn component_settings(record: &NodeChange, node_type: &str) -> ComponentSettings {
    let defs = definitions(record);
    let specs = variant_specs(record);
    let component_property_values = values(record, &specs, &defs);
    ComponentSettings {
        component_id: record
            .symbol_data()
            .and_then(|data| data.symbol_id.as_ref())
            .map(|guid| id_of(guid).to_string()),
        component_property_definitions: if node_type == "INSTANCE" {
            Vec::new()
        } else {
            defs
        },
        component_property_references: references(record),
        component_property_assignments: assignments(record),
        component_property_values,
        component_key: record.component_key().cloned(),
        source_library_key: record.source_library_key().cloned(),
        publish_id: guid_or_none(record.publish_id()),
        override_key: guid_or_none(record.override_key()),
        shared_symbol_version: record.shared_symbol_version().cloned(),
        published_version: record.published_version().cloned(),
        is_publishable: record.is_publishable().unwrap_or(false),
        is_symbol_publishable: record.is_symbol_publishable().unwrap_or(false),
        is_exposed_instance: record.props_are_bubbled().unwrap_or(false),
        symbol_description: record.symbol_description().cloned().unwrap_or_default(),
        symbol_links: links(record),
        variant_prop_specs: specs,
    }
}
