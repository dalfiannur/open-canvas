//! The left panel: the document's pages, and the shown page's layers as a tree with a checkbox
//! for each one's visibility.

use open_pencil_native_model::{
    document::{Layer, Page},
    view::outermost,
};
use rune::{DragPayload, El, ScrollSpec, TextStyle, Tx, col, el, row, text};
use rune_kit_core::{Kit, Tree, TreeItem, TreeModel};

use super::{
    Editor, LAYERS_WIDTH,
    tree_drag::{self, Dragged},
};

const ROW_HEIGHT: f32 = 24.0;
/// The most the list of pages takes before it scrolls.
const PAGES_HEIGHT: f32 = 160.0;

/// What a row of the tree shows of its layer.
pub(super) struct Node {
    id: u32,
    label: String,
    visible: bool,
    /// Whether layers can be dropped into it.
    holds: bool,
}

impl Node {
    pub(super) fn holds(&self) -> bool {
        self.holds
    }
}

#[cfg(test)]
impl Node {
    pub(super) fn is_visible(&self) -> bool {
        self.visible
    }
}

pub(super) fn empty() -> TreeModel<Node> {
    TreeModel::new().key("layers").multi_select(true)
}

/// The page's layers, the topmost first, as the tree shows them.
pub(super) fn model(page: &Page) -> TreeModel<Node> {
    let mut tree = empty();
    insert(&mut tree, None, &page.layers);
    tree
}

fn insert(tree: &mut TreeModel<Node>, parent: Option<&str>, layers: &[Layer]) {
    for layer in layers.iter().rev() {
        let key = layer.id.to_string();
        tree.insert(parent, key.clone(), node(layer));
        insert(tree, Some(&key), &layer.children);
    }
}

fn node(layer: &Layer) -> Node {
    let label = if layer.name.is_empty() {
        &layer.kind
    } else {
        &layer.name
    };
    Node {
        id: layer.id,
        label: label.clone(),
        visible: layer.visible,
        holds: !layer.in_instance && matches!(layer.kind.as_str(), "Frame" | "Symbol" | "Section"),
    }
}

/// The page's layers in the order they are in now, with what was open kept so.
pub(super) fn reorder(tree: &TreeModel<Node>, page: &Page) -> TreeModel<Node> {
    fn open(old: &TreeModel<Node>, new: &mut TreeModel<Node>, layers: &[Layer]) {
        for layer in layers {
            let key = layer.id.to_string();
            if old.is_expanded(&key) {
                new.set_expanded(&key, true);
            }
            open(old, new, &layer.children);
        }
    }
    let mut reordered = model(page);
    open(tree, &mut reordered, &page.layers);
    reordered
}

/// Shows a layer's name and visibility as they are now.
pub(super) fn refresh(tree: &mut TreeModel<Node>, layer: &Layer) {
    if let Some(shown) = tree.get_mut(&layer.id.to_string()) {
        *shown = node(layer);
    }
}

pub(super) fn refresh_all(tree: &mut TreeModel<Node>, layers: &[Layer]) {
    for layer in layers {
        refresh(tree, layer);
        refresh_all(tree, &layer.children);
    }
}

/// Shows the canvas's selection in the tree, opening what holds it and scrolling to one alone.
pub(super) fn follow(tree: &mut TreeModel<Node>, ids: &[u32], tx: &mut Tx) {
    if let [id] = ids {
        let key = id.to_string();
        tree.select(&key);
        tree.reveal(&key, tx);
        return;
    }
    tree.clear_selection();
    for id in ids {
        let key = id.to_string();
        tree.expand_to(&key);
        tree.set_selected(&key, true);
    }
}

fn heading(title: &str, kit: &Kit) -> El {
    row().w_full().h(28.0).px(10.0).center_y().child(
        text(title)
            .font(TextStyle::new(12.0, 600.0))
            .color(kit.c.text_strong),
    )
}

fn pages(editor: &Editor) -> El {
    let kit = &editor.kit;
    let mut list = col()
        .w_full()
        .max_h(PAGES_HEIGHT)
        .scroll(ScrollSpec::default());
    let Some(document) = &editor.document else {
        return list;
    };
    for (position, page) in document.pages.iter().enumerate() {
        let mut entry = row()
            .key(position.to_string())
            .w_full()
            .h(ROW_HEIGHT)
            .px(10.0)
            .center_y()
            .hover(kit.c.hover)
            .on_press(move |editor: &mut Editor| editor.show_page(position))
            .child(
                text(page.name.as_str())
                    .font(TextStyle::new(12.0, 400.0))
                    .color(kit.c.text_base),
            );
        if position == editor.page {
            entry = entry.fill(kit.c.layer_03);
        }
        list = list.child(entry);
    }
    list
}

pub(super) fn panel(editor: &Editor) -> El {
    let kit = &editor.kit;
    let muted = kit.c.text_faint;
    let tree = Tree::new(
        |editor: &Editor| &editor.tree,
        |editor: &mut Editor| &mut editor.tree,
        |node: &Node| node.label.as_str(),
    )
    .name("Layers")
    .row(move |node, _| {
        let item = TreeItem::new(node.label.clone());
        if node.visible {
            item
        } else {
            item.label_color(muted)
        }
    })
    .on_drag_payload(|editor: &Editor, key: &str| {
        editor
            .tree
            .get(key)
            .map(|node| DragPayload::new(Dragged(node.id)))
    })
    .row_el(|editor: &Editor, node: &Node, _, row| {
        tree_drag::row(editor, node.id, &node.label, row)
    })
    .checkboxes(
        |editor: &Editor, key: &str| editor.tree.get(key).map(|node| node.visible),
        |editor: &mut Editor, key: &str, visible, _| {
            if let Some(id) = editor.tree.get(key).map(|node| node.id) {
                editor.set_visible(id, visible);
            }
        },
    )
    // The tree has taken the click in, with its modifiers, by now.
    .on_select(|editor: &mut Editor, _, _| {
        let ids: Vec<u32> = editor
            .tree
            .selected()
            .filter_map(|key| editor.tree.get(key).map(|node| node.id))
            .collect();
        let ids = editor
            .current_page()
            .map_or_else(Vec::new, |page| outermost(page, &ids));
        editor.choose(ids);
    })
    .scroll_bar(true)
    .build(editor, kit);
    col()
        .w(LAYERS_WIDTH)
        .h_full()
        .child(heading("Pages", kit))
        .child(pages(editor))
        .child(el().w_full().h(1.0).fill(kit.c.border_weak))
        .child(heading("Layers", kit))
        .child(tree.w_full().grow(1.0).min_h(0.0))
}
