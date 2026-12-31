//! Writing what auto layout changes: the geometry an instance derives, the turn of siblings, and
//! what follows a layer's content or fills its stack.

use super::{super::new::choice, super::order, super::values::unbind, *};
use crate::layout::{Across, Direction, Justify, Sizing, Stack};

impl<'d> Patch<'d> {
    /// Saves a layer's place and size in what an instance keeps as derived from its layout.
    pub(super) fn derive(
        &self,
        owner: &mut Fields<'d>,
        path: &[RecordId],
        layer: &Layer,
        moved: &[&Property],
    ) -> Result<()> {
        let mut entries = owner.list("derivedSymbolData")?;
        let index = match entries.iter().position(|entry| self.addresses(entry, path)) {
            Some(index) => index,
            None => {
                entries.push(self.entry_for(owner, path)?);
                entries.len() - 1
            }
        };
        let entry = &mut entries[index];
        for property in moved {
            match property {
                Property::Position(_) => entry.set("transform", transform_of(layer))?,
                Property::Size(size) => {
                    entry.set("size", floats(&size.map(narrow)))?;
                    // Geometry derived for the old size would be drawn in the new one.
                    entry.remove("fillGeometry");
                    entry.remove("strokeGeometry");
                }
                _ => {}
            }
        }
        owner.set_list("derivedSymbolData", &entries)
    }

    /// Puts sibling layers in the order given, moving as few of them as that takes. False for
    /// layers of an instance, whose component says their order.
    pub(in crate::save) fn reorder(
        &mut self,
        page: &PageReading<'_>,
        children: &[OccurrenceId],
    ) -> Result<bool> {
        let occurrences = &page.expansion.occurrences;
        let inside = children.iter().any(|&child| {
            let mut at = occurrences[child].parent;
            while at != OccurrenceId::NONE {
                if occurrences[at].flags.contains(OccurrenceFlags::INSTANCE) {
                    return true;
                }
                at = occurrences[at].parent;
            }
            false
        });
        if inside {
            return Ok(false);
        }
        let records: Vec<RecordId> = children.iter().map(|&at| occurrences[at].record).collect();
        let mut placed = Vec::with_capacity(records.len());
        for &record in &records {
            let fields = self.take(record)?;
            let parent = fields.get("parentIndex").ok_or(Malformed)?;
            // A `ParentIndex` is the parent's GUID, two numbers, then the position.
            let mut reader = Reader::new(parent);
            reader.varuint()?;
            reader.varuint()?;
            let at = reader.position;
            let position = parent[at..].strip_suffix(&[0]).ok_or(Malformed)?.to_vec();
            placed.push((parent[..at].to_vec(), position));
            self.records.insert(record, fields);
        }
        let positions: Vec<&[u8]> = placed.iter().map(|(_, at)| at.as_slice()).collect();
        for (index, position) in order::between_kept(&positions) {
            let mut value = placed[index].0.clone();
            value.extend(position);
            value.push(0);
            let mut fields = self.take(records[index])?;
            fields.set("parentIndex", value)?;
            self.records.insert(records[index], fields);
        }
        Ok(true)
    }

    /// Writes a field of an enum where the file does not already give it the member.
    fn choose(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        name: &str,
        member: &str,
        unset: &str,
    ) -> Result<()> {
        let encode = |member: &str| {
            let value = fields.member(name, member).ok_or(Malformed)?;
            let mut bytes = Vec::new();
            varuint(&mut bytes, value);
            Ok::<_, Malformed>(bytes)
        };
        let (value, default) = (encode(member)?, encode(unset)?);
        if self.effective(target, name)?.unwrap_or(default) != value {
            fields.set(name, value)?;
        }
        Ok(())
    }

    /// Writes a frame's auto layout where it is not as the file has it, or that it has none.
    pub(super) fn stack(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        stack: Option<&Stack>,
    ) -> Result<()> {
        let Some(stack) = stack else {
            self.choose(fields, target, "stackMode", "NONE", "NONE")?;
            // A frame that fits what it holds and stacks nothing is a group.
            if self.effective(target, "resizeToFit")? == Some(boolean(true)) {
                fields.set("resizeToFit", boolean(false))?;
            }
            return Ok(());
        };
        let mode = match stack.direction {
            Direction::Horizontal => "HORIZONTAL",
            Direction::Vertical => "VERTICAL",
            Direction::Grid => "GRID",
        };
        self.choose(fields, target, "stackMode", mode, "NONE")?;
        // A grid's own settings are not the window's to change.
        if stack.direction != Direction::Grid {
            let [top, right, bottom, left] = stack.padding;
            for (name, value) in [
                ("stackSpacing", stack.gap),
                ("stackCounterSpacing", stack.line_gap),
                ("stackVerticalPadding", top),
                ("stackPaddingRight", right),
                ("stackPaddingBottom", bottom),
                ("stackHorizontalPadding", left),
            ] {
                let value = floats(&[narrow(value)]);
                if self.effective(target, name)?.as_ref() != Some(&value) {
                    fields.set(name, value)?;
                }
            }
            let justify = match stack.justify {
                Justify::Start => "MIN",
                Justify::Center => "CENTER",
                Justify::End => "MAX",
                Justify::Between => "SPACE_BETWEEN",
                Justify::Evenly => "SPACE_EVENLY",
            };
            fields.set(
                "stackPrimaryAlignItems",
                choice(fields, "stackPrimaryAlignItems", justify)?,
            )?;
            // Stretched children are how the file's older field says it, which stays.
            let align = match stack.align {
                Across::Start => Some("MIN"),
                Across::Center => Some("CENTER"),
                Across::End => Some("MAX"),
                Across::Fill => None,
            };
            if let Some(align) = align {
                fields.set(
                    "stackCounterAlignItems",
                    choice(fields, "stackCounterAlignItems", align)?,
                )?;
            }
            let wrap = if stack.wrap { "WRAP" } else { "NO_WRAP" };
            self.choose(fields, target, "stackWrap", wrap, "NO_WRAP")?;
        }
        // Left out, the size along a stack hugs, whether or not the layer's did before.
        self.sizing(fields, target, Sizing::of(target.layer))
    }

    /// Writes whether auto layout leaves the layer out of its flow.
    pub(super) fn positioning(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        absolute: bool,
    ) -> Result<()> {
        let member = if absolute { "ABSOLUTE" } else { "AUTO" };
        self.choose(fields, target, "stackPositioning", member, "AUTO")
    }

    /// Writes a layer's least and most sizes: a side with no least is 0, and with no most,
    /// infinity, as `packages/fig` writes them.
    pub(super) fn limits(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        min: [Option<f64>; 2],
        max: [Option<f64>; 2],
    ) -> Result<()> {
        for (name, sides, none, bound) in [
            ("minSize", min, 0.0, ["MIN_WIDTH", "MIN_HEIGHT"]),
            ("maxSize", max, f64::INFINITY, ["MAX_WIDTH", "MAX_HEIGHT"]),
        ] {
            let encoded = |sides: [f64; 2]| {
                let mut size = fields.blank(name)?;
                size.set("value", floats(&sides.map(narrow)))?;
                Ok::<_, Malformed>(size.encode())
            };
            let value = encoded(sides.map(|side| side.unwrap_or(none)))?;
            let unset = encoded([none; 2])?;
            if self.effective(target, name)?.unwrap_or(unset) != value {
                fields.set(name, value)?;
                unbind(fields, &bound)?;
            }
        }
        Ok(())
    }

    /// Writes what follows a layer's content and what fills its stack.
    pub(super) fn sizing(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        sizing: Sizing,
    ) -> Result<()> {
        if let Some(stack) = &target.layer.stack {
            let main = usize::from(stack.direction == Direction::Vertical);
            // Left out, a stack's size along it hugs; across it, and on a grid, it is fixed.
            let along = if stack.direction == Direction::Grid {
                "FIXED"
            } else {
                "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE"
            };
            for (name, axis, unset) in [
                ("stackPrimarySizing", main, along),
                ("stackCounterSizing", 1 - main, "FIXED"),
            ] {
                let now = self.effective(target, name)?;
                let fixed = fields.member(name, "FIXED").ok_or(Malformed)?;
                let hugs = now.map_or(unset != "FIXED", |now| {
                    Reader::new(&now)
                        .varuint()
                        .is_ok_and(|value| value != fixed)
                });
                if hugs != sizing.hug[axis] {
                    let member = if sizing.hug[axis] {
                        "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE"
                    } else {
                        "FIXED"
                    };
                    self.choose(fields, target, name, member, unset)?;
                }
            }
        }
        let grow = floats(&[if sizing.grow { 1.0 } else { 0.0 }]);
        let now = self.effective(target, "stackChildPrimaryGrow")?;
        if now.unwrap_or_else(|| floats(&[0.0])) != grow {
            fields.set("stackChildPrimaryGrow", grow)?;
        }
        let align = match sizing.align {
            None => "AUTO",
            Some(Across::Start) => "MIN",
            Some(Across::Center) => "CENTER",
            Some(Across::End) => "MAX",
            Some(Across::Fill) => "STRETCH",
        };
        self.choose(fields, target, "stackChildAlignSelf", align, "AUTO")?;
        if target.layer.text.is_some() {
            let resize = match sizing.text_auto {
                [true, _] => "WIDTH_AND_HEIGHT",
                [false, true] => "HEIGHT",
                [false, false] => "NONE",
            };
            self.choose(fields, target, "textAutoResize", resize, "NONE")?;
        }
        Ok(())
    }
}
