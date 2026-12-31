//! The `Position` section: aligning, where the layer is, and how it is turned.

use open_pencil_native_model::{document::Layer, history::Property, layout::flow_of, turn::Turn};
use rune::{El, row};

use super::{HALF, ICON_ROOM, iconed, number, pair, pair_with, section};
use crate::editor::{Editor, chrome::icon_button, icons};

impl Editor {
    fn place_fields(&self, layer: &Layer) -> El {
        let (kit, fields) = (self.kit(), &self.inspector);
        // Inside an instance, the component says where a layer is.
        let flowed = self
            .current_page()
            .zip(self.selected())
            .is_some_and(|(page, id)| flow_of(page, id).is_some());
        let placed = layer.in_instance || flowed;
        let x = number("X", &fields.x)
            .disabled(placed)
            .on_edit(|editor: &mut Self| &mut editor.inspector.x)
            .on_change(|editor: &mut Self, value| {
                if let Some(value) = value {
                    editor.edit(|layer| Property::Position([value, layer.transform.ty]));
                }
            });
        let y = number("Y", &fields.y)
            .disabled(placed)
            .on_edit(|editor: &mut Self| &mut editor.inspector.y)
            .on_change(|editor: &mut Self, value| {
                if let Some(value) = value {
                    editor.edit(|layer| Property::Position([layer.transform.tx, value]));
                }
            });
        // Beside the position, or beside the angle where auto layout's button is there.
        let beside = self
            .absolute_toggle(layer)
            .or_else(|| self.constraints_toggle())
            .unwrap_or_else(|| self.no_constraints());
        pair(x.build(kit).key("x"), y.build(kit).key("y"), Some(beside))
    }

    /// The angle of one layer alone, and the buttons that turn and mirror what is selected.
    fn turn_fields(&self, layer: Option<&Layer>) -> El {
        let t = self.tokens();
        let angle = layer.map_or_else(
            || row().w(HALF),
            |layer| {
                let field = number(ICON_ROOM, &self.inspector.angle)
                    .label("Rotation")
                    .suffix("\u{b0}")
                    .disabled(layer.in_instance)
                    .on_edit(|editor: &mut Self| &mut editor.inspector.angle)
                    .on_change(|editor: &mut Self, value| {
                        if let Some(value) = value {
                            editor.rotate_to(value);
                        }
                    })
                    .build(self.kit())
                    .key("rotation");
                iconed(self, field, &icons::ANGLE)
            },
        );
        let turns = row().w(HALF).h(24.0).radius(5.0).fill(t.field).children(
            [
                (&icons::FLIP_H, "Flip horizontal", Turn::FlipHorizontal),
                (&icons::FLIP_V, "Flip vertical", Turn::FlipVertical),
                // Clockwise.
                (&icons::ROTATE, "Rotate 90\u{b0}", Turn::Rotate(-90.0)),
            ]
            .map(|(glyph, name, turn)| {
                row().grow(1.0).center().child(
                    icon_button(self, glyph, name, false)
                        .on_press(move |editor: &mut Self| editor.turn(turn)),
                )
            }),
        );
        let beside = layer
            .filter(|layer| self.stacked(layer))
            .and_then(|_| self.constraints_toggle());
        pair(angle, turns, beside)
    }

    pub(super) fn position_section(&self, overlays: &mut Vec<El>) -> El {
        let mut body = vec![pair_with(
            self.arrange_bar(),
            self.distribute_menu(overlays),
        )];
        if let Some(layer) = self.selected_layer() {
            body.push(self.place_fields(layer));
        }
        body.push(self.turn_fields(self.selected_layer()));
        body.extend(self.constraints_panel(overlays));
        section(self, "Position", Vec::new(), body)
    }

    /// The constraints button of a layer that takes none, which says why.
    fn no_constraints(&self) -> El {
        icon_button(self, &icons::CONSTRAINTS, "Constraints", false).on_press(
            |editor: &mut Self| {
                editor.notice = Some("Constraints apply to layers in a frame".to_owned());
            },
        )
    }

    /// The button that takes a layer out of its frame's auto layout, where it is in one.
    fn absolute_toggle(&self, layer: &Layer) -> Option<El> {
        if !self.stacked(layer) {
            return None;
        }
        let absolute = layer.place.absolute;
        Some(
            icon_button(self, &icons::ABSOLUTE, "Absolute position", absolute)
                .key("absolute")
                .on_press(move |editor: &mut Self| {
                    editor.place(|_| Property::Absolute(!absolute));
                }),
        )
    }
}
