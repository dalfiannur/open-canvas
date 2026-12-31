//! The `Layout` section, `Auto layout` for a frame that stacks: the layer's size, how each side
//! comes by it, between a least and a most, and what the frame clips.

use open_pencil_native_model::{
    autolayout::{Mode, mode_of, modes},
    document::Layer,
    history::Property,
    layout::Direction,
};
use rune::{El, col, icon, row};
use rune_kit_core::{Checkbox, NumberField, NumberFieldState, Placement};

use super::{
    Editor,
    chrome::{Popup, menu::Command, words},
    icons,
    inspector::{ICON_ROOM, label, number, pair, section},
};
use crate::scene::TextMeasure;

/// The fields of the limits: the least sizes across and down, then the most.
const LIMITS: [(&str, &str, &str); 4] = [
    ("Min W", "Least width", "min-width"),
    ("Min H", "Least height", "min-height"),
    ("Max W", "Most width", "max-width"),
    ("Max H", "Most height", "max-height"),
];

#[derive(Default)]
pub(super) struct LimitFields([NumberFieldState; 4]);

impl LimitFields {
    pub(super) fn new(layer: Option<&Layer>) -> Self {
        let [least, most] =
            layer.map_or([[None; 2]; 2], |layer| [layer.place.min, layer.place.max]);
        Self([least[0], least[1], most[0], most[1]].map(NumberFieldState::new))
    }
}

fn name(mode: Mode) -> &'static str {
    match mode {
        Mode::Fixed => "Fixed",
        Mode::Hug => "Hug",
        Mode::Fill => "Fill",
    }
}

impl Editor {
    pub(super) fn set_mode(&mut self, axis: usize, mode: Mode) {
        let Some(id) = self.selected() else {
            return;
        };
        let Some(document) = &mut self.document else {
            return;
        };
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        if self
            .history
            .set_mode(&mut document.pages, self.page, id, axis, mode, &mut measure)
        {
            self.restructure();
            self.inspect();
        }
    }

    /// Gives the selected layer a property of its place in auto layout, as a step of its own.
    pub(super) fn place(&mut self, property: impl FnOnce(&Layer) -> Property) {
        self.history.seal();
        self.edit(property);
        self.history.seal();
        self.inspect();
        self.rebuild();
    }

    /// Sets the limit at `at` of `LIMITS`, or with `None` lifts it.
    fn limit(&mut self, at: usize, value: Option<f64>) {
        // Nothing to lay out where the field was only passed through.
        let held = self.selected_layer().is_some_and(|layer| {
            let sides = [layer.place.min, layer.place.max];
            sides[at / 2][at % 2] == value
        });
        if held {
            return;
        }
        self.place(|layer| {
            let mut sides = [layer.place.min, layer.place.max];
            sides[at / 2][at % 2] = value.filter(|side| *side >= 0.0);
            let [min, max] = sides;
            Property::Limits { min, max }
        });
    }

    fn limit_field(&self, at: usize) -> NumberField {
        let (prefix, label, _) = LIMITS[at];
        number(prefix, &self.inspector.limits.0[at])
            .label(label)
            .placeholder("None")
            .min(0.0)
            // A size typed is not a limit until it is whole: a most of 300 starts as 3.
            .on_edit(move |editor: &mut Self| &mut editor.inspector.limits.0[at])
            .on_commit(move |editor: &mut Self, value| editor.limit(at, value))
    }

    /// Whether the layer is a child of a frame that stacks, and so can leave its flow. A grid's
    /// cells size their children their own way.
    pub(super) fn stacked(&self, layer: &Layer) -> bool {
        !layer.in_instance
            && self
                .current_page()
                .and_then(|page| page.parent_of(layer.id))
                .and_then(|parent| parent.stack.as_ref())
                .is_some_and(|stack| stack.direction != Direction::Grid)
    }

    /// The button at the end of a side's field that says how the side comes by its size.
    fn mode_menu(&self, layer: &Layer, axis: usize, overlays: &mut Vec<El>) -> Option<El> {
        let page = self.current_page().filter(|_| !layer.in_instance)?;
        let offered = modes(page, layer.id);
        let limited = self.stacked(layer)
            || layer
                .stack
                .as_ref()
                .is_some_and(|stack| stack.direction != Direction::Grid);
        if offered.len() < 2 && !limited {
            return None;
        }
        let t = self.tokens();
        let now = mode_of(page, layer.id, axis);
        let (side, key) = [
            ("Width sizing", "size-width"),
            ("Height sizing", "size-height"),
        ][axis];
        let shown = if now == Mode::Fixed { "" } else { name(now) };
        let trigger = row()
            .key(key)
            .h(20.0)
            .px(2.0)
            .radius(4.0)
            .center_y()
            .hover(t.hover)
            .label(side)
            .child(words(shown, t.muted))
            .child(icon(&icons::CHEVRON, 14.0).color(t.muted));
        let mut items: Vec<_> = offered
            .iter()
            .map(|&mode| ((name(mode), "", Command::SizeMode(axis, mode)), None))
            .collect();
        if limited {
            items.push((("Add min and max", "", Command::ShowLimits), None));
        }
        Some(self.dropdown(
            Popup::Size(axis),
            trigger,
            &items,
            Placement::BottomEnd,
            overlays,
        ))
    }

    fn size_field(&self, layer: &Layer, axis: usize, overlays: &mut Vec<El>) -> El {
        let fields = &self.inspector;
        let (prefix, key) = [("W", "width"), ("H", "height")][axis];
        let state = [&fields.width, &fields.height][axis];
        // A shape the file only holds drawn keeps its size, as its component says an
        // instance's.
        let field = number(prefix, state)
            .disabled(!layer.resizable() || layer.in_instance)
            .min(0.0)
            .on_edit(move |editor: &mut Self| {
                if axis == 0 {
                    &mut editor.inspector.width
                } else {
                    &mut editor.inspector.height
                }
            })
            .on_change(move |editor: &mut Self, value| {
                if let Some(value) = value {
                    editor.edit(|layer| {
                        let mut size = layer.size;
                        size[axis] = value;
                        Property::Size(size)
                    });
                }
            });
        let menu = self.mode_menu(layer, axis, overlays);
        let field = if menu.is_some() {
            field.suffix(ICON_ROOM.repeat(2))
        } else {
            field
        };
        row()
            .child(field.build(self.kit()).key(key))
            .children(menu.map(|menu| row().pin(None, Some(2.0), Some(2.0), None).child(menu)))
    }

    /// The `Layout` section of the selected layer.
    pub(super) fn layout_section(&self, layer: &Layer, overlays: &mut Vec<El>) -> El {
        let frame = matches!(layer.kind.as_str(), "Frame" | "Symbol" | "Instance");
        let mut actions = Vec::new();
        if frame {
            actions.push(self.dummy(&icons::RESIZE_TO_FIT, "Resize to fit", "Resizing to fit"));
        }
        actions.extend(self.stack_toggle(layer));
        let mut body = self.stack_body(layer);
        let lock = self.dummy(&icons::LINK, "Lock aspect ratio", "Locking the ratio");
        body.push(pair(
            self.size_field(layer, 0, overlays),
            self.size_field(layer, 1, overlays),
            Some(lock),
        ));
        if layer.in_instance {
            body.push(label("Placed by its component.", self));
        }
        let [least, most] = [layer.place.min, layer.place.max];
        let limited = least.iter().chain(&most).any(Option::is_some);
        if limited || self.inspector.limits_shown {
            let field = |at: usize| self.limit_field(at).build(self.kit()).key(LIMITS[at].2);
            for [width, height] in [[0, 1], [2, 3]] {
                body.push(
                    row()
                        .key(format!("limits-{width}"))
                        .gap(8.0)
                        .child(field(width))
                        .child(field(height)),
                );
            }
        }
        // A group is as large as what it holds: it has nothing to clip.
        if frame && !layer.fits_children {
            body.push(
                col().key("clip").child(
                    Checkbox::new(layer.clips)
                        .label("Clip content")
                        .on_toggle(|editor: &mut Self| editor.toggle_clipping())
                        .build(self.kit()),
                ),
            );
        }
        let stacks = layer.stack.is_some();
        let named = if stacks { "Auto layout" } else { "Layout" };
        section(self, named, actions, body)
    }

    /// Has the selected frame clip what it holds, or not.
    fn toggle_clipping(&mut self) {
        self.history.seal();
        self.edit(|layer| Property::Clips(!layer.clips));
        self.history.seal();
    }
}
