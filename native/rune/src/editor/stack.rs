//! A frame's auto layout: added by `Shift+A` or the properties panel, and set there.

use open_pencil_native_model::{
    document::Layer,
    history::Property,
    layout::{Across, Direction, Justify, Sizing, Stack},
};
use rune::{El, Tx, canvas, col, el, row};
use rune_kit_core::{
    Checkbox, IconButton, IconButtonVariant, NumberField, NumberFieldState, SegmentedControl,
};

use super::{
    Editor,
    corners::picture,
    inspector::{CONTENT, button, heading, label, number},
    layers,
};
use crate::scene::TextMeasure;

const BUTTON: f32 = 26.0;
/// The side of its picture, the one the corners' button has.
const PICTURE: f32 = 14.0;

const DIRECTIONS: [Direction; 2] = [Direction::Horizontal, Direction::Vertical];
const JUSTIFIES: [Justify; 4] = [
    Justify::Start,
    Justify::Center,
    Justify::End,
    Justify::Between,
];
const ALIGNS: [Across; 3] = [Across::Start, Across::Center, Across::End];

/// The fields of the padding, in the order of `Stack::padding`.
const SIDES: [(&str, &str); 4] = [
    ("T", "Top padding"),
    ("R", "Right padding"),
    ("B", "Bottom padding"),
    ("L", "Left padding"),
];

/// A number of a stack.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Room {
    Gap,
    /// The padding left and right.
    Across,
    /// The padding above and below.
    Down,
    Side(usize),
}

impl Room {
    fn of(self, stack: &Stack) -> Option<f64> {
        let [top, right, bottom, left] = stack.padding;
        let pair = |a: f64, b: f64| (a.to_bits() == b.to_bits()).then_some(a);
        match self {
            Self::Gap => Some(stack.gap),
            Self::Across => pair(left, right),
            Self::Down => pair(top, bottom),
            Self::Side(side) => Some(stack.padding[side]),
        }
    }

    fn set(self, stack: &mut Stack, value: f64) {
        match self {
            Self::Gap => {
                // Wrapped lines keep their own gap only where they had one.
                if stack.line_gap.to_bits() == stack.gap.to_bits() {
                    stack.line_gap = value;
                }
                stack.gap = value;
            }
            Self::Across => [stack.padding[1], stack.padding[3]] = [value; 2],
            Self::Down => [stack.padding[0], stack.padding[2]] = [value; 2],
            Self::Side(side) => stack.padding[side] = value,
        }
    }

    fn at(self) -> usize {
        match self {
            Self::Gap => 0,
            Self::Across => 1,
            Self::Down => 2,
            Self::Side(side) => 3 + side,
        }
    }
}

const ROOMS: [Room; 7] = [
    Room::Gap,
    Room::Across,
    Room::Down,
    Room::Side(0),
    Room::Side(1),
    Room::Side(2),
    Room::Side(3),
];

#[derive(Default)]
pub(super) struct StackFields {
    /// Whether each side of the padding has a field of its own, which stays so from layer to
    /// layer.
    independent: bool,
    rooms: [NumberFieldState; 7],
}

impl StackFields {
    /// The fields of `stack`, open or closed as `previous` were.
    pub(super) fn new(stack: Option<&Stack>, previous: &Self) -> Self {
        Self {
            independent: previous.independent,
            rooms: ROOMS.map(|room| NumberFieldState::new(stack.and_then(|stack| room.of(stack)))),
        }
    }
}

impl Editor {
    /// The selected frame, where it is one whose auto layout can be set.
    fn stackable(&self) -> Option<&Layer> {
        let id = self.selected()?;
        self.document.as_ref()?.stackable(self.page, id).ok()?;
        self.selected_layer()
    }

    /// Gives the selected frame auto layout, or wraps the selected layers in a frame that has it.
    pub(super) fn auto_layout(&mut self, tx: &mut Tx) {
        self.stop_writing();
        if self.selection.is_empty() {
            return;
        }
        let framed = self
            .stackable()
            .filter(|frame| frame.stack.is_none())
            .map(|frame| frame.id);
        let Some(document) = &mut self.document else {
            return;
        };
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        let stacked = match framed {
            Some(id) => self
                .history
                .add_stack(&mut document.pages, self.page, id, &mut measure)
                .then_some(id),
            None => {
                match self
                    .history
                    .wrap_in_stack(document, self.page, &self.selection, &mut measure)
                {
                    Ok(id) => Some(id),
                    Err(refusal) => {
                        self.notice = Some(refusal.to_string());
                        None
                    }
                }
            }
        };
        let Some(id) = stacked else {
            return;
        };
        self.restructure();
        self.choose(vec![id]);
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    /// Changes the selected frame's auto layout, and lays it out.
    fn set_stack(&mut self, change: impl FnOnce(&mut Stack)) {
        let Some(mut stack) = self.stackable().and_then(|frame| frame.stack.clone()) else {
            return;
        };
        change(&mut stack);
        self.edit(|_| Property::Stack(Some(stack)));
        self.inspect_geometry();
        self.rebuild();
    }

    /// As [`Editor::set_stack`], as a step of its own.
    fn choose_stack(&mut self, change: impl FnOnce(&mut Stack)) {
        self.history.seal();
        self.set_stack(change);
        self.history.seal();
        self.inspect();
    }

    fn remove_stack(&mut self) {
        self.history.seal();
        self.edit(|_| Property::Stack(None));
        self.history.seal();
        self.inspect();
        self.rebuild();
    }

    fn hug(&mut self, axis: usize) {
        self.history.seal();
        self.edit(|layer| {
            let mut sizing = Sizing::of(layer);
            sizing.hug[axis] = !sizing.hug[axis];
            Property::Sizing(sizing)
        });
        self.history.seal();
        self.inspect_geometry();
        self.rebuild();
    }

    fn room_field(&self, room: Room) -> NumberField {
        let at = room.at();
        let (prefix, name) = match room {
            Room::Gap => ("Gap", "Gap"),
            Room::Across => ("Pad X", "Horizontal padding"),
            Room::Down => ("Pad Y", "Vertical padding"),
            Room::Side(side) => SIDES[side],
        };
        let field = number(prefix, &self.inspector.stack.rooms[at])
            .label(name)
            .placeholder("Mixed")
            .on_edit(move |editor: &mut Self| &mut editor.inspector.stack.rooms[at])
            .on_change(move |editor: &mut Self, value| {
                let Some(value) = value else {
                    return;
                };
                editor.set_stack(|stack| room.set(stack, value));
                // The field being typed in keeps its text.
                let stack = editor
                    .selected_layer()
                    .and_then(|layer| layer.stack.clone());
                let fields = StackFields::new(stack.as_deref(), &editor.inspector.stack);
                for (other, field) in fields.rooms.into_iter().enumerate() {
                    if other != at {
                        editor.inspector.stack.rooms[other] = field;
                    }
                }
            });
        // A gap may be negative, so that children overlap.
        if room == Room::Gap {
            field
        } else {
            field.min(0.0)
        }
    }

    fn room(&self, room: Room, key: &str) -> El {
        self.room_field(room).build(&self.kit).key(key)
    }

    fn stack_settings(&self, stack: &Stack) -> El {
        let kit = &self.kit;
        let segments = |key: &str, name: &str, labels: &[&str], at: Option<usize>| {
            SegmentedControl::new(labels, at)
                .label(name)
                .width(Some(CONTENT))
                .key(key)
        };
        let direction = segments(
            "stack-direction",
            "Direction",
            &["Horizontal", "Vertical"],
            DIRECTIONS.iter().position(|&of| of == stack.direction),
        )
        .on_pick(|editor: &mut Self, at, _| {
            editor.choose_stack(|stack| {
                stack.direction = DIRECTIONS[at];
                // Only a row wraps.
                stack.wrap &= at == 0;
            });
        });
        let justify = segments(
            "stack-justify",
            "Alignment along",
            // `Auto`, as Figma calls a gap that is whatever room there is.
            &["Start", "Mid", "End", "Auto"],
            JUSTIFIES.iter().position(|&of| of == stack.justify),
        )
        .on_pick(|editor: &mut Self, at, _| {
            editor.choose_stack(|stack| stack.justify = JUSTIFIES[at]);
        });
        let align = segments(
            "stack-align",
            "Alignment across",
            &["Start", "Center", "End"],
            ALIGNS.iter().position(|&of| of == stack.align),
        )
        .on_pick(|editor: &mut Self, at, _| {
            editor.choose_stack(|stack| stack.align = ALIGNS[at]);
        });
        let independent = self.inspector.stack.independent;
        let sides = IconButton::from_el_with(|color| canvas(picture(color)).size(PICTURE, PICTURE))
            .variant(IconButtonVariant::Ghost)
            .label("Each side of the padding")
            .help("Each side of the padding")
            .side(BUTTON)
            .pressed(independent)
            .on_press(|editor: &mut Self| {
                let independent = &mut editor.inspector.stack.independent;
                *independent = !*independent;
            });
        let mut settings = col()
            .key("stack-settings")
            .gap(6.0)
            .child(direction.build(kit))
            .child(
                row()
                    .gap(8.0)
                    .center_y()
                    .child(self.room(Room::Gap, "stack-gap"))
                    .child(sides.build(kit).key("stack-sides")),
            );
        if independent {
            for [first, second] in [[0, 1], [3, 2]] {
                settings = settings.child(
                    row()
                        .gap(8.0)
                        .child(self.room(Room::Side(first), SIDES[first].0))
                        .child(self.room(Room::Side(second), SIDES[second].0)),
                );
            }
        } else {
            settings = settings.child(
                row()
                    .gap(8.0)
                    .child(self.room(Room::Across, "stack-pad-x"))
                    .child(self.room(Room::Down, "stack-pad-y")),
            );
        }
        settings = settings
            .child(label("Along", kit))
            .child(justify.build(kit))
            .child(label("Across", kit))
            .child(align.build(kit));
        let check = |on: bool, name: &str, key: &str, axis: usize| {
            Checkbox::new(on)
                .label(name)
                .on_toggle(move |editor: &mut Self| editor.hug(axis))
                .build(kit)
                .key(key)
        };
        settings = settings.child(
            row()
                .gap(12.0)
                .child(check(stack.hug[0], "Hug width", "hug-width", 0))
                .child(check(stack.hug[1], "Hug height", "hug-height", 1)),
        );
        if stack.direction == Direction::Horizontal {
            let wrap = stack.wrap;
            settings = settings.child(
                Checkbox::new(wrap)
                    .label("Wrap")
                    .on_toggle(move |editor: &mut Self| {
                        editor.choose_stack(|stack| stack.wrap = !wrap);
                    })
                    .build(kit)
                    .key("wrap"),
            );
        }
        settings
    }

    /// The auto layout section of a frame added to the panel.
    pub(super) fn stack_rows(&self, layer: &Layer, panel: El) -> El {
        let kit = &self.kit;
        if self.stackable().is_none_or(|frame| frame.id != layer.id) {
            return panel;
        }
        let header = row()
            .key("auto-layout")
            .w_full()
            .center_y()
            .pt(8.0)
            .child(heading("Auto layout", kit).pt(0.0))
            .child(el().grow(1.0));
        let Some(stack) = &layer.stack else {
            let add = button("+", "Add auto layout".to_owned(), kit)
                .on_press(|editor: &mut Self, tx: &mut Tx| editor.auto_layout(tx));
            return panel.child(header.child(add));
        };
        let remove = button("\u{2212}", "Remove auto layout".to_owned(), kit)
            .on_press(|editor: &mut Self| editor.remove_stack());
        let panel = panel.child(header.child(remove));
        if stack.direction == Direction::Grid {
            return panel.child(label("A grid's columns and rows stay as they are.", kit));
        }
        panel.child(self.stack_settings(stack))
    }
}
