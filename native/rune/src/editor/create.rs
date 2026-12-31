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

/// How long a line is that a press makes without a drag.
const LINE: f64 = 100.0;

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
    /// A line goes to the pointer itself, and `square` to an eighth of a turn.
    pub(super) fn reach(&mut self, pointer: [f64; 2], square: bool, centered: bool) {
        let mut travel = [0, 1].map(|i| pointer[i] - self.press[i]);
        if square && self.kind == NewLayer::Line {
            let step = std::f64::consts::FRAC_PI_4;
            let turn = (travel[1].atan2(travel[0]) / step).round() * step;
            let length = travel[0].hypot(travel[1]);
            travel = [length * turn.cos(), length * turn.sin()];
        } else if square {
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

    /// Whether the two points are the ends of a line rather than a box's corners.
    pub(super) fn is_line(&self) -> bool {
        self.kind == NewLayer::Line
    }
}

/// The tool a key picks: a kind of layer to make, or none to select with.
pub(super) fn tool_of(key: &str) -> Option<Option<NewLayer>> {
    match key {
        "v" | "V" => Some(None),
        "f" | "F" => Some(Some(NewLayer::Frame)),
        "r" | "R" => Some(Some(NewLayer::Rectangle)),
        "o" | "O" => Some(Some(NewLayer::Ellipse)),
        "l" | "L" => Some(Some(NewLayer::Line)),
        "t" | "T" => Some(Some(NewLayer::Text)),
        _ => None,
    }
}

impl Editor {
    pub(super) fn pick_tool(&mut self, tool: Option<NewLayer>) {
        if tool.is_some() {
            self.stop_writing();
        }
        self.tool = tool;
        self.hand = false;
        self.notice = None;
        self.cursor = if tool.is_some() {
            Cursor::Crosshair
        } else {
            Cursor::Default
        };
    }

    /// Takes the hand tool, which moves the view.
    pub(super) fn pick_hand(&mut self) {
        self.pick_tool(None);
        self.hand = true;
        self.hovered = None;
        self.cursor = Cursor::Grab;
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
    /// stayed put, and selects it. A text is then typed where it stands.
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
        let made = if kind == NewLayer::Line {
            // From where the press was, to where it was let go, or across from there.
            let [from, to] = if dragged {
                corners.map(local)
            } else {
                let [x, y] = local(press);
                [[x, y], [x + LINE, y]]
            }
            .map(|end| end.map(f64::round));
            document.create_line(self.page, parent, [from, to], &mut measure)
        } else {
            document.create(self.page, parent, kind, origin, size, &mut measure)
        };
        let layer = match made {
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
        self.enter_flow(id, press);
        self.history.join(mark, false);
        self.restructure();
        self.select(Some(id));
        layers::follow(&mut self.tree, &self.selection, tx);
        if kind == NewLayer::Text {
            self.write(id, tx);
        }
    }

    /// In auto layout and grids, puts a layer just made where the page point is, as part of
    /// the step the caller joins.
    pub(super) fn enter_flow(&mut self, id: u32, point: [f64; 2]) {
        let Some(document) = &mut self.document else {
            return;
        };
        let page = &document.pages[self.page];
        let turn = flow_of(page, id).and_then(|stack| {
            if stack.direction == Direction::Grid {
                drop_cell(page, id, point).map(Property::Cell)
            } else {
                drop_index(page, id, point).map(Property::Order)
            }
        });
        if let Some(turn) = turn {
            let mut measure = TextMeasure {
                fonts: &self.web_fonts,
            };
            self.history
                .set(&mut document.pages, self.page, id, &turn, &mut measure);
        }
    }
}
