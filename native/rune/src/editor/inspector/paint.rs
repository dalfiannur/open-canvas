//! The `Fill` and `Stroke` sections: each paint a row of its color, and the stroke's weight.

use open_pencil_native_model::{
    document::{Layer, StrokeSide},
    history::{PaintList, Property},
    paint::{Fill, GradientKind, Rgba},
};
use rune::{El, col, el, icon, row};
use rune_kit_core::Hsv;

use super::{CONTENT, Picked, number, section, title_of};
use crate::editor::{
    Editor,
    chrome::{icon_button, words},
    icons,
};

/// What a paint that is not a plain color is called.
fn described(paint: &Fill) -> String {
    match paint {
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
        Fill::Solid(_) => String::new(),
    }
}

impl Editor {
    /// One paint of `list`: its swatch and color in a box, then its eye and its removal.
    fn paint_row(&self, list: PaintList, index: usize, paint: &Fill) -> El {
        let t = self.tokens();
        let named = title_of(list);
        let mut entry = row()
            .key(format!("{named}-{index}"))
            .w(CONTENT - 24.0)
            .h(24.0)
            .px(4.0)
            .gap(8.0)
            .radius(5.0)
            .center_y()
            .fill(t.field);
        entry = match paint {
            Fill::Solid(Rgba([r, g, b, a])) => {
                let hsv = Hsv::from_srgb([*r, *g, *b]);
                let mut color = hsv.to_color();
                color.a = *a;
                entry
                    .label(format!("{named} color"))
                    .on_press(move |editor: &mut Self| editor.open_picker(list, index))
                    .child(
                        el().size(16.0, 16.0)
                            .radius(3.0)
                            .border(1.0, t.border)
                            .fill(color),
                    )
                    .child(words(
                        hsv.hex().trim_start_matches('#').to_uppercase(),
                        t.text,
                    ))
                    .child(el().grow(1.0))
                    .child(words(format!("{:.0}%", a * 100.0), t.text))
            }
            other => entry.child(words(described(other), t.muted).truncate()),
        };
        let solid = matches!(paint, Fill::Solid(_));
        let mut shown = row()
            .key(format!("{named}-row-{index}"))
            .gap(0.0)
            .center_y()
            .child(entry)
            .child(
                icon_button(self, &icons::EYE, &format!("Hide {named} {index}"), false)
                    .on_press(|editor: &mut Self| editor.soon("Hiding a paint")),
            );
        // Gradient and image paints are kept, and cannot be removed.
        if solid {
            let name = format!("Remove {named} {index}");
            shown = shown.child(
                icon_button(self, &icons::MINUS, &name, false)
                    .on_press(move |editor: &mut Self| editor.remove_paint(list, index)),
            );
        }
        shown
    }

    /// The stroke's position and weight.
    fn stroke_settings(&self, layer: &Layer) -> El {
        let t = self.tokens();
        let position = match layer.stroke_side {
            StrokeSide::Center => "Center",
            StrokeSide::Inside => "Inside",
            StrokeSide::Outside => "Outside",
        };
        let side = row()
            .key("stroke-position")
            .w(super::HALF)
            .h(24.0)
            .px(8.0)
            .radius(5.0)
            .center_y()
            .fill(t.field)
            .label("Stroke position")
            .on_press(|editor: &mut Self| editor.soon("Moving a stroke"))
            .child(words(position, t.text))
            .child(el().grow(1.0))
            .child(icon(&icons::CHEVRON, 14.0).color(t.muted));
        let weight = number("W", &self.inspector.weight)
            .label("Weight")
            .min(0.0)
            .on_edit(|editor: &mut Self| &mut editor.inspector.weight)
            .on_change(|editor: &mut Self, value| {
                if let Some(value) = value {
                    #[expect(clippy::cast_possible_truncation, reason = "a weight is small")]
                    editor.edit(|_| Property::StrokeWeight(value as f32));
                }
            })
            .build(self.kit())
            .key("weight");
        super::pair(
            side,
            weight,
            Some(self.dummy(&icons::SIDES, "Stroke sides", "Strokes by side")),
        )
    }

    pub(super) fn paint_section(
        &self,
        layer: &Layer,
        list: PaintList,
        overlays: &mut Vec<El>,
    ) -> El {
        let named = title_of(list);
        let add = icon_button(self, &icons::PLUS, &format!("Add {named}"), false)
            .on_press(move |editor: &mut Self| editor.add_paint(list));
        let styles = self.dummy(&icons::STYLES, &format!("{named} styles"), "Styles");
        let mut body: Vec<El> = list
            .of(layer)
            .iter()
            .enumerate()
            .map(|(index, paint)| self.paint_row(list, index, paint))
            .collect();
        if let Some((Picked::Paint(open, index), _)) = self.inspector.picker
            && open == list
        {
            let picker = self.color_picker(named, col().w_full().gap(8.0));
            self.floating(
                "paint-picker",
                format!("{named}-{index}"),
                picker,
                |editor| editor.inspector.picker = None,
                overlays,
            );
        }
        if list == PaintList::Strokes && !layer.strokes.is_empty() {
            body.push(self.stroke_settings(layer));
        }
        section(self, named, vec![styles, add], body)
    }
}
