//! The `Fill` and `Stroke` sections: each paint a row of its color, and the stroke's weight.

use open_pencil_native_model::{
    document::{Layer, Shape, StrokeSide},
    history::{Entry, PaintList, Property},
    paint::{Fill, GradientKind, Rgba},
    styles::StyleSlot,
};
use rune::{El, col, el, icon, row};
use rune_kit_core::Hsv;

use rune_kit_core::Placement;

use super::{CONTENT, Picked, number, section, title_of};
use crate::editor::{
    Editor,
    chrome::{Popup, icon_button, menu::Command, words},
    icons,
};

fn side_name(side: StrokeSide) -> &'static str {
    match side {
        StrokeSide::Center => "Center",
        StrokeSide::Inside => "Inside",
        StrokeSide::Outside => "Outside",
    }
}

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
    /// One paint of `list`: its swatch and color in a box, then its eye and its removal. One
    /// switched off is faint.
    fn paint_row(&self, list: PaintList, index: usize, paint: &Entry) -> El {
        let t = self.tokens();
        let named = title_of(list);
        let shown = paint.shown;
        let text = if shown { t.text } else { t.faint };
        let mut entry = row()
            .key(format!("{named}-{index}"))
            .w(CONTENT - 24.0)
            .h(24.0)
            .px(4.0)
            .gap(8.0)
            .radius(5.0)
            .center_y()
            .fill(t.field);
        entry = match &paint.fill {
            Fill::Solid(Rgba([r, g, b, a])) => {
                let hsv = Hsv::from_srgb([*r, *g, *b]);
                let mut color = hsv.to_color();
                color.a = if shown { *a } else { *a / 4.0 };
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
                        text,
                    ))
                    .child(el().grow(1.0))
                    .child(words(format!("{:.0}%", a * 100.0), text))
            }
            other => entry.child(words(described(other), t.muted).truncate()),
        };
        let solid = matches!(paint.fill, Fill::Solid(_));
        let (glyph, does) = if shown {
            (&icons::EYE, "Hide")
        } else {
            (&icons::EYE_OFF, "Show")
        };
        let mut line = row()
            .key(format!("{named}-row-{index}"))
            .gap(0.0)
            .center_y()
            .child(entry)
            .child(
                icon_button(self, glyph, &format!("{does} {named} {index}"), false)
                    .on_press(move |editor: &mut Self| editor.show_paint(list, index, !shown)),
            );
        // Gradient and image paints are kept, and cannot be removed.
        if solid {
            let name = format!("Remove {named} {index}");
            line = line.child(
                icon_button(self, &icons::MINUS, &name, false)
                    .on_press(move |editor: &mut Self| editor.remove_paint(list, index)),
            );
        }
        line
    }

    /// The stroke's position and weight.
    fn stroke_settings(&self, layer: &Layer, overlays: &mut Vec<El>) -> El {
        let t = self.tokens();
        let position = side_name(layer.stroke_side);
        let trigger = row()
            .key("stroke-position")
            .w(super::HALF)
            .h(24.0)
            .px(8.0)
            .radius(5.0)
            .center_y()
            .fill(t.field)
            .label("Stroke position")
            .child(words(position, t.text))
            .child(el().grow(1.0))
            .child(icon(&icons::CHEVRON, 14.0).color(t.muted));
        let items = [StrokeSide::Inside, StrokeSide::Center, StrokeSide::Outside].map(|side| {
            let item = (side_name(side), "", Command::StrokeSide(side));
            (item, None)
        });
        let side = self.dropdown(
            Popup::StrokeSide,
            trigger,
            &items,
            Placement::BottomStart,
            overlays,
        );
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
        let slot = StyleSlot::of(list);
        let styles = self.style_button(slot, overlays);
        let entries = list.entries(layer);
        // A followed style stands for the paints it gives.
        let mut body: Vec<El> = match self.followed_style(layer, slot) {
            Some(style) => vec![self.style_row(slot, style)],
            None => entries
                .iter()
                .enumerate()
                .map(|(index, paint)| self.paint_row(list, index, paint))
                .collect(),
        };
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
        if list == PaintList::Strokes && !entries.is_empty() {
            body.push(self.stroke_settings(layer, overlays));
        }
        section(self, named, vec![styles, add], body)
    }
}

impl Editor {
    /// Draws the selected layer's stroke inside, on, or outside its outline, where the window
    /// can draw that.
    pub(in crate::editor) fn set_stroke_side(&mut self, side: StrokeSide) {
        self.chrome.popup = None;
        let Some(layer) = self.selected_layer() else {
            return;
        };
        // Its outlines are of the side the file has.
        if layer.shape == Shape::Outlines && !layer.stroke_outlines.is_empty() {
            self.notice =
                Some("This vector\u{2019}s stroke is drawn as the file has it".to_owned());
            return;
        }
        self.history.seal();
        self.edit(|_| Property::StrokeSide(side));
        self.history.seal();
    }
}
