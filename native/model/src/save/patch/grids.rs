//! Writes a frame's layout guides.

use super::{
    super::{fields::signed, new::choice},
    *,
};
use crate::{
    grids::{GridAlign, GridPattern, LayoutGrid},
    history::EntrySource as From,
    styles::StyleSlot,
};

/// Writes what of `grid` differs from `was`, or all of it, each taken off its variable.
fn write(entry: &mut Fields<'_>, grid: LayoutGrid, was: Option<LayoutGrid>) -> Result<()> {
    if was.is_none_or(|was| was.pattern != grid.pattern) {
        let (pattern, axis) = match grid.pattern {
            GridPattern::Grid => ("GRID", "X"),
            GridPattern::Columns => ("STRIPES", "X"),
            GridPattern::Rows => ("STRIPES", "Y"),
        };
        entry.set("pattern", choice(entry, "pattern", pattern)?)?;
        entry.set("axis", choice(entry, "axis", axis)?)?;
    }
    if was.is_none_or(|was| was.align != grid.align) {
        let align = match grid.align {
            GridAlign::Min => "MIN",
            GridAlign::Center => "CENTER",
            GridAlign::Max => "MAX",
            GridAlign::Stretch => "STRETCH",
        };
        entry.set("type", choice(entry, "type", align)?)?;
    }
    if was.is_none_or(|was| was.count != grid.count) {
        // `Auto` is the largest count.
        let count = grid.count.map_or(i32::MAX, |count| {
            i32::try_from(count).unwrap_or(i32::MAX - 1)
        });
        entry.remove("numSectionsVar");
        entry.set("numSections", signed(count))?;
    }
    let lengths = [
        ("sectionSize", grid.size, was.map(|was| was.size)),
        ("gutterSize", grid.gutter, was.map(|was| was.gutter)),
        ("offset", grid.offset, was.map(|was| was.offset)),
    ];
    for (name, value, old) in lengths {
        if old.is_none_or(|old| old.to_bits() != value.to_bits()) {
            entry.remove(&format!("{name}Var"));
            entry.set(name, floats(&[value]))?;
        }
    }
    if was.is_none_or(|was| was.color != grid.color) {
        entry.set("color", floats(&grid.color.0))?;
    }
    Ok(())
}

/// The guides list of a record as `grids` has them, keeping those of `file` it still has.
pub(in crate::save) fn written<'d>(
    holder: &Fields<'d>,
    file: &[Fields<'d>],
    grids: &[(LayoutGrid, bool, From<LayoutGrid>)],
) -> Result<Vec<Fields<'d>>> {
    let mut written = Vec::new();
    for &(grid, shown, source) in grids {
        let mut entry = match source {
            From::Kept(at) | From::Changed(at, _) => {
                let mut entry = file.get(at).ok_or(Malformed)?.clone();
                if let From::Changed(_, was) = source {
                    write(&mut entry, grid, Some(was))?;
                }
                entry
            }
            From::New => {
                let mut entry = holder.blank("layoutGrids")?;
                write(&mut entry, grid, None)?;
                entry
            }
        };
        entry.set("visible", boolean(shown))?;
        written.push(entry);
    }
    Ok(written)
}

impl<'d> Patch<'d> {
    /// Writes a frame's layout guides as it has them.
    pub(super) fn regrid(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        grids: &[(LayoutGrid, bool, From<LayoutGrid>)],
    ) -> Result<()> {
        if let Some(style) = target.layer.styles.grid {
            return self.copy_style(fields, StyleSlot::Grid, style);
        }
        let name = "layoutGrids";
        let mut holder = fields.clone();
        if let Some(value) = self.effective(target, name)? {
            holder.set(name, value)?;
        }
        let written = written(&holder, &holder.list(name)?, grids)?;
        fields.set_list(name, &written)?;
        self.detach(fields, target, "styleIdForGrid")
    }
}
