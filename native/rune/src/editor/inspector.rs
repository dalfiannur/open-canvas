//! The right panel: the selected layer's name, geometry, paints, and text, edited in place.

use std::collections::HashSet;

use open_pencil_native_model::{
    document::{Layer, Shape},
    paint::{Fill, GradientKind, Rgba},
};
use rune::{El, ScrollSpec, TextEdit, TextStyle, col, el, row, text};
use rune_kit_core::{
    Checkbox, ColorPicker, Hsv, Kit, NumberField, NumberFieldState, Slider, TextArea, TextInput,
};

use super::{Editor, INSPECTOR_WIDTH, layers};

const PADDING: f32 = 10.0;
/// The width of the panel's content.
const CONTENT: f32 = INSPECTOR_WIDTH - 2.0 * PADDING;
const HALF: f32 = (CONTENT - 8.0) / 2.0;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Paints {
    Fill,
    Stroke,
}

impl Paints {
    fn of(self, layer: &Layer) -> &[Fill] {
        match self {
            Self::Fill => &layer.fills,
            Self::Stroke => &layer.strokes,
        }
    }

    fn of_mut(self, layer: &mut Layer) -> &mut [Fill] {
        match self {
            Self::Fill => &mut layer.fills,
            Self::Stroke => &mut layer.strokes,
        }
    }

    fn title(self) -> &'static str {
        match self {
            Self::Fill => "Fill",
            Self::Stroke => "Stroke",
        }
    }
}

/// What the panel's fields hold while they are edited.
#[derive(Default)]
pub(super) struct Inspector {
    name: TextEdit,
    x: NumberFieldState,
    y: NumberFieldState,
    width: NumberFieldState,
    height: NumberFieldState,
    radius: NumberFieldState,
    weight: NumberFieldState,
    size: NumberFieldState,
    characters: TextEdit,
    /// The solid paint whose color picker is open, and the color it shows: a hue stays while
    /// the color passes through gray.
    picker: Option<(Paints, usize, Hsv)>,
    hex: TextEdit,
    alpha: NumberFieldState,
}

impl Editor {
    /// Fills the fields from the selected layer.
    pub(super) fn inspect(&mut self) {
        let mut inspector = Inspector::default();
        if let Some(layer) = self.selected_layer() {
            inspector.name = TextEdit::new(layer.name.as_str());
            inspector.x = NumberFieldState::new(Some(layer.transform.tx));
            inspector.y = NumberFieldState::new(Some(layer.transform.ty));
            inspector.width = NumberFieldState::new(Some(layer.size[0]));
            inspector.height = NumberFieldState::new(Some(layer.size[1]));
            inspector.radius = NumberFieldState::new(Some(f64::from(layer.corner_radii[0])));
            inspector.weight = NumberFieldState::new(Some(f64::from(layer.stroke_weight)));
            if let Some(content) = &layer.text {
                inspector.size = NumberFieldState::new(Some(f64::from(content.size)));
                inspector.characters = TextEdit::new(content.characters.as_str());
            }
        }
        self.inspector = inspector;
    }

    /// Changes the selected layer and draws the page again.
    fn change(&mut self, edit: impl FnOnce(&mut Layer)) {
        let Some(id) = self.selected else {
            return;
        };
        let Some(layer) = self.current_page_mut().and_then(|page| page.find_mut(id)) else {
            return;
        };
        edit(layer);
        // A rasterized paint depends on the layer's size, paint, and opacity, and on what it
        // holds through inherited opacity.
        let mut stale = HashSet::new();
        ids(layer, &mut stale);
        self.rasters.retain(|(id, _), _| !stale.contains(id));
        self.rebuild();
    }

    fn rename(&mut self) {
        let name = self.inspector.name.text.clone();
        if let Some(id) = self.selected {
            if !name.is_empty() {
                layers::set_label(&mut self.tree, id, &name);
            }
            self.change(|layer| layer.name = name);
        }
    }

    fn open_picker(&mut self, paints: Paints, index: usize) {
        if matches!(self.inspector.picker, Some((open, at, _)) if open == paints && at == index) {
            self.inspector.picker = None;
            return;
        }
        let Some(Fill::Solid(Rgba([r, g, b, a]))) = self
            .selected_layer()
            .and_then(|layer| paints.of(layer).get(index))
        else {
            return;
        };
        let hsv = Hsv::from_srgb([*r, *g, *b]);
        self.inspector.alpha = NumberFieldState::new(Some(f64::from(*a) * 100.0));
        self.inspector.hex = TextEdit::new(hsv.hex());
        self.inspector.picker = Some((paints, index, hsv));
    }

    fn set_paint(&mut self, edit: impl FnOnce(&mut Rgba)) {
        let Some((paints, index, _)) = self.inspector.picker else {
            return;
        };
        self.change(|layer| {
            if let Some(Fill::Solid(color)) = paints.of_mut(layer).get_mut(index) {
                edit(color);
            }
        });
    }

    fn set_color(&mut self, hsv: Hsv) {
        if let Some((paints, index, _)) = self.inspector.picker {
            self.inspector.picker = Some((paints, index, hsv));
        }
        let [r, g, b] = hsv.to_srgb();
        self.set_paint(|Rgba(color)| *color = [r, g, b, color[3]]);
    }
}

fn ids(layer: &Layer, out: &mut HashSet<u32>) {
    out.insert(layer.id);
    for child in &layer.children {
        ids(child, out);
    }
}

fn label(content: impl Into<String>, kit: &Kit) -> El {
    text(content.into())
        .font(TextStyle::new(12.0, 400.0))
        .color(kit.c.text_muted)
}

fn heading(content: &str, kit: &Kit) -> El {
    text(content)
        .font(TextStyle::new(12.0, 600.0))
        .color(kit.c.text_strong)
        .pt(8.0)
}

/// A number field with its name inside it, which scrubs when dragged.
fn number(name: &str, state: &NumberFieldState) -> NumberField {
    NumberField::new(state)
        .prefix(name)
        .label(name)
        .decimals(2)
        .scrub(true)
        .scrub_whole_field(true)
        .width(Some(HALF))
}

fn geometry(editor: &Editor) -> El {
    let (kit, fields) = (&editor.kit, &editor.inspector);
    let x = number("X", &fields.x)
        .on_edit(|editor: &mut Editor| &mut editor.inspector.x)
        .on_change(|editor: &mut Editor, value| {
            if let Some(value) = value {
                editor.change(|layer| layer.transform.tx = value);
            }
        });
    let y = number("Y", &fields.y)
        .on_edit(|editor: &mut Editor| &mut editor.inspector.y)
        .on_change(|editor: &mut Editor, value| {
            if let Some(value) = value {
                editor.change(|layer| layer.transform.ty = value);
            }
        });
    let width = number("W", &fields.width)
        .min(0.0)
        .on_edit(|editor: &mut Editor| &mut editor.inspector.width)
        .on_change(|editor: &mut Editor, value| {
            if let Some(value) = value {
                editor.change(|layer| layer.size[0] = value);
            }
        });
    let height = number("H", &fields.height)
        .min(0.0)
        .on_edit(|editor: &mut Editor| &mut editor.inspector.height)
        .on_change(|editor: &mut Editor, value| {
            if let Some(value) = value {
                editor.change(|layer| layer.size[1] = value);
            }
        });
    col()
        .gap(6.0)
        .child(
            row()
                .gap(8.0)
                .child(x.build(kit).key("x"))
                .child(y.build(kit).key("y")),
        )
        .child(
            row()
                .gap(8.0)
                .child(width.build(kit).key("width"))
                .child(height.build(kit).key("height")),
        )
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "a layer's measures are f32"
)]
fn paint_rows(editor: &Editor, layer: &Layer, paints: Paints, mut panel: El) -> El {
    let (kit, fields) = (&editor.kit, &editor.inspector);
    if paints.of(layer).is_empty() {
        return panel;
    }
    panel = panel.child(heading(paints.title(), kit));
    for (index, paint) in paints.of(layer).iter().enumerate() {
        let name = match paint {
            Fill::Solid(Rgba([r, g, b, a])) => {
                let hsv = Hsv::from_srgb([*r, *g, *b]);
                let mut color = hsv.to_color();
                color.a = *a;
                let swatch = row()
                    .key(format!("{}-{index}", paints.title()))
                    .w_full()
                    .h(24.0)
                    .gap(8.0)
                    .center_y()
                    .label(format!("{} color", paints.title()))
                    .on_press(move |editor: &mut Editor| editor.open_picker(paints, index))
                    .child(
                        el().size(18.0, 18.0)
                            .radius(4.0)
                            .border(1.0, kit.c.border_strong)
                            .fill(color),
                    )
                    .child(label(format!("{}  {:.0}%", hsv.hex(), a * 100.0), kit));
                panel = panel.child(swatch);
                if let Some((open, at, shown)) = fields.picker
                    && open == paints
                    && at == index
                {
                    panel = panel
                        .child(
                            ColorPicker::new(shown)
                                .label(paints.title())
                                .size(CONTENT, 140.0)
                                .hex_field(&fields.hex, |editor: &mut Editor| {
                                    &mut editor.inspector.hex
                                })
                                .on_change(|editor: &mut Editor, hsv, _| editor.set_color(hsv))
                                .build(kit),
                        )
                        .child(
                            number("Alpha", &fields.alpha)
                                .suffix("%")
                                .min(0.0)
                                .max(100.0)
                                .on_edit(|editor: &mut Editor| &mut editor.inspector.alpha)
                                .on_change(|editor: &mut Editor, value| {
                                    if let Some(value) = value {
                                        editor.set_paint(|Rgba(color)| {
                                            color[3] = value as f32 / 100.0;
                                        });
                                    }
                                })
                                .build(kit),
                        );
                }
                continue;
            }
            Fill::Gradient { kind, .. } => match kind {
                GradientKind::Linear => "Linear gradient".to_owned(),
                GradientKind::Radial => "Radial gradient".to_owned(),
                GradientKind::Angular => "Angular gradient".to_owned(),
                GradientKind::Diamond => "Diamond gradient".to_owned(),
            },
            Fill::Image(image) => {
                let [width, height] = image.bitmap.size();
                format!("Image, {width} \u{d7} {height}")
            }
            Fill::Approximate(_) => "Pattern or missing image".to_owned(),
        };
        panel = panel.child(label(name, kit));
    }
    panel
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "a layer's measures are f32"
)]
fn properties(editor: &Editor, layer: &Layer, mut panel: El) -> El {
    let (kit, fields) = (&editor.kit, &editor.inspector);
    let opacity = Slider::new("opacity", layer.opacity)
        .label(format!("Opacity {:.0}%", layer.opacity * 100.0))
        .width(CONTENT)
        .on_change(|editor: &mut Editor, value, _| editor.change(|layer| layer.opacity = value));
    let visible = layer.visible;
    let id = layer.id;
    panel = panel
        .child(
            TextInput::new(&fields.name)
                .label("Name")
                .on_edit(|editor: &mut Editor| &mut editor.inspector.name)
                .on_change(|editor: &mut Editor, _| editor.rename())
                .build(kit)
                .w(CONTENT)
                .key("name"),
        )
        .child(label(layer.kind.as_str(), kit))
        .child(geometry(editor))
        .child(opacity.build(kit))
        .child(
            Checkbox::new(visible)
                .label("Visible")
                .on_toggle(move |editor: &mut Editor| editor.set_visible(id, !visible))
                .build(kit)
                .key("visible"),
        );
    if layer.shape != Shape::None && layer.shape != Shape::Outlines {
        panel = panel.child(
            number("Radius", &fields.radius)
                .min(0.0)
                .on_edit(|editor: &mut Editor| &mut editor.inspector.radius)
                .on_change(|editor: &mut Editor, value| {
                    if let Some(value) = value {
                        editor.change(|layer| layer.corner_radii = [value as f32; 4]);
                    }
                })
                .build(kit),
        );
    }
    panel = paint_rows(editor, layer, Paints::Fill, panel);
    panel = paint_rows(editor, layer, Paints::Stroke, panel);
    if !layer.strokes.is_empty() {
        panel = panel.child(
            number("Weight", &fields.weight)
                .min(0.0)
                .on_edit(|editor: &mut Editor| &mut editor.inspector.weight)
                .on_change(|editor: &mut Editor, value| {
                    if let Some(value) = value {
                        editor.change(|layer| layer.stroke_weight = value as f32);
                    }
                })
                .build(kit),
        );
    }
    if layer.text.is_some() {
        panel = panel
            .child(heading("Text", kit))
            .child(
                TextArea::new(&fields.characters)
                    .label("Text")
                    .auto_grow(2, 8)
                    .on_edit(|editor: &mut Editor| &mut editor.inspector.characters)
                    .on_change(|editor: &mut Editor, _| {
                        let characters = editor.inspector.characters.text.clone();
                        editor.change(|layer| {
                            if let Some(content) = &mut layer.text {
                                content.characters = characters;
                            }
                        });
                    })
                    .build(kit)
                    .w(CONTENT),
            )
            .child(
                number("Size", &fields.size)
                    .min(1.0)
                    .on_edit(|editor: &mut Editor| &mut editor.inspector.size)
                    .on_change(|editor: &mut Editor, value| {
                        if let Some(value) = value {
                            editor.change(|layer| {
                                if let Some(content) = &mut layer.text {
                                    content.size = value as f32;
                                }
                            });
                        }
                    })
                    .build(kit),
            );
    }
    panel
}

pub(super) fn panel(editor: &Editor) -> El {
    let kit = &editor.kit;
    let panel = col()
        .key("properties")
        .w(INSPECTOR_WIDTH)
        .h_full()
        .px(PADDING)
        .py(8.0)
        .gap(6.0)
        .scroll(ScrollSpec::default())
        .child(heading("Properties", kit));
    match editor.selected_layer() {
        // Keyed by layer, so a field keeps nothing of the layer selected before.
        Some(layer) => panel.child(properties(
            editor,
            layer,
            col().key(layer.id.to_string()).w_full().gap(6.0),
        )),
        None => panel.child(label("Select a layer.", kit)),
    }
}
