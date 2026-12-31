//! What instances can be set to, and the edits of component properties and variants, each one
//! step of the history. An instance's edits are written and read back at once, so that what it
//! shows follows; a component's reach its instances as any edit of it does.

mod authoring;

use open_pencil_fig::index::{RecordFlags, RecordId};

use crate::{
    document::{Document, Layer, Page},
    history::{History, Property},
    layout::Measure,
    props::{Assignment, Componentry, PropDef, PropKind, PropValue, componentry_of},
    remove::Refusal,
};

/// A variant property of an instance's set: its values, and the one the instance shows.
#[derive(Debug, Clone, PartialEq)]
pub struct VariantProp {
    /// The set's definition of it.
    pub def: u64,
    pub name: String,
    pub options: Vec<String>,
    pub current: String,
}

/// What an instance can be set to.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct InstanceProps {
    pub variants: Vec<VariantProp>,
    /// Each other property of its component, with the value it has.
    pub props: Vec<(PropDef, PropValue)>,
}

/// A component as the file has it, with what its set defines.
struct Spec {
    set: Option<u64>,
    /// Its own definitions, and those of its set it does not mirror.
    defs: Vec<PropDef>,
    spec: Vec<(u64, String)>,
}

fn failed(error: &dyn std::fmt::Display) -> Refusal {
    Refusal::Failed(error.to_string())
}

fn missing() -> Refusal {
    failed(&"there is no such layer")
}

/// The variant's name, as Figma names it by its values in the order of `defs`.
fn variant_name(defs: &[PropDef], spec: &[(u64, String)]) -> String {
    let mut variants: Vec<&PropDef> = defs
        .iter()
        .filter(|def| def.kind == PropKind::Variant)
        .collect();
    variants.sort_by(|a, b| a.order.cmp(&b.order));
    variants
        .iter()
        .filter_map(|def| {
            let (_, value) = spec.iter().find(|&&(of, _)| of == def.id)?;
            Some(format!("{}={value}", def.name))
        })
        .collect::<Vec<_>>()
        .join(", ")
}

/// A position among definitions after every one of `defs`.
fn order_after(defs: &[PropDef]) -> String {
    let last = defs
        .iter()
        .map(|def| def.order.as_str())
        .max()
        .unwrap_or("");
    if last.is_empty() {
        "!".to_owned()
    } else {
        format!("{last}!")
    }
}

/// The values of each variant property of a set as its `variants` have them: those it listed, in
/// their order, then any new one.
fn orders_of(set: &Componentry, variants: &[Vec<(u64, String)>]) -> Vec<(String, Vec<String>)> {
    set.defs
        .iter()
        .filter(|def| def.kind == PropKind::Variant)
        .map(|def| {
            let held: Vec<&String> = variants
                .iter()
                .filter_map(|spec| spec.iter().find(|&&(of, _)| of == def.id))
                .map(|(_, value)| value)
                .collect();
            let mut values: Vec<String> = set
                .orders
                .iter()
                .find(|(name, _)| *name == def.name)
                .map(|(_, values)| values.clone())
                .unwrap_or_default();
            values.retain(|value| held.contains(&value));
            for value in held {
                if !values.contains(value) {
                    values.push(value.clone());
                }
            }
            (def.name.clone(), values)
        })
        .collect()
}

/// The set a variant stands in.
fn set_of(page: &Page, id: u32) -> Option<&Layer> {
    page.parent_of(id)
        .filter(|parent| parent.props.as_ref().is_some_and(|props| props.set))
}

impl Document {
    /// The definitions that the layers of `owner`, a component or a set, can bind to: its own,
    /// and those of its set.
    #[must_use]
    pub fn definitions(&self, page: usize, owner: u32) -> Vec<PropDef> {
        let Some(shown) = self.pages.get(page) else {
            return Vec::new();
        };
        let own = |layer: &Layer| layer.props.as_ref().map(|props| props.defs.clone());
        let mut defs = shown.layer(owner).and_then(own).unwrap_or_default();
        for def in set_of(shown, owner).and_then(own).unwrap_or_default() {
            if def.kind != PropKind::Variant && defs.iter().all(|held| held.canonical != def.id) {
                defs.push(def);
            }
        }
        defs
    }

    /// The layer of a component or set that `layer` is inside, or is, which defines what it can
    /// bind to.
    #[must_use]
    pub fn property_owner(&self, page: usize, layer: u32) -> Option<u32> {
        let shown = self.pages.get(page)?;
        let mut at = shown.layer(layer);
        while let Some(held) = at {
            if held.kind == "Symbol" || held.props.as_ref().is_some_and(|props| props.set) {
                return Some(held.id);
            }
            at = shown.parent_of(held.id);
        }
        None
    }

    fn componentry_at(&self, record: RecordId) -> Componentry {
        self.fig
            .record(record)
            .ok()
            .and_then(|fields| componentry_of(&fields))
            .map(|held| *held)
            .unwrap_or_default()
    }

    /// A definition as the file has it, completed from the set's where it mirrors one.
    fn completed(&self, record: RecordId, set: &Componentry) -> Vec<PropDef> {
        let Ok(fields) = self.fig.record(record) else {
            return Vec::new();
        };
        fields
            .component_prop_defs()
            .into_iter()
            .flatten()
            .filter_map(|def| {
                let id = def.id.as_ref()?.packed();
                let parent = def
                    .parent_prop_def_id
                    .as_ref()
                    .map(open_pencil_fig::model::GUID::packed);
                match parent.and_then(|parent| set.defs.iter().find(|held| held.id == parent)) {
                    Some(held) => Some(PropDef {
                        id,
                        canonical: held.id,
                        ..held.clone()
                    }),
                    None => crate::props::def_of(def),
                }
            })
            .collect()
    }

    /// The component of this GUID as the file has it.
    fn spec(&self, component: u64) -> Option<Spec> {
        let index = &self.fig.index;
        let record = index.find(component)?;
        let set = index
            .find(index.records[record].parent)
            .filter(|&set| index.records[set].flags.contains(RecordFlags::STATE_GROUP));
        let held = set.map(|set| self.componentry_at(set)).unwrap_or_default();
        let mut defs = self.completed(record, &held);
        for def in &held.defs {
            if def.kind != PropKind::Variant && defs.iter().all(|own| own.canonical != def.id) {
                defs.push(def.clone());
            }
        }
        Some(Spec {
            set: set.map(|set| index.records[set].guid),
            defs,
            spec: self.componentry_at(record).spec,
        })
    }

    /// The variants of the set of this GUID, each with its values.
    fn variants_of(&self, set: u64) -> Vec<(u64, Vec<(u64, String)>)> {
        let index = &self.fig.index;
        (0..index.records.len())
            .map(RecordId::from)
            .filter(|&at| {
                let record = &index.records[at];
                record.parent == set && record.ty == index.ids.symbol
            })
            .map(|at| (index.records[at].guid, self.componentry_at(at).spec))
            .collect()
    }

    /// The names of the components of the file, to choose one to swap in.
    #[must_use]
    pub fn component_name(&self, component: u64) -> Option<String> {
        let record = self.fig.index.find(component)?;
        self.fig.record(record).ok()?.name().cloned()
    }

    /// What the instance `layer` can be set to; none for a layer that is no instance or whose
    /// component the file lacks.
    #[must_use]
    pub fn instance_props(&self, layer: &Layer) -> Option<InstanceProps> {
        if layer.kind != "Instance" {
            return None;
        }
        let shown = self.spec(layer.component?)?;
        let mut found = InstanceProps::default();
        if let Some(set) = shown.set {
            let held = self.componentry_at(self.fig.index.find(set)?);
            let variants = self.variants_of(set);
            let specs: Vec<_> = variants.iter().map(|(_, spec)| spec.clone()).collect();
            let orders = orders_of(&held, &specs);
            let mut defs: Vec<&PropDef> = held
                .defs
                .iter()
                .filter(|def| def.kind == PropKind::Variant)
                .collect();
            defs.sort_by(|a, b| a.order.cmp(&b.order));
            for def in defs {
                let current = shown
                    .spec
                    .iter()
                    .find(|&&(of, _)| of == def.id)
                    .map(|(_, value)| value.clone())
                    .unwrap_or_default();
                let options = orders
                    .iter()
                    .find(|(name, _)| *name == def.name)
                    .map(|(_, values)| values.clone())
                    .unwrap_or_default();
                found.variants.push(VariantProp {
                    def: def.id,
                    name: def.name.clone(),
                    options,
                    current,
                });
            }
        }
        let held = layer.props.as_deref();
        let mut defs: Vec<PropDef> = shown
            .defs
            .into_iter()
            .filter(|def| def.kind != PropKind::Variant)
            .collect();
        defs.sort_by(|a, b| a.order.cmp(&b.order));
        for def in defs {
            let value = held
                .and_then(|held| held.assigned(def.id))
                .cloned()
                .or_else(|| def.initial.clone());
            if let Some(value) = value {
                found.props.push((def, value));
            }
        }
        Some(found)
    }

    /// The layer's componentry to change, its own or none yet.
    fn held(&self, page: usize, id: u32) -> Result<Componentry, Refusal> {
        let layer = self
            .pages
            .get(page)
            .and_then(|page| page.layer(id))
            .ok_or_else(missing)?;
        Ok(layer.props.as_deref().cloned().unwrap_or_default())
    }

    #[expect(
        clippy::needless_pass_by_value,
        reason = "each caller makes the value for this"
    )]
    fn give(
        history: &mut History,
        pages: &mut [Page],
        page: usize,
        id: u32,
        value: Property,
        measure: &mut dyn Measure,
    ) {
        history.seal();
        history.set(pages, page, id, &value, measure);
        history.seal();
    }

    /// Gives an instance the value of a property of its component.
    ///
    /// # Errors
    /// When the instance cannot be read back with it.
    pub fn set_property(
        &mut self,
        history: &mut History,
        page: usize,
        id: u32,
        def: u64,
        value: PropValue,
        measure: &mut dyn Measure,
    ) -> Result<(), Refusal> {
        self.commit_edits().map_err(|error| failed(&error))?;
        let mut held = self.held(page, id)?;
        held.assignments.retain(|assignment| assignment.def != def);
        held.assignments.push(Assignment { def, value });
        let value = Property::Componentry(Box::new(held));
        Self::give(history, &mut self.pages, page, id, value, measure);
        self.commit_edits().map_err(|error| failed(&error))
    }

    /// Shows the variant of an instance's set whose property `def` is `value`, the one most like
    /// the variant it shows, keeping what it assigns.
    ///
    /// # Errors
    /// Why none can be shown.
    pub fn set_variant(
        &mut self,
        history: &mut History,
        page: usize,
        id: u32,
        def: u64,
        value: &str,
        measure: &mut dyn Measure,
    ) -> Result<(), Refusal> {
        self.commit_edits().map_err(|error| failed(&error))?;
        let layer = self
            .pages
            .get(page)
            .and_then(|page| page.layer(id))
            .ok_or_else(missing)?;
        let component = layer.component.ok_or_else(missing)?;
        let shown = self.spec(component).ok_or_else(missing)?;
        let set = shown.set.ok_or_else(|| failed(&"it is of no set"))?;
        let matching =
            |spec: &[(u64, String)]| spec.iter().filter(|held| shown.spec.contains(held)).count();
        let chosen = self
            .variants_of(set)
            .into_iter()
            .filter(|(_, spec)| spec.iter().any(|(of, held)| *of == def && held == value))
            // The first of the most alike.
            .rev()
            .max_by_key(|(_, spec)| matching(spec))
            .map(|(guid, _)| guid)
            .ok_or_else(|| failed(&format!("no variant is {value}")))?;
        if chosen == component {
            return Ok(());
        }
        // A variant names the set's definitions by ids of its own.
        let taken = self.spec(chosen).ok_or_else(missing)?;
        let mut held = self.held(page, id)?;
        for assignment in &mut held.assignments {
            let canonical = shown
                .defs
                .iter()
                .find(|def| def.id == assignment.def)
                .map(|def| def.canonical);
            if let Some(own) = taken
                .defs
                .iter()
                .find(|def| Some(def.canonical) == canonical)
            {
                assignment.def = own.id;
            }
        }
        let index = &self.fig.index;
        let size = |component: u64| {
            let fields = self.fig.record(index.find(component)?).ok()?;
            fields.size().map(|size| [size.x, size.y])
        };
        // An instance of its component's size takes the size of the one it shows.
        let layer = self.pages[page].layer(id).ok_or_else(missing)?;
        let resized = size(component)
            .zip(size(chosen))
            .filter(|(was, _)| {
                was.iter()
                    .zip(layer.size)
                    .all(|(a, b)| (a - b).abs() < 1e-3)
            })
            .map(|(_, now)| now);
        let mark = history.mark();
        Self::give(
            history,
            &mut self.pages,
            page,
            id,
            Property::Swap(chosen),
            measure,
        );
        let value = Property::Componentry(Box::new(held));
        Self::give(history, &mut self.pages, page, id, value, measure);
        self.commit_edits().map_err(|error| failed(&error))?;
        if let Some(size) = resized {
            Self::give(
                history,
                &mut self.pages,
                page,
                id,
                Property::Size(size),
                measure,
            );
            self.commit_edits().map_err(|error| failed(&error))?;
        }
        history.join(mark, false);
        history.seal();
        Ok(())
    }

    /// An id no record or definition has.
    fn new_id(&mut self) -> u64 {
        let (session, local) = self.minting();
        self.minted = Some((session, local + 1));
        u64::from(session) << 32 | u64::from(local + 1)
    }
}
