//! The left sidebar: the file's name, its pages, and the shown page's layers as a tree; the
//! navigation bar's other tabs show in its place.

use std::path::Path;

use rune::{DragPayload, El, ScrollSpec, col, el, icon, row};
use rune_kit_core::{Placement, Tree, TreeItem, TreeStyle};

use super::{Popup, Tab, icon_button, menu::Command, rule, title, words};
use crate::editor::{
    Editor, LAYERS_WIDTH, icons,
    layers::{self, Node},
    tree_drag::{self, Dragged},
};

const ROW_HEIGHT: f32 = 32.0;
/// The most the list of pages takes before it scrolls.
const PAGES_HEIGHT: f32 = 160.0;

/// The file's name as its header shows it.
fn file_name(path: Option<&Path>) -> String {
    path.and_then(Path::file_stem).map_or_else(
        || "Untitled".to_owned(),
        |name| name.to_string_lossy().into_owned(),
    )
}

impl Editor {
    fn file_header(&self, overlays: &mut Vec<El>) -> El {
        let t = self.tokens();
        let name = row()
            .key("file-name")
            .gap(2.0)
            .center_y()
            .radius(4.0)
            .hover(t.hover)
            .label("File menu")
            .child(title(file_name(self.path.as_deref()), t.text).truncate())
            .child(icon(&icons::CHEVRON, 16.0).color(t.muted));
        let items = [
            (
                ("Show version history", "", Command::Soon("Version history")),
                None,
            ),
            (("Save", "Ctrl+S", Command::Save), None),
            (("Save as\u{2026}", "Ctrl+Shift+S", Command::SaveAs), None),
            (("Rename", "", Command::Soon("Renaming the file")), None),
            (
                ("Move to project\u{2026}", "", Command::Soon("Projects")),
                None,
            ),
        ];
        let kept = match &self.path {
            _ if self.unsaved => "Drafts \u{2022} Edited",
            Some(_) => "Drafts",
            None => "Open a file with Ctrl+O, or drop one here",
        };
        row()
            .w_full()
            .px(12.0)
            .py(8.0)
            .gap(8.0)
            .center_y()
            .child(
                col()
                    .grow(1.0)
                    .min_w(0.0)
                    .child(row().child(self.dropdown(
                        Popup::File,
                        name,
                        &items,
                        Placement::BottomStart,
                        overlays,
                    )))
                    .child(words(kept, t.muted).truncate()),
            )
            .child(
                icon_button(self, &icons::SIDEBAR, "Minimize UI", false)
                    .on_press(|editor: &mut Self| editor.soon("Minimizing the UI")),
            )
    }

    /// A section's header that folds it, with `actions` at its end.
    fn fold(&self, name: &str, closed: bool, actions: El, toggle: fn(&mut Self)) -> El {
        let t = self.tokens();
        let chevron = if closed {
            &icons::CHEVRON_RIGHT
        } else {
            &icons::CHEVRON
        };
        row()
            .w_full()
            .h(36.0)
            .pl(4.0)
            .pr(8.0)
            .center_y()
            .child(
                row()
                    .key(format!("fold-{name}"))
                    .gap(2.0)
                    .center_y()
                    .label(name)
                    .on_press(toggle)
                    .child(icon(chevron, 14.0).color(t.muted))
                    .child(title(name, t.text)),
            )
            .child(el().grow(1.0))
            .child(actions)
    }

    fn pages(&self) -> El {
        let t = self.tokens();
        let mut list = col()
            .key("pages")
            .w_full()
            .max_h(PAGES_HEIGHT)
            .px(8.0)
            .pb(4.0)
            .scroll(ScrollSpec::default());
        let Some(document) = &self.document else {
            return list;
        };
        for (position, page) in document.pages.iter().enumerate() {
            let mut entry = row()
                .key(position.to_string())
                .w_full()
                .h(ROW_HEIGHT)
                .px(8.0)
                .radius(5.0)
                .center_y()
                .on_press(move |editor: &mut Self| editor.show_page(position))
                .child(words(page.name.as_str(), t.text).truncate());
            entry = if position == self.page {
                entry.fill(t.field)
            } else {
                entry.hover(t.hover)
            };
            list = list.child(entry);
        }
        list
    }

    fn layer_tree(&self) -> El {
        let t = self.tokens();
        let kit = self.kit();
        let mut style = TreeStyle::from_kit(kit);
        style.row_height = ROW_HEIGHT;
        style.indent = 16.0;
        style.padding = 8.0;
        style.guides = false;
        style.selected = t.selected;
        let (faint, component, text) = (t.faint, t.component, t.text);
        Tree::new(
            |editor: &Self| &editor.tree,
            |editor: &mut Self| &mut editor.tree,
            |node: &Node| node.label.as_str(),
        )
        .name("Layers")
        .style(style)
        .row(move |node, _| {
            let ink = match (node.visible, node.component) {
                (false, _) => faint,
                (true, true) => component,
                (true, false) => text,
            };
            TreeItem::new(node.label.clone())
                .icon(node.icon)
                .icon_color(ink)
                .label_color(ink)
        })
        .on_drag_payload(|editor: &Self, key: &str| {
            editor
                .tree
                .get(key)
                .map(|node| DragPayload::new(Dragged(node.id)))
        })
        .row_el(|editor: &Self, node: &Node, _, row| editor.layer_row(node, row))
        .on_rename(|editor: &mut Self, key, name, _| {
            if let Some(id) = editor.tree.get(key).map(|node| node.id) {
                editor.rename(id, name);
            }
        })
        // The tree has taken the click in, with its modifiers, by now.
        .on_select(|editor: &mut Self, _, _| {
            let ids: Vec<u32> = editor
                .tree
                .selected()
                .filter_map(|key| editor.tree.get(key).map(|node| node.id))
                .collect();
            let ids = editor.current_page().map_or_else(Vec::new, |page| {
                open_pencil_native_model::view::outermost(page, &ids)
            });
            editor.choose(ids);
        })
        .scroll_bar(true)
        .build(self, kit)
    }

    /// A row of the tree with what Figma shows at its end, and what a drag over it does.
    fn layer_row(&self, node: &Node, row_el: El) -> El {
        let (id, visible) = (node.id, node.visible);
        let mut shown = tree_drag::row(self, id, &node.label, row_el)
            .on_double_press(move |editor: &mut Self| editor.begin_rename(id))
            .on_hover_change(move |editor: &mut Self, inside, _| {
                if inside {
                    editor.chrome.hovered_row = Some(id);
                } else if editor.chrome.hovered_row == Some(id) {
                    editor.chrome.hovered_row = None;
                }
            });
        if !visible || self.chrome.hovered_row == Some(id) {
            let glyph = if visible {
                &icons::EYE
            } else {
                &icons::EYE_OFF
            };
            let name = if visible { "Hide layer" } else { "Show layer" };
            shown = shown.child(
                row().pin(None, Some(4.0), Some(8.0), None).child(
                    icon_button(self, glyph, name, false)
                        .key(format!("eye-{id}"))
                        .on_press(move |editor: &mut Self| editor.set_visible(id, !visible)),
                ),
            );
        }
        shown
    }

    fn file_tab(&self) -> El {
        let t = self.tokens();
        let add = icon_button(self, &icons::PLUS, "Add new page", false)
            .on_press(|editor: &mut Self| editor.soon("Adding a page"));
        let collapse = icon_button(self, &icons::COLLAPSE, "Collapse all layers", false)
            .on_press(|editor: &mut Self| editor.tree.collapse_all());
        let mut tab = col().w_full().grow(1.0).min_h(0.0).child(self.fold(
            "Pages",
            self.chrome.pages_closed,
            add,
            |editor| {
                editor.chrome.pages_closed = !editor.chrome.pages_closed;
            },
        ));
        if !self.chrome.pages_closed {
            tab = tab.child(self.pages());
        }
        tab = tab.child(rule(t.border)).child(self.fold(
            "Layers",
            self.chrome.layers_closed,
            collapse,
            |editor| editor.chrome.layers_closed = !editor.chrome.layers_closed,
        ));
        if !self.chrome.layers_closed {
            tab = tab.child(self.layer_tree().w_full().grow(1.0).min_h(0.0));
        }
        tab
    }

    /// A tab whose content Figma has and this window has not yet.
    fn empty_tab(&self, name: &str, about: &str) -> El {
        let t = self.tokens();
        col()
            .w_full()
            .grow(1.0)
            .px(12.0)
            .py(8.0)
            .gap(8.0)
            .child(title(name, t.text))
            .child(
                row()
                    .key(format!("search-{name}"))
                    .w_full()
                    .h(24.0)
                    .px(6.0)
                    .gap(6.0)
                    .radius(5.0)
                    .center_y()
                    .fill(t.field)
                    .on_press(|editor: &mut Self| editor.soon("Search"))
                    .child(icon(&icons::SEARCH, 14.0).color(t.muted))
                    .child(words("Search", t.faint)),
            )
            .child(words(about, t.muted).w_full())
    }

    pub(in crate::editor) fn sidebar(&self, overlays: &mut Vec<El>) -> El {
        let t = self.tokens();
        let body = match self.chrome.tab {
            Tab::File => self.file_tab(),
            Tab::Agents => self.empty_tab("Agents", "Agents aren\u{2019}t available yet."),
            Tab::Assets => self.empty_tab("Assets", "Components and libraries will show here."),
            Tab::Tools => self.empty_tab("Tools", "Plugins and widgets will show here."),
            Tab::Variables => self.empty_tab("Variables", "Local variables will show here."),
        };
        col()
            .w(LAYERS_WIDTH)
            .h_full()
            .child(self.file_header(overlays))
            .child(rule(t.border))
            .child(body)
    }

    /// Starts typing a layer's name in its row.
    fn begin_rename(&mut self, id: u32) {
        let key = id.to_string();
        if let Some(label) = self
            .tree
            .get(&key)
            .map(|node: &layers::Node| node.label.clone())
        {
            self.tree.begin_edit(&key, label);
        }
    }
}
