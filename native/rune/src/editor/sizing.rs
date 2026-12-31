//! How a layer comes by its size in auto layout, set in the properties panel: fixed, hugging, or
//! filling each side, out of its frame's flow, and between a least and a most.

use open_pencil_native_model::{
    autolayout::{Mode, mode_of, modes},
    document::Layer,
    history::Property,
    layout::Direction,
};
use rune::{El, col, row};
use rune_kit_core::{Checkbox, NumberField, NumberFieldState, SegmentedControl};

use super::{
    Editor,
    inspector::{CONTENT, label, number},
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
    fn set_mode(&mut self, axis: usize, mode: Mode) {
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
    fn place(&mut self, property: impl FnOnce(&Layer) -> Property) {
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

    fn mode_row(&self, id: u32, axis: usize, offered: &[Mode]) -> El {
        let Some(page) = self.current_page() else {
            return col();
        };
        let (side, key) = [("Width", "size-width"), ("Height", "size-height")][axis];
        let labels: Vec<&str> = offered.iter().copied().map(name).collect();
        let now = mode_of(page, id, axis);
        let offered = offered.to_vec();
        let picker = SegmentedControl::new(&labels, offered.iter().position(|&mode| mode == now))
            .label(side)
            .width(Some(CONTENT))
            .key(key)
            .on_pick(move |editor: &mut Self, at, _| editor.set_mode(axis, offered[at]));
        col()
            .key(format!("{key}-row"))
            .gap(4.0)
            .child(label(side, &self.kit))
            .child(picker.build(&self.kit))
    }

    /// The settings of the layer's size in auto layout added to the panel.
    pub(super) fn sizing_rows(&self, layer: &Layer, mut panel: El) -> El {
        let Some(page) = self.current_page().filter(|_| !layer.in_instance) else {
            return panel;
        };
        let id = layer.id;
        // A grid's cells size their children their own way.
        let stacked = page
            .parent_of(id)
            .and_then(|parent| parent.stack.as_ref())
            .is_some_and(|stack| stack.direction != Direction::Grid);
        let offered = modes(page, id);
        if offered.len() > 1 {
            panel = panel
                .child(self.mode_row(id, 0, &offered))
                .child(self.mode_row(id, 1, &offered));
        }
        if stacked {
            let absolute = layer.place.absolute;
            panel = panel.child(
                Checkbox::new(absolute)
                    .label("Absolute position")
                    .on_toggle(move |editor: &mut Self| {
                        editor.place(|_| Property::Absolute(!absolute));
                    })
                    .build(&self.kit)
                    .key("absolute"),
            );
        }
        let stacks = layer
            .stack
            .as_ref()
            .is_some_and(|stack| stack.direction != Direction::Grid);
        if stacked || stacks {
            let field = |at: usize| self.limit_field(at).build(&self.kit).key(LIMITS[at].2);
            for [width, height] in [[0, 1], [2, 3]] {
                panel = panel.child(
                    row()
                        .key(format!("limits-{width}"))
                        .gap(8.0)
                        .child(field(width))
                        .child(field(height)),
                );
            }
        }
        panel
    }
}
