//! What surrounds the canvas, laid out as Figma's: the navigation bar and left sidebar, the
//! toolbar floating over the canvas, and the right sidebar's header. What has nothing behind it
//! yet says so when asked for.

mod assets;
pub(super) mod menu;
mod nav;
mod sidebar;
mod toolbar;
mod topbar;

use open_pencil_native_model::create::NewLayer;
use rune::{Color, El, Icon, col, el, icon, row, text};

pub(super) use nav::NAV_WIDTH;

use super::{Editor, theme};

/// The menu that is open.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Popup {
    Main,
    File,
    Zoom,
    MoveTools,
    FrameTools,
    ShapeTools,
    PenTools,
    Distribute,
    /// How a side comes by its size in auto layout: across, or down.
    Size(usize),
    /// The scale, and the format, of the export row at this index.
    ExportScale(usize),
    /// The kinds of style the list's `+` adds, and what a right click on a style offers.
    AddStyle,
    Style(u64),
    /// The values of a variant, or the components to swap in, of an instance's property row; a
    /// component's `+`; and the property menu of a layer's part.
    Variant(usize),
    Swap(usize),
    AddProperty,
    Bind(u8),
    /// The boolean operations of the panel's header.
    Boolean,
    ExportFormat(usize),
    StrokeSide,
    MaskKind,
    /// What a right click on the page at this index offers.
    Page(usize),
    /// The constraint of an axis: across, or down.
    Constraint(usize),
}

/// The navigation bar's tab, which the left sidebar shows.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) enum Tab {
    #[default]
    File,
    Agents,
    Assets,
    Tools,
    Variables,
}

/// What of the surroundings stays as it was left.
pub(super) struct Chrome {
    pub(super) popup: Option<Popup>,
    /// The window point of the right click that opened a menu.
    pub(super) menu_at: [f32; 2],
    /// The selection's constraints show under its position.
    pub(super) constraints_open: bool,
    /// Layout guides are not drawn over the canvas, as `Shift+G` says.
    pub(super) grids_hidden: bool,
    /// The open submenu of the main menu.
    submenu: Option<&'static str>,
    tab: Tab,
    /// The right sidebar shows `Prototype` instead of `Design`.
    pub(super) prototype: bool,
    /// The shape the toolbar's shape button makes: the last one picked.
    shape: NewLayer,
    pages_closed: bool,
    layers_closed: bool,
    /// The layer whose row the pointer is over, which shows its eye.
    hovered_row: Option<u32>,
}

impl Default for Chrome {
    fn default() -> Self {
        Self {
            popup: None,
            menu_at: [0.0; 2],
            constraints_open: false,
            grids_hidden: false,
            submenu: None,
            tab: Tab::File,
            prototype: false,
            shape: NewLayer::Rectangle,
            pages_closed: false,
            layers_closed: false,
            hovered_row: None,
        }
    }
}

/// A square button of an icon, keyed and named `name`, tinted where it is `on`.
pub(super) fn icon_button(editor: &Editor, glyph: &'static Icon, name: &str, on: bool) -> El {
    let t = editor.tokens();
    let mut button = row()
        .key(name.to_owned())
        .size(24.0, 24.0)
        .radius(5.0)
        .center()
        .label(name)
        .help(name.to_owned())
        .child(icon(glyph, 16.0).color(if on { t.brand } else { t.text }));
    button = if on {
        button.fill(t.toggled)
    } else {
        button.hover(t.hover)
    };
    button
}

/// The one-pixel line between sections and panels.
pub(super) fn rule(color: Color) -> El {
    el().w_full().h(1.0).fill(color)
}

pub(super) fn upright(color: Color) -> El {
    el().w(1.0).h_full().fill(color)
}

pub(super) fn words(content: impl Into<String>, color: Color) -> El {
    text(content.into()).font(theme::TEXT).color(color)
}

pub(super) fn title(content: impl Into<String>, color: Color) -> El {
    text(content.into()).font(theme::STRONG).color(color)
}

impl Editor {
    /// Says that `what`, which Figma has, is not there yet.
    pub(super) fn soon(&mut self, what: &str) {
        self.chrome.popup = None;
        self.notice = Some(format!("{what} isn\u{2019}t available yet"));
    }

    /// What the window has to say, floating over the canvas above the toolbar.
    fn toast(&self) -> Option<El> {
        let (said, failed) = match (&self.error, &self.notice) {
            (Some(error), _) => (error, true),
            (None, Some(notice)) => (notice, false),
            (None, None) => return None,
        };
        let t = self.tokens();
        let fill = if failed {
            self.kit().c.danger.bg
        } else {
            Color::srgb(0x1e_1e1e)
        };
        let ink = if failed {
            self.kit().c.danger.fg
        } else {
            Color::WHITE
        };
        let shadows = theme::floating_shadow();
        Some(
            row()
                .key("toast")
                .px(12.0)
                .py(8.0)
                .radius(8.0)
                .border(1.0, t.border)
                .fill(fill)
                .box_shadow(shadows[0])
                .on_press(|editor: &mut Self| {
                    editor.notice = None;
                    editor.error = None;
                })
                .child(words(said.as_str(), ink)),
        )
    }

    /// The canvas, with the toolbar and what the window says floating over it.
    pub(super) fn stage(&self, overlays: &mut Vec<El>) -> El {
        let said = self.toast().map(|toast| {
            row()
                .pin(Some(0.0), None, Some(0.0), Some(72.0))
                .center()
                .child(toast)
        });
        row()
            .key("stage")
            .grow(1.0)
            .min_w(0.0)
            .h_full()
            .child(self.canvas())
            .children(said)
            .child(
                col()
                    .pin(Some(0.0), None, Some(0.0), Some(12.0))
                    .center()
                    .child(self.toolbar(overlays)),
            )
    }
}
