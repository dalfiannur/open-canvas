//! What an edit gives a layer: one property and its value.

use std::mem::{discriminant, swap};

use super::{
    EffectSource, Entry, EntrySource, PaintList, PaintSlot, Source,
    effects::{effect_entries, set_effect_entries},
};
use crate::boolean::BooleanOp;
use crate::{
    compose::Mask,
    document::{Affine, Layer, StrokeSide},
    grids::LayoutGrid,
    layout::Constraint,
    layout::{Sizing, Stack},
    paint::{Effect, Rgba},
    props::{Binding, Componentry},
    regular::Regular,
    relocate::Move,
    remove::Slot,
    styles::{Style, StyleSlot},
    text::{Finish, Look},
};

/// What a layer that holds others is: a frame, a group, or a main component.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Role {
    pub component: bool,
    /// Sized to what it holds.
    pub group: bool,
}

impl Role {
    #[must_use]
    pub fn of(layer: &Layer) -> Self {
        Self {
            component: layer.kind == "Symbol",
            group: layer.fits_children,
        }
    }

    /// Exchanges this role with the layer's.
    fn swap(&mut self, layer: &mut Layer) {
        let held = Self::of(layer);
        layer.kind = if self.component { "Symbol" } else { "Frame" }.to_owned();
        layer.fits_children = self.group;
        *self = held;
    }
}

/// One property of a layer, with a value for it. A paint is named by its position, and is a solid
/// color.
#[derive(Debug, Clone, PartialEq)]
pub enum Property {
    Name(String),
    Visible(bool),
    Opacity(f32),
    /// Where the layer sits in its parent.
    Position([f64; 2]),
    /// Where it sits and how it is turned or mirrored, whole. A save writes it as a position,
    /// which holds the whole transform.
    Transform(Affine),
    /// Whether a frame or a group is a main component.
    Component(Role),
    Size([f64; 2]),
    Radii([f32; 4]),
    Fill(usize, Rgba),
    Stroke(usize, Rgba),
    /// A solid paint added or removed.
    Paint(PaintSlot),
    /// The paints of a list, each by the one of the file it is written over, where they are not
    /// the file's one for one: what a save writes of added and removed paints.
    Repaint(PaintList, Vec<Source>),
    StrokeWeight(f32),
    /// Which side of the outline the stroke is drawn on.
    StrokeSide(StrokeSide),
    /// Whether the paint at this place among all of a list shows.
    Shown(PaintList, usize, bool),
    /// Whether a frame clips what it holds.
    Clips(bool),
    /// Whether a layer masks the siblings above it, and by what of it.
    Mask(Option<Mask>),
    /// Which boolean operation a layer is.
    Operation(BooleanOp),
    /// How the layer follows its frame's sides, across then down, as the frame is resized.
    Constraints([Constraint; 2]),
    /// A page's name, which is of no layer.
    PageName(String),
    /// What a page's canvas is painted.
    PageColor(Option<Rgba>),
    /// Whether a page is deleted.
    PageRemoved(bool),
    /// Where a page comes among the pages, as [`Document::page_moves`] says.
    ///
    /// [`Document::page_moves`]: crate::document::Document::page_moves
    PagePosition(Vec<u8>),
    /// The shadows and blurs, whole, those switched off among them.
    Effects(Vec<(Effect, bool)>),
    /// A frame's auto layout, or none.
    Stack(Option<Box<Stack>>),
    /// Whether auto layout leaves the layer where its constraints keep it.
    Absolute(bool),
    /// The sides of a polygon, or the points of a star and how deep they are cut.
    Regular(Regular),
    /// The least and most sizes auto layout gives the layer, across then down.
    Limits {
        min: [Option<f64>; 2],
        max: [Option<f64>; 2],
    },
    /// The effects, each by the one of the file it is written over: what a save writes of them.
    Recast(Vec<(Effect, bool, EffectSource)>),
    /// A frame's layout guides, each with whether it shows.
    Grids(Vec<(LayoutGrid, bool)>),
    /// The guides, each by the one of the file it is written over: what a save writes of them.
    Regrid(Vec<(LayoutGrid, bool, EntrySource<LayoutGrid>)>),
    Characters(String),
    FontSize(f32),
    /// A text's own style: font, alignment, and spacing.
    Look(Box<Look>),
    /// The style as it is and as the file has it: what a save writes of what differs.
    Relook(Box<[Look; 2]>),
    /// Where the layer comes among its siblings.
    Order(usize),
    /// What follows its content, and what fills its stack.
    Sizing(Sizing),
    /// The row and column of a grid the layer starts in, by their ids.
    Cell([u64; 2]),
    /// Position and size at once, as a dragged handle gives them.
    Bounds {
        position: [f64; 2],
        size: [f64; 2],
    },
    /// The style a part of the layer follows, or none.
    Linked(StyleSlot, Option<u64>),
    /// All the paints of a list, as a style gives them.
    Paints(PaintList, Vec<Entry>),
    /// What a text style sets of a text that its look and size do not tell.
    Typeset(Box<Finish>),
    /// The component an instance places.
    Swap(u64),
    /// What a layer says of component properties, whole.
    Componentry(Box<Componentry>),
    /// What of a layer component properties decide.
    Bindings(Vec<Binding>),
    /// A style of the file, whole, by its GUID.
    Style(Box<Style>),
    /// The layer taken out of its page, or put back.
    Removed(Slot),
    /// The layer in another parent, or at another turn among its siblings, at the same place on
    /// the page.
    Moved(Move),
}

impl Property {
    /// What the property is called.
    #[must_use]
    pub fn label(&self) -> &'static str {
        match self {
            Self::Name(_) => "name",
            Self::Visible(_) => "visibility",
            Self::Opacity(_) => "opacity",
            Self::Position(_) => "position",
            Self::Transform(_) => "rotation",
            Self::Component(_) => "component",
            Self::Size(_) => "size",
            Self::Radii(_) => "radius",
            Self::Fill(..)
            | Self::Paint(PaintSlot {
                list: PaintList::Fills,
                ..
            })
            | Self::Repaint(PaintList::Fills, _)
            | Self::Shown(PaintList::Fills, ..) => "fill",
            Self::Stroke(..)
            | Self::Paint(PaintSlot {
                list: PaintList::Strokes,
                ..
            })
            | Self::Repaint(PaintList::Strokes, _)
            | Self::Shown(PaintList::Strokes, ..) => "stroke",
            Self::StrokeWeight(_) => "stroke weight",
            Self::StrokeSide(_) => "stroke position",
            Self::Clips(_) => "clipping",
            Self::Mask(_) => "mask",
            Self::Operation(_) => "boolean operation",
            Self::Constraints(_) => "constraints",
            Self::PageName(_) => "page name",
            Self::PageColor(_) => "page color",
            Self::PageRemoved(_) => "page",
            Self::PagePosition(_) => "page order",
            Self::Effects(_) | Self::Recast(_) => "effect",
            Self::Grids(_) | Self::Regrid(_) => "layout guide",
            Self::Stack(_) => "auto layout",
            Self::Absolute(_) => "positioning",
            Self::Regular(_) => "shape",
            Self::Limits { .. } => "size limits",
            Self::Characters(_) => "text",
            Self::FontSize(_) => "font size",
            Self::Look(_) | Self::Relook(_) => "text style",
            Self::Order(_) => "order",
            Self::Sizing(_) => "sizing",
            Self::Cell(_) => "cell",
            Self::Bounds { .. } => "size",
            Self::Removed(_) => "removal",
            Self::Linked(StyleSlot::Fill, _) => "fill style",
            Self::Linked(StyleSlot::Stroke, _) => "stroke style",
            Self::Linked(StyleSlot::Text, _) => "text style link",
            Self::Linked(StyleSlot::Effect, _) => "effect style",
            Self::Linked(StyleSlot::Grid, _) => "layout guide style",
            Self::Paints(PaintList::Fills, _) => "fill",
            Self::Paints(PaintList::Strokes, _) => "stroke",
            Self::Typeset(_) => "text style",
            Self::Style(_) => "style",
            Self::Swap(_) => "variant",
            Self::Componentry(_) => "component property",
            Self::Bindings(_) => "property binding",
            Self::Moved(_) => "move",
        }
    }

    /// Exchanges this value with the layer's. False, changing nothing, on a layer without the
    /// property.
    pub(super) fn swap(&mut self, layer: &mut Layer) -> bool {
        match self {
            Self::Name(name) => swap(name, &mut layer.name),
            Self::Visible(visible) => swap(visible, &mut layer.visible),
            Self::Opacity(opacity) => swap(opacity, &mut layer.opacity),
            Self::Position([x, y]) => {
                swap(x, &mut layer.transform.tx);
                swap(y, &mut layer.transform.ty);
            }
            Self::Transform(transform) => swap(transform, &mut layer.transform),
            Self::Component(role) => role.swap(layer),
            Self::Size(size) => swap(size, &mut layer.size),
            Self::Bounds { position, size } => {
                swap(&mut position[0], &mut layer.transform.tx);
                swap(&mut position[1], &mut layer.transform.ty);
                swap(size, &mut layer.size);
            }
            Self::Radii(radii) => swap(radii, &mut layer.corner_radii),
            Self::Fill(index, color) => return PaintList::Fills.recolor(layer, *index, color),
            Self::Stroke(index, color) => {
                return PaintList::Strokes.recolor(layer, *index, color);
            }
            Self::Shown(list, index, shown) => return list.show(layer, *index, shown),
            Self::Swap(component) => {
                let Some(held) = &mut layer.component else {
                    return false;
                };
                swap(component, held);
            }
            Self::Componentry(componentry) => {
                let mut held = layer.props.take().unwrap_or_default();
                std::mem::swap(&mut held, componentry);
                layer.props = (!held.is_empty()).then_some(held);
            }
            Self::Bindings(bindings) => swap(bindings, &mut layer.bindings),
            Self::Linked(slot, style) => {
                if *slot == StyleSlot::Text && layer.text.is_none() {
                    return false;
                }
                swap(style, layer.styles.slot_mut(*slot));
            }
            Self::Paints(list, entries) => {
                let held = list.entries(layer);
                list.set_entries(
                    layer,
                    entries
                        .drain(..)
                        .map(|entry| ((entry.fill, entry.blend), entry.shown)),
                );
                *entries = held;
            }
            Self::Typeset(finish) => {
                let Some(text) = &mut layer.text else {
                    return false;
                };
                text.refinish(finish);
            }
            Self::StrokeSide(side) => swap(side, &mut layer.stroke_side),
            // A group is as large as what it holds, which the file says it clips none of.
            Self::Clips(clips) => {
                if layer.fits_children {
                    return false;
                }
                swap(clips, &mut layer.clips);
            }
            Self::Mask(mask) => swap(mask, &mut layer.mask),
            Self::Operation(op) => {
                let Some(held) = &mut layer.boolean else {
                    return false;
                };
                swap(op, held);
            }
            Self::Constraints(constraints) => swap(constraints, &mut layer.place.constraints),
            Self::Paint(slot) => return slot.swap(layer),
            Self::StrokeWeight(weight) => swap(weight, &mut layer.stroke_weight),
            Self::Effects(effects) => {
                let held = effect_entries(layer);
                set_effect_entries(layer, effects);
                *effects = held;
            }
            Self::Grids(grids) => swap(grids, &mut layer.grids),
            Self::Stack(stack) => swap(stack, &mut layer.stack),
            Self::Absolute(absolute) => swap(absolute, &mut layer.place.absolute),
            Self::Regular(shape) => {
                let Some(held) = layer.regular else {
                    return false;
                };
                layer.redraw(*shape);
                *shape = held;
            }
            Self::Limits { min, max } => {
                swap(min, &mut layer.place.min);
                swap(max, &mut layer.place.max);
            }
            Self::Characters(characters) => {
                let Some(text) = &mut layer.text else {
                    return false;
                };
                swap(characters, &mut text.characters);
            }
            Self::FontSize(size) => {
                let Some(text) = &mut layer.text else {
                    return false;
                };
                swap(size, &mut text.size);
            }
            Self::Look(look) => {
                let Some(text) = &mut layer.text else {
                    return false;
                };
                text.restyle(look);
            }
            // A place among siblings is not the layer's own: `apply` moves it, and changes
            // what is a page's.
            Self::Order(_)
            | Self::Style(_)
            | Self::PageName(_)
            | Self::PageColor(_)
            | Self::PageRemoved(_)
            | Self::PagePosition(_)
            | Self::Removed(_)
            | Self::Moved(_)
            | Self::Repaint(..)
            | Self::Recast(_)
            | Self::Regrid(_)
            | Self::Relook(_) => return false,
            Self::Sizing(sizing) => sizing.swap(layer),
            Self::Cell([row, column]) => {
                let Some(cell) = &mut layer.place.cell else {
                    return false;
                };
                swap(row, &mut cell.row);
                swap(column, &mut cell.column);
            }
        }
        true
    }

    /// Whether both are values of the same property.
    pub(crate) fn is_like(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Fill(a, _), Self::Fill(b, _)) | (Self::Stroke(a, _), Self::Stroke(b, _)) => {
                a == b
            }
            (Self::Paint(a), Self::Paint(b)) => a.list == b.list,
            (Self::Repaint(a, _), Self::Repaint(b, _))
            | (Self::Paints(a, _), Self::Paints(b, _)) => a == b,
            (Self::Linked(a, _), Self::Linked(b, _)) => a == b,
            (Self::Style(a), Self::Style(b)) => a.guid == b.guid,
            (Self::Shown(a, one, _), Self::Shown(b, other, _)) => a == b && one == other,
            // A color of a list written whole is checked with the list, as are all the paints a
            // style gives.
            (Self::Recast(_), Self::Effects(_))
            | (Self::Regrid(_), Self::Grids(_))
            | (Self::Relook(_), Self::Look(_))
            | (
                Self::Repaint(PaintList::Fills, _) | Self::Fill(..),
                Self::Paints(PaintList::Fills, _),
            )
            | (
                Self::Repaint(PaintList::Strokes, _) | Self::Stroke(..),
                Self::Paints(PaintList::Strokes, _),
            )
            | (
                Self::Repaint(PaintList::Fills, _),
                Self::Fill(..) | Self::Shown(PaintList::Fills, ..),
            )
            | (
                Self::Repaint(PaintList::Strokes, _),
                Self::Stroke(..) | Self::Shown(PaintList::Strokes, ..),
            ) => true,
            _ => discriminant(self) == discriminant(other),
        }
    }
}
