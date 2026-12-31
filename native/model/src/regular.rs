//! Shapes their few numbers draw: a polygon's sides, a star's points, and a line.

use std::{f64::consts, ops::RangeInclusive};

use crate::document::{Layer, Outline, PathCommand};

/// The sides of a polygon and the points of a star, as `POINT_COUNT_RANGE` in
/// `@open-pencil/scene-graph/polygon` has them.
pub const POINTS: RangeInclusive<u32> = 3..=60;
/// The inner radius of a new star, as a share of its outer one: that of a regular pentagram.
pub const STAR_INNER: f32 = 0.381_966;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Regular {
    Polygon {
        sides: u32,
    },
    Star {
        points: u32,
        /// The inner radius as a share of the outer one.
        inner: f32,
    },
    /// From the left end of the box to its right one.
    Line,
}

impl Regular {
    /// The outline at this size: the corners on the oval the box holds, the first at its top,
    /// as `polygonVertices` in `@open-pencil/scene-graph/geometry` puts them.
    #[must_use]
    #[expect(
        clippy::cast_possible_truncation,
        reason = "an outline holds its points as f32, as the file does"
    )]
    pub fn outline(self, [width, height]: [f64; 2]) -> Outline {
        let (count, inner) = match self {
            Self::Line => {
                let commands = vec![
                    PathCommand::Move([0.0, 0.0]),
                    PathCommand::Line([width as f32, 0.0]),
                ];
                return Outline {
                    commands,
                    even_odd: false,
                };
            }
            Self::Polygon { sides } => (sides, None),
            Self::Star { points, inner } => (points, Some(f64::from(inner.clamp(0.0, 1.0)))),
        };
        let count = count.clamp(*POINTS.start(), *POINTS.end());
        let corners = count * if inner.is_some() { 2 } else { 1 };
        let [across, down] = [width / 2.0, height / 2.0];
        let mut commands: Vec<PathCommand> = (0..corners)
            .map(|corner| {
                let angle =
                    consts::TAU * f64::from(corner) / f64::from(corners) - consts::FRAC_PI_2;
                let radius = inner.filter(|_| corner % 2 == 1).unwrap_or(1.0);
                let point = [
                    (across + across * radius * angle.cos()) as f32,
                    (down + down * radius * angle.sin()) as f32,
                ];
                if corner == 0 {
                    PathCommand::Move(point)
                } else {
                    PathCommand::Line(point)
                }
            })
            .collect();
        commands.push(PathCommand::Close);
        Outline {
            commands,
            even_odd: false,
        }
    }
}

impl Layer {
    /// Draws the layer's shape anew from other numbers.
    pub(crate) fn redraw(&mut self, shape: Regular) {
        self.regular = Some(shape);
        self.outlines = vec![shape.outline(self.size)];
        self.drawn = self.size;
        // The file's stroke is of the shape it was.
        self.stroke_outlines.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn points(outline: &Outline) -> Vec<[f32; 2]> {
        outline
            .commands
            .iter()
            .filter_map(|command| match *command {
                PathCommand::Move(point) | PathCommand::Line(point) => Some(point),
                PathCommand::Cubic(..) | PathCommand::Close => None,
            })
            .map(|[x, y]| [x.round(), y.round()])
            .collect()
    }

    #[test]
    fn corners_start_at_the_top_and_go_clockwise_on_the_box_s_oval() {
        let square = Regular::Polygon { sides: 4 }.outline([100.0, 60.0]);
        assert_eq!(
            points(&square),
            [[50.0, 0.0], [100.0, 30.0], [50.0, 60.0], [0.0, 30.0]]
        );
        let star = Regular::Star {
            points: 4,
            inner: 0.5,
        }
        .outline([100.0, 100.0]);
        assert_eq!(points(&star).len(), 8);
        // Every other one stands halfway in.
        assert_eq!(points(&star)[1], [68.0, 32.0]);
    }
}
