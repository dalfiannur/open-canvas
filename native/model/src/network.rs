//! A vector layer's network: the vertices, curved segments, and filled regions Figma keeps for it
//! in `vectorData`, read as the outlines it draws and fills.
//!
//! A layer saves a `fillGeometry` only for what it fills, so a vector with no fill has none, and
//! a stroke-only icon has no outline in the geometry to clip an inside stroke to. The network has
//! it: each region's loops, and the segments no region takes as open runs, which a clip or a fill
//! closes back to where they began. The reference is `decodeVectorNetworkBlob` in
//! `packages/fig/src/node-change/vector/network.ts` and the path builders of
//! `packages/scene-graph/src/paths/network.ts`; vertex corner radii are not applied.

use std::collections::HashMap;

use kurbo::{Affine, BezPath, PathEl, Point};

use crate::document::{Outline, PathCommand};

/// A curve between two vertices; both handles zero makes it straight.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Segment {
    start: usize,
    end: usize,
    /// The handles at `start` and at `end`, relative to those vertices.
    handles: [[f32; 2]; 2],
}

impl Segment {
    fn is_straight(&self) -> bool {
        self.handles == [[0.0; 2]; 2]
    }
}

#[derive(Debug, Clone, PartialEq)]
struct Region {
    even_odd: bool,
    loops: Vec<Vec<usize>>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Network {
    vertices: Vec<[f32; 2]>,
    segments: Vec<Segment>,
    regions: Vec<Region>,
}

/// How close two points of a path are one vertex.
const SAME: f64 = 1e-4;

/// A contour being added to a network.
struct Contour {
    start: Point,
    first: usize,
    at: Point,
    last: usize,
    segments: Vec<usize>,
}

#[expect(clippy::cast_possible_truncation, reason = "networks are held in f32")]
fn narrowed(at: Point) -> [f32; 2] {
    [at.x as f32, at.y as f32]
}

struct Reader<'a> {
    blob: &'a [u8],
    at: usize,
}

impl Reader<'_> {
    fn word(&mut self) -> Option<[u8; 4]> {
        let bytes = self.blob.get(self.at..self.at + 4)?.try_into().ok()?;
        self.at += 4;
        Some(bytes)
    }

    fn u32(&mut self) -> Option<u32> {
        self.word().map(u32::from_le_bytes)
    }

    fn index(&mut self, count: usize) -> Option<usize> {
        let index = usize::try_from(self.u32()?).ok()?;
        (index < count).then_some(index)
    }

    fn f32(&mut self) -> Option<f32> {
        self.word().map(f32::from_le_bytes)
    }

    fn point(&mut self) -> Option<[f32; 2]> {
        Some([self.f32()?, self.f32()?])
    }

    /// A count of items of at least `size` bytes each, no more than the rest of the blob holds,
    /// so that it never sizes an allocation the blob could not fill.
    fn count(&mut self, size: usize) -> Option<usize> {
        let count = usize::try_from(self.u32()?).ok()?;
        (count.checked_mul(size)? <= self.blob.len() - self.at).then_some(count)
    }
}

impl Network {
    /// Reads a vector network blob, its vertices and handles scaled by `scale` from the size the
    /// network was drawn at to the layer's. None when the blob is cut short or names a vertex or
    /// segment it does not have.
    #[must_use]
    pub fn decode(blob: &[u8], scale: [f32; 2]) -> Option<Self> {
        let mut reader = Reader { blob, at: 0 };
        let scaled = |p: [f32; 2]| [p[0] * scale[0], p[1] * scale[1]];
        // The three counts come first, so each is checked against what the blob holds only once
        // the ones before it are read.
        let counts = [reader.u32()?, reader.u32()?, reader.u32()?];
        let [vertex_count, segment_count, region_count] =
            counts.map(|count| usize::try_from(count).ok());
        let (vertex_count, segment_count, region_count) =
            (vertex_count?, segment_count?, region_count?);
        let rest = |reader: &Reader<'_>| reader.blob.len() - reader.at;
        if vertex_count.checked_mul(12)? > rest(&reader) {
            return None;
        }
        let mut vertices = Vec::with_capacity(vertex_count);
        for _ in 0..vertex_count {
            reader.u32()?;
            vertices.push(scaled(reader.point()?));
        }
        if segment_count.checked_mul(28)? > rest(&reader) {
            return None;
        }
        let mut segments = Vec::with_capacity(segment_count);
        for _ in 0..segment_count {
            reader.u32()?;
            let start = reader.index(vertices.len())?;
            let start_handle = scaled(reader.point()?);
            let end = reader.index(vertices.len())?;
            let end_handle = scaled(reader.point()?);
            segments.push(Segment {
                start,
                end,
                handles: [start_handle, end_handle],
            });
        }
        if region_count.checked_mul(8)? > rest(&reader) {
            return None;
        }
        let mut regions = Vec::with_capacity(region_count);
        for _ in 0..region_count {
            // The low bit is the winding rule, set for non-zero; the rest names the region's style.
            let word = reader.u32()?;
            let loop_count = reader.count(4)?;
            let mut loops = Vec::with_capacity(loop_count);
            for _ in 0..loop_count {
                let length = reader.count(4)?;
                let mut segment_indices = Vec::with_capacity(length);
                for _ in 0..length {
                    segment_indices.push(reader.index(segments.len())?);
                }
                loops.push(segment_indices);
            }
            regions.push(Region {
                even_odd: word & 1 == 0,
                loops,
            });
        }
        Some(Self {
            vertices,
            segments,
            regions,
        })
    }

    /// The network as outlines: one per region, its loops closed and filled by the region's rule,
    /// then one of open runs for the segments no region takes.
    #[must_use]
    pub fn outlines(&self) -> Vec<Outline> {
        let mut taken = vec![false; self.segments.len()];
        let mut outlines = Vec::new();
        for region in &self.regions {
            let mut commands = Vec::new();
            for loop_ in &region.loops {
                self.loop_commands(loop_, &mut commands);
                for &index in loop_ {
                    taken[index] = true;
                }
            }
            outlines.push(Outline {
                commands,
                even_odd: region.even_odd,
            });
        }
        let open: Vec<usize> = (0..self.segments.len()).filter(|&i| !taken[i]).collect();
        let mut commands = Vec::new();
        for (start, chain) in self.chains(&open) {
            self.run_commands(start, &chain, &mut commands);
        }
        if !commands.is_empty() {
            outlines.push(Outline {
                commands,
                even_odd: false,
            });
        }
        outlines
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.segments.is_empty()
    }

    /// Adds a path's contours: as one region filled by the even-odd rule or not, whose contours
    /// the fill closes, or with no region, as runs left as open as they are.
    pub(crate) fn add(&mut self, path: &BezPath, region: Option<bool>) {
        let mut loops = Vec::new();
        let mut contour: Option<Contour> = None;
        for &element in path.elements() {
            match element {
                PathEl::MoveTo(to) => {
                    loops.extend(self.finish(contour.take(), region.is_some()));
                    self.vertices.push(narrowed(to));
                    let first = self.vertices.len() - 1;
                    contour = Some(Contour {
                        start: to,
                        first,
                        at: to,
                        last: first,
                        segments: Vec::new(),
                    });
                }
                PathEl::LineTo(to) => self.extend(contour.as_mut(), None, to),
                PathEl::QuadTo(control, to) => {
                    if let Some(held) = contour.as_ref() {
                        let cubic = kurbo::QuadBez::new(held.at, control, to).raise();
                        self.extend(contour.as_mut(), Some([cubic.p1, cubic.p2]), to);
                    }
                }
                PathEl::CurveTo(first, second, to) => {
                    self.extend(contour.as_mut(), Some([first, second]), to);
                }
                PathEl::ClosePath => loops.extend(self.finish(contour.take(), true)),
            }
        }
        loops.extend(self.finish(contour.take(), region.is_some()));
        if let Some(even_odd) = region
            && !loops.is_empty()
        {
            self.regions.push(Region { even_odd, loops });
        }
    }

    /// One segment from where `contour` is to `to`, through the controls of a curve.
    fn extend(&mut self, contour: Option<&mut Contour>, controls: Option<[Point; 2]>, to: Point) {
        let Some(contour) = contour else { return };
        // Back where it began is the vertex it began at, which is what closes it.
        let home = to.distance(contour.start) < SAME;
        let to = if home { contour.start } else { to };
        let straight = controls.is_none_or(|[first, second]| {
            first.distance(contour.at) < SAME && second.distance(to) < SAME
        });
        if straight && to.distance(contour.at) < SAME {
            return;
        }
        let end = if home {
            contour.first
        } else {
            self.vertices.push(narrowed(to));
            self.vertices.len() - 1
        };
        let handles = match controls {
            Some([first, second]) if !straight => [
                narrowed((first - contour.at).to_point()),
                narrowed((second - to).to_point()),
            ],
            _ => [[0.0; 2]; 2],
        };
        contour.segments.push(self.segments.len());
        self.segments.push(Segment {
            start: contour.last,
            end,
            handles,
        });
        (contour.at, contour.last) = (to, end);
    }

    /// The segments of a contour that is done, closed on its start where `close`.
    fn finish(&mut self, contour: Option<Contour>, close: bool) -> Option<Vec<usize>> {
        let mut contour = contour?;
        if close && contour.last != contour.first && !contour.segments.is_empty() {
            let start = contour.start;
            self.extend(Some(&mut contour), None, start);
        }
        (!contour.segments.is_empty()).then_some(contour.segments)
    }

    /// Adds another network, moved by `by`.
    pub(crate) fn append(&mut self, other: &Self, by: Affine) {
        let (vertices, segments) = (self.vertices.len(), self.segments.len());
        let [a, b, c, d, ..] = by.as_coeffs();
        let turn = Affine::new([a, b, c, d, 0.0, 0.0]);
        let moved =
            |by: Affine, [x, y]: [f32; 2]| narrowed(by * Point::new(f64::from(x), f64::from(y)));
        self.vertices
            .extend(other.vertices.iter().map(|&at| moved(by, at)));
        self.segments
            .extend(other.segments.iter().map(|segment| Segment {
                start: segment.start + vertices,
                end: segment.end + vertices,
                handles: segment.handles.map(|handle| moved(turn, handle)),
            }));
        self.regions.extend(other.regions.iter().map(|region| {
            Region {
                even_odd: region.even_odd,
                loops: region
                    .loops
                    .iter()
                    .map(|held| held.iter().map(|&index| index + segments).collect())
                    .collect(),
            }
        }));
    }

    /// The filled regions alone, as outlines.
    pub(crate) fn filled(&self) -> Vec<Outline> {
        let mut outlines = self.outlines();
        outlines.truncate(self.regions.len());
        outlines
    }

    /// The blob [`Network::decode`] reads, naming no styles.
    pub(crate) fn encode(&self) -> Option<Vec<u8>> {
        let mut bytes = Vec::new();
        let count = |bytes: &mut Vec<u8>, count: usize| -> Option<()> {
            bytes.extend(u32::try_from(count).ok()?.to_le_bytes());
            Some(())
        };
        for held in [self.vertices.len(), self.segments.len(), self.regions.len()] {
            count(&mut bytes, held)?;
        }
        for vertex in &self.vertices {
            count(&mut bytes, 0)?;
            bytes.extend(vertex.map(f32::to_le_bytes).as_flattened());
        }
        for segment in &self.segments {
            count(&mut bytes, 0)?;
            for (vertex, handle) in [segment.start, segment.end]
                .into_iter()
                .zip(segment.handles)
            {
                count(&mut bytes, vertex)?;
                bytes.extend(handle.map(f32::to_le_bytes).as_flattened());
            }
        }
        for region in &self.regions {
            // The low bit is the winding rule, set for non-zero.
            count(&mut bytes, usize::from(!region.even_odd))?;
            count(&mut bytes, region.loops.len())?;
            for held in &region.loops {
                count(&mut bytes, held.len())?;
                for &index in held {
                    count(&mut bytes, index)?;
                }
            }
        }
        Some(bytes)
    }

    fn vertex(&self, index: usize) -> [f32; 2] {
        self.vertices[index]
    }

    fn move_to(&self, vertex: usize, commands: &mut Vec<PathCommand>) {
        commands.push(PathCommand::Move(self.vertex(vertex)));
    }

    /// The segment as it is walked, from its own start when `forward`, otherwise from its end.
    fn step(&self, index: usize, forward: bool, commands: &mut Vec<PathCommand>) {
        let segment = self.segments[index];
        let (from, to) = if forward {
            (segment.start, segment.end)
        } else {
            (segment.end, segment.start)
        };
        let (p0, p3) = (self.vertex(from), self.vertex(to));
        if segment.is_straight() {
            commands.push(PathCommand::Line(p3));
            return;
        }
        let [at_start, at_end] = segment.handles;
        let (out, into) = if forward {
            (at_start, at_end)
        } else {
            (at_end, at_start)
        };
        commands.push(PathCommand::Cubic(
            [p0[0] + out[0], p0[1] + out[1]],
            [p3[0] + into[0], p3[1] + into[1]],
            p3,
        ));
    }

    /// One subpath of `chain`'s segments from vertex `start`, each leaving where the last arrived.
    fn run_commands(&self, start: usize, chain: &[usize], commands: &mut Vec<PathCommand>) {
        self.move_to(start, commands);
        let mut current = start;
        for &index in chain {
            let forward = self.segments[index].start == current;
            current = if forward {
                self.segments[index].end
            } else {
                self.segments[index].start
            };
            self.step(index, forward, commands);
        }
    }

    /// A region loop as it is drawn: from the end of its first segment away from the second, a
    /// segment that does not continue from the last starting a new subpath, and closed only when
    /// one run comes back to where it began.
    fn loop_commands(&self, loop_: &[usize], commands: &mut Vec<PathCommand>) {
        let Some(&first_index) = loop_.first() else {
            return;
        };
        let first = self.segments[first_index];
        let start = match loop_.get(1).map(|&i| self.segments[i]) {
            None => first.start,
            Some(second) => {
                let meets_start = second.start == first.start || second.end == first.start;
                let meets_end = second.start == first.end || second.end == first.end;
                if meets_end || !meets_start {
                    first.start
                } else {
                    first.end
                }
            }
        };
        let mut runs: Vec<(usize, Vec<usize>)> = vec![(start, Vec::new())];
        let mut current = start;
        for &index in loop_ {
            let segment = self.segments[index];
            if segment.start != current && segment.end != current {
                runs.push((segment.start, Vec::new()));
                current = segment.start;
            }
            if let Some((_, run)) = runs.last_mut() {
                run.push(index);
            }
            current = if segment.start == current {
                segment.end
            } else {
                segment.start
            };
        }
        let closed = runs.len() == 1 && current == start;
        for (run_start, run) in &runs {
            self.run_commands(*run_start, run, commands);
        }
        if closed {
            commands.push(PathCommand::Close);
        }
    }

    /// Runs of connected segments among `open`, each from the vertex it was walked from: open runs
    /// from their ends, then closed ones from wherever their first segment starts.
    fn chains(&self, open: &[usize]) -> Vec<(usize, Vec<usize>)> {
        // The segments meeting at each vertex, the vertices in the order they are first met.
        let mut order: Vec<usize> = Vec::new();
        let mut meeting: HashMap<usize, Vec<usize>> = HashMap::new();
        for &index in open {
            let segment = self.segments[index];
            for vertex in [segment.start, segment.end] {
                meeting
                    .entry(vertex)
                    .or_insert_with(|| {
                        order.push(vertex);
                        Vec::new()
                    })
                    .push(index);
            }
        }
        let ends = order.iter().copied().filter(|v| meeting[v].len() == 1);
        let starts: Vec<usize> = ends
            .chain(open.iter().map(|&i| self.segments[i].start))
            .collect();
        let mut visited = vec![false; self.segments.len()];
        let mut chains = Vec::new();
        for start_vertex in starts {
            let mut current = start_vertex;
            let mut chain = Vec::new();
            while let Some(&next) = meeting
                .get(&current)
                .and_then(|list| list.iter().find(|&&i| !visited[i]))
            {
                visited[next] = true;
                chain.push(next);
                let segment = self.segments[next];
                current = if segment.start == current {
                    segment.end
                } else {
                    segment.start
                };
            }
            if let [only] = chain[..] {
                chains.push((self.segments[only].start, chain));
            } else if !chain.is_empty() {
                chains.push((start_vertex, chain));
            }
        }
        chains
    }
}

#[cfg(test)]
mod tests;
