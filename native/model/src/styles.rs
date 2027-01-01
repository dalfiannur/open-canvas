//! The styles of a document, as Figma's: named paints, text settings, effects, and layout
//! guides, which layers follow by naming them. A style is a record the file keeps on its canvas
//! besides the pages, and a layer that follows one holds a copy of its values.

use std::collections::HashMap;

use open_pencil_fig::{
    Document as FigDocument,
    index::{RecordFlags, RecordId},
    model::{NodeChange, StyleId, StyleType},
};

use crate::{
    document::{Document, Images, Layer, Page},
    grids::{LayoutGrid, grids_of},
    history::{Entry, PaintList, effect_entries, set_effect_entries},
    paint::{Effect, Shadow, effects_of, every_paint},
    text::{Text, TextStyle},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StyleKind {
    /// Paints, which fills and strokes follow.
    Paint,
    Text,
    Effect,
    /// Layout guides.
    Grid,
}

/// What of a layer follows a style.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StyleSlot {
    Fill,
    Stroke,
    Text,
    Effect,
    Grid,
}

impl StyleSlot {
    pub const ALL: [Self; 5] = [
        Self::Fill,
        Self::Stroke,
        Self::Text,
        Self::Effect,
        Self::Grid,
    ];

    #[must_use]
    pub fn of(list: PaintList) -> Self {
        match list {
            PaintList::Fills => Self::Fill,
            PaintList::Strokes => Self::Stroke,
        }
    }

    /// The kind of style it follows.
    #[must_use]
    pub fn kind(self) -> StyleKind {
        match self {
            Self::Fill | Self::Stroke => StyleKind::Paint,
            Self::Text => StyleKind::Text,
            Self::Effect => StyleKind::Effect,
            Self::Grid => StyleKind::Grid,
        }
    }
}

/// The styles a layer follows, each by the GUID of its record.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Links {
    pub fill: Option<u64>,
    pub stroke: Option<u64>,
    pub text: Option<u64>,
    pub effect: Option<u64>,
    pub grid: Option<u64>,
}

impl Links {
    #[must_use]
    pub fn get(self, slot: StyleSlot) -> Option<u64> {
        match slot {
            StyleSlot::Fill => self.fill,
            StyleSlot::Stroke => self.stroke,
            StyleSlot::Text => self.text,
            StyleSlot::Effect => self.effect,
            StyleSlot::Grid => self.grid,
        }
    }

    pub(crate) fn slot_mut(&mut self, slot: StyleSlot) -> &mut Option<u64> {
        match slot {
            StyleSlot::Fill => &mut self.fill,
            StyleSlot::Stroke => &mut self.stroke,
            StyleSlot::Text => &mut self.text,
            StyleSlot::Effect => &mut self.effect,
            StyleSlot::Grid => &mut self.grid,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Style {
    pub guid: u64,
    /// Its name, its folders before it, each ended by a `/`.
    pub name: String,
    pub kind: StyleKind,
    /// Those of a paint style, the bottom one first.
    pub paints: Vec<Entry>,
    /// Those of a text style.
    pub text: Option<TextStyle>,
    /// Those of an effect style, the bottom one first, each with whether it shows.
    pub effects: Vec<(Effect, bool)>,
    /// Those of a grid style.
    pub grids: Vec<(LayoutGrid, bool)>,
    /// Of this file, not taken from a library, so listed and edited here.
    pub local: bool,
    pub removed: bool,
    /// Where it comes among the styles, compared as text.
    pub(crate) position: Vec<u8>,
}

impl Style {
    /// Whether a file says the same of both.
    #[must_use]
    pub(crate) fn says(&self, other: &Self) -> bool {
        self.name == other.name
            && self.removed == other.removed
            && self.paints == other.paints
            && self.effects == other.effects
            && self.grids == other.grids
            && match (&self.text, &other.text) {
                (Some(one), Some(other)) => one.says(other),
                (one, other) => one.is_none() == other.is_none(),
            }
    }

    /// The effects as a layer inside instances of these scales takes them.
    #[must_use]
    #[expect(
        clippy::cast_possible_truncation,
        reason = "a file holds lengths as f32"
    )]
    pub(crate) fn scaled_effects(&self, scales: Option<&[f32]>) -> Vec<(Effect, bool)> {
        let factor = scales
            .into_iter()
            .flatten()
            .fold(1.0, |factor, &scale| factor * f64::from(scale));
        let times = |length: f32| (f64::from(length) * factor) as f32;
        let shadow = |shadow: Shadow| Shadow {
            offset: shadow.offset.map(times),
            radius: times(shadow.radius),
            spread: times(shadow.spread),
            ..shadow
        };
        self.effects
            .iter()
            .map(|&(effect, shown)| {
                let effect = match effect {
                    Effect::DropShadow {
                        shadow: cast,
                        behind,
                    } => Effect::DropShadow {
                        shadow: shadow(cast),
                        behind,
                    },
                    Effect::InnerShadow(cast) => Effect::InnerShadow(shadow(cast)),
                    Effect::LayerBlur(radius) => Effect::LayerBlur(times(radius)),
                    Effect::BackgroundBlur(radius) => Effect::BackgroundBlur(times(radius)),
                };
                (effect, shown)
            })
            .collect()
    }

    /// Its folders and its name in them.
    #[must_use]
    pub fn folder_and_name(&self) -> (&str, &str) {
        self.name
            .rsplit_once('/')
            .map_or(("", self.name.as_str()), |(folder, name)| {
                (folder.trim(), name.trim())
            })
    }

    /// The style a record holds; none for a record that is no paint, text, or effect style.
    pub(crate) fn read(
        fig: &FigDocument,
        images: &mut Images,
        record: RecordId,
        fields: &NodeChange,
    ) -> Option<Self> {
        let kind = match fields.style_type()? {
            StyleType::Fill => StyleKind::Paint,
            StyleType::Text => StyleKind::Text,
            StyleType::Effect => StyleKind::Effect,
            StyleType::Grid => StyleKind::Grid,
            _ => return None,
        };
        let held = &fig.index.records[record];
        let paints = if kind == StyleKind::Paint {
            let mut load = |image: &open_pencil_fig::model::Image| images.load(fig, image);
            every_paint(fields.fill_paints(), &mut load)
                .map(|((fill, blend), shown)| Entry { fill, blend, shown })
                .collect()
        } else {
            Vec::new()
        };
        let text = (kind == StyleKind::Text)
            .then(|| Text::read(fields))
            .flatten()
            .map(|text| TextStyle::of(&text));
        let effects = if kind == StyleKind::Effect {
            effects_of(fields.effects()).collect()
        } else {
            Vec::new()
        };
        let grids = if kind == StyleKind::Grid {
            grids_of(fields.layout_grids())
        } else {
            Vec::new()
        };
        Some(Self {
            effects,
            grids,
            guid: held.guid,
            name: fields.name().cloned().unwrap_or_default(),
            kind,
            paints,
            text,
            local: fields.source_library_key().is_none(),
            removed: fields.is_soft_deleted() == Some(true),
            position: fig.message[held.position.range()].to_vec(),
        })
    }
}

/// The records of a file's styles.
fn style_records(fig: &FigDocument) -> impl Iterator<Item = RecordId> + '_ {
    (0..fig.index.records.len())
        .map(RecordId::from)
        .filter(|&at| fig.index.records[at].flags.contains(RecordFlags::STYLE))
}

/// The styles of a file, in their order, those deleted left out.
pub(crate) fn read_styles(
    fig: &FigDocument,
    images: &mut Images,
) -> open_pencil_fig::Result<Vec<Style>> {
    let mut styles = Vec::new();
    for at in style_records(fig) {
        let fields = fig.record(at)?;
        styles.extend(Style::read(fig, images, at, &fields).filter(|style| !style.removed));
    }
    styles.sort_by(|a, b| a.position.cmp(&b.position));
    Ok(styles)
}

/// What a file's references to styles name: a style by its GUID, or by the key a library gives
/// it, as Figma names even a file's own.
pub(crate) struct Keys(HashMap<String, u64>);

impl Keys {
    pub(crate) fn read(fig: &FigDocument) -> open_pencil_fig::Result<Self> {
        let mut keys = HashMap::new();
        for at in style_records(fig) {
            if let Some(key) = fig.record(at)?.key() {
                keys.insert(key.clone(), fig.index.records[at].guid);
            }
        }
        Ok(Self(keys))
    }

    /// The GUID of the style a reference names; none where the file has no such style.
    pub(crate) fn resolve(&self, fig: &FigDocument, reference: Option<&StyleId>) -> Option<u64> {
        let reference = reference?;
        let guid = match &reference.guid {
            Some(guid) => guid.packed(),
            None => *self.0.get(reference.asset_ref.as_deref()?.key.as_ref()?)?,
        };
        let at = fig.index.find(guid)?;
        fig.index.records[at]
            .flags
            .contains(RecordFlags::STYLE)
            .then_some(guid)
    }
}

/// Gives a layer and what it holds the values of those of `styles` they follow, and takes them
/// off those that are deleted.
pub(crate) fn follow(layer: &mut Layer, styles: &[Style]) {
    for slot in StyleSlot::ALL {
        let followed = layer.styles.get(slot);
        let Some(style) = styles.iter().find(|style| Some(style.guid) == followed) else {
            continue;
        };
        if style.removed {
            *layer.styles.slot_mut(slot) = None;
            continue;
        }
        match slot {
            StyleSlot::Fill | StyleSlot::Stroke => {
                let list = if slot == StyleSlot::Fill {
                    PaintList::Fills
                } else {
                    PaintList::Strokes
                };
                if list.entries(layer) != style.paints {
                    let entries = style.paints.iter().cloned();
                    list.set_entries(
                        layer,
                        entries.map(|entry| ((entry.fill, entry.blend), entry.shown)),
                    );
                }
            }
            StyleSlot::Effect => {
                let effects = style.scaled_effects(layer.scales.as_deref());
                let held = effect_entries(layer);
                // Either is what the file may give: see `differences`.
                if held != effects && held != style.effects {
                    set_effect_entries(layer, &effects);
                }
            }
            StyleSlot::Grid => layer.grids.clone_from(&style.grids),
            StyleSlot::Text => {
                if let (Some(style), Some(text)) = (&style.text, &mut layer.text) {
                    let held = TextStyle::of(text);
                    let plain = style.says(&held);
                    let style = &style.scaled(layer.scales.as_deref().unwrap_or_default());
                    if !plain && !style.says(&held) {
                        let mut look = style.look_over(&text.look());
                        let mut finish = style.finish.clone();
                        text.restyle(&mut look);
                        text.refinish(&mut finish);
                        text.size = style.size;
                    }
                }
            }
        }
    }
    for child in &mut layer.children {
        follow(child, styles);
    }
}

impl Document {
    /// The page whose canvas holds the styles: the one a file keeps besides those it shows, or
    /// else the first.
    #[must_use]
    pub fn library_page(&self) -> usize {
        library_of(&self.pages)
    }

    /// The styles of the file, in their order, those deleted left out.
    pub fn styles(&self) -> impl Iterator<Item = &Style> {
        self.pages
            .get(self.library_page())
            .into_iter()
            .flat_map(|page| &page.styles)
            .filter(|style| !style.removed)
    }

    /// The style of this GUID, deleted or not.
    #[must_use]
    pub fn style(&self, guid: u64) -> Option<&Style> {
        self.pages
            .get(self.library_page())?
            .styles
            .iter()
            .find(|style| style.guid == guid)
    }
}

/// Which of the pages holds the styles.
pub(crate) fn library_of(pages: &[Page]) -> usize {
    pages
        .iter()
        .position(|page| page.internal && !page.removed)
        .unwrap_or(0)
}
