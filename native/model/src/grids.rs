//! A frame's layout guides: squares, columns, or rows drawn over it in the editor, which nothing
//! is laid out by.

use open_pencil_fig::model::{Axis, LayoutGrid as Filed, LayoutGridPattern, LayoutGridType};

use crate::{document::Layer, paint::Rgba};

/// The most sections or lines one guide draws along a side.
const MOST: f64 = 10_000.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GridPattern {
    /// Squares.
    Grid,
    Columns,
    Rows,
}

/// Which side columns or rows of a set size start from; else they fill the side.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GridAlign {
    Min,
    Center,
    Max,
    Stretch,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LayoutGrid {
    pub pattern: GridPattern,
    pub align: GridAlign,
    /// How many columns or rows; none for as many as fit.
    pub count: Option<u32>,
    /// The side of a square, or of a column or row that does not stretch.
    pub size: f32,
    pub gutter: f32,
    /// The margin of columns or rows that stretch, else how far from their side they start.
    pub offset: f32,
    pub color: Rgba,
}

/// Figma's new guide: a grid of 10, red at 10%.
pub const ADDED_GRID: LayoutGrid = LayoutGrid {
    pattern: GridPattern::Grid,
    align: GridAlign::Stretch,
    count: Some(5),
    size: 10.0,
    gutter: 20.0,
    offset: 0.0,
    color: Rgba([1.0, 0.0, 0.0, 0.1]),
};

impl LayoutGrid {
    /// Where the columns or rows start and end along a side `length` long; none for squares.
    #[must_use]
    pub fn sections(&self, length: f64) -> Vec<[f64; 2]> {
        if self.pattern == GridPattern::Grid {
            return Vec::new();
        }
        let [size, gutter, offset] = [self.size, self.gutter, self.offset].map(f64::from);
        let stretch = self.align == GridAlign::Stretch;
        let count = match self.count {
            Some(count) => f64::from(count),
            None if stretch || size <= 0.0 => return Vec::new(),
            None => {
                let from = if self.align == GridAlign::Center {
                    0.0
                } else {
                    offset
                };
                ((length - from + gutter) / (size + gutter)).floor()
            }
        }
        .min(MOST);
        if count.is_nan() || count < 1.0 {
            return Vec::new();
        }
        let size = if stretch {
            (length - offset * 2.0 - (count - 1.0) * gutter) / count
        } else {
            size
        };
        if size <= 0.0 {
            return Vec::new();
        }
        let span = count * size + (count - 1.0) * gutter;
        let first = match self.align {
            GridAlign::Center => (length - span) / 2.0 + offset,
            GridAlign::Max => length - span - offset,
            GridAlign::Min | GridAlign::Stretch => offset,
        };
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "a whole number from 1 to MOST"
        )]
        let count = count as u32;
        (0..count)
            .map(|at| {
                let start = first + f64::from(at) * (size + gutter);
                [start, start + size]
            })
            .collect()
    }

    /// Where the lines of squares are along a side `length` long; none for columns and rows.
    pub fn lines(&self, length: f64) -> impl Iterator<Item = f64> {
        let size = f64::from(self.size);
        let from = f64::from(self.offset);
        let count = if self.pattern == GridPattern::Grid && size > 0.0 && from < length {
            ((length - from) / size).ceil().min(MOST)
        } else {
            0.0
        };
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "a whole number from 0 to MOST"
        )]
        let count = count as u32;
        (0..count).map(move |at| from + f64::from(at) * size)
    }

    /// What Figma lists the guide as.
    #[must_use]
    pub fn label(&self) -> String {
        let one = match self.pattern {
            GridPattern::Grid => return format!("Grid {}px", self.size),
            GridPattern::Columns => "column",
            GridPattern::Rows => "row",
        };
        match self.count {
            Some(1) => format!("1 {one}"),
            Some(count) => format!("{count} {one}s"),
            None => format!("Auto {one}s"),
        }
    }
}

/// The guides a record or style holds, each with whether it shows.
#[expect(
    clippy::cast_possible_truncation,
    reason = "a file holds lengths as f32"
)]
pub(crate) fn grids_of(filed: Option<&Vec<Filed>>) -> Vec<(LayoutGrid, bool)> {
    let grids = filed.into_iter().flatten();
    grids
        .map(|grid| {
            let pattern = match (&grid.pattern, &grid.axis) {
                (Some(LayoutGridPattern::Grid), _) => GridPattern::Grid,
                (_, Some(Axis::Y)) => GridPattern::Rows,
                _ => GridPattern::Columns,
            };
            let align = match grid.r#type {
                Some(LayoutGridType::Min) => GridAlign::Min,
                Some(LayoutGridType::Center) => GridAlign::Center,
                Some(LayoutGridType::Max) => GridAlign::Max,
                _ => GridAlign::Stretch,
            };
            // Figma keeps `Auto` as the largest count.
            let count = match grid.num_sections {
                Some(i32::MAX) => None,
                Some(count) => Some(u32::try_from(count).unwrap_or(0)),
                None => Some(1),
            };
            let length = |value: Option<f64>| value.unwrap_or(0.0) as f32;
            let color = grid.color.as_ref().map_or(ADDED_GRID.color, |color| {
                Rgba([color.r, color.g, color.b, color.a].map(|part| part as f32))
            });
            let read = LayoutGrid {
                pattern,
                align,
                count,
                size: length(grid.section_size),
                gutter: length(grid.gutter_size),
                offset: length(grid.offset),
                color,
            };
            (read, grid.visible != Some(false))
        })
        .collect()
}

/// Whether a layer takes layout guides: a frame, a component, or an instance.
#[must_use]
pub fn can_grid(layer: &Layer) -> bool {
    matches!(layer.kind.as_str(), "Frame" | "Symbol" | "Instance") && !layer.fits_children
}

#[cfg(test)]
mod tests {
    use super::{ADDED_GRID, GridAlign, GridPattern, LayoutGrid};

    fn columns(align: GridAlign, count: Option<u32>) -> LayoutGrid {
        LayoutGrid {
            pattern: GridPattern::Columns,
            align,
            count,
            size: 20.0,
            gutter: 10.0,
            offset: 5.0,
            ..ADDED_GRID
        }
    }

    #[test]
    fn columns_and_squares_are_placed_as_figma_places_them() {
        assert_eq!(
            columns(GridAlign::Stretch, Some(3)).sections(105.0),
            [[5.0, 30.0], [40.0, 65.0], [75.0, 100.0]]
        );
        assert_eq!(
            columns(GridAlign::Max, Some(2)).sections(100.0),
            [[45.0, 65.0], [75.0, 95.0]]
        );
        assert_eq!(
            columns(GridAlign::Center, Some(2)).sections(100.0),
            [[30.0, 50.0], [60.0, 80.0]]
        );
        // As many as fit past the offset.
        assert_eq!(columns(GridAlign::Min, None).sections(100.0).len(), 3);
        let squares = LayoutGrid {
            size: 10.0,
            ..ADDED_GRID
        };
        assert_eq!(squares.lines(30.0).collect::<Vec<_>>(), [0.0, 10.0, 20.0]);
        assert!(squares.sections(100.0).is_empty());
    }
}
