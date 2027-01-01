//! The toolbar floating at the bottom of the canvas, its tools grouped as Figma's.

use open_pencil_native_model::create::NewLayer;
use rune::{Color, El, Icon, el, icon, row};
use rune_kit_core::Placement;

use super::{
    Popup,
    menu::{Command, Item},
};
use crate::editor::booleans;
use crate::editor::{Editor, icons, theme};

/// An item of a tool's menu with its icon.
type Tool = (Item, Option<&'static Icon>);

const MOVES: [Tool; 3] = [
    (("Move", "V", Command::Tool(None)), Some(&icons::MOVE)),
    (("Hand tool", "H", Command::Hand), Some(&icons::HAND)),
    (
        ("Scale", "K", Command::Soon("The scale tool")),
        Some(&icons::SCALE),
    ),
];
const FRAMES: [Tool; 3] = [
    (
        ("Frame", "F", Command::Tool(Some(NewLayer::Frame))),
        Some(&icons::FRAME),
    ),
    (
        ("Section", "Shift+S", Command::Soon("Sections")),
        Some(&icons::SECTION),
    ),
    (("Slice", "S", Command::Soon("Slices")), Some(&icons::SLICE)),
];
const SHAPES: [Tool; 7] = [
    (
        ("Rectangle", "R", Command::Tool(Some(NewLayer::Rectangle))),
        Some(&icons::RECTANGLE),
    ),
    (
        ("Line", "L", Command::Tool(Some(NewLayer::Line))),
        Some(&icons::LINE),
    ),
    (
        ("Arrow", "Shift+L", Command::Soon("Arrows")),
        Some(&icons::ARROW),
    ),
    (
        ("Ellipse", "O", Command::Tool(Some(NewLayer::Ellipse))),
        Some(&icons::ELLIPSE),
    ),
    (
        ("Polygon", "", Command::Tool(Some(NewLayer::Polygon))),
        Some(&icons::POLYGON),
    ),
    (
        ("Star", "", Command::Tool(Some(NewLayer::Star))),
        Some(&icons::STAR),
    ),
    (
        (
            "Place image\u{2026}",
            "Ctrl+Shift+K",
            Command::Soon("Placing images"),
        ),
        Some(&icons::IMAGE),
    ),
];
const PENS: [Tool; 2] = [
    (
        ("Pen", "P", Command::Soon("The pen tool")),
        Some(&icons::PEN),
    ),
    (
        ("Pencil", "Shift+P", Command::Soon("The pencil tool")),
        Some(&icons::PENCIL),
    ),
];

fn shape_icon(shape: NewLayer) -> &'static Icon {
    match shape {
        NewLayer::Line => &icons::LINE,
        NewLayer::Ellipse => &icons::ELLIPSE,
        NewLayer::Polygon => &icons::POLYGON,
        NewLayer::Star => &icons::STAR,
        NewLayer::Boolean { op, .. } => booleans::picture(op),
        NewLayer::Vector { .. } => &icons::VECTOR,
        NewLayer::Rectangle | NewLayer::Frame | NewLayer::Text | NewLayer::Group => {
            &icons::RECTANGLE
        }
    }
}

impl Editor {
    /// A tool's button, blue while it is in hand.
    fn tool_button(&self, key: &str, name: &str, glyph: &'static Icon, on: bool) -> El {
        let t = self.tokens();
        let button = row()
            .key(key.to_owned())
            .size(32.0, 32.0)
            .radius(5.0)
            .center()
            .label(name)
            .help(name.to_owned())
            .child(icon(glyph, 20.0).color(if on { Color::WHITE } else { t.text }));
        if on {
            button.fill(t.brand)
        } else {
            button.hover(t.hover)
        }
    }

    /// A tool's button and the chevron that opens the other tools of its group.
    fn tool_group(
        &self,
        button: El,
        popup: Popup,
        name: &str,
        tools: &[Tool],
        overlays: &mut Vec<El>,
    ) -> El {
        let t = self.tokens();
        let chevron = row()
            .key(name.to_owned())
            .size(16.0, 32.0)
            .radius(4.0)
            .center()
            .hover(t.hover)
            .label(name)
            .child(icon(&icons::CHEVRON, 14.0).color(t.text));
        row().center_y().child(button).child(self.dropdown(
            popup,
            chevron,
            tools,
            Placement::Top,
            overlays,
        ))
    }

    pub(super) fn toolbar(&self, overlays: &mut Vec<El>) -> El {
        let t = self.tokens();
        let tool = self.tool;
        let shape = tool
            .filter(|tool| !matches!(tool, NewLayer::Frame | NewLayer::Text | NewLayer::Group))
            .unwrap_or(self.chrome.shape);
        let soon = |key: &str, name: &'static str, glyph: &'static Icon| {
            self.tool_button(key, name, glyph, false)
                .on_press(move |editor: &mut Self| editor.soon(name))
        };
        let moves = if self.hand {
            self.tool_button("tool-Move", "Hand tool", &icons::HAND, true)
        } else {
            self.tool_button("tool-Move", "Move", &icons::MOVE, tool.is_none())
        }
        .on_press(|editor: &mut Self| editor.pick_tool(None));
        let frame = self
            .tool_button(
                "tool-Frame",
                "Frame",
                &icons::FRAME,
                tool == Some(NewLayer::Frame),
            )
            .on_press(|editor: &mut Self| editor.pick_tool(Some(NewLayer::Frame)));
        let shapes = self
            .tool_button(
                "tool-Shape",
                shape.label(),
                shape_icon(shape),
                tool == Some(shape),
            )
            .on_press(move |editor: &mut Self| editor.pick_tool(Some(shape)));
        let text = self
            .tool_button(
                "tool-Text",
                "Text",
                &icons::TEXT,
                tool == Some(NewLayer::Text),
            )
            .on_press(|editor: &mut Self| editor.pick_tool(Some(NewLayer::Text)));
        let pen = soon("tool-Pen", "The pen tool", &icons::PEN);
        let shadows = theme::floating_shadow();
        row()
            .key("toolbar")
            .h(48.0)
            .px(8.0)
            .gap(8.0)
            .center_y()
            .radius(13.0)
            .fill(t.panel)
            .border(1.0, t.border)
            .box_shadow(shadows[0])
            .box_shadow(shadows[1])
            .child(self.tool_group(moves, Popup::MoveTools, "Move tools", &MOVES, overlays))
            .child(self.tool_group(frame, Popup::FrameTools, "Region tools", &FRAMES, overlays))
            .child(self.tool_group(shapes, Popup::ShapeTools, "Shape tools", &SHAPES, overlays))
            .child(self.tool_group(pen, Popup::PenTools, "Creation tools", &PENS, overlays))
            .child(text)
            .child(soon("tool-Comment", "Comments", &icons::COMMENT))
            .child(soon("tool-Actions", "Actions", &icons::ACTIONS))
            .child(el().w(1.0).h_full().fill(t.border))
            .child(soon("tool-Dev", "Dev Mode", &icons::DEV))
    }
}
