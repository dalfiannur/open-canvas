//! The layout settings of a record, as Figma's own fields have them.

use open_pencil_fig::model::{
    ConstraintType, GUID, GUIDGridTrackSizeMap, GUIDPositionMap, GridChildAlign,
    GridTrackSizingType, NodeChange, NodeType, StackAlign, StackCounterAlign,
    StackCounterAlignContent, StackJustify, StackMode, StackPositioning, StackSize, StackWrap,
};

use super::{
    Across, Cell, Constraint, Direction, Justify, Place, Stack, StrokeRoom, Track, TrackSize,
};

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
    // Along a stack a size left out hugs; across it, and on a grid, it is fixed.
    let along = fields
        .stack_primary_sizing()
        .map_or(direction != Direction::Grid, |size| hugs(Some(size)));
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
    // A grid has its own gaps and tracks, and none of a stack's alignment.
    let grid = direction == Direction::Grid;
    let (columns, rows) = if grid {
        (
            tracks(fields.grid_columns(), fields.grid_columns_sizing()),
            tracks(fields.grid_rows(), fields.grid_rows_sizing()),
        )
    } else {
        (Vec::new(), Vec::new())
    };
    let between = |value: Option<f64>| finite(value).unwrap_or(0.0);
    Some(Box::new(Stack {
        direction,
        wrap: !grid && matches!(fields.stack_wrap(), Some(StackWrap::Wrap)),
        gap: if grid {
            between(fields.grid_column_gap())
        } else {
            gap
        },
        line_gap: if grid {
            between(fields.grid_row_gap())
        } else {
            finite(fields.stack_counter_spacing()).unwrap_or(gap)
        },
        columns,
        rows,
        padding: [
            side(fields.stack_vertical_padding()),
            side(fields.stack_padding_right()),
            side(fields.stack_padding_bottom()),
            side(fields.stack_horizontal_padding()),
        ],
        justify: if grid { Justify::Start } else { justify },
        align: if grid { Across::Start } else { align },
        spread_lines: matches!(
            fields.stack_counter_align_content(),
            Some(StackCounterAlignContent::SpaceBetween)
        ),
        hug,
        strokes,
        counts_strokes: fields.borders_take_space() == Some(true),
    }))
}

/// A grid's rows or columns, in the order of their positions.
fn tracks(listed: Option<&GUIDPositionMap>, sizes: Option<&GUIDGridTrackSizeMap>) -> Vec<Track> {
    let sizes = sizes
        .and_then(|sizes| sizes.entries.as_deref())
        .unwrap_or_default();
    let mut entries: Vec<_> = listed
        .and_then(|listed| listed.entries.as_deref())
        .unwrap_or_default()
        .iter()
        .filter_map(|entry| Some((entry.position.as_deref()?, entry.id.as_ref()?.packed())))
        .collect();
    entries.sort_unstable();
    entries
        .into_iter()
        .map(|(_, id)| {
            let sizing = sizes
                .iter()
                .find(|size| size.id.as_ref().map(GUID::packed) == Some(id))
                .and_then(|size| size.track_size.as_ref()?.max_sizing.as_ref());
            let value = sizing.and_then(|sizing| finite(sizing.value));
            let size = match sizing.and_then(|sizing| sizing.r#type.as_ref()) {
                Some(GridTrackSizingType::Fixed) => TrackSize::Fixed(value.unwrap_or(0.0)),
                Some(GridTrackSizingType::Hug) => TrackSize::Hug,
                _ => TrackSize::Flex(value.unwrap_or(1.0)),
            };
            Track { id, size }
        })
        .collect()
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
    let in_cell = |align: Option<&GridChildAlign>| match align {
        Some(GridChildAlign::Center) => Across::Center,
        Some(GridChildAlign::Max) => Across::End,
        _ => Across::Start,
    };
    let span = |span: Option<u32>| span.map_or(1, |span| span.max(1) as usize);
    Place {
        cell: fields
            .grid_row_anchor()
            .zip(fields.grid_column_anchor())
            .map(|(row, column)| Cell {
                row: row.packed(),
                column: column.packed(),
                span: [
                    span(fields.grid_column_span()),
                    span(fields.grid_row_span()),
                ],
            }),
        cell_align: [
            in_cell(fields.grid_child_horizontal_align()),
            in_cell(fields.grid_child_vertical_align()),
        ],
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
    if fields.r#type() == Some(&NodeType::BooleanOperation) {
        return true;
    }
    matches!(fields.r#type(), Some(NodeType::Frame | NodeType::Group))
        && fields.resize_to_fit() == Some(true)
        && !matches!(
            fields.stack_mode(),
            Some(StackMode::Horizontal | StackMode::Vertical | StackMode::Grid)
        )
}
