//! The layout settings of a record, as Figma's own fields have them.

use open_pencil_fig::model::{
    ConstraintType, NodeChange, NodeType, StackAlign, StackCounterAlign, StackCounterAlignContent,
    StackJustify, StackMode, StackPositioning, StackSize, StackWrap,
};

use super::{Across, Constraint, Direction, Justify, Place, Stack, StrokeRoom};

fn finite(value: Option<f64>) -> Option<f64> {
    value.filter(|value| value.is_finite())
}

/// The settings of an auto layout frame, or none for a layer that is not one.
pub(crate) fn stack_of(fields: &NodeChange) -> Option<Box<Stack>> {
    let direction = match fields.stack_mode()? {
        StackMode::Horizontal => Direction::Horizontal,
        StackMode::Vertical => Direction::Vertical,
        StackMode::Grid => Direction::Grid,
        _ => return None,
    };
    let base = finite(fields.stack_padding()).unwrap_or(0.0);
    let side = |value: Option<f64>| finite(value).unwrap_or(base);
    let gap = finite(fields.stack_spacing()).unwrap_or(0.0);
    let justify = match fields
        .stack_primary_align_items()
        .or(fields.stack_justify())
    {
        Some(StackJustify::Center) => Justify::Center,
        Some(StackJustify::Max) => Justify::End,
        Some(StackJustify::SpaceBetween) => Justify::Between,
        Some(StackJustify::SpaceEvenly) => Justify::Evenly,
        _ => Justify::Start,
    };
    let align = match fields.stack_counter_align_items() {
        Some(StackAlign::Center) => Across::Center,
        Some(StackAlign::Max) => Across::End,
        Some(_) => Across::Start,
        None => match fields.stack_counter_align() {
            Some(StackCounterAlign::Center) => Across::Center,
            Some(StackCounterAlign::Max) => Across::End,
            Some(StackCounterAlign::Stretch) => Across::Fill,
            _ => Across::Start,
        },
    };
    let hugs = |size: Option<&StackSize>| {
        matches!(
            size,
            Some(StackSize::ResizeToFit | StackSize::ResizeToFitWithImplicitSize)
        )
    };
    // Along the stack a size left out hugs; across it, it is fixed.
    let along = fields
        .stack_primary_sizing()
        .is_none_or(|size| hugs(Some(size)));
    let across = hugs(fields.stack_counter_sizing());
    let hug = if direction == Direction::Vertical {
        [across, along]
    } else {
        [along, across]
    };
    let strokes = (fields.borders_take_space() == Some(true)
        && matches!(
            fields.stroke_align(),
            Some(open_pencil_fig::model::StrokeAlign::Inside)
        ))
    .then(|| {
        #[expect(clippy::cast_possible_truncation, reason = "stroke weights are small")]
        let weight = fields.stroke_weight().unwrap_or(0.0) as f32;
        let uniform = f64::from(weight);
        let sides = (fields.border_stroke_weights_independent() == Some(true)).then(|| {
            [
                fields.border_top_weight(),
                fields.border_right_weight(),
                fields.border_bottom_weight(),
                fields.border_left_weight(),
            ]
            .map(|side| side.unwrap_or(uniform))
        });
        StrokeRoom { weight, sides }
    });
    Some(Box::new(Stack {
        direction,
        wrap: matches!(fields.stack_wrap(), Some(StackWrap::Wrap)),
        gap,
        line_gap: finite(fields.stack_counter_spacing()).unwrap_or(gap),
        padding: [
            side(fields.stack_vertical_padding()),
            side(fields.stack_padding_right()),
            side(fields.stack_padding_bottom()),
            side(fields.stack_horizontal_padding()),
        ],
        justify,
        align,
        spread_lines: matches!(
            fields.stack_counter_align_content(),
            Some(StackCounterAlignContent::SpaceBetween)
        ),
        hug,
        strokes,
        counts_strokes: fields.borders_take_space() == Some(true),
    }))
}

fn constraint_of(constraint: Option<&ConstraintType>) -> Constraint {
    match constraint {
        Some(ConstraintType::Center) => Constraint::Center,
        Some(ConstraintType::Max | ConstraintType::FixedMax) => Constraint::End,
        Some(ConstraintType::Stretch) => Constraint::Stretch,
        Some(ConstraintType::Scale) => Constraint::Scale,
        _ => Constraint::Start,
    }
}

pub(crate) fn place_of(fields: &NodeChange) -> Place {
    let limit = |size: Option<&open_pencil_fig::model::OptionalVector>, least: f64| {
        let value = size.and_then(|size| size.value.as_ref());
        [value.map(|v| v.x), value.map(|v| v.y)]
            .map(|side| side.filter(|side| side.is_finite() && *side >= least))
    };
    Place {
        absolute: matches!(fields.stack_positioning(), Some(StackPositioning::Absolute)),
        grow: finite(fields.stack_child_primary_grow()).is_some_and(|grow| grow > 0.0),
        align: match fields.stack_child_align_self() {
            Some(StackCounterAlign::Min) => Some(Across::Start),
            Some(StackCounterAlign::Center) => Some(Across::Center),
            Some(StackCounterAlign::Max) => Some(Across::End),
            Some(StackCounterAlign::Stretch) => Some(Across::Fill),
            _ => None,
        },
        // A minimum of nothing is none.
        min: limit(fields.min_size(), f64::MIN_POSITIVE),
        max: limit(fields.max_size(), 0.0),
        constraints: [
            constraint_of(fields.horizontal_constraint()),
            constraint_of(fields.vertical_constraint()),
        ],
    }
}

/// Whether a layer is a group, sized to its children.
pub(crate) fn fits_children(fields: &NodeChange) -> bool {
    matches!(fields.r#type(), Some(NodeType::Frame | NodeType::Group))
        && fields.resize_to_fit() == Some(true)
        && !matches!(
            fields.stack_mode(),
            Some(StackMode::Horizontal | StackMode::Vertical | StackMode::Grid)
        )
}
