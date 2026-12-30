//! Making layers: the tool picked by its key, the box drawn with it, and the layer put there.

use open_pencil_native_model::{
    create::NewLayer,
    history::Property,
    layout::{Direction, drop_cell, drop_index, flow_of},
    view::frame_at,
};
use rune::{Cursor, Tx};

use super::{Editor, layers};
use crate::scene::TextMeasure;

/// The key of the field a text's characters are typed in.
pub(super) const CHARACTERS: &str = "characters";

/// A box being drawn for a new layer.
#[derive(Debug)]
pub(super) struct Drawing {
    kind: NewLayer,
    /// The frame it goes into, or the page.
    parent: Option<u32>,
    /// The page point pressed.
    press: [f64; 2],
    /// The box's opposite corners on the page.
    pub(super) corners: [[f64; 2]; 2],
}

impl Drawing {
    /// Takes the box to the pointer, `square` with even sides and `centered` around the press.
    pub(super) fn reach(&mut self, pointer: [f64; 2], square: bool, centered: bool) {
        let mut travel = [0, 1].map(|i| pointer[i] - self.press[i]);
        if square {
            let side = travel[0].abs().max(travel[1].abs());
            travel = travel.map(|along| side.copysign(along));
        }
        let from = if centered {
            [0, 1].map(|i| self.press[i] - travel[i])
        } else {
            self.press
        };
        self.corners = [from, [0, 1].map(|i| self.press[i] + travel[i])];
    }
}

/// The tool a key picks: a kind of layer to make, or none to select with.
pub(super) fn tool_of(key: &str) -> Option<Option<NewLayer>> {
    match key {
        "v" | "V" => Some(None),
        "f" | "F" => Some(Some(NewLayer::Frame)),
        "r" | "R" => Some(Some(NewLayer::Rectangle)),
        "o" | "O" => Some(Some(NewLayer::Ellipse)),
        "t" | "T" => Some(Some(NewLayer::Text)),
        _ => None,
    }
}

impl Editor {
    pub(super) fn pick_tool(&mut self, tool: Option<NewLayer>) {
        self.tool = tool;
        self.notice = None;
        self.cursor = if tool.is_some() {
            Cursor::Crosshair
        } else {
            Cursor::Default
        };
    }

    /// The box a press at a canvas point starts, with a tool that makes layers.
    pub(super) fn start_drawing(&self, pointer: [f32; 2]) -> Option<Drawing> {
        let kind = self.tool?;
        let press = self.view.to_page(pointer);
        let parent = frame_at(self.current_page()?, press);
        Some(Drawing {
            kind,
            parent,
            press,
            corners: [press; 2],
        })
    }

    /// Makes the layer of a box that was `dragged` out, or of the kind's own size where the press
    /// stayed put, and selects it. A text is then typed in the properties.
    pub(super) fn make(&mut self, drawing: &Drawing, dragged: bool, tx: &mut Tx) {
        let Drawing {
            kind,
            parent,
            press,
            corners,
        } = *drawing;
        self.pick_tool(None);
        let Some(document) = &mut self.document else {
            return;
        };
        let Some(page) = document.pages.get(self.page) else {
            return;
        };
        let into_parent = parent
            .and_then(|id| page.with_world(id))
            .and_then(|(_, world)| world.inverse());
        let local = |[x, y]: [f64; 2]| {
            into_parent.map_or([x, y], |into| {
                let (x, y) = into.apply(x, y);
                [x, y]
            })
        };
        // Whole units, as Figma places them.
        let (origin, size) = if dragged {
            let [a, b] = corners.map(local);
            (
                [0, 1].map(|i| a[i].min(b[i]).round()),
                Some([0, 1].map(|i| (a[i] - b[i]).abs().round().max(1.0))),
            )
        } else {
            (local(press).map(f64::round), None)
        };
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        let layer = match document.create(self.page, parent, kind, origin, size, &mut measure) {
            Ok(layer) => layer,
            Err(refusal) => {
                self.notice = Some(refusal.to_string());
                return;
            }
        };
        let id = layer.id;
        self.history.seal();
        let mark = self.history.mark();
        self.history
            .append(&mut document.pages, self.page, parent, layer, &mut measure);
        // In auto layout and grids it takes the place the pointer was at.
        let page = &document.pages[self.page];
        let turn = flow_of(page, id).and_then(|stack| {
            if stack.direction == Direction::Grid {
                drop_cell(page, id, press).map(Property::Cell)
            } else {
                drop_index(page, id, press).map(Property::Order)
            }
        });
        if let Some(turn) = turn {
            self.history
                .set(&mut document.pages, self.page, id, &turn, &mut measure);
        }
        self.history.join(mark, false);
        self.restructure();
        self.select(Some(id));
        layers::follow(&mut self.tree, &self.selection, tx);
        if kind == NewLayer::Text {
            let length = self.inspector.characters.text.len();
            self.inspector.characters.set_selection(0, length);
            tx.focus_when_shown(CHARACTERS, false);
        }
    }
}
