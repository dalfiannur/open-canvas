//! Component properties and variants, as a `.fig` file holds them: a component, or a set of
//! variants, defines properties; layers inside it bind to them; and an instance assigns them
//! values. A variant is a component of a set that says which value of each variant property it
//! is.

use open_pencil_fig::model::{
    ComponentPropDef, ComponentPropType, ComponentPropValue, NodeChange, NodeType,
    VariableDataType, VariableField,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PropKind {
    Variant,
    Boolean,
    Text,
    /// Which component a nested instance places.
    Swap,
}

#[derive(Debug, Clone, PartialEq)]
pub enum PropValue {
    Bool(bool),
    Text(String),
    /// The GUID of a component.
    Swap(u64),
}

/// A property a component or a set defines.
#[derive(Debug, Clone, PartialEq)]
pub struct PropDef {
    /// What bindings and assignments name it by. A variant of a set names the set's definition
    /// by an id of its own.
    pub id: u64,
    /// The set's definition it mirrors, or its own id.
    pub canonical: u64,
    pub name: String,
    pub kind: PropKind,
    /// Its value where an instance assigns none; a variant property's is its variant's.
    pub initial: Option<PropValue>,
    /// Where it comes among the definitions, compared as text.
    pub order: String,
}

/// An instance's value of a property, by the id its component defines it with.
#[derive(Debug, Clone, PartialEq)]
pub struct Assignment {
    pub def: u64,
    pub value: PropValue,
}

/// What of a layer a property decides.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BindField {
    Visible,
    Text,
    /// The component a nested instance places.
    Swap,
}

impl BindField {
    /// The kind of property that decides it.
    #[must_use]
    pub fn kind(self) -> PropKind {
        match self {
            Self::Visible => PropKind::Boolean,
            Self::Text => PropKind::Text,
            Self::Swap => PropKind::Swap,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Binding {
    pub field: BindField,
    pub def: u64,
}

/// What a component, a set of variants, or an instance says of properties.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Componentry {
    /// Those a component or a set defines.
    pub defs: Vec<PropDef>,
    /// A frame that is a set of variants.
    pub set: bool,
    /// Which value of each variant property a variant is, by the set's definition ids.
    pub spec: Vec<(u64, String)>,
    /// The values of each variant property of a set, in their order, by the property's name.
    pub orders: Vec<(String, Vec<String>)>,
    /// Those an instance assigns.
    pub assignments: Vec<Assignment>,
}

impl Componentry {
    #[must_use]
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    /// The value an instance assigns the definition `id`.
    #[must_use]
    pub fn assigned(&self, id: u64) -> Option<&PropValue> {
        self.assignments
            .iter()
            .rev()
            .find(|assignment| assignment.def == id)
            .map(|assignment| &assignment.value)
    }
}

pub(crate) fn kind_of(kind: &ComponentPropType) -> Option<PropKind> {
    Some(match kind {
        ComponentPropType::Variant => PropKind::Variant,
        ComponentPropType::Bool => PropKind::Boolean,
        ComponentPropType::Text => PropKind::Text,
        ComponentPropType::InstanceSwap => PropKind::Swap,
        _ => return None,
    })
}

fn value_of(value: &ComponentPropValue) -> Option<PropValue> {
    if let Some(value) = value.bool_value {
        return Some(PropValue::Bool(value));
    }
    if let Some(text) = &value.text_value {
        return text.characters.clone().map(PropValue::Text);
    }
    value
        .guid_value
        .as_ref()
        .map(|guid| PropValue::Swap(guid.packed()))
}

pub(crate) fn def_of(def: &ComponentPropDef) -> Option<PropDef> {
    if def.is_deleted == Some(true) {
        return None;
    }
    let id = def.id.as_ref()?.packed();
    Some(PropDef {
        id,
        canonical: def
            .parent_prop_def_id
            .as_ref()
            .map_or(id, open_pencil_fig::model::GUID::packed),
        name: def.name.clone().unwrap_or_default(),
        kind: kind_of(def.r#type.as_ref()?)?,
        initial: def.initial_value.as_deref().and_then(value_of),
        order: def.sort_position.clone().unwrap_or_default(),
    })
}

/// What a layer's values say of properties; none where they say nothing.
pub(crate) fn componentry_of(fields: &NodeChange) -> Option<Box<Componentry>> {
    let mut held = Componentry::default();
    if fields.r#type() == Some(&NodeType::Instance) {
        for assignment in fields.component_prop_assignments().into_iter().flatten() {
            let (Some(def), Some(value)) = (
                assignment.def_id.as_ref(),
                assignment.value.as_deref().and_then(value_of),
            ) else {
                continue;
            };
            let def = def.packed();
            // A later one decides.
            held.assignments.retain(|held| held.def != def);
            held.assignments.push(Assignment { def, value });
        }
    } else {
        held.defs = fields
            .component_prop_defs()
            .into_iter()
            .flatten()
            .filter_map(def_of)
            .collect();
        held.set = fields.is_state_group() == Some(true);
        held.spec = fields
            .variant_prop_specs()
            .into_iter()
            .flatten()
            .filter_map(|spec| Some((spec.prop_def_id.as_ref()?.packed(), spec.value.clone()?)))
            .collect();
        held.orders = fields
            .state_group_property_value_orders()
            .into_iter()
            .flatten()
            .filter_map(|order| {
                Some((
                    order.property.clone()?,
                    order.values.clone().unwrap_or_default(),
                ))
            })
            .collect();
    }
    (!held.is_empty()).then(|| Box::new(held))
}

/// What of a layer its parameter map binds to properties, which alone Figma draws from.
pub(crate) fn bindings_of(fields: &NodeChange) -> Vec<Binding> {
    fields
        .parameter_consumption_map()
        .and_then(|map| map.entries.as_deref())
        .unwrap_or_default()
        .iter()
        .filter_map(|entry| {
            let data = entry.variable_data.as_deref()?;
            if data.data_type != Some(VariableDataType::PropRef) {
                return None;
            }
            let field = match entry.variable_field.as_ref()? {
                VariableField::Visible => BindField::Visible,
                VariableField::TextData => BindField::Text,
                VariableField::OverriddenSymbolId => BindField::Swap,
                _ => return None,
            };
            let def = data
                .value
                .as_deref()?
                .prop_ref_value
                .as_deref()?
                .def_id
                .as_ref()?
                .packed();
            Some(Binding { field, def })
        })
        .collect()
}
