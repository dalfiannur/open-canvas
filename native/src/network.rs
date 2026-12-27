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

#[derive(Debug, Clone, PartialEq)]
pub struct Network {
    vertices: Vec<[f32; 2]>,
    segments: Vec<Segment>,
    regions: Vec<Region>,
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
mod tests {
    use super::*;

    fn blob(
        vertices: &[[f32; 2]],
        segments: &[(u32, u32)],
        regions: &[(u32, &[&[u32]])],
    ) -> Vec<u8> {
        let mut bytes = Vec::new();
        let bytes_of = |count: usize| u32::try_from(count).unwrap().to_le_bytes();
        for count in [vertices.len(), segments.len(), regions.len()] {
            bytes.extend(bytes_of(count));
        }
        for v in vertices {
            bytes.extend(0_u32.to_le_bytes());
            bytes.extend(v[0].to_le_bytes());
            bytes.extend(v[1].to_le_bytes());
        }
        for &(start, end) in segments {
            bytes.extend(0_u32.to_le_bytes());
            bytes.extend(start.to_le_bytes());
            bytes.extend([0.0_f32; 2].map(f32::to_le_bytes).concat());
            bytes.extend(end.to_le_bytes());
            bytes.extend([0.0_f32; 2].map(f32::to_le_bytes).concat());
        }
        for &(word, loops) in regions {
            bytes.extend(word.to_le_bytes());
            bytes.extend(bytes_of(loops.len()));
            for loop_ in loops {
                bytes.extend(bytes_of(loop_.len()));
                for index in *loop_ {
                    bytes.extend(index.to_le_bytes());
                }
            }
        }
        bytes
    }

    const TRIANGLE: [[f32; 2]; 3] = [[0.0, 0.0], [10.0, 0.0], [0.0, 10.0]];

    #[test]
    fn a_region_is_a_closed_loop_in_its_winding_rule() {
        let bytes = blob(&TRIANGLE, &[(0, 1), (1, 2), (2, 0)], &[(1, &[&[0, 1, 2]])]);
        let network = Network::decode(&bytes, [1.0, 1.0]).unwrap();
        assert_eq!(
            network.outlines(),
            [Outline {
                commands: vec![
                    PathCommand::Move([0.0, 0.0]),
                    PathCommand::Line([10.0, 0.0]),
                    PathCommand::Line([0.0, 10.0]),
                    PathCommand::Line([0.0, 0.0]),
                    PathCommand::Close,
                ],
                even_odd: false,
            }]
        );
        let even_odd = blob(&TRIANGLE, &[(0, 1), (1, 2), (2, 0)], &[(0, &[&[0, 1, 2]])]);
        assert!(Network::decode(&even_odd, [1.0, 1.0]).unwrap().outlines()[0].even_odd);
    }

    #[test]
    fn segments_no_region_takes_make_an_open_run() {
        // An open run walks from one end, here the first vertex met with a single segment; the
        // segments are stored out of order and one backwards.
        let bytes = blob(&TRIANGLE, &[(2, 1), (0, 1)], &[]);
        let outlines = Network::decode(&bytes, [1.0, 1.0]).unwrap().outlines();
        assert_eq!(outlines.len(), 1);
        assert_eq!(
            outlines[0].commands,
            [
                PathCommand::Move([0.0, 10.0]),
                PathCommand::Line([10.0, 0.0]),
                PathCommand::Line([0.0, 0.0]),
            ]
        );
    }

    #[test]
    fn handles_and_the_drawn_size_scale_with_the_layer() {
        let bytes = blob(&TRIANGLE, &[(0, 1)], &[]);
        let network = Network::decode(&bytes, [2.0, 0.5]).unwrap();
        assert_eq!(
            network.outlines()[0].commands,
            [
                PathCommand::Move([0.0, 0.0]),
                PathCommand::Line([20.0, 0.0])
            ]
        );
    }

    #[test]
    fn a_blob_that_is_cut_short_or_names_a_missing_vertex_is_refused() {
        let bytes = blob(&TRIANGLE, &[(0, 1), (1, 2)], &[(1, &[&[0, 1]])]);
        assert!(Network::decode(&bytes[..bytes.len() - 1], [1.0, 1.0]).is_none());
        assert!(Network::decode(&blob(&TRIANGLE, &[(0, 3)], &[]), [1.0, 1.0]).is_none());
        assert!(
            Network::decode(&blob(&TRIANGLE, &[(0, 1)], &[(1, &[&[5]])]), [1.0, 1.0]).is_none()
        );
        assert!(Network::decode(&[255; 12], [1.0, 1.0]).is_none());
    }
}
