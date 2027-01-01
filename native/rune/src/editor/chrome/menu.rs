//! The menus and what their items do: the main menu behind the logo, and the drop-downs of the
//! toolbar, the file's name, and the zoom.

use open_pencil_native_model::styles::StyleSlot;
use open_pencil_native_model::{
    align::{Arrangement, Edge},
    autolayout::{Mode, mode_of},
    boolean::BooleanOp,
    compose::Mask,
    create::NewLayer,
    document::StrokeSide,
    history::History,
    layout::Constraint,
    restack::Restack,
    turn::Turn,
};
use rune::{El, Icon, Tx};
use rune_kit_core::{Menu, MenuEntry, MenuItem, Placement};

use super::Popup;
use crate::editor::{Editor, ZOOM_STEP, theme::Theme};

/// What a menu item does.
#[derive(Debug, Clone, Copy)]
pub(in crate::editor) enum Command {
    Open,
    Save,
    SaveAs,
    CreateComponent,
    FrameSelection,
    Hand,
    StrokeSide(StrokeSide),
    AddStyle(StyleSlot),
    Constrain(usize, Constraint),
    Detach,
    GoToMain,
    Undo,
    Redo,
    Cut,
    Copy,
    Paste,
    Duplicate,
    Delete,
    SelectAll,
    ZoomIn,
    ZoomOut,
    ZoomFit,
    ZoomActual,
    Group,
    Ungroup,
    Mask,
    /// Shows or hides the layout guides.
    Guides,
    MaskKind(Mask),
    Flatten,
    Boolean(BooleanOp),
    AutoLayout,
    Restack(Restack),
    Arrange(Arrangement),
    Turn(Turn),
    Theme(Theme),
    Tool(Option<NewLayer>),
    /// How the selected layer comes by its width (0) or height (1).
    SizeMode(usize, Mode),
    ShowLimits,
    Export,
    /// Sets the scale of the export row at this index.
    ExportScale(usize, usize),
    /// The choice already in force.
    Nothing,
    /// Something Figma has that is not there yet, by its name.
    Soon(&'static str),
}

/// An item of a menu: its words, the keys that do the same, and what it does.
pub(in crate::editor) type Item = (&'static str, &'static str, Command);

/// The main menu's submenus; an item with an empty name is a separator.
const SEPARATOR: Item = ("", "", Command::Soon(""));

const FILE: &[Item] = &[
    ("New design file", "", Command::Soon("New file")),
    ("Open\u{2026}", "Ctrl+O", Command::Open),
    SEPARATOR,
    ("Save", "Ctrl+S", Command::Save),
    ("Save as\u{2026}", "Ctrl+Shift+S", Command::SaveAs),
    ("Export\u{2026}", "Ctrl+Shift+E", Command::Export),
];
const EDIT: &[Item] = &[
    ("Undo", "Ctrl+Z", Command::Undo),
    ("Redo", "Ctrl+Shift+Z", Command::Redo),
    SEPARATOR,
    ("Cut", "Ctrl+X", Command::Cut),
    ("Copy", "Ctrl+C", Command::Copy),
    ("Paste", "Ctrl+V", Command::Paste),
    ("Duplicate", "Ctrl+D", Command::Duplicate),
    ("Delete", "Del", Command::Delete),
    SEPARATOR,
    ("Select all", "Ctrl+A", Command::SelectAll),
    (
        "Find and replace",
        "Ctrl+F",
        Command::Soon("Find and replace"),
    ),
];
const VIEW: &[Item] = &[
    ("Zoom in", "Ctrl++", Command::ZoomIn),
    ("Zoom out", "Ctrl+\u{2212}", Command::ZoomOut),
    ("Zoom to fit", "Shift+1", Command::ZoomFit),
    ("Zoom to 100%", "Ctrl+0", Command::ZoomActual),
    SEPARATOR,
    ("Pixel grid", "Shift+'", Command::Soon("The pixel grid")),
    ("Layout guides", "Shift+G", Command::Guides),
    ("Rulers", "Shift+R", Command::Soon("Rulers")),
    (
        "Minimize UI",
        "Ctrl+Shift+\\",
        Command::Soon("Minimizing the UI"),
    ),
];
const OBJECT: &[Item] = &[
    ("Group selection", "Ctrl+G", Command::Group),
    ("Ungroup", "Ctrl+Shift+G", Command::Ungroup),
    ("Frame selection", "Ctrl+Alt+G", Command::FrameSelection),
    ("Use as mask", "Ctrl+Alt+M", Command::Mask),
    ("Add auto layout", "Shift+A", Command::AutoLayout),
    ("Create component", "Ctrl+Alt+K", Command::CreateComponent),
    ("Detach instance", "Ctrl+Alt+B", Command::Detach),
    (
        "Go to main component",
        "Ctrl+Alt+Shift+K",
        Command::GoToMain,
    ),
    SEPARATOR,
    ("Bring to front", "]", Command::Restack(Restack::Front)),
    (
        "Bring forward",
        "Ctrl+]",
        Command::Restack(Restack::Forward),
    ),
    (
        "Send backward",
        "Ctrl+[",
        Command::Restack(Restack::Backward),
    ),
    ("Send to back", "[", Command::Restack(Restack::Back)),
    SEPARATOR,
    (
        "Flip horizontal",
        "Shift+H",
        Command::Turn(Turn::FlipHorizontal),
    ),
    (
        "Flip vertical",
        "Shift+V",
        Command::Turn(Turn::FlipVertical),
    ),
    ("Rotate 90\u{b0}", "", Command::Turn(Turn::Rotate(-90.0))),
];
const TEXT: &[Item] = &[
    ("Bold", "Ctrl+B", Command::Soon("Styling a range")),
    ("Italic", "Ctrl+I", Command::Soon("Styling a range")),
    ("Underline", "Ctrl+U", Command::Soon("Underlining")),
    ("Create link", "Ctrl+K", Command::Soon("Links")),
];
const ARRANGE: &[Item] = &[
    (
        "Align left",
        "Alt+A",
        Command::Arrange(Arrangement::Align(0, Edge::Start)),
    ),
    (
        "Align horizontal centers",
        "Alt+H",
        Command::Arrange(Arrangement::Align(0, Edge::Middle)),
    ),
    (
        "Align right",
        "Alt+D",
        Command::Arrange(Arrangement::Align(0, Edge::End)),
    ),
    (
        "Align top",
        "Alt+W",
        Command::Arrange(Arrangement::Align(1, Edge::Start)),
    ),
    (
        "Align vertical centers",
        "Alt+V",
        Command::Arrange(Arrangement::Align(1, Edge::Middle)),
    ),
    (
        "Align bottom",
        "Alt+S",
        Command::Arrange(Arrangement::Align(1, Edge::End)),
    ),
    SEPARATOR,
    (
        "Distribute horizontally",
        "Alt+Shift+H",
        Command::Arrange(Arrangement::Distribute(0)),
    ),
    (
        "Distribute vertically",
        "Alt+Shift+V",
        Command::Arrange(Arrangement::Distribute(1)),
    ),
];
const VECTOR: &[Item] = &[
    ("Join selection", "Ctrl+J", Command::Soon("Vector editing")),
    (
        "Outline stroke",
        "Ctrl+Shift+O",
        Command::Soon("Outlining a stroke"),
    ),
    SEPARATOR,
    (
        "Union selection",
        "Alt+Shift+U",
        Command::Boolean(BooleanOp::Union),
    ),
    (
        "Subtract selection",
        "Alt+Shift+S",
        Command::Boolean(BooleanOp::Subtract),
    ),
    (
        "Intersect selection",
        "Alt+Shift+I",
        Command::Boolean(BooleanOp::Intersect),
    ),
    (
        "Exclude selection",
        "Alt+Shift+E",
        Command::Boolean(BooleanOp::Exclude),
    ),
    ("Flatten selection", "Ctrl+E", Command::Flatten),
];
const PREFERENCES: &[Item] = &[
    ("Light theme", "", Command::Theme(Theme::Light)),
    ("Dark theme", "", Command::Theme(Theme::Dark)),
    ("System theme", "", Command::Theme(Theme::System)),
    SEPARATOR,
    ("Snap to pixel grid", "", Command::Soon("This preference")),
    ("Nudge amount\u{2026}", "", Command::Soon("This preference")),
];

const SUBMENUS: [(&str, &[Item]); 7] = [
    ("File", FILE),
    ("Edit", EDIT),
    ("View", VIEW),
    ("Object", OBJECT),
    ("Text", TEXT),
    ("Arrange", ARRANGE),
    ("Vector", VECTOR),
];

impl Editor {
    pub(in crate::editor) fn run_command(&mut self, command: Command, tx: &mut Tx) {
        self.chrome.popup = None;
        self.history.seal();
        match command {
            Command::Open => Self::pick_file(tx),
            Command::Save => self.save(),
            Command::CreateComponent => self.create_component(tx),
            Command::FrameSelection => self.frame_selection(tx),
            Command::Hand => self.pick_hand(),
            Command::StrokeSide(side) => self.set_stroke_side(side),
            Command::AddStyle(slot) => self.add_style(slot),
            Command::Constrain(axis, constraint) => self.set_constraint(axis, constraint),
            Command::Detach => self.detach_instances(tx),
            Command::GoToMain => self.go_to_main(tx),
            Command::SaveAs => self.save_as(tx),
            Command::Undo => self.travel(History::undo, tx),
            Command::Redo => self.travel(History::redo, tx),
            Command::Cut => self.cut(tx),
            Command::Copy => {
                self.copy();
            }
            Command::Paste => self.paste(tx),
            Command::Duplicate => self.duplicate(tx),
            Command::Delete => self.delete(tx),
            Command::SelectAll => self.select_siblings(tx),
            Command::ZoomIn => self.zoom_about_center(ZOOM_STEP),
            Command::ZoomOut => self.zoom_about_center(1.0 / ZOOM_STEP),
            Command::ZoomFit => self.fit(),
            Command::ZoomActual => self.zoom_to_actual_size(),
            Command::Group => self.group(tx),
            Command::Ungroup => self.ungroup(tx),
            Command::Boolean(op) => self.boolean(op, tx),
            Command::Flatten => self.flatten(tx),
            Command::Mask => self.toggle_mask(tx),
            Command::Guides => self.chrome.grids_hidden ^= true,
            Command::MaskKind(kind) => self.set_mask_kind(kind),
            Command::AutoLayout => self.auto_layout(tx),
            Command::Restack(to) => self.restack(to),
            Command::Arrange(arrangement) => self.arrange(arrangement),
            Command::Turn(turn) => self.turn(turn),
            Command::Theme(theme) => self.theme = theme,
            Command::Tool(tool) => {
                if let Some(shape) = tool.filter(|tool| {
                    !matches!(tool, NewLayer::Frame | NewLayer::Text | NewLayer::Group)
                }) {
                    self.chrome.shape = shape;
                }
                self.tool = None;
                self.pick_tool(tool);
            }
            Command::SizeMode(axis, mode) => self.set_mode(axis, mode),
            Command::ShowLimits => self.inspector.limits_shown = true,
            Command::Export => self.export(tx),
            Command::ExportScale(row, scale) => self.set_export_scale(row, scale),
            Command::Nothing => {}
            Command::Soon(what) => self.soon(what),
        }
    }

    fn entry(&self, &(name, keys, command): &Item) -> MenuItem {
        let mut item = MenuItem::new(name)
            .key(name)
            .on_select_tx(move |editor: &mut Self, tx| editor.run_command(command, tx));
        if !keys.is_empty() {
            item = item.shortcut(keys);
        }
        match command {
            Command::Theme(theme) => item = item.radio(self.theme == theme),
            Command::StrokeSide(side) => {
                let now = self.selected_layer().map(|layer| layer.stroke_side);
                item = item.radio(now == Some(side));
            }
            Command::MaskKind(kind) => {
                let now = self.selected_layer().and_then(|layer| layer.mask);
                item = item.radio(now == Some(kind));
            }
            Command::Constrain(axis, constraint) => {
                let now = self.constraints().map(|held| held[axis]);
                item = item.radio(now == Some(constraint));
            }
            Command::SizeMode(axis, mode) => {
                let now = self
                    .current_page()
                    .zip(self.selected())
                    .map(|(page, id)| mode_of(page, id, axis));
                item = item.radio(now == Some(mode));
            }
            _ => {}
        }
        item
    }

    pub(in crate::editor) fn opened(
        &self,
        popup: Popup,
        trigger: El,
        placement: Placement,
    ) -> Menu {
        let trigger = trigger.on_press(move |editor: &mut Self| {
            editor.chrome.submenu = None;
            editor.chrome.popup = (editor.chrome.popup != Some(popup)).then_some(popup);
        });
        Menu::new(format!("menu-{popup:?}"))
            .trigger(trigger)
            .open(self.chrome.popup == Some(popup))
            .placement(placement)
            .min_width(200.0)
            .on_close(move |editor: &mut Self| {
                if editor.chrome.popup == Some(popup) {
                    editor.chrome.popup = None;
                }
            })
    }

    /// `trigger` with the menu of `items` it opens, the menu drawn dark as Figma's are.
    pub(in crate::editor) fn dropdown(
        &self,
        popup: Popup,
        trigger: El,
        items: &[(Item, Option<&'static Icon>)],
        placement: Placement,
        overlays: &mut Vec<El>,
    ) -> El {
        let mut menu = self.opened(popup, trigger, placement);
        for (item, glyph) in items {
            menu = if item.0.is_empty() {
                menu.separator()
            } else {
                let entry = self.entry(item);
                menu.item(match glyph {
                    Some(glyph) => entry.icon(glyph),
                    None => entry,
                })
            };
        }
        menu.build(&self.menu_kit, overlays)
    }

    /// The logo with Figma's main menu behind it.
    pub(super) fn main_menu(&self, trigger: El, overlays: &mut Vec<El>) -> El {
        let soon = |name: &'static str| {
            MenuItem::new(name)
                .key(name)
                .on_select(move |editor: &mut Self| editor.soon(name))
        };
        let mut menu = self
            .opened(Popup::Main, trigger, Placement::RightStart)
            .item(soon("Back to files"))
            .separator()
            .item(soon("Actions\u{2026}").shortcut("Ctrl+K"))
            .separator_keyed("after-actions");
        let submenu = |name: &'static str, items: &[Item]| {
            let entries = items
                .iter()
                .map(|item| {
                    if item.0.is_empty() {
                        MenuEntry::Separator
                    } else {
                        MenuEntry::item(self.entry(item))
                    }
                })
                .collect();
            MenuItem::new(name)
                .key(name)
                .submenu(entries, self.chrome.submenu == Some(name))
                .on_submenu(move |editor: &mut Self, open| {
                    if open {
                        editor.chrome.submenu = Some(name);
                    } else if editor.chrome.submenu == Some(name) {
                        editor.chrome.submenu = None;
                    }
                })
        };
        for (name, items) in SUBMENUS {
            menu = menu.item(submenu(name, items));
        }
        menu.separator_keyed("after-submenus")
            .item(soon("Plugins"))
            .item(soon("Widgets"))
            .item(submenu("Preferences", PREFERENCES))
            .item(soon("Libraries"))
            .separator_keyed("after-preferences")
            .item(soon("Help and account"))
            .build(&self.menu_kit, overlays)
    }
}
