//! The radius of a rectangle's corners: one field for all four, and behind its button one for each.

use open_pencil_native_model::{document::Layer, history::Property};
use rune::{Color, El, Shape, canvas, col, row};
use rune_kit_core::{IconButton, IconButtonVariant, NumberField, NumberFieldState};

use super::{Editor, inspector::number};

/// The side of the button's picture, in points.
const PICTURE: f32 = 14.0;
const BUTTON: f32 = 26.0;

/// The fields of the corners, in the order of `Layer::corner_radii`.
const CORNERS: [(&str, &str); 4] = [
    ("TL", "Top left radius"),
    ("TR", "Top right radius"),
    ("BR", "Bottom right radius"),
    ("BL", "Bottom left radius"),
];

#[derive(Default)]
pub(super) struct Corners {
    /// Whether each corner has a field of its own, which stays so from layer to layer.
    independent: bool,
    all: NumberFieldState,
    each: [NumberFieldState; 4],
}

impl Corners {
    /// The fields of `radii`, open or closed as `previous` were.
    pub(super) fn new(radii: [f32; 4], previous: &Self) -> Self {
        Self {
            independent: previous.independent,
            all: all_of(radii),
            each: radii.map(|radius| NumberFieldState::new(Some(f64::from(radius)))),
        }
    }
}

#[cfg(test)]
impl Corners {
    /// The radius the field of all four shows.
    pub(super) fn shown_radius(&self) -> Option<f64> {
        self.all.value()
    }
}

/// The field of all four, which holds nothing where they differ.
fn all_of(radii: [f32; 4]) -> NumberFieldState {
    let same = radii
        .iter()
        .all(|radius| radius.to_bits() == radii[0].to_bits());
    NumberFieldState::new(same.then(|| f64::from(radii[0])))
}

/// Four corners of a box.
pub(super) fn picture(color: Color) -> Shape {
    let [near, far, arm, thick] = [1.0, PICTURE - 1.0, 4.0, 1.5];
    let mut shape = Shape::new();
    for (x, across) in [(near, near), (far, far - arm)] {
        for (y, down) in [(near, near), (far, far - arm)] {
            let edge = |at: f32| if at > near { at - thick } else { at };
            shape = shape
                .rect([across, edge(y), arm, thick], color)
                .rect([edge(x), down, thick, arm], color);
        }
    }
    shape
}

impl Editor {
    /// Rounds the selected layer's corners, one of them or with `None` all.
    #[expect(
        clippy::cast_possible_truncation,
        reason = "a layer's measures are f32"
    )]
    fn round(&mut self, corner: Option<usize>, value: f64) {
        let Some(mut radii) = self.selected_layer().map(|layer| layer.corner_radii) else {
            return;
        };
        let value = value.max(0.0) as f32;
        match corner {
            Some(corner) => radii[corner] = value,
            None => radii = [value; 4],
        }
        self.edit(|_| Property::Radii(radii));
        // The field being typed in keeps its text.
        let fields = Corners::new(radii, &self.inspector.corners);
        if corner.is_some() {
            self.inspector.corners.all = fields.all;
        } else {
            self.inspector.corners.each = fields.each;
        }
    }

    fn radius_field(&self, corner: Option<usize>) -> NumberField {
        let corners = &self.inspector.corners;
        let (state, prefix) = match corner {
            Some(corner) => (&corners.each[corner], CORNERS[corner].0),
            None => (&corners.all, "Radius"),
        };
        let field = number(prefix, state).min(0.0);
        let field = match corner {
            Some(corner) => field
                .label(CORNERS[corner].1)
                .on_edit(move |editor: &mut Self| &mut editor.inspector.corners.each[corner]),
            None => field
                .placeholder("Mixed")
                .on_edit(|editor: &mut Self| &mut editor.inspector.corners.all),
        };
        field.on_change(move |editor: &mut Self, value| {
            if let Some(value) = value {
                editor.round(corner, value);
            }
        })
    }

    pub(super) fn radius_fields(&self, layer: &Layer) -> El {
        let independent = self.inspector.corners.independent;
        let toggle =
            IconButton::from_el_with(|color| canvas(picture(color)).size(PICTURE, PICTURE))
                .variant(IconButtonVariant::Ghost)
                .label("Independent corners")
                .help("Independent corners")
                .side(BUTTON)
                .pressed(independent)
                .on_press(|editor: &mut Self| {
                    let independent = &mut editor.inspector.corners.independent;
                    *independent = !*independent;
                });
        let field = |corner: Option<usize>| {
            let key = corner.map_or("radius", |corner| CORNERS[corner].0);
            self.radius_field(corner).build(&self.kit).key(key)
        };
        let mut fields = col().key(format!("radius-{}", layer.id)).gap(6.0).child(
            row()
                .gap(8.0)
                .center_y()
                .child(field(None))
                .child(toggle.build(&self.kit).key("corners")),
        );
        if independent {
            // As they lie on the layer: the bottom left one on the left.
            for [left, right] in [[0, 1], [3, 2]] {
                fields = fields.child(
                    row()
                        .gap(8.0)
                        .child(field(Some(left)))
                        .child(field(Some(right))),
                );
            }
        }
        fields
    }
}
