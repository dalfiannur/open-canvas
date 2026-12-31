//! A frame's auto layout: added by `Shift+A` or the `Layout` section, and set there.

use open_pencil_native_model::{
    document::Layer,
    history::Property,
    layout::{Across, Direction, Justify, Stack},
};
use rune::{El, Icon, Tx, col, el, row};
use rune_kit_core::{NumberField, NumberFieldState};

use super::{
    Editor,
    chrome::icon_button,
    icons,
    inspector::{CONTENT, HALF, ICON_ROOM, icon_segments, iconed, label, number, pair, pair_with},
    layers,
};
use crate::scene::TextMeasure;

/// The names of the alignment grid's lines: down, then across.
const DOWN: [&str; 3] = ["top", "middle", "bottom"];
const ALONG: [&str; 3] = ["left", "center", "right"];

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

    fn room_field(&self, room: Room) -> NumberField {
        let at = room.at();
        let (prefix, name) = match room {
            Room::Gap => (ICON_ROOM, "Gap"),
            Room::Across => (ICON_ROOM, "Horizontal padding"),
            Room::Down => (ICON_ROOM, "Vertical padding"),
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
        self.room_field(room).build(self.kit()).key(key)
    }

    fn room_icon(&self, room: Room, key: &str, glyph: &'static Icon) -> El {
        iconed(self, self.room(room, key), glyph)
    }

    /// Where the children gather: a press on one of nine places.
    fn alignment_grid(&self, stack: &Stack) -> El {
        let t = self.tokens();
        let across = stack.direction == Direction::Horizontal;
        let main = JUSTIFIES.iter().position(|&of| of == stack.justify);
        let cross = ALIGNS.iter().position(|&of| of == stack.align);
        let spaced = stack.justify == Justify::Between;
        let mut grid = col()
            .key("stack-grid")
            .w(HALF)
            .h(56.0)
            .px(4.0)
            .py(4.0)
            .radius(5.0)
            .fill(t.field)
            .label("Alignment");
        for (down, row_name) in DOWN.iter().enumerate() {
            let mut line = row().w_full().grow(1.0);
            for (along, column_name) in ALONG.iter().enumerate() {
                let (justify, align) = if across { (along, down) } else { (down, along) };
                let on = cross == Some(align) && (spaced || main == Some(justify));
                let dot = if on {
                    el().size(8.0, 8.0).radius(2.0).fill(t.brand)
                } else {
                    el().size(2.0, 2.0).radius(1.0).fill(t.faint)
                };
                let name = format!("Align {row_name} {column_name} inside");
                line = line.child(
                    row()
                        .key(name.clone())
                        .grow(1.0)
                        .h_full()
                        .center()
                        .label(name)
                        .hover(t.hover)
                        .on_press(move |editor: &mut Self| {
                            editor.choose_stack(|stack| {
                                stack.align = ALIGNS[align];
                                // A gap that is whatever room there is stays so.
                                if stack.justify != Justify::Between {
                                    stack.justify = JUSTIFIES[justify];
                                }
                            });
                        })
                        .child(dot),
                );
            }
            grid = grid.child(line);
        }
        grid
    }

    fn stack_settings(&self, stack: &Stack) -> Vec<El> {
        let direction = icon_segments(
            self,
            "stack-direction",
            "Direction",
            &[
                (&icons::FLOW_RIGHT, "Horizontal"),
                (&icons::FLOW_DOWN, "Vertical"),
            ],
            DIRECTIONS.iter().position(|&of| of == stack.direction),
            CONTENT,
            |editor, at| {
                editor.choose_stack(|stack| {
                    stack.direction = DIRECTIONS[at];
                    // Only a row wraps.
                    stack.wrap &= at == 0;
                });
            },
        );
        let flow = if stack.direction == Direction::Horizontal {
            let wrap = stack.wrap;
            let toggle = icon_button(self, &icons::WRAP, "Wrap", wrap)
                .key("wrap")
                .on_press(move |editor: &mut Self| {
                    editor.choose_stack(|stack| stack.wrap = !wrap);
                });
            pair_with(direction, toggle)
        } else {
            direction
        };
        let spaced = stack.justify == Justify::Between;
        let between = icon_button(self, &icons::GAP, "Space between", spaced)
            .key("stack-between")
            .on_press(move |editor: &mut Self| {
                editor.choose_stack(|stack| {
                    stack.justify = if spaced {
                        Justify::Start
                    } else {
                        Justify::Between
                    };
                });
            });
        let gap = col()
            .gap(8.0)
            .child(self.room_icon(Room::Gap, "stack-gap", &icons::GAP))
            .child(label(if spaced { "Gap: Auto" } else { "Gap" }, self));
        let placed = row()
            .gap(8.0)
            .child(self.alignment_grid(stack))
            .child(gap)
            .child(between);
        let independent = self.inspector.stack.independent;
        let sides = icon_button(self, &icons::SIDES, "Each side of the padding", independent)
            .key("stack-sides")
            .on_press(|editor: &mut Self| {
                let independent = &mut editor.inspector.stack.independent;
                *independent = !*independent;
            });
        let mut settings = vec![flow, placed];
        if independent {
            let [top, right, bottom, left] =
                [0, 1, 2, 3].map(|side| self.room(Room::Side(side), SIDES[side].0));
            settings.push(pair(top, right, Some(sides)));
            settings.push(pair(left, bottom, None));
        } else {
            settings.push(pair(
                self.room_icon(Room::Across, "stack-pad-x", &icons::PADDING_H),
                self.room_icon(Room::Down, "stack-pad-y", &icons::PADDING_V),
                Some(sides),
            ));
        }
        settings
    }

    /// The button of the `Layout` header that adds auto layout to the frame, or removes it.
    pub(super) fn stack_toggle(&self, layer: &Layer) -> Option<El> {
        self.stackable().filter(|frame| frame.id == layer.id)?;
        Some(if layer.stack.is_none() {
            icon_button(self, &icons::AUTO_LAYOUT, "Add auto layout", false)
                .on_press(|editor: &mut Self, tx: &mut Tx| editor.auto_layout(tx))
        } else {
            icon_button(self, &icons::AUTO_LAYOUT, "Remove auto layout", true)
                .on_press(|editor: &mut Self| editor.remove_stack())
        })
    }

    /// The settings of the selected frame's auto layout, where it has one.
    pub(super) fn stack_body(&self, layer: &Layer) -> Vec<El> {
        let stack = self
            .stackable()
            .filter(|frame| frame.id == layer.id)
            .and_then(|frame| frame.stack.as_deref());
        match stack {
            None => Vec::new(),
            Some(stack) if stack.direction == Direction::Grid => {
                vec![label("A grid's columns and rows stay as they are.", self)]
            }
            Some(stack) => self.stack_settings(stack),
        }
    }
}
