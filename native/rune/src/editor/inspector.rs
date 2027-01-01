//! The right sidebar's `Design` tab: what the selected layer is, edited in place, in Figma's
//! sections.

mod paint;
mod position;
mod widgets;

use open_pencil_native_model::props::BindField;
use open_pencil_native_model::{
    compose::Blend,
    document::{Layer, Shape},
    history::{PaintList, PaintSlot, Property},
    paint::{Fill, Rgba},
    turn::angle,
};
use rune::{El, Icon, ScrollSpec, TextEdit, Tx, col, el, icon, row};
use rune_kit_core::{ColorPicker, Hsv, NumberFieldState, Placement, Popover};

use crate::scene::scene_color;

use super::{
    Editor, INSPECTOR_WIDTH,
    chrome::{icon_button, rule, title, words},
    corners::Corners,
    effects::{EffectFields, shadow_of, with_shadow},
    grids::GridFields,
    icons,
    points::PointFields,
    properties::defines,
    sizing::LimitFields,
    stack::StackFields,
    typography::TypeFields,
};

pub(super) use widgets::{
    ICON_ROOM, icon_segments, iconed, label, number, pair, pair_with, section,
};

/// The width of one of two fields side by side.
pub(super) const HALF: f32 = 88.0;
pub(super) const GAP: f32 = 8.0;
/// The width of two fields side by side; the column of icons is beside it.
pub(super) const CONTENT: f32 = 2.0 * HALF + GAP;
/// The width of a section's content, the icons' column taken in.
pub(super) const WIDE: f32 = INSPECTOR_WIDTH - 24.0;
/// The fill a shape or frame is given, as Figma's `#d9d9d9`.
const SHAPE_FILL: Rgba = Rgba([217.0 / 255.0, 217.0 / 255.0, 217.0 / 255.0, 1.0]);
/// The fill a text is given, and any stroke.
const BLACK: Rgba = Rgba([0.0, 0.0, 0.0, 1.0]);

fn title_of(list: PaintList) -> &'static str {
    match list {
        PaintList::Fills => "Fill",
        PaintList::Strokes => "Stroke",
    }
}

/// What the open color picker colors.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Picked {
    /// A solid paint of a list, by its index.
    Paint(PaintList, usize),
    /// The shadow of the effect at this index.
    Shadow(usize),
    /// The layout guide at this index.
    Grid(usize),
    /// The canvas of the shown page.
    Page,
    /// The first paint of the paint style of this GUID.
    Style(u64),
}

/// What the panel's fields hold while they are edited.
#[derive(Default)]
pub(super) struct Inspector {
    name: TextEdit,
    pub(super) x: NumberFieldState,
    pub(super) y: NumberFieldState,
    angle: NumberFieldState,
    pub(super) width: NumberFieldState,
    pub(super) height: NumberFieldState,
    pub(super) corners: Corners,
    opacity: NumberFieldState,
    weight: NumberFieldState,
    pub(super) size: NumberFieldState,
    /// What the open color picker colors, and the color it shows: a hue stays while the color
    /// passes through gray.
    pub(super) picker: Option<(Picked, Hsv)>,
    pub(super) effects: EffectFields,
    pub(super) grids: GridFields,
    pub(super) stack: StackFields,
    pub(super) typography: TypeFields,
    pub(super) limits: LimitFields,
    pub(super) points: PointFields,
    hex: TextEdit,
    alpha: NumberFieldState,
    /// The least and most sizes show, though none is set.
    pub(super) limits_shown: bool,
}

#[cfg(test)]
impl Inspector {
    /// The width the properties show.
    pub(super) fn width_value(&self) -> Option<f64> {
        self.width.value()
    }
}

#[cfg(test)]
impl Editor {
    /// As the properties' text field commits `characters`.
    pub(super) fn edit_characters(&mut self, characters: &str) {
        self.edit(|_| Property::Characters(characters.to_owned()));
    }
}

impl Editor {
    /// Fills the fields from the selected layer.
    pub(super) fn inspect(&mut self) {
        let radii = self
            .selected_layer()
            .map_or([0.0; 4], |layer| layer.corner_radii);
        let mut inspector = Inspector {
            corners: Corners::new(radii, &self.inspector.corners),
            limits: LimitFields::new(self.selected_layer()),
            typography: TypeFields::new(self.selected_layer(), &self.inspector.typography),
            points: PointFields::new(self.selected_layer().and_then(|layer| layer.regular)),
            stack: StackFields::new(
                self.selected_layer()
                    .and_then(|layer| layer.stack.as_deref()),
                &self.inspector.stack,
            ),
            ..Inspector::default()
        };
        if let Some(layer) = self.selected_layer() {
            inspector.name = TextEdit::new(layer.name.as_str());
            inspector.opacity = NumberFieldState::new(Some(f64::from(layer.opacity) * 100.0));
            inspector.weight = NumberFieldState::new(Some(f64::from(layer.stroke_weight)));
            if let Some(content) = &layer.text {
                inspector.size = NumberFieldState::new(Some(f64::from(content.size)));
            }
        }
        self.inspector = inspector;
        self.inspect_geometry();
        self.inspect_properties();
    }

    /// Fills the position and size fields again, leaving what is being typed in the others.
    pub(super) fn inspect_geometry(&mut self) {
        let Some((position, size, turned)) = self.selected_layer().map(|layer| {
            let transform = layer.transform;
            ([transform.tx, transform.ty], layer.size, angle(&transform))
        }) else {
            return;
        };
        self.inspector.angle = NumberFieldState::new(Some(turned));
        [self.inspector.x, self.inspector.y] = position.map(|at| NumberFieldState::new(Some(at)));
        [self.inspector.width, self.inspector.height] =
            size.map(|side| NumberFieldState::new(Some(side)));
    }

    /// Gives the selected layer a property's value and draws it again.
    pub(super) fn edit(&mut self, property: impl FnOnce(&Layer) -> Property) {
        let Some(property) = self.selected_layer().map(property) else {
            return;
        };
        if let Some(id) = self.selected()
            && self.record(id, &property)
        {
            if let Property::Characters(characters) = &property
                && self.writing == Some(id)
            {
                self.written = TextEdit::new(characters.as_str());
            }
            self.refresh(id);
            // A text takes the size of what it says, and layout may move it.
            if matches!(property, Property::Characters(_) | Property::FontSize(_)) {
                self.inspect_geometry();
            }
        }
    }

    /// Adds a solid paint over the selected layer's, and opens its color. A first stroke also
    /// takes a weight that shows.
    fn add_paint(&mut self, list: PaintList) {
        let Some(layer) = self.selected_layer() else {
            return;
        };
        let index = list.entries(layer).len();
        let color = if list == PaintList::Fills && layer.text.is_none() {
            SHAPE_FILL
        } else {
            BLACK
        };
        let unweighted = list == PaintList::Strokes && layer.stroke_weight <= 0.0;
        self.history.seal();
        let mark = self.history.mark();
        if unweighted {
            self.edit(|_| Property::StrokeWeight(1.0));
        }
        self.edit(|_| {
            Property::Paint(PaintSlot {
                list,
                index,
                held: Some((color, Blend::Normal, true)),
            })
        });
        self.history.join(mark, false);
        self.history.seal();
        self.inspect();
        self.open_picker(list, index);
    }

    fn show_paint(&mut self, list: PaintList, index: usize, shown: bool) {
        self.history.seal();
        self.edit(|_| Property::Shown(list, index, shown));
        self.history.seal();
        self.inspect();
    }

    fn remove_paint(&mut self, list: PaintList, index: usize) {
        self.edit(|_| {
            Property::Paint(PaintSlot {
                list,
                index,
                held: None,
            })
        });
        self.history.seal();
        self.inspect();
    }

    fn open_picker(&mut self, list: PaintList, index: usize) {
        let picked = Picked::Paint(list, index);
        if matches!(self.inspector.picker, Some((open, _)) if open == picked) {
            self.inspector.picker = None;
            return;
        }
        let Some(color) = self.picked_color(picked) else {
            return;
        };
        self.inspector.effects.open = None;
        self.inspector.grids.open = None;
        self.show_color(picked, color);
    }

    fn picked_color(&self, picked: Picked) -> Option<Rgba> {
        match picked {
            Picked::Paint(list, index) => {
                match list.entries(self.selected_layer()?).get(index)?.fill {
                    Fill::Solid(color) => Some(color),
                    _ => None,
                }
            }
            Picked::Shadow(index) => Some(shadow_of(self.effect(index)?)?.color),
            Picked::Grid(index) => Some(self.grid(index)?.color),
            Picked::Page => Some(self.page_color()),
            Picked::Style(guid) => {
                match self.document.as_ref()?.style(guid)?.paints.first()?.fill {
                    Fill::Solid(color) => Some(color),
                    _ => None,
                }
            }
        }
    }

    /// Opens the color picker on `color`.
    pub(super) fn show_color(&mut self, picked: Picked, Rgba([r, g, b, a]): Rgba) {
        let hsv = Hsv::from_srgb([r, g, b]);
        self.inspector.alpha = NumberFieldState::new(Some(f64::from(a) * 100.0));
        self.inspector.hex = TextEdit::new(hsv.hex());
        self.inspector.picker = Some((picked, hsv));
    }

    fn recolor(&mut self, change: impl FnOnce(&mut Rgba)) {
        let Some((picked, _)) = self.inspector.picker else {
            return;
        };
        let Some(mut color) = self.picked_color(picked) else {
            return;
        };
        change(&mut color);
        match picked {
            Picked::Paint(PaintList::Fills, index) => self.edit(|_| Property::Fill(index, color)),
            Picked::Paint(PaintList::Strokes, index) => {
                self.edit(|_| Property::Stroke(index, color));
            }
            Picked::Shadow(index) => self.set_effect(index, |effect| {
                with_shadow(effect, |cast| cast.color = color)
            }),
            Picked::Grid(index) => self.set_grid(index, |grid| grid.color = color),
            Picked::Page => self.paint_page(color),
            Picked::Style(guid) => self.edit_style(false, guid, |style| {
                if let Some(entry) = style.paints.first_mut() {
                    entry.fill = Fill::Solid(color);
                }
            }),
        }
    }

    fn set_color(&mut self, hsv: Hsv) {
        if let Some((picked, _)) = self.inspector.picker {
            self.inspector.picker = Some((picked, hsv));
        }
        let [r, g, b] = hsv.to_srgb();
        self.recolor(|Rgba(color)| *color = [r, g, b, color[3]]);
    }

    /// The open color picker and its alpha, added to `panel`.
    #[expect(clippy::cast_possible_truncation, reason = "an alpha is 0..=1")]
    pub(super) fn color_picker(&self, named: &str, panel: El) -> El {
        let (kit, fields) = (self.kit(), &self.inspector);
        let Some((_, shown)) = fields.picker else {
            return panel;
        };
        panel
            .child(
                ColorPicker::new(shown)
                    .label(named)
                    .size(WIDE, 160.0)
                    .hex_field(&fields.hex, |editor: &mut Self| &mut editor.inspector.hex)
                    .on_change(|editor: &mut Self, hsv, _| editor.set_color(hsv))
                    .build(kit)
                    .key("picker"),
            )
            .child(
                number("Alpha", &fields.alpha)
                    .suffix("%")
                    .min(0.0)
                    .max(100.0)
                    .on_edit(|editor: &mut Self| &mut editor.inspector.alpha)
                    .on_change(|editor: &mut Self, value| {
                        if let Some(value) = value {
                            editor.recolor(|Rgba(color)| color[3] = value as f32 / 100.0);
                        }
                    })
                    .build(kit)
                    .key("alpha"),
            )
    }
}

impl Editor {
    /// A button of the icon column, or of a section's header, that Figma has and this has not.
    pub(super) fn dummy(&self, glyph: &'static Icon, name: &str, what: &'static str) -> El {
        icon_button(self, glyph, name, false).on_press(move |editor: &mut Self| editor.soon(what))
    }

    /// The layer's kind as Figma titles the panel with it.
    fn kind_title(layer: &Layer) -> &str {
        if let Some(op) = layer.boolean {
            return op.label();
        }
        match layer.kind.as_str() {
            _ if layer.fits_children => "Group",
            _ if layer.props.as_ref().is_some_and(|props| props.set) => "Component set",
            "Symbol" => "Component",
            "RoundedRectangle" => "Rectangle",
            "RegularPolygon" => "Polygon",
            kind => kind,
        }
    }

    /// The selection's title, with what can be done with `layer` as a component.
    fn selection_header(&self, name: &str, layer: Option<&Layer>, actions: Vec<El>) -> El {
        let t = self.tokens();
        let set = layer
            .and_then(|layer| layer.props.as_ref())
            .is_some_and(|props| props.set);
        let add_variant = || {
            icon_button(self, &icons::ADD_VARIANT, "Add variant", false)
                .on_press(|editor: &mut Self| editor.add_variant())
        };
        let componentry = match layer.map(|layer| layer.kind.as_str()) {
            Some("Instance") => vec![
                icon_button(self, &icons::COMPONENT, "Go to main component", false)
                    .on_press(|editor: &mut Self, tx: &mut Tx| editor.go_to_main(tx)),
                icon_button(self, &icons::DETACH, "Detach instance", false)
                    .on_press(|editor: &mut Self, tx: &mut Tx| editor.detach_instances(tx)),
            ],
            Some("Symbol") => vec![add_variant()],
            _ if set => vec![add_variant()],
            _ => vec![
                icon_button(self, &icons::COMPONENT, "Create component", false)
                    .on_press(|editor: &mut Self, tx: &mut Tx| editor.create_component(tx)),
            ],
        };
        col()
            .w_full()
            .child(
                row()
                    .key("selection-title")
                    .w_full()
                    .h(44.0)
                    .pl(16.0)
                    .pr(8.0)
                    .gap(4.0)
                    .center_y()
                    .child(title(name, t.text).truncate())
                    .child(icon(&icons::CHEVRON, 14.0).color(t.muted))
                    .child(el().grow(1.0))
                    .children(actions.into_iter().chain(componentry))
                    .child(self.mask_button())
                    .child(self.dummy(&icons::CODE, "Code", "Dev Mode")),
            )
            .child(rule(t.border))
    }

    fn appearance_section(&self, layer: &Layer, overlays: &mut Vec<El>) -> El {
        let kit = self.kit();
        let (id, visible) = (layer.id, layer.visible);
        let eye = icon_button(
            self,
            if visible {
                &icons::EYE
            } else {
                &icons::EYE_OFF
            },
            "Toggle visibility",
            false,
        )
        .key("visible")
        .on_press(move |editor: &mut Self| editor.set_visible(id, !visible));
        let blend = self.dummy(&icons::DROPLET, "Blend mode", "Blend modes");
        let opacity = number(ICON_ROOM, &self.inspector.opacity)
            .label("Opacity")
            .suffix("%")
            .decimals(0)
            .min(0.0)
            .max(100.0)
            .on_edit(|editor: &mut Self| &mut editor.inspector.opacity)
            .on_change(|editor: &mut Self, value| {
                if let Some(value) = value {
                    #[expect(clippy::cast_possible_truncation, reason = "an opacity is 0..=1")]
                    editor.edit(|_| Property::Opacity(value as f32 / 100.0));
                }
            })
            .build(kit)
            .key("opacity");
        let opacity = iconed(self, opacity, &icons::OPACITY);
        let mut body = if layer.shape == Shape::Rectangle {
            vec![self.radius_fields(layer, opacity)]
        } else {
            vec![opacity]
        };
        body.extend(self.point_rows(layer));
        let mut actions = Vec::new();
        actions.extend(self.bind_button(layer, BindField::Visible, overlays));
        actions.extend([eye, blend]);
        section(self, "Appearance", actions, body)
    }

    /// What the tab shows with nothing selected: the page.
    fn page_sections(&self, overlays: &mut Vec<El>) -> Vec<El> {
        let t = self.tokens();
        let painted @ Rgba([r, g, b, a]) = self.page_color();
        let hex = Hsv::from_srgb([r, g, b]).hex();
        let color = row()
            .key("page-color")
            .w(CONTENT)
            .h(24.0)
            .px(4.0)
            .gap(8.0)
            .radius(5.0)
            .center_y()
            .fill(t.field)
            .label("Page color")
            .on_press(|editor: &mut Self| editor.open_page_picker())
            .child(
                el().size(16.0, 16.0)
                    .radius(3.0)
                    .fill(scene_color(painted))
                    .border(1.0, t.border),
            )
            .child(words(hex.trim_start_matches('#').to_uppercase(), t.text))
            .child(el().grow(1.0))
            .child(words(format!("{:.0}%", a * 100.0), t.text));
        if matches!(self.inspector.picker, Some((Picked::Page, _))) {
            let picker = self.color_picker("Page", col().w_full().gap(8.0));
            self.floating(
                "page-picker",
                "page-color".to_owned(),
                picker,
                |editor| editor.inspector.picker = None,
                overlays,
            );
        }
        let page = pair_with(
            color,
            self.dummy(&icons::EYE, "Hide page color", "Page colors"),
        );
        vec![
            section(self, "Page", Vec::new(), vec![page]),
            section(
                self,
                "Variables",
                vec![self.dummy(&icons::VARIABLES, "Open variables", "Variables")],
                Vec::new(),
            ),
            self.styles_section(overlays),
            self.export_section(overlays),
        ]
    }

    /// The sections of the selected layer.
    fn layer_sections(&self, layer: &Layer, overlays: &mut Vec<El>) -> Vec<El> {
        let mut sections = Vec::new();
        if defines(layer) {
            sections.push(self.definitions_section(layer, overlays));
        }
        sections.extend(self.instance_section(overlays));
        sections.push(self.position_section(overlays));
        sections.push(self.layout_section(layer, overlays));
        sections.push(self.appearance_section(layer, overlays));
        sections.extend(self.mask_section(layer, overlays));
        sections.extend(self.type_section(layer, overlays));
        // A group paints nothing of its own.
        if !layer.fits_children || layer.boolean.is_some() {
            sections.push(self.paint_section(layer, PaintList::Fills, overlays));
            sections.push(self.paint_section(layer, PaintList::Strokes, overlays));
        }
        sections.push(self.effect_section(layer, overlays));
        sections.extend(self.grid_section(layer, overlays));
        sections.push(self.export_section(overlays));
        sections
    }

    fn prototype_tab(&self) -> Vec<El> {
        let t = self.tokens();
        let setting = |name: &str, value: &str| {
            row()
                .key(format!("prototype-{name}"))
                .w_full()
                .h(24.0)
                .center_y()
                .child(label(name, self))
                .child(el().grow(1.0))
                .child(
                    row()
                        .w(112.0)
                        .h(24.0)
                        .px(8.0)
                        .radius(5.0)
                        .center_y()
                        .border(1.0, t.border)
                        .on_press(|editor: &mut Self| editor.soon("Prototyping"))
                        .child(words(value, t.text))
                        .child(el().grow(1.0))
                        .child(icon(&icons::CHEVRON, 14.0).color(t.muted)),
                )
        };
        vec![
            section(
                self,
                "Prototype settings",
                Vec::new(),
                vec![setting("Device", "None"), setting("Background", "000000")],
            ),
            section(
                self,
                "Flows",
                vec![self.dummy(&icons::PLUS, "Add flow", "Prototyping")],
                Vec::new(),
            ),
        ]
    }

    /// The right sidebar: its header, then the open tab's sections.
    pub(super) fn right_sidebar(&self, overlays: &mut Vec<El>) -> El {
        let sections = if self.chrome.prototype {
            self.prototype_tab()
        } else {
            match self.selected_layer() {
                // Keyed by layer, so a field keeps nothing of the layer selected before.
                Some(layer) => vec![
                    col()
                        .key(layer.id.to_string())
                        .w_full()
                        .child(
                            self.selection_header(
                                Self::kind_title(layer),
                                Some(layer),
                                self.bind_button(layer, BindField::Swap, overlays)
                                    .filter(|_| layer.kind == "Instance")
                                    .into_iter()
                                    .chain(self.boolean_button(overlays))
                                    .collect(),
                            ),
                        )
                        .children(self.layer_sections(layer, overlays)),
                ],
                None if self.selection.len() > 1 => vec![
                    self.selection_header(
                        &format!("{} selected", self.selection.len()),
                        None,
                        self.boolean_button(overlays)
                            .into_iter()
                            .chain(self.combine_button())
                            .collect(),
                    ),
                    self.position_section(overlays),
                    self.export_section(overlays),
                ],
                None => self.page_sections(overlays),
            }
        };
        col()
            .w(INSPECTOR_WIDTH)
            .h_full()
            .child(self.topbar(overlays))
            .child(
                col()
                    .key("properties")
                    .w_full()
                    .grow(1.0)
                    .min_h(0.0)
                    .scroll(ScrollSpec::default())
                    .children(sections),
            )
    }

    /// The color picker in a popover left of the panel, beside the row keyed `anchor`.
    pub(super) fn floating(
        &self,
        key: &str,
        anchor: String,
        body: El,
        close: fn(&mut Self),
        overlays: &mut Vec<El>,
    ) {
        Popover::new(key)
            .anchor_key(anchor)
            .placement(Placement::Left)
            .gutter(16.0)
            .width(WIDE + 24.0)
            .non_blocking_dismiss(true)
            .open(true)
            .on_close(close)
            .child(body)
            .build_overlay(self.kit(), overlays);
    }
}
