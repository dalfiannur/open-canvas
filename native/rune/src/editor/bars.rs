//! The bars over and under the panels: the toolbar's buttons, and what the window has to say.

use open_pencil_native_model::create::NewLayer;
use rune::{Color, El, TextStyle, Tx, el, row, text};
use rune_kit_core::{Button, ButtonVariant};

use super::Editor;

pub(super) const TOOLBAR_HEIGHT: f32 = 40.0;
pub(super) const STATUS_HEIGHT: f32 = 24.0;

/// The tools that make layers, by the names their buttons bear.
const TOOLS: [(&str, NewLayer); 7] = [
    ("Frame", NewLayer::Frame),
    ("Rectangle", NewLayer::Rectangle),
    ("Line", NewLayer::Line),
    ("Ellipse", NewLayer::Ellipse),
    ("Polygon", NewLayer::Polygon),
    ("Star", NewLayer::Star),
    ("Text", NewLayer::Text),
];

impl Editor {
    pub(super) fn toolbar(&self) -> El {
        let button = |label: &str| Button::new(label).variant(ButtonVariant::Ghost);
        row()
            .w_full()
            .h(TOOLBAR_HEIGHT)
            .px(8.0)
            .gap(4.0)
            .center_y()
            .child(
                button("Open")
                    .on_press(|_: &mut Self, tx: &mut Tx| Self::pick_file(tx))
                    .build(&self.kit),
            )
            .child(
                button("Save")
                    .on_press(|editor: &mut Self| editor.save())
                    .build(&self.kit),
            )
            .child(
                button("Fit")
                    .on_press(|editor: &mut Self| editor.fit())
                    .build(&self.kit),
            )
            .child(
                button("100%")
                    .on_press(|editor: &mut Self| editor.zoom_to_actual_size())
                    .build(&self.kit),
            )
            .child(el().w(16.0))
            .children(TOOLS.map(|(name, kind)| {
                // The tool in hand stands out.
                let variant = if self.tool == Some(kind) {
                    ButtonVariant::Neutral
                } else {
                    ButtonVariant::Ghost
                };
                Button::new(name)
                    .variant(variant)
                    .on_press(move |editor: &mut Self| editor.pick_tool(Some(kind)))
                    .build(&self.kit)
                    .key(format!("tool-{name}"))
            }))
    }

    pub(super) fn status(&self) -> El {
        let message = match (self.error.as_ref().or(self.notice.as_ref()), &self.path) {
            (Some(said), _) => said.clone(),
            _ if self.tool.is_some() => format!(
                "{}: drag to draw it, or click. Esc cancels",
                self.tool.map_or("", NewLayer::label)
            ),
            (None, Some(path)) if self.unsaved => format!("{}  \u{2022} edited", path.display()),
            (None, Some(path)) => path.display().to_string(),
            (None, None) => "Open a .fig file with Ctrl+O, or drop one on the window".to_owned(),
        };
        let color = if self.error.is_some() {
            self.kit.c.danger.fg
        } else {
            self.kit.c.text_muted
        };
        let label = |content: String, color: Color| {
            text(content).font(TextStyle::new(12.0, 400.0)).color(color)
        };
        row()
            .w_full()
            .h(STATUS_HEIGHT)
            .px(10.0)
            .center_y()
            .child(label(message, color))
            .child(el().grow(1.0))
            .child(label(
                format!("{:.0}%", self.view.zoom * 100.0),
                self.kit.c.text_muted,
            ))
    }
}
