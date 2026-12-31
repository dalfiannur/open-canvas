//! Defining component properties and variants: adding, binding, editing, and deleting them,
//! and making sets of components.

use super::{failed, missing, order_after, orders_of, set_of, variant_name};
use crate::document::Document;
use crate::document::Layer;
use crate::history::History;
use crate::history::Property;
use crate::layout::Measure;
use crate::props::BindField;
use crate::props::Binding;
use crate::props::Componentry;
use crate::props::PropDef;
use crate::props::PropKind;
use crate::props::PropValue;
use crate::remove::Refusal;

impl Document {
    /// Adds a property of a kind to the component or set `owner`, worth `initial` where an
    /// instance assigns none, and returns its id.
    ///
    /// # Errors
    /// Why it cannot be.
    #[expect(clippy::too_many_arguments, reason = "what an edit of a property is")]
    pub fn add_property(
        &mut self,
        history: &mut History,
        page: usize,
        owner: u32,
        kind: PropKind,
        name: &str,
        initial: PropValue,
        measure: &mut dyn Measure,
    ) -> Result<u64, Refusal> {
        // A variant's properties are its set's.
        let shown = self.pages.get(page).ok_or_else(missing)?;
        let owner = set_of(shown, owner).map_or(owner, |set| set.id);
        let mut held = self.held(page, owner)?;
        let variant = kind == PropKind::Variant;
        if variant && !held.set {
            return Err(failed(&"only a set of variants takes a variant property"));
        }
        let id = self.new_id();
        held.defs.push(PropDef {
            id,
            canonical: id,
            name: name.to_owned(),
            kind,
            initial: (!variant).then_some(initial),
            order: order_after(&held.defs),
        });
        // Every variant is one value of a variant property, the first until told otherwise.
        let mut given = Vec::new();
        if variant {
            held.orders
                .push((name.to_owned(), vec!["Default".to_owned()]));
            for child in &self.pages[page].layer(owner).ok_or_else(missing)?.children {
                let Some(mut props) = child.props.as_deref().cloned() else {
                    continue;
                };
                props.spec.push((id, "Default".to_owned()));
                let name = variant_name(&held.defs, &props.spec);
                given.push((child.id, props, name));
            }
        }
        let mark = history.mark();
        let value = Property::Componentry(Box::new(held));
        Self::give(history, &mut self.pages, page, owner, value, measure);
        for (child, props, name) in given {
            let value = Property::Componentry(Box::new(props));
            Self::give(history, &mut self.pages, page, child, value, measure);
            Self::give(
                history,
                &mut self.pages,
                page,
                child,
                Property::Name(name),
                measure,
            );
        }
        history.join(mark, false);
        history.seal();
        Ok(id)
    }

    /// Has a property decide what of a layer `field` says, which takes the property's value.
    ///
    /// # Errors
    /// Why it cannot.
    pub fn bind(
        &mut self,
        history: &mut History,
        page: usize,
        id: u32,
        field: BindField,
        def: Option<u64>,
        measure: &mut dyn Measure,
    ) -> Result<(), Refusal> {
        let shown = self.pages.get(page).ok_or_else(missing)?;
        let layer = shown.layer(id).ok_or_else(missing)?;
        let owner = self
            .property_owner(page, shown.parent_of(id).map_or(id, |parent| parent.id))
            .ok_or_else(|| failed(&"it is in no component"))?;
        let mut bindings = layer.bindings.clone();
        bindings.retain(|binding| binding.field != field);
        let initial = def.and_then(|def| {
            bindings.push(Binding { field, def });
            let defs = self.definitions(page, owner);
            defs.into_iter().find(|held| held.id == def)?.initial
        });
        let mark = history.mark();
        let value = Property::Bindings(bindings);
        Self::give(history, &mut self.pages, page, id, value, measure);
        let shows = match initial {
            Some(PropValue::Bool(visible)) => Some(Property::Visible(visible)),
            Some(PropValue::Text(characters)) => Some(Property::Characters(characters)),
            // What a nested instance places is read again once its component is.
            Some(PropValue::Swap(_)) | None => None,
        };
        if let Some(value) = shows {
            Self::give(history, &mut self.pages, page, id, value, measure);
        }
        history.join(mark, false);
        history.seal();
        Ok(())
    }

    /// Deletes a property of the component or set `owner`, and unbinds what it decides.
    ///
    /// # Errors
    /// Why it cannot be.
    pub fn delete_property(
        &mut self,
        history: &mut History,
        page: usize,
        owner: u32,
        def: u64,
        measure: &mut dyn Measure,
    ) -> Result<(), Refusal> {
        fn bound(layer: &Layer, def: u64, found: &mut Vec<(u32, Vec<Binding>)>) {
            if layer.bindings.iter().any(|binding| binding.def == def) {
                let mut left = layer.bindings.clone();
                left.retain(|binding| binding.def != def);
                found.push((layer.id, left));
            }
            for child in &layer.children {
                bound(child, def, found);
            }
        }
        let mut held = self.held(page, owner)?;
        held.defs.retain(|held| held.id != def);
        let mut unbound = Vec::new();
        bound(
            self.pages[page].layer(owner).ok_or_else(missing)?,
            def,
            &mut unbound,
        );
        let mark = history.mark();
        let value = Property::Componentry(Box::new(held));
        Self::give(history, &mut self.pages, page, owner, value, measure);
        for (id, left) in unbound {
            let value = Property::Bindings(left);
            Self::give(history, &mut self.pages, page, id, value, measure);
        }
        history.join(mark, false);
        history.seal();
        Ok(())
    }

    /// Gives a property of `owner` another name, or another default which the layers it decides
    /// take.
    ///
    /// # Errors
    /// Why it cannot be.
    #[expect(clippy::too_many_arguments, reason = "what an edit of a property is")]
    pub fn edit_property(
        &mut self,
        history: &mut History,
        page: usize,
        owner: u32,
        def: u64,
        name: Option<&str>,
        initial: Option<&PropValue>,
        measure: &mut dyn Measure,
    ) -> Result<(), Refusal> {
        let mut held = self.held(page, owner)?;
        let edited = held
            .defs
            .iter_mut()
            .find(|held| held.id == def)
            .ok_or_else(|| failed(&"there is no such property"))?;
        if let Some(name) = name {
            name.clone_into(&mut edited.name);
        }
        if let Some(initial) = initial {
            edited.initial = Some(initial.clone());
        }
        let variant = edited.kind == PropKind::Variant;
        let was = self.held(page, owner)?;
        if variant
            && let Some(name) = name
            && let Some(old) = was.defs.iter().find(|held| held.id == def)
        {
            for order in &mut held.orders {
                if order.0 == old.name {
                    name.clone_into(&mut order.0);
                }
            }
        }
        let layer = self.pages[page].layer(owner).ok_or_else(missing)?;
        let renamed: Vec<(u32, String)> = if variant {
            layer
                .children
                .iter()
                .filter_map(|child| {
                    let spec = &child.props.as_ref()?.spec;
                    Some((child.id, variant_name(&held.defs, spec)))
                })
                .collect()
        } else {
            Vec::new()
        };
        let mut shows = Vec::new();
        if let Some(initial) = initial {
            collect_bound(layer, def, initial, &mut shows);
        }
        let mark = history.mark();
        let value = Property::Componentry(Box::new(held));
        Self::give(history, &mut self.pages, page, owner, value, measure);
        for (id, name) in renamed {
            Self::give(
                history,
                &mut self.pages,
                page,
                id,
                Property::Name(name),
                measure,
            );
        }
        for (id, value) in shows {
            Self::give(history, &mut self.pages, page, id, value, measure);
        }
        history.join(mark, false);
        history.seal();
        Ok(())
    }

    /// Gives the value `old` of a set's variant property another name in every variant.
    ///
    /// # Errors
    /// Why it cannot be.
    #[expect(clippy::too_many_arguments, reason = "what an edit of a property is")]
    pub fn rename_value(
        &mut self,
        history: &mut History,
        page: usize,
        set: u32,
        def: u64,
        old: &str,
        new: &str,
        measure: &mut dyn Measure,
    ) -> Result<(), Refusal> {
        let mut held = self.held(page, set)?;
        let name = held
            .defs
            .iter()
            .find(|held| held.id == def)
            .map(|held| held.name.clone())
            .ok_or_else(|| failed(&"there is no such property"))?;
        for order in held.orders.iter_mut().filter(|order| order.0 == name) {
            for value in &mut order.1 {
                if value == old {
                    new.clone_into(value);
                }
            }
        }
        let layer = self.pages[page].layer(set).ok_or_else(missing)?;
        let changed: Vec<(u32, Componentry, String)> = layer
            .children
            .iter()
            .filter_map(|child| {
                let mut props = child.props.as_deref()?.clone();
                let value = props
                    .spec
                    .iter_mut()
                    .find(|(of, value)| *of == def && value == old)?;
                new.clone_into(&mut value.1);
                let name = variant_name(&held.defs, &props.spec);
                Some((child.id, props, name))
            })
            .collect();
        let mark = history.mark();
        let value = Property::Componentry(Box::new(held));
        Self::give(history, &mut self.pages, page, set, value, measure);
        for (id, props, name) in changed {
            let value = Property::Componentry(Box::new(props));
            Self::give(history, &mut self.pages, page, id, value, measure);
            Self::give(
                history,
                &mut self.pages,
                page,
                id,
                Property::Name(name),
                measure,
            );
        }
        history.join(mark, false);
        history.seal();
        Ok(())
    }

    /// Makes a set of variants of the main components `ids`, which stand beside each other: a
    /// frame holding them, each a value of one property named by the component's name.
    ///
    /// # Errors
    /// Why they cannot be combined.
    pub fn combine_as_variants(
        &mut self,
        history: &mut History,
        page: usize,
        ids: &[u32],
        measure: &mut dyn Measure,
    ) -> Result<u32, Refusal> {
        let shown = self.pages.get(page).ok_or_else(missing)?;
        let mut names = Vec::new();
        for &id in ids {
            let layer = shown.layer(id).ok_or_else(missing)?;
            if layer.kind != "Symbol" || set_of(shown, id).is_some() {
                return Err(failed(&format!(
                    "{} is no component of its own",
                    layer.name
                )));
            }
            let name = layer.name.replace([',', '='], " ");
            let mut unique = name.clone();
            let mut number = 2;
            while names.iter().any(|(_, held)| *held == unique) {
                unique = format!("{name} {number}");
                number += 1;
            }
            names.push((id, unique));
        }
        let title = names
            .first()
            .map_or_else(String::new, |(_, name)| name.clone());
        let mark = history.mark();
        let set = history.wrap(self, page, ids, measure)?;
        let def = self.new_id();
        let held = Componentry {
            defs: vec![PropDef {
                id: def,
                canonical: def,
                name: "Property 1".to_owned(),
                kind: PropKind::Variant,
                initial: None,
                order: "!".to_owned(),
            }],
            set: true,
            orders: vec![(
                "Property 1".to_owned(),
                names.iter().map(|(_, name)| name.clone()).collect(),
            )],
            ..Componentry::default()
        };
        let value = Property::Componentry(Box::new(held));
        Self::give(history, &mut self.pages, page, set, value, measure);
        Self::give(
            history,
            &mut self.pages,
            page,
            set,
            Property::Name(title),
            measure,
        );
        for (id, value) in names {
            let mut props = self.held(page, id)?;
            props.spec = vec![(def, value.clone())];
            let componentry = Property::Componentry(Box::new(props));
            Self::give(history, &mut self.pages, page, id, componentry, measure);
            let name = Property::Name(format!("Property 1={value}"));
            Self::give(history, &mut self.pages, page, id, name, measure);
        }
        history.join(mark, false);
        history.seal();
        Ok(set)
    }

    /// Adds a variant to the set of the component `id`, a copy of it below the others; a
    /// component in no set is first made the one variant of a new one. Returns the new variant.
    ///
    /// # Errors
    /// Why none can be added.
    pub fn add_variant(
        &mut self,
        history: &mut History,
        page: usize,
        id: u32,
        measure: &mut dyn Measure,
    ) -> Result<u32, Refusal> {
        let shown = self.pages.get(page).ok_or_else(missing)?;
        let layer = shown.layer(id).ok_or_else(missing)?;
        if layer.kind != "Symbol" {
            return Err(failed(&format!("{} is no component", layer.name)));
        }
        let mark = history.mark();
        let source = if set_of(shown, id).is_some() {
            id
        } else {
            let set = self.combine_as_variants(history, page, &[id], measure)?;
            let held = self.held(page, id)?;
            let mut componentry = held.clone();
            if let Some(value) = componentry.spec.first_mut() {
                "Default".clone_into(&mut value.1);
            }
            let mut set_held = self.held(page, set)?;
            set_held.orders = vec![("Property 1".to_owned(), vec!["Default".to_owned()])];
            let value = Property::Componentry(Box::new(set_held));
            Self::give(history, &mut self.pages, page, set, value, measure);
            let value = Property::Componentry(Box::new(componentry));
            Self::give(history, &mut self.pages, page, id, value, measure);
            let name = Property::Name("Property 1=Default".to_owned());
            Self::give(history, &mut self.pages, page, id, name, measure);
            id
        };
        // The copy is of the records, which must say they are variants.
        self.commit_edits().map_err(|error| failed(&error))?;
        let copy = self.duplicate(page, source)?;
        let new = copy.id;
        if !history.insert(&mut self.pages, page, source, copy, measure) {
            return Err(failed(&"the variant cannot be placed"));
        }
        let shown = &self.pages[page];
        let set = set_of(shown, new).ok_or_else(missing)?.id;
        let set_held = self.held(page, set)?;
        let def = set_held
            .defs
            .iter()
            .filter(|def| def.kind == PropKind::Variant)
            .min_by(|a, b| a.order.cmp(&b.order))
            .map(|def| def.id)
            .ok_or_else(|| failed(&"the set has no variant property"))?;
        let siblings: Vec<Vec<(u64, String)>> = self.pages[page]
            .layer(set)
            .ok_or_else(missing)?
            .children
            .iter()
            .filter(|child| child.id != new)
            .filter_map(|child| child.props.as_ref().map(|props| props.spec.clone()))
            .collect();
        let taken = |value: &str| {
            siblings
                .iter()
                .any(|spec| spec.iter().any(|(of, held)| *of == def && held == value))
        };
        let mut number = siblings.len() + 1;
        while taken(&format!("Variant{number}")) {
            number += 1;
        }
        let mut props = self.held(page, new)?;
        for value in props.spec.iter_mut().filter(|(of, _)| *of == def) {
            value.1 = format!("Variant{number}");
        }
        let name = variant_name(&set_held.defs, &props.spec);
        let mut all = siblings;
        all.push(props.spec.clone());
        let mut set_held = set_held;
        set_held.orders = orders_of(&set_held, &all);
        // Below every other variant, the set grown to hold it.
        let children = &self.pages[page].layer(set).ok_or_else(missing)?.children;
        let below = children
            .iter()
            .filter(|child| child.id != new)
            .map(|child| child.transform.ty + child.size[1])
            .fold(0.0, f64::max)
            + 16.0;
        let across = self.pages[page]
            .layer(source)
            .map_or(0.0, |layer| layer.transform.tx);
        let held = self.pages[page].layer(set).ok_or_else(missing)?.size;
        let height = self.pages[page].layer(new).ok_or_else(missing)?.size[1];
        let value = Property::Componentry(Box::new(props));
        Self::give(history, &mut self.pages, page, new, value, measure);
        Self::give(
            history,
            &mut self.pages,
            page,
            new,
            Property::Name(name),
            measure,
        );
        let place = Property::Position([across, below]);
        Self::give(history, &mut self.pages, page, new, place, measure);
        let value = Property::Componentry(Box::new(set_held));
        Self::give(history, &mut self.pages, page, set, value, measure);
        let size = Property::Size([held[0], held[1].max(below + height + 16.0)]);
        Self::give(history, &mut self.pages, page, set, size, measure);
        history.join(mark, false);
        history.seal();
        Ok(new)
    }
}

/// What the layers `def` decides show at the value `value`.
fn collect_bound(layer: &Layer, def: u64, value: &PropValue, found: &mut Vec<(u32, Property)>) {
    for binding in layer.bindings.iter().filter(|binding| binding.def == def) {
        match (binding.field, value) {
            (BindField::Visible, PropValue::Bool(visible)) => {
                found.push((layer.id, Property::Visible(*visible)));
            }
            (BindField::Text, PropValue::Text(characters)) => {
                found.push((layer.id, Property::Characters(characters.clone())));
            }
            _ => {}
        }
    }
    for child in &layer.children {
        collect_bound(child, def, value, found);
    }
}
