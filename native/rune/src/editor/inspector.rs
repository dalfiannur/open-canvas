//! The right panel: the selected layer's name, geometry, paints, and text, edited in place.

use open_pencil_native_model::{
    compose::Blend,
    document::{Layer, Shape},
    history::{PaintList, PaintSlot, Property},
    layout::flow_of,
    paint::{Fill, GradientKind, Rgba},
};
use rune::{El, ScrollSpec, TextEdit, TextStyle, col, el, row, text};
use rune_kit_core::{
    Button, ButtonVariant, Checkbox, ColorPicker, Hsv, Kit, NumberField, NumberFieldState, Slider,
    TextArea, TextInput,
};

use super::{Editor, INSPECTOR_WIDTH};

const PADDING: f32 = 10.0;
/// The width of the panel's content.
const CONTENT: f32 = INSPECTOR_WIDTH - 2.0 * PADDING;
const HALF: f32 = (CONTENT - 8.0) / 2.0;
/// The fill a shape or frame is given, as Figma's `#d9d9d9`.
const SHAPE_FILL: Rgba = Rgba([217.0 / 255.0, 217.0 / 255.0, 217.0 / 255.0, 1.0]);
/// The fill a text is given, and any stroke.
const BLACK: Rgba = Rgba([0.0, 0.0, 0.0, 1.0]);

fn title(list: PaintList) -> &'static str {
    match list {
        PaintList::Fills => "Fill",
        PaintList::Strokes => "Stroke",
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
    pub(super) characters: TextEdit,
    /// The solid paint whose color picker is open, and the color it shows: a hue stays while
    /// the color passes through gray.
    picker: Option<(PaintList, usize, Hsv)>,
    hex: TextEdit,
    alpha: NumberFieldState,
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
        let mut inspector = Inspector::default();
        if let Some(layer) = self.selected_layer() {
            inspector.name = TextEdit::new(layer.name.as_str());
            inspector.radius = NumberFieldState::new(Some(f64::from(layer.corner_radii[0])));
            inspector.weight = NumberFieldState::new(Some(f64::from(layer.stroke_weight)));
            if let Some(content) = &layer.text {
                inspector.size = NumberFieldState::new(Some(f64::from(content.size)));
                inspector.characters = TextEdit::new(content.characters.as_str());
            }
        }
        self.inspector = inspector;
        self.inspect_geometry();
    }

    /// Fills the position and size fields again, leaving what is being typed in the others.
    pub(super) fn inspect_geometry(&mut self) {
        let Some((position, size)) = self
            .selected_layer()
            .map(|layer| ([layer.transform.tx, layer.transform.ty], layer.size))
        else {
            return;
        };
        [self.inspector.x, self.inspector.y] = position.map(|at| NumberFieldState::new(Some(at)));
        [self.inspector.width, self.inspector.height] =
            size.map(|side| NumberFieldState::new(Some(side)));
    }

    /// Gives the selected layer a property's value and draws it again.
    fn edit(&mut self, property: impl FnOnce(&Layer) -> Property) {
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
        let index = list.of(layer).len();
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
                held: Some((color, Blend::Normal)),
            })
        });
        self.history.join(mark, false);
        self.history.seal();
        self.inspect();
        self.open_picker(list, index);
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
        if matches!(self.inspector.picker, Some((open, at, _)) if open == list && at == index) {
            self.inspector.picker = None;
            return;
        }
        let Some(Fill::Solid(Rgba([r, g, b, a]))) = self
            .selected_layer()
            .and_then(|layer| list.of(layer).get(index))
        else {
            return;
        };
        let hsv = Hsv::from_srgb([*r, *g, *b]);
        self.inspector.alpha = NumberFieldState::new(Some(f64::from(*a) * 100.0));
        self.inspector.hex = TextEdit::new(hsv.hex());
        self.inspector.picker = Some((list, index, hsv));
    }

    fn set_paint(&mut self, change: impl FnOnce(&mut Rgba)) {
        let Some((list, index, _)) = self.inspector.picker else {
            return;
        };
        let Some(&Fill::Solid(mut color)) = self
            .selected_layer()
            .and_then(|layer| list.of(layer).get(index))
        else {
            return;
        };
        change(&mut color);
        self.edit(|_| match list {
            PaintList::Fills => Property::Fill(index, color),
            PaintList::Strokes => Property::Stroke(index, color),
        });
    }

    fn set_color(&mut self, hsv: Hsv) {
        if let Some((list, index, _)) = self.inspector.picker {
            self.inspector.picker = Some((list, index, hsv));
        }
        let [r, g, b] = hsv.to_srgb();
        self.set_paint(|Rgba(color)| *color = [r, g, b, color[3]]);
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
    // Inside an instance, the component says where a layer is and how large.
    let fixed = editor
        .selected_layer()
        .is_some_and(|layer| layer.in_instance);
    // And auto layout where the layers in its flow are.
    let placed = fixed
        || editor
            .current_page()
            .zip(editor.selected())
            .is_some_and(|(page, id)| flow_of(page, id).is_some());
    let x = number("X", &fields.x)
        .disabled(placed)
        .on_edit(|editor: &mut Editor| &mut editor.inspector.x)
        .on_change(|editor: &mut Editor, value| {
            if let Some(value) = value {
                editor.edit(|layer| Property::Position([value, layer.transform.ty]));
            }
        });
    let y = number("Y", &fields.y)
        .disabled(placed)
        .on_edit(|editor: &mut Editor| &mut editor.inspector.y)
        .on_change(|editor: &mut Editor, value| {
            if let Some(value) = value {
                editor.edit(|layer| Property::Position([layer.transform.tx, value]));
            }
        });
    // Nor a shape the file only holds drawn.
    let unsizable = editor
        .selected_layer()
        .is_some_and(|layer| !layer.resizable());
    let width = number("W", &fields.width)
        .disabled(unsizable)
        .min(0.0)
        .on_edit(|editor: &mut Editor| &mut editor.inspector.width)
        .on_change(|editor: &mut Editor, value| {
            if let Some(value) = value {
                editor.edit(|layer| Property::Size([value, layer.size[1]]));
            }
        });
    let height = number("H", &fields.height)
        .disabled(unsizable)
        .min(0.0)
        .on_edit(|editor: &mut Editor| &mut editor.inspector.height)
        .on_change(|editor: &mut Editor, value| {
            if let Some(value) = value {
                editor.edit(|layer| Property::Size([layer.size[0], value]));
            }
        });
    let fields = col()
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
        );
    if fixed {
        fields.child(label("Placed by its component.", kit))
    } else {
        fields
    }
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "a layer's measures are f32"
)]
fn paint_rows(editor: &Editor, layer: &Layer, list: PaintList, mut panel: El) -> El {
    let (kit, fields) = (&editor.kit, &editor.inspector);
    let button = |glyph: &str, name: String| {
        Button::new(glyph)
            .variant(ButtonVariant::Ghost)
            .build(kit)
            .label(name.clone())
            .key(name)
    };
    let named = title(list);
    panel = panel.child(
        row()
            .w_full()
            .center_y()
            .pt(8.0)
            .child(heading(named, kit).pt(0.0))
            .child(el().grow(1.0))
            .child(
                button("+", format!("Add {named}"))
                    .on_press(move |editor: &mut Editor| editor.add_paint(list)),
            ),
    );
    for (index, paint) in list.of(layer).iter().enumerate() {
        let name = match paint {
            Fill::Solid(Rgba([r, g, b, a])) => {
                let hsv = Hsv::from_srgb([*r, *g, *b]);
                let mut color = hsv.to_color();
                color.a = *a;
                let swatch = row()
                    .key(format!("{named}-{index}"))
                    .grow(1.0)
                    .h(24.0)
                    .gap(8.0)
                    .center_y()
                    .label(format!("{named} color"))
                    .on_press(move |editor: &mut Editor| editor.open_picker(list, index))
                    .child(
                        el().size(18.0, 18.0)
                            .radius(4.0)
                            .border(1.0, kit.c.border_strong)
                            .fill(color),
                    )
                    .child(label(format!("{}  {:.0}%", hsv.hex(), a * 100.0), kit));
                let remove = button("\u{2212}", format!("Remove {named} {index}"))
                    .on_press(move |editor: &mut Editor| editor.remove_paint(list, index));
                panel = panel.child(row().w_full().center_y().child(swatch).child(remove));
                if let Some((open, at, shown)) = fields.picker
                    && open == list
                    && at == index
                {
                    panel = panel
                        .child(
                            ColorPicker::new(shown)
                                .label(named)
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
                                .build(kit)
                                .key("alpha"),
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
        .on_change(|editor: &mut Editor, value, _| editor.edit(|_| Property::Opacity(value)));
    let visible = layer.visible;
    let id = layer.id;
    panel = panel
        .child(
            TextInput::new(&fields.name)
                .label("Name")
                .on_edit(|editor: &mut Editor| &mut editor.inspector.name)
                .on_change(|editor: &mut Editor, _| {
                    let name = editor.inspector.name.text.clone();
                    editor.edit(|_| Property::Name(name));
                })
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
                        editor.edit(|_| Property::Radii([value as f32; 4]));
                    }
                })
                .build(kit),
        );
    }
    // A group paints nothing of its own.
    if !layer.fits_children {
        panel = paint_rows(editor, layer, PaintList::Fills, panel);
        panel = paint_rows(editor, layer, PaintList::Strokes, panel);
    }
    if !layer.strokes.is_empty() {
        panel = panel.child(
            number("Weight", &fields.weight)
                .min(0.0)
                .on_edit(|editor: &mut Editor| &mut editor.inspector.weight)
                .on_change(|editor: &mut Editor, value| {
                    if let Some(value) = value {
                        editor.edit(|_| Property::StrokeWeight(value as f32));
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
                        editor.edit(|_| Property::Characters(characters));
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
                            editor.edit(|_| Property::FontSize(value as f32));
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
        .child(heading("Properties", kit))
        .children((!editor.selection.is_empty()).then(|| editor.arrange_bar()));
    match editor.selected_layer() {
        // Keyed by layer, so a field keeps nothing of the layer selected before.
        Some(layer) => panel.child(properties(
            editor,
            layer,
            col().key(layer.id.to_string()).w_full().gap(6.0),
        )),
        None if editor.selection.len() > 1 => panel.child(label(
            format!("{} layers selected.", editor.selection.len()),
            kit,
        )),
        None => panel.child(label("Select a layer.", kit)),
    }
}
