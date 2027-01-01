//! Writes a layer's changed properties into the record that holds it, or, for a layer inside an
//! instance, into that instance's override of it.

use std::{
    cell::OnceCell,
    collections::{HashMap, HashSet},
};

use open_pencil_fig::{
    Document as FigDocument, Expansion, Properties,
    expand::{FieldFilter, OccurrenceFlags, OccurrenceId, Source, Step},
    index::{NO_GUID, RecordId},
    kiwi::{Malformed, Reader, Result},
    model::NodeField,
    properties::keeps,
};

use super::{
    fields::{Fields, boolean, count, floats, string, varuint},
    new::choice,
    values::{assign, field_of, guid_bytes, guids_of, narrow, unbind, unscaled},
};
use crate::{
    document::{Layer, Shape, StrokeSide},
    history::{PaintList, Property},
    layout::Constraint,
    paint::Rgba,
    regular::Regular,
    styles::StyleSlot,
    text::splice,
};

fn transform_of(layer: &Layer) -> Vec<u8> {
    let t = layer.transform;
    floats(&[t.a, t.c, t.tx, t.b, t.d, t.ty].map(narrow))
}

pub(in crate::save) mod effects;
pub(in crate::save) mod grids;
mod layout;
mod message;
pub(in crate::save) mod paints;
mod props;
pub(in crate::save) mod styles;
pub(in crate::save) mod text;

/// The fields a text style sets, which a layer keeps as its own once detached from it.
const TEXT_STYLE_FIELDS: [&str; 10] = [
    "fontSize",
    "fontName",
    "lineHeight",
    "letterSpacing",
    "textDecoration",
    "textCase",
    "paragraphSpacing",
    "paragraphIndent",
    "listSpacing",
    "leadingTrim",
];

const RADII: [&str; 4] = [
    "rectangleTopLeftCornerRadius",
    "rectangleTopRightCornerRadius",
    "rectangleBottomRightCornerRadius",
    "rectangleBottomLeftCornerRadius",
];

/// A page being written: its layers' occurrences, and the values the file gives them.
pub(super) struct PageReading<'a> {
    pub(super) expansion: &'a Expansion<'a>,
    pub(super) values: &'a Properties<'a>,
}

/// What a write goes into.
struct Target<'a> {
    page: &'a PageReading<'a>,
    at: OccurrenceId,
    layer: &'a Layer,
    /// An instance's override, which keeps what it does not set from the layers below it.
    is_override: bool,
}

/// The records of a file that edits change.
pub(super) struct Patch<'d> {
    fig: &'d FigDocument,
    records: HashMap<RecordId, Fields<'d>>,
    /// The styles by their keys, once a reference names one by it.
    keys: OnceCell<HashMap<Vec<u8>, u64>>,
    /// The records left out of the file.
    removed: HashSet<RecordId>,
}

impl<'d> Patch<'d> {
    pub(super) fn new(fig: &'d FigDocument) -> Self {
        Self {
            fig,
            records: HashMap::new(),
            keys: OnceCell::new(),
            removed: HashSet::new(),
        }
    }

    fn parse(&self, at: u32) -> Result<Fields<'d>> {
        Fields::parse(
            &self.fig.schema,
            self.fig.index.ids.node_change,
            &self.fig.message,
            at as usize,
        )
    }

    fn take(&mut self, record: RecordId) -> Result<Fields<'d>> {
        match self.records.remove(&record) {
            Some(fields) => Ok(fields),
            None => self.parse(self.fig.index.records[record].span.start),
        }
    }

    /// Gives a page's record another name, or another color.
    pub(super) fn page(
        &mut self,
        record: RecordId,
        name: Option<&str>,
        color: Option<Rgba>,
    ) -> Result<()> {
        let mut fields = self.take(record)?;
        if let Some(name) = name {
            fields.set("name", string(name))?;
        }
        if let Some(Rgba([r, g, b, a])) = color {
            fields.set("backgroundColor", floats(&[r, g, b, 1.0]))?;
            fields.set("backgroundOpacity", floats(&[a]))?;
            fields.set("backgroundEnabled", boolean(true))?;
            // Which a reader takes over the color, so it goes with it.
            fields.remove("backgroundPaints");
        }
        self.records.insert(record, fields);
        Ok(())
    }

    /// Has an instance's record place, and its overrides swap in, the copies in `guids` of
    /// what was copied with it.
    pub(super) fn relink(&mut self, record: RecordId, guids: &HashMap<u64, u64>) -> Result<()> {
        let mut fields = self.take(record)?;
        let mut data = fields.child("symbolData")?;
        let copy = |bytes: Option<&[u8]>| -> Result<Option<Vec<u8>>> {
            let Some(bytes) = bytes else {
                return Ok(None);
            };
            let held = Reader::new(bytes).guid()?;
            Ok(guids.get(&held).map(|&copy| guid_bytes(copy)))
        };
        let mut changed = false;
        if let Some(component) = copy(data.get("symbolID"))? {
            data.set("symbolID", component)?;
            changed = true;
        }
        let mut overrides = data.list("symbolOverrides")?;
        let mut swapped = false;
        for entry in &mut overrides {
            if let Some(component) = copy(entry.get("overriddenSymbolID"))? {
                entry.set("overriddenSymbolID", component)?;
                swapped = true;
            }
        }
        if swapped {
            data.set_list("symbolOverrides", &overrides)?;
        }
        if changed || swapped {
            fields.set("symbolData", data.encode())?;
        }
        self.records.insert(record, fields);
        Ok(())
    }

    /// Has an instance's record place the component of this GUID.
    pub(super) fn swap(&mut self, record: RecordId, component: u64) -> Result<()> {
        let mut fields = self.take(record)?;
        let mut data = fields.child("symbolData")?;
        data.set("symbolID", guid_bytes(component))?;
        fields.set("symbolData", data.encode())?;
        fields.remove("derivedSymbolData");
        self.records.insert(record, fields);
        Ok(())
    }

    /// Writes a layer's changed properties. False if the file has no place for one of them: a
    /// layer of slot content, or the position or size of a layer inside an instance.
    pub(super) fn write(
        &mut self,
        page: &PageReading<'_>,
        at: OccurrenceId,
        layer: &Layer,
        properties: &[Property],
    ) -> Result<bool> {
        let occurrences = &page.expansion.occurrences;
        // The layer and everything around it, from the layer out.
        let mut chain = vec![at];
        while let Some(&last) = chain.last()
            && occurrences[last].parent != OccurrenceId::NONE
        {
            chain.push(occurrences[last].parent);
        }
        let is_instance =
            |at: OccurrenceId| occurrences[at].flags.contains(OccurrenceFlags::INSTANCE);
        let outermost = (1..chain.len()).rev().find(|&i| is_instance(chain[i]));
        let Some(outermost) = outermost else {
            self.write_record(page, at, layer, properties)?;
            return Ok(true);
        };
        let placed = chain[..=outermost]
            .iter()
            .any(|&at| occurrences[at].flags.contains(OccurrenceFlags::SLOT));
        if placed {
            return Ok(false);
        }
        // Where layout puts a layer inside an instance is what the instance saves as derived;
        // the rest are its overrides.
        let (moved, set): (Vec<&Property>, Vec<&Property>) = properties
            .iter()
            .partition(|property| matches!(property, Property::Position(_) | Property::Size(_)));
        // An override names the instances between its owner and `step`, then `step`.
        let path_to = |step: OccurrenceId| -> Vec<RecordId> {
            let from = chain.iter().position(|&between| between == step);
            chain[from.unwrap_or(0)..outermost]
                .iter()
                .rev()
                .filter(|&&between| between == step || is_instance(between))
                .map(|&between| occurrences[between].record)
                .collect()
        };
        let path = path_to(at);
        // The instance whose component holds the layer, which its component properties belong to.
        let holder = chain[1..]
            .iter()
            .copied()
            .find(|&step| is_instance(step))
            .unwrap_or(chain[outermost]);
        let owner = occurrences[chain[outermost]].record;
        let mut fields = self.take(owner)?;
        let mut data = fields.child("symbolData")?;
        let mut overrides = data.list("symbolOverrides")?;
        let target = Target {
            page,
            at,
            layer,
            is_override: true,
        };
        // An instance placed at a uniform scale saves overrides in its component's units.
        let scale = self.fig.index.records[owner].scale;
        for &property in &set {
            if let Some(definition) = self.bound_to(occurrences[at].record, property) {
                // What a component property binds, only its assignment changes.
                if holder == chain[outermost] {
                    assign(&mut fields, definition, property)?;
                } else {
                    let index = self.entry_at(&fields, &mut overrides, &path_to(holder))?;
                    assign(&mut overrides[index], definition, property)?;
                }
            } else {
                let index = self.entry_at(&fields, &mut overrides, &path)?;
                self.set(&mut overrides[index], &target, &unscaled(property, scale))?;
            }
        }
        if !set.is_empty() {
            data.set_list("symbolOverrides", &overrides)?;
            fields.set("symbolData", data.encode())?;
            self.drop_derived(&mut fields, &path, properties)?;
        }
        if !moved.is_empty() {
            self.derive(&mut fields, &path, layer, &moved)?;
        }
        self.records.insert(owner, fields);
        Ok(true)
    }

    /// The override of an instance at `path`, added where it has none.
    fn entry_at(
        &self,
        owner: &Fields<'d>,
        overrides: &mut Vec<Fields<'d>>,
        path: &[RecordId],
    ) -> Result<usize> {
        if let Some(index) = overrides
            .iter()
            .position(|entry| self.addresses(entry, path))
        {
            return Ok(index);
        }
        overrides.push(self.entry_for(owner, path)?);
        Ok(overrides.len() - 1)
    }

    /// The component property that decides a layer's visibility, text, or component, if one does.
    fn bound_to(&self, record: RecordId, property: &Property) -> Option<u64> {
        let index = &self.fig.index;
        let field = match property {
            Property::Visible(_) => index.ids.field_visible,
            Property::Characters(_) => index.ids.field_text,
            Property::Swap(_) => index.ids.field_symbol,
            _ => return None,
        };
        index.references[index.records[record].references.range()]
            .iter()
            .find(|reference| reference.field == field)
            .map(|reference| reference.definition)
    }

    /// Writes into a layer's own record, and into what the record itself overrides on its root,
    /// which the reader applies over it.
    fn write_record(
        &mut self,
        page: &PageReading<'_>,
        at: OccurrenceId,
        layer: &Layer,
        properties: &[Property],
    ) -> Result<()> {
        let occurrence = page.expansion.occurrences[at];
        let mut fields = self.take(occurrence.record)?;
        let mut target = Target {
            page,
            at,
            layer,
            is_override: false,
        };
        let before = fields.clone();
        for property in properties {
            self.set(&mut fields, &target, property)?;
        }
        if occurrence.flags.contains(OccurrenceFlags::INSTANCE)
            && occurrence.component != RecordId::NONE
        {
            target.is_override = true;
            let root = [occurrence.component];
            let written = fields.clone();
            let mut data = fields.child("symbolData")?;
            let mut overrides = data.list("symbolOverrides")?;
            let mut changed = false;
            for entry in overrides
                .iter_mut()
                .filter(|entry| self.addresses(entry, &root))
            {
                for property in properties {
                    if field_of(property).is_some_and(|field| entry.get(field).is_some()) {
                        self.set(entry, &target, property)?;
                        changed = true;
                    }
                }
                // A property written in several fields, such as auto layout.
                changed |= entry.follow(&before, &written);
            }
            if changed {
                data.set_list("symbolOverrides", &overrides)?;
                fields.set("symbolData", data.encode())?;
            }
        }
        self.records.insert(occurrence.record, fields);
        Ok(())
    }

    /// Whether an entry's path names these records, each by its own GUID or its override key.
    fn addresses(&self, entry: &Fields<'d>, path: &[RecordId]) -> bool {
        let Ok(guids) = entry.child("guidPath").and_then(|path| guids_of(&path)) else {
            return false;
        };
        guids.len() == path.len()
            && guids.iter().zip(path).all(|(&guid, &record)| {
                let record = &self.fig.index.records[record];
                guid != NO_GUID && (guid == record.guid || guid == record.override_key)
            })
    }

    fn entry_for(&self, owner: &Fields<'d>, path: &[RecordId]) -> Result<Fields<'d>> {
        let data = owner.child("symbolData")?;
        let mut entry = data.blank("symbolOverrides")?;
        let mut guid_path = entry.blank("guidPath")?;
        let mut guids = Vec::new();
        count(&mut guids, path.len())?;
        for &record in path {
            let record = &self.fig.index.records[record];
            let key = if record.override_key == NO_GUID {
                record.guid
            } else {
                record.override_key
            };
            guids.extend(guid_bytes(key));
        }
        guid_path.set("guids", guids)?;
        entry.set("guidPath", guid_path.encode())?;
        Ok(entry)
    }

    /// Removes what an instance saved as derived from the values the properties replace.
    fn drop_derived(
        &self,
        owner: &mut Fields<'d>,
        path: &[RecordId],
        properties: &[Property],
    ) -> Result<()> {
        let mut stale: Vec<&str> = Vec::new();
        for property in properties {
            match property {
                Property::Characters(_) | Property::Relook(_) | Property::Typeset(_) => {
                    stale.push("derivedTextData");
                }
                Property::FontSize(_) | Property::Linked(StyleSlot::Text, _) => {
                    stale.extend(["derivedTextData", "fontSize"]);
                }
                Property::Radii(_) | Property::StrokeWeight(_) => {
                    stale.extend(["fillGeometry", "strokeGeometry"]);
                }
                _ => {}
            }
        }
        if stale.is_empty() || owner.get("derivedSymbolData").is_none() {
            return Ok(());
        }
        let mut entries = owner.list("derivedSymbolData")?;
        for entry in entries
            .iter_mut()
            .filter(|entry| self.addresses(entry, path))
        {
            for field in &stale {
                entry.remove(field);
            }
        }
        owner.set_list("derivedSymbolData", &entries)
    }

    /// A field's encoded value as the file gives it to a layer: the last of the records and
    /// overrides that set it, or the style one of them names.
    fn effective(&self, target: &Target<'_>, name: &str) -> Result<Option<Vec<u8>>> {
        let Some(field) = NodeField::from_name(name) else {
            return Ok(None);
        };
        let style = match name {
            "fillPaints" => Some("styleIdForFill"),
            "strokePaints" => Some("styleIdForStrokeFill"),
            "effects" => Some("styleIdForEffect"),
            "layoutGrids" => Some("styleIdForGrid"),
            _ if TEXT_STYLE_FIELDS.contains(&name) => Some("styleIdForText"),
            _ => None,
        };
        let mut found = None;
        let steps = target.page.values.steps(target.at).map_err(|_| Malformed)?;
        for step in steps {
            let Step::Layer(layer) = step else {
                continue;
            };
            if layer.only.intersects(FieldFilter::PLACED) || !keeps(&layer, field) {
                continue;
            }
            let index = &self.fig.index;
            let span = match layer.source {
                Source::Record(record) => index.records[record].span,
                Source::Override(at) => index.overrides[at as usize].span,
                _ => continue,
            };
            let entry = self.parse(span.start)?;
            let styled = match style {
                Some(style) => self.style(&entry, style)?,
                None => None,
            };
            if let Some(value) = styled
                .as_ref()
                .and_then(|styled| styled.get(name))
                .or_else(|| entry.get(name))
            {
                found = Some(value.to_vec());
            }
        }
        Ok(found)
    }

    /// Takes a record or override off the style a field names, so its own values show.
    fn detach(&self, fields: &mut Fields<'d>, target: &Target<'_>, style: &str) -> Result<()> {
        if !target.is_override {
            fields.remove(style);
            return Ok(());
        }
        let inherited = target.page.values.of(target.at).map_err(|_| Malformed)?;
        let named = match style {
            "styleIdForFill" => inherited.style_id_for_fill(),
            "styleIdForStrokeFill" => inherited.style_id_for_stroke_fill(),
            "styleIdForEffect" => inherited.style_id_for_effect(),
            "styleIdForGrid" => inherited.style_id_for_grid(),
            _ => inherited.style_id_for_text(),
        };
        if named.is_some() {
            // Figma writes a reference to no record to detach what a component's layer names.
            let mut reference = fields.blank(style)?;
            reference.set("guid", guid_bytes(NO_GUID))?;
            fields.set(style, reference.encode())?;
        }
        Ok(())
    }

    fn set(&self, fields: &mut Fields<'d>, target: &Target<'_>, property: &Property) -> Result<()> {
        let layer = target.layer;
        match property {
            Property::Name(name) => fields.set("name", string(name))?,
            Property::Visible(visible) => {
                fields.set("visible", boolean(*visible))?;
                unbind(fields, &["VISIBLE"])?;
            }
            Property::Opacity(opacity) => {
                fields.set("opacity", floats(&[*opacity]))?;
                unbind(fields, &["OPACITY"])?;
            }
            Property::Position(_) => fields.set("transform", transform_of(layer))?,
            Property::Component(role) => {
                let ty = if role.component { "SYMBOL" } else { "FRAME" };
                fields.set("type", choice(fields, "type", ty)?)?;
                fields.set("resizeToFit", boolean(role.group))?;
                // As a layer that clips or not is read, whichever it was made of.
                fields.set("frameMaskDisabled", boolean(!layer.clips))?;
            }
            // Written by `reorder`, which knows the layer's siblings.
            Property::Order(_) => {}
            // Edits of the history: a document differs by its position and size, and by which
            // layers it has, which `remove` writes.
            Property::Bounds { .. }
            | Property::Transform(_)
            | Property::Removed(_)
            | Property::Moved(_)
            | Property::Paint(_)
            | Property::Shown(..)
            | Property::Effects(_)
            | Property::Grids(_)
            // What the window does to a layer, which a save gets as what differs.
            | Property::Paints(..)
            // A style's own record, written by `write_styles`.
            | Property::Style(_)
            // Written by `page`, on the page's record.
            | Property::PageName(_)
            | Property::PageColor(_)
            | Property::PageRemoved(_)
            | Property::PagePosition(_) => {}
            Property::Clips(clips) => fields.set("frameMaskDisabled", boolean(!clips))?,
            Property::Mask(mask) => {
                fields.set("mask", boolean(mask.is_some()))?;
                if let Some(mask) = mask {
                    let filed = choice(fields, "maskType", mask.filed())?;
                    fields.set("maskType", filed)?;
                }
                // The older way of saying an outline mask, which would say otherwise.
                fields.remove("maskIsOutline");
            }
            // The geometry saved for it is that of the operation and operands it had.
            Property::Operation(op) => {
                let filed = choice(fields, "booleanOperation", op.filed())?;
                fields.set("booleanOperation", filed)?;
                fields.remove("fillGeometry");
                fields.remove("strokeGeometry");
            }
            Property::Constraints(constraints) => {
                let names = ["horizontalConstraint", "verticalConstraint"];
                for (name, constraint) in names.into_iter().zip(constraints) {
                    let member = match constraint {
                        Constraint::Start => "MIN",
                        Constraint::Center => "CENTER",
                        Constraint::End => "MAX",
                        Constraint::Stretch => "STRETCH",
                        Constraint::Scale => "SCALE",
                    };
                    fields.set(name, choice(fields, name, member)?)?;
                }
            }
            Property::StrokeSide(side) => {
                let align = match side {
                    StrokeSide::Center => "CENTER",
                    StrokeSide::Inside => "INSIDE",
                    StrokeSide::Outside => "OUTSIDE",
                };
                fields.set("strokeAlign", choice(fields, "strokeAlign", align)?)?;
                drop_geometry(fields, target, &["strokeGeometry"]);
            }
            Property::Recast(effects) => self.recast(fields, target, effects)?,
            Property::Regrid(grids) => self.regrid(fields, target, grids)?,
            Property::Cell([row, column]) => {
                fields.set("gridRowAnchor", guid_bytes(*row))?;
                fields.set("gridColumnAnchor", guid_bytes(*column))?;
            }
            Property::Sizing(sizing) => self.sizing(fields, target, *sizing)?,
            Property::Stack(stack) => self.stack(fields, target, stack.as_deref())?,
            Property::Absolute(absolute) => self.positioning(fields, target, *absolute)?,
            Property::Regular(shape) => {
                let (count, inner) = match *shape {
                    Regular::Polygon { sides } => (sides, None),
                    Regular::Star { points, inner } => (points, Some(inner)),
                    // A line has no numbers of its own.
                    Regular::Line => return Ok(()),
                };
                let mut bytes = Vec::new();
                varuint(&mut bytes, count);
                fields.set("count", bytes)?;
                if let Some(inner) = inner {
                    fields.set("starInnerScale", floats(&[inner]))?;
                }
                drop_geometry(fields, target, &["fillGeometry", "strokeGeometry"]);
            }
            Property::Limits { min, max } => self.limits(fields, target, *min, *max)?,
            Property::Size(size) => {
                fields.set("size", floats(&size.map(narrow)))?;
                unbind(fields, &["WIDTH", "HEIGHT"])?;
                drop_geometry(fields, target, &["fillGeometry", "strokeGeometry"]);
            }
            Property::Radii(radii) => {
                for (name, radius) in RADII.iter().zip(radii) {
                    fields.set(name, floats(&[*radius]))?;
                }
                fields.set("cornerRadius", floats(&[radii[0]]))?;
                let independent = radii
                    .iter()
                    .any(|radius| radius.to_bits() != radii[0].to_bits());
                fields.set("rectangleCornerRadiiIndependent", boolean(independent))?;
                unbind(
                    fields,
                    &[
                        "CORNER_RADIUS",
                        "RECTANGLE_TOP_LEFT_CORNER_RADIUS",
                        "RECTANGLE_TOP_RIGHT_CORNER_RADIUS",
                        "RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS",
                        "RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS",
                    ],
                )?;
                drop_geometry(fields, target, &["fillGeometry", "strokeGeometry"]);
            }
            Property::Fill(index, color) => {
                self.paint(fields, target, PaintList::Fills, *index, *color)?;
            }
            Property::Stroke(index, color) => {
                self.paint(fields, target, PaintList::Strokes, *index, *color)?;
            }
            Property::Repaint(list, sources) => self.repaint(fields, target, *list, sources)?,
            Property::StrokeWeight(weight) => {
                fields.set("strokeWeight", floats(&[*weight]))?;
                let sides = "borderStrokeWeightsIndependent";
                if self.effective(target, sides)?.as_deref() == Some(&[1][..]) {
                    fields.set(sides, boolean(false))?;
                }
                unbind(
                    fields,
                    &[
                        "STROKE_WEIGHT",
                        "BORDER_TOP_WEIGHT",
                        "BORDER_BOTTOM_WEIGHT",
                        "BORDER_LEFT_WEIGHT",
                        "BORDER_RIGHT_WEIGHT",
                    ],
                )?;
                drop_geometry(fields, target, &["strokeGeometry"]);
            }
            Property::Characters(characters) => {
                self.characters(fields, target, characters)?;
            }
            // The window's own form of the edit, which a save gets with what was.
            Property::Look(_) => {}
            Property::Relook(looks) => self.look(fields, target, &looks[0], &looks[1])?,
            Property::Linked(slot, style) => self.link(fields, target, *slot, *style)?,
            Property::Swap(component) => self.place(fields, target, *component)?,
            Property::Componentry(held) => self.componentry(fields, target, held)?,
            Property::Bindings(bindings) => self.bindings(fields, target, bindings)?,
            Property::Typeset(finish) => match layer.styles.text {
                Some(style) => self.copy_style(fields, StyleSlot::Text, style)?,
                None => {
                    self.unstyle(fields, target, StyleSlot::Text)?;
                    text::set_finish(fields, finish)?;
                    fields.remove("derivedTextData");
                }
            },
            Property::FontSize(size) => match layer.styles.text {
                Some(style) => self.copy_style(fields, StyleSlot::Text, style)?,
                None => {
                    self.unstyle(fields, target, StyleSlot::Text)?;
                    text::set_size(fields, *size)?;
                    fields.remove("derivedTextData");
                }
            },
        }
        Ok(())
    }

    /// Gives a text other characters, and the per-character and per-line data to match.
    fn characters(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        characters: &str,
    ) -> Result<()> {
        let mut holder = fields.clone();
        holder.set(
            "textData",
            self.effective(target, "textData")?.ok_or(Malformed)?,
        )?;
        let mut text = holder.child("textData")?;
        if let Some(ids) = text.get("characterStyleIDs") {
            let mut reader = Reader::new(ids);
            let ids = (0..reader.varuint()?)
                .map(|_| reader.varuint())
                .collect::<Result<Vec<_>>>()?;
            let old = text
                .get("characters")
                .and_then(|bytes| std::str::from_utf8(bytes.strip_suffix(&[0])?).ok())
                .ok_or(Malformed)?;
            // As the text shows them before it is saved.
            let spliced = splice(old, &ids, characters);
            let mut styles = Vec::new();
            count(&mut styles, spliced.len())?;
            for id in spliced {
                varuint(&mut styles, id);
            }
            text.set("characterStyleIDs", styles)?;
        }
        text.set("characters", string(characters))?;
        let mut lines = text.list("lines")?;
        if let Some(last) = lines.last().cloned() {
            lines.resize(characters.split('\n').count(), last);
            text.set_list("lines", &lines)?;
        }
        fields.set("textData", text.encode())?;
        fields.remove("derivedTextData");
        unbind(fields, &["TEXT_DATA"])?;
        Ok(())
    }
}

/// Removes saved outlines a shape no longer has, where it can be drawn without them: from its
/// kind and measures, or from its vector network.
fn drop_geometry(fields: &mut Fields<'_>, target: &Target<'_>, names: &[&str]) {
    let layer = target.layer;
    let remade = layer.shape != Shape::Outlines
        || !layer.network_outlines.is_empty()
        || layer.full_ellipse
        || layer.regular.is_some();
    if !target.is_override && remade {
        for name in names {
            fields.remove(name);
        }
    }
}
