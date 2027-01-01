//! The shown page's layers as the tree of the left sidebar holds them.

use open_pencil_native_model::{
    compose::mask_runs,
    document::{Layer, Page, Shape},
    layout::Direction,
    paint::Fill,
};
use rune::{Icon, Tx};
use rune_kit_core::TreeModel;

use super::booleans;
use super::icons;

/// What a row of the tree shows of its layer.
pub(super) struct Node {
    pub(super) id: u32,
    pub(super) label: String,
    pub(super) visible: bool,
    pub(super) icon: &'static Icon,
    /// A component or an instance, which Figma shows purple.
    pub(super) component: bool,
    /// Kept to what a mask below it covers.
    pub(super) masked: bool,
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
    let runs = mask_runs(layers);
    for (at, layer) in layers.iter().enumerate().rev() {
        let key = layer.id.to_string();
        let masked = runs.iter().any(|run| (run.masked..run.end).contains(&at));
        tree.insert(parent, key.clone(), node(layer, masked));
        insert(tree, Some(&key), &layer.children);
    }
}

fn node(layer: &Layer, masked: bool) -> Node {
    let label = if layer.name.is_empty() {
        &layer.kind
    } else {
        &layer.name
    };
    Node {
        id: layer.id,
        label: label.clone(),
        visible: layer.visible,
        masked,
        icon: icon(layer),
        component: matches!(layer.kind.as_str(), "Symbol" | "Instance") || set(layer),
        holds: !layer.in_instance && matches!(layer.kind.as_str(), "Frame" | "Symbol" | "Section"),
    }
}

/// Whether a layer is a set of variants.
fn set(layer: &Layer) -> bool {
    layer.props.as_ref().is_some_and(|props| props.set)
}

/// The icon Figma marks a layer of its kind with.
fn icon(layer: &Layer) -> &'static Icon {
    let stacked = layer.stack.as_deref().map(|stack| stack.direction);
    if let Some(op) = layer.boolean.filter(|_| layer.mask.is_none()) {
        return booleans::picture(op);
    }
    match layer.kind.as_str() {
        _ if layer.mask.is_some() => &icons::MASK,
        "Instance" => &icons::INSTANCE,
        "Symbol" => &icons::COMPONENT,
        _ if set(layer) => &icons::COMPONENT,
        _ if layer.fits_children => &icons::GROUP,
        "Frame" => match stacked {
            Some(Direction::Horizontal) => &icons::COLUMNS,
            Some(Direction::Vertical) => &icons::ROWS,
            Some(Direction::Grid) | None => &icons::FRAME,
        },
        "Section" => &icons::SECTION,
        "Text" => &icons::TEXT,
        "Ellipse" => &icons::ELLIPSE,
        "Line" => &icons::LINE,
        "Star" => &icons::STAR,
        "RegularPolygon" => &icons::POLYGON,
        "Vector" => &icons::VECTOR,
        _ if matches!(layer.fills.first(), Some(Fill::Image(_))) => &icons::IMAGE,
        _ if layer.shape == Shape::Rectangle => &icons::RECTANGLE,
        _ => &icons::VECTOR,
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
        *shown = node(layer, shown.masked);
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
