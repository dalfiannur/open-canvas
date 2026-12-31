//! Writes what a layer says of component properties: the component an instance places, the
//! definitions, variant, and assignments, and the bindings.

use super::{
    super::{
        fields::{Fields, boolean, string, varuint},
        new::choice,
        values::guid_bytes,
    },
    *,
};
use crate::props::{BindField, Binding, Componentry, PropDef, PropKind, PropValue};

fn kind_name(kind: PropKind) -> &'static str {
    match kind {
        PropKind::Variant => "VARIANT",
        PropKind::Boolean => "BOOL",
        PropKind::Text => "TEXT",
        PropKind::Swap => "INSTANCE_SWAP",
    }
}

/// A property's value as a definition or an assignment holds it.
fn value_of(holder: &Fields<'_>, name: &str, value: &PropValue) -> Result<Vec<u8>> {
    let mut held = holder.blank(name)?;
    match value {
        PropValue::Bool(value) => held.set("boolValue", boolean(*value))?,
        PropValue::Text(characters) => {
            let mut text = held.blank("textValue")?;
            text.set("characters", string(characters))?;
            held.set("textValue", text.encode())?;
        }
        PropValue::Swap(component) => held.set("guidValue", guid_bytes(*component))?,
    }
    Ok(held.encode())
}

/// The items of `list` with the ids in `field` those of `ids`, each kept as the file has it where
/// it has one, in the order of `ids`.
fn matched<'d>(
    fields: &Fields<'d>,
    list: &str,
    field: &str,
    ids: impl Iterator<Item = u64>,
) -> Result<Vec<(u64, Option<Fields<'d>>)>> {
    let held = fields.list(list)?;
    Ok(ids
        .map(|id| {
            let bytes = guid_bytes(id);
            let found = held.iter().find(|item| item.get(field) == Some(&bytes[..]));
            (id, found.cloned())
        })
        .collect())
}

impl<'d> Patch<'d> {
    /// Has an instance place the component of this GUID.
    pub(super) fn place(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        component: u64,
    ) -> Result<()> {
        if target.is_override {
            return fields.set("overriddenSymbolID", guid_bytes(component));
        }
        let mut data = fields.child("symbolData")?;
        data.set("symbolID", guid_bytes(component))?;
        fields.set("symbolData", data.encode())?;
        fields.remove("derivedSymbolData");
        Ok(())
    }

    /// Writes an instance's assignments, or a component's or a set's definitions and variant.
    pub(super) fn componentry(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        held: &Componentry,
    ) -> Result<()> {
        if target.layer.kind == "Instance" {
            let name = "componentPropAssignments";
            let ids = held.assignments.iter().map(|assignment| assignment.def);
            let mut source = fields.clone();
            if let Some(value) = self.effective(target, name)? {
                source.set(name, value)?;
            }
            let mut written = Vec::new();
            for ((def, item), assignment) in matched(&source, name, "defID", ids)?
                .into_iter()
                .zip(&held.assignments)
            {
                let mut item = match item {
                    Some(item) => item,
                    None => {
                        let mut item = source.blank(name)?;
                        item.set("defID", guid_bytes(def))?;
                        item
                    }
                };
                let value = value_of(&item, "value", &assignment.value)?;
                if item.get("value") != Some(&value[..]) {
                    item.set("value", value)?;
                    // The typed form of the old value would otherwise stand beside it.
                    item.remove("varValue");
                }
                written.push(item);
            }
            return fields.set_list(name, &written);
        }
        self.definitions(fields, &held.defs)?;
        if held.set {
            fields.set("isStateGroup", boolean(true))?;
        }
        let ids = held.spec.iter().map(|&(def, _)| def);
        let mut specs = Vec::new();
        for ((def, item), (_, value)) in matched(fields, "variantPropSpecs", "propDefId", ids)?
            .into_iter()
            .zip(&held.spec)
        {
            let mut item = match item {
                Some(item) => item,
                None => {
                    let mut item = fields.blank("variantPropSpecs")?;
                    item.set("propDefId", guid_bytes(def))?;
                    item
                }
            };
            item.set("value", string(value))?;
            specs.push(item);
        }
        if !specs.is_empty() || fields.get("variantPropSpecs").is_some() {
            fields.set_list("variantPropSpecs", &specs)?;
        }
        let mut orders = Vec::new();
        for (property, values) in &held.orders {
            let mut item = fields.blank("stateGroupPropertyValueOrders")?;
            item.set("property", string(property))?;
            let mut list = Vec::new();
            varuint(
                &mut list,
                u32::try_from(values.len()).map_err(|_| Malformed)?,
            );
            for value in values {
                list.extend(string(value));
            }
            item.set("values", list)?;
            orders.push(item);
        }
        if !orders.is_empty() || fields.get("stateGroupPropertyValueOrders").is_some() {
            fields.set_list("stateGroupPropertyValueOrders", &orders)?;
        }
        Ok(())
    }

    fn definitions(&self, fields: &mut Fields<'d>, defs: &[PropDef]) -> Result<()> {
        let name = "componentPropDefs";
        if defs.is_empty() && fields.get(name).is_none() {
            return Ok(());
        }
        let ids = defs.iter().map(|def| def.id);
        let mut written = Vec::new();
        for ((id, item), def) in matched(fields, name, "id", ids)?.into_iter().zip(defs) {
            let new = item.is_none();
            let mut item = match item {
                Some(item) => item,
                None => {
                    let mut item = fields.blank(name)?;
                    item.set("id", guid_bytes(id))?;
                    item.set("type", choice(&item, "type", kind_name(def.kind))?)?;
                    if def.canonical != id {
                        item.set("parentPropDefId", guid_bytes(def.canonical))?;
                    }
                    item
                }
            };
            // A definition that mirrors the set's says only what differs from it.
            if def.canonical == id || new {
                item.set("name", string(&def.name))?;
                item.set("sortPosition", string(&def.order))?;
                if let Some(initial) = &def.initial {
                    let value = value_of(&item, "initialValue", initial)?;
                    if item.get("initialValue") != Some(&value[..]) {
                        item.set("initialValue", value)?;
                        item.remove("varValue");
                    }
                }
            }
            written.push(item);
        }
        fields.set_list(name, &written)
    }

    /// Writes what of a layer component properties decide, keeping its variable bindings.
    pub(super) fn bindings(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        bindings: &[Binding],
    ) -> Result<()> {
        let name = "parameterConsumptionMap";
        let mut source = fields.clone();
        if let Some(value) = self.effective(target, name)? {
            source.set(name, value)?;
        }
        let mut map = source.child(name)?;
        let prop_ref = |entry: &Fields<'_>| -> Result<bool> {
            if entry.get("variableData").is_none() {
                return Ok(false);
            }
            let data = entry.child("variableData")?;
            let member = data.member("dataType", "PROP_REF").ok_or(Malformed)?;
            let mut bytes = Vec::new();
            varuint(&mut bytes, member);
            Ok(data.get("dataType") == Some(&bytes[..]))
        };
        let mut entries = Vec::new();
        for entry in map.list("entries")? {
            if !prop_ref(&entry)? {
                entries.push(entry);
            }
        }
        let mut refs = Vec::new();
        for binding in bindings {
            let (field, resolved) = match binding.field {
                BindField::Visible => ("VISIBLE", "BOOLEAN"),
                BindField::Text => ("TEXT_DATA", "TEXT_DATA"),
                BindField::Swap => ("OVERRIDDEN_SYMBOL_ID", "SYMBOL_ID"),
            };
            let mut entry = map.blank("entries")?;
            let mut data = entry.blank("variableData")?;
            data.set("dataType", choice(&data, "dataType", "PROP_REF")?)?;
            data.set(
                "resolvedDataType",
                choice(&data, "resolvedDataType", resolved)?,
            )?;
            let mut value = data.blank("value")?;
            let mut reference = value.blank("propRefValue")?;
            reference.set("defId", guid_bytes(binding.def))?;
            value.set("propRefValue", reference.encode())?;
            data.set("value", value.encode())?;
            entry.set("variableData", data.encode())?;
            entry.set("variableField", choice(&entry, "variableField", field)?)?;
            entries.push(entry);
            // The legacy form other readers take.
            let mut legacy = fields.blank("componentPropRefs")?;
            legacy.set("defID", guid_bytes(binding.def))?;
            let node = choice(&legacy, "componentPropNodeField", field)?;
            legacy.set("componentPropNodeField", node)?;
            refs.push(legacy);
        }
        if entries.is_empty() {
            fields.remove(name);
        } else {
            map.set_list("entries", &entries)?;
            fields.set(name, map.encode())?;
        }
        if refs.is_empty() {
            fields.remove("componentPropRefs");
        } else {
            fields.set_list("componentPropRefs", &refs)?;
        }
        Ok(())
    }
}
