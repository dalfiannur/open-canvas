//! The numbers of a polygon or a star, set in the properties panel: its sides or points, and how
//! deep a star is cut.

use open_pencil_native_model::{
    document::Layer,
    history::Property,
    regular::{POINTS, Regular},
};
use rune::{El, row};
use rune_kit_core::NumberFieldState;

use super::{Editor, inspector::number};

#[derive(Default)]
pub(super) struct PointFields {
    count: NumberFieldState,
    /// The inner radius of a star, in percent of the outer one.
    ratio: NumberFieldState,
}

impl PointFields {
    pub(super) fn new(shape: Option<Regular>) -> Self {
        let (count, inner) = match shape {
            Some(Regular::Polygon { sides }) => (Some(sides), None),
            Some(Regular::Star { points, inner }) => (Some(points), Some(inner)),
            Some(Regular::Line) | None => (None, None),
        };
        Self {
            count: NumberFieldState::new(count.map(f64::from)),
            ratio: NumberFieldState::new(inner.map(|inner| f64::from(inner) * 100.0)),
        }
    }
}

impl Editor {
    /// Gives the selected polygon or star other numbers, and draws it anew.
    fn reshape(&mut self, change: impl FnOnce(Regular) -> Regular) {
        let Some(shape) = self.selected_layer().and_then(|layer| layer.regular) else {
            return;
        };
        self.edit(|_| Property::Regular(change(shape)));
        self.rebuild();
    }

    /// The fields of a polygon's sides or a star's points added to the panel.
    pub(super) fn point_rows(&self, layer: &Layer, panel: El) -> El {
        let Some(shape) = layer.regular.filter(|_| !layer.in_instance) else {
            return panel;
        };
        let name = match shape {
            Regular::Polygon { .. } => "Sides",
            Regular::Star { .. } => "Points",
            Regular::Line => return panel,
        };
        let count = number(name, &self.inspector.points.count)
            .range(f64::from(*POINTS.start())..=f64::from(*POINTS.end()))
            .integer()
            .on_edit(|editor: &mut Self| &mut editor.inspector.points.count)
            .on_change(|editor: &mut Self, value| {
                let Some(value) = value else {
                    return;
                };
                #[expect(
                    clippy::cast_possible_truncation,
                    clippy::cast_sign_loss,
                    reason = "held to the count's range"
                )]
                let count =
                    value.clamp(f64::from(*POINTS.start()), f64::from(*POINTS.end())) as u32;
                editor.reshape(|shape| match shape {
                    Regular::Polygon { .. } => Regular::Polygon { sides: count },
                    Regular::Star { inner, .. } => Regular::Star {
                        points: count,
                        inner,
                    },
                    Regular::Line => shape,
                });
            });
        let mut fields = row()
            .key("points")
            .gap(8.0)
            .child(count.build(&self.kit).key("count"));
        if let Regular::Star { .. } = shape {
            let ratio = number("Ratio", &self.inspector.points.ratio)
                .suffix("%")
                .range(0.0..=100.0)
                .on_edit(|editor: &mut Self| &mut editor.inspector.points.ratio)
                .on_change(|editor: &mut Self, value| {
                    let Some(value) = value else {
                        return;
                    };
                    #[expect(clippy::cast_possible_truncation, reason = "a share of one")]
                    let inner = (value.clamp(0.0, 100.0) / 100.0) as f32;
                    editor.reshape(|shape| match shape {
                        Regular::Star { points, .. } => Regular::Star { points, inner },
                        other => other,
                    });
                });
            fields = fields.child(ratio.build(&self.kit).key("ratio"));
        }
        panel.child(fields)
    }
}
