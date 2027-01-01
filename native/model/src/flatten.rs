//! Flattening: the one vector the selected layers become, drawing what each of them drew.

use kurbo::{Affine as Matrix, BezPath, Shape as _};
use open_pencil_fig::model::NodeChange;

use crate::{
    boolean,
    clipboard::in_order,
    create::NewLayer,
    document::{Affine, Document, Layer, Outline, Shape, StrokeSide, decode_commands},
    network::Network,
    remove::Refusal,
};

/// A vector ready to take the place of the layers it was made of.
#[derive(Debug)]
pub struct Flattening {
    pub(crate) vector: Layer,
    /// The topmost of the layers, which the vector goes above.
    pub(crate) above: u32,
    /// The layers it replaces, in the order the page has them.
    pub(crate) layers: Vec<u32>,
}

impl Flattening {
    #[must_use]
    pub fn id(&self) -> u32 {
        self.vector.id
    }
}

/// What the record of a vector says of its outline.
#[derive(Debug)]
pub(crate) struct Geometry {
    /// The name it keeps; none for a new one.
    pub(crate) name: Option<String>,
    pub(crate) transform: Affine,
    pub(crate) size: [f64; 2],
    /// Its `vectorNetworkBlob`.
    pub(crate) network: Vec<u8>,
    pub(crate) fill: Vec<Outline>,
    pub(crate) stroke: Vec<Outline>,
}

impl Document {
    /// A vector for layers of a page, which [`History::flatten`] puts in their place: one
    /// layer keeps its name and turn, and several are painted as the topmost of them is.
    ///
    /// # Errors
    /// Why they cannot be flattened.
    ///
    /// [`History::flatten`]: crate::history::History::flatten
    pub fn flatten(&mut self, page: usize, ids: &[u32]) -> Result<Flattening, Refusal> {
        let failed = |error: &dyn std::fmt::Display| Refusal::Failed(error.to_string());
        let missing = || Refusal::Failed("there is no such layer".into());
        // Paints, glyphs, and networks are read from records, which have to hold the edits.
        self.commit_edits().map_err(|error| failed(&error))?;
        let shown = self.pages.get(page).ok_or_else(missing)?;
        let layers = in_order(shown, ids);
        let &above = layers.last().ok_or_else(missing)?;
        let one = layers.len() == 1;
        let parent = shown.parent_of(above).map(|parent| parent.id);
        // As a move into where the vector goes.
        match self.movable(page, &layers, parent) {
            Ok(()) | Err(Refusal::GridFull(_)) => {}
            Err(refusal) => return Err(refusal),
        }
        let (top, top_world) = shown.with_world(above).ok_or_else(missing)?;
        if one && top.kind == "Vector" {
            return Err(Refusal::Failed(format!("{} is flat already", top.name)));
        }
        let into = match parent {
            Some(parent) => shown
                .with_world(parent)
                .and_then(|(_, world)| world.inverse())
                .ok_or_else(missing)?,
            None => Affine::IDENTITY,
        };
        let mut drawn = Network::default();
        for &id in &layers {
            let (layer, world) = shown.with_world(id).ok_or_else(missing)?;
            if layer.in_instance {
                return Err(Refusal::InsideInstance);
            }
            // One layer is traced in its own space, so that it keeps its turn.
            let by = if one {
                Matrix::IDENTITY
            } else {
                matrix(into.then_after(&world))
            };
            self.trace(layer, by, &mut drawn)?;
        }
        if drawn.is_empty() {
            return Err(Refusal::Failed("there is nothing to flatten".into()));
        }

        let mut whole = BezPath::new();
        for outline in drawn.outlines() {
            whole.extend(boolean::path_of(&outline, [1.0, 1.0]));
        }
        let bounds = whole.bounding_box();
        let mut network = Network::default();
        network.append(&drawn, Matrix::translate((-bounds.x0, -bounds.y0)));
        let base = if one {
            into.then_after(&top_world)
        } else {
            Affine::IDENTITY
        };
        let transform = base.then_after(&Affine {
            tx: bounds.x0,
            ty: bounds.y0,
            ..Affine::IDENTITY
        });
        let paint = painted(top);
        let geometry = Geometry {
            name: one.then(|| top.name.clone()),
            transform,
            size: [bounds.width(), bounds.height()],
            network: network
                .encode()
                .ok_or(Refusal::Failed("the outline is too large to save".into()))?,
            fill: network.filled(),
            stroke: stroked(paint, &network)
                .ok_or(Refusal::Failed("the stroke cannot be outlined".into()))?,
        };
        let kind = NewLayer::Vector {
            paints: paint.guid,
            look: top.guid,
        };
        let place = top.place;
        let vector = self.create_standing(
            page,
            parent,
            kind,
            [transform.tx, transform.ty],
            Some(geometry.size),
            Some(place),
            0.0,
            Some(&geometry),
            &mut crate::layout::Unmeasured,
        )?;
        Ok(Flattening {
            vector,
            above,
            layers,
        })
    }

    /// Adds what a layer draws to `network`, its own space taken there `by`.
    fn trace(&self, layer: &Layer, by: Matrix, network: &mut Network) -> Result<(), Refusal> {
        let refused = |why: &str| Refusal::Failed(format!("{} {why}", layer.name));
        let add = |network: &mut Network, mut path: BezPath, region: Option<bool>| {
            path.apply_affine(by);
            network.add(&path, region);
        };
        let held = matches!(layer.kind.as_str(), "Section" | "Instance" | "Symbol")
            || (layer.kind == "Frame" && !layer.fits_children && layer.boolean.is_none());
        if held {
            return Err(refused("holds layers of its own, which are not flattened"));
        }
        if let Some(op) = layer.boolean {
            let path = boolean::combined(op, &layer.children)
                .ok_or_else(|| refused("has an outline that cannot be computed"))?;
            add(network, path, Some(true));
        } else if layer.fits_children {
            for child in layer.children.iter().filter(|child| child.visible) {
                self.trace(child, by * matrix(child.transform), network)?;
            }
        } else if layer.text.is_some() {
            let path = self
                .record_of(layer)
                .and_then(|fields| self.glyphs(&fields))
                .ok_or_else(|| {
                    refused("has no outlines saved: Figma saves them for a text it laid out")
                })?;
            add(network, path, Some(false));
        } else if let Some(saved) = (layer.kind == "Vector")
            .then(|| self.saved_network(layer))
            .flatten()
        {
            network.append(&saved, by);
        } else if layer.kind == "Line" {
            let mut path = BezPath::new();
            path.move_to((0.0, 0.0));
            path.line_to((layer.size[0], 0.0));
            add(network, path, None);
        } else if layer.body() == Shape::Outlines {
            for outline in layer.shape_outlines() {
                let path = boolean::path_of(outline, layer.outline_scale());
                let closed = path
                    .elements()
                    .iter()
                    .any(|element| matches!(element, kurbo::PathEl::ClosePath));
                add(network, path, closed.then_some(outline.even_odd));
            }
        } else {
            let [width, height] = layer.size;
            let radii = match layer.body() {
                Shape::Rectangle => {
                    let most = width.min(height) / 2.0;
                    layer
                        .corner_radii
                        .map(|radius| [f64::from(radius).clamp(0.0, most.max(0.0)); 2])
                }
                Shape::Ellipse => [[width / 2.0, height / 2.0]; 4],
                Shape::Outlines | Shape::None => return Err(refused("has no shape to flatten")),
            };
            add(network, rounded(layer.size, radii), Some(false));
        }
        Ok(())
    }

    fn record_of(&self, layer: &Layer) -> Option<NodeChange> {
        let record = self.fig.index.find(layer.guid)?;
        self.fig.record(record).ok()
    }

    /// The network a vector's record keeps, at the size the layer has.
    fn saved_network(&self, layer: &Layer) -> Option<Network> {
        let fields = self.record_of(layer)?;
        let data = fields.vector_data()?;
        let blob = self.fig.blob(data.vector_network_blob?)?;
        let drawn = data.normalized_size.as_ref();
        #[expect(clippy::cast_possible_truncation, reason = "networks are held in f32")]
        let axis = |drawn: Option<f64>, now: f64| match drawn {
            Some(drawn) if drawn > 0.0 && now > 0.0 => (now / drawn) as f32,
            _ => 1.0,
        };
        let scale = [
            axis(drawn.map(|size| size.x), layer.size[0]),
            axis(drawn.map(|size| size.y), layer.size[1]),
        ];
        Network::decode(blob, scale).filter(|network| !network.is_empty())
    }

    /// The outlines of a text, from the glyphs Figma laid out and saved with it; none where it
    /// saved none, or not for every glyph.
    fn glyphs(&self, fields: &NodeChange) -> Option<BezPath> {
        let derived = fields.derived_text_data()?;
        let mut path = BezPath::new();
        for glyph in derived.glyphs.as_deref()? {
            if glyph.emoji_code_points.is_some() {
                return None;
            }
            let (at, size) = (glyph.position.as_ref()?, glyph.font_size?);
            let blob = self.fig.blob(glyph.commands_blob?)?;
            let outline = Outline {
                commands: decode_commands(blob),
                even_odd: false,
            };
            // A glyph is drawn in ems, up from its baseline.
            let mut glyph = boolean::path_of(&outline, [1.0, 1.0]);
            glyph.apply_affine(Matrix::new([size, 0.0, 0.0, -size, at.x, at.y]));
            path.extend(glyph);
        }
        // Underlines and strikes.
        for decoration in derived.decorations.iter().flatten() {
            for rect in decoration.rects.iter().flatten() {
                path.extend(
                    kurbo::Rect::new(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h)
                        .path_elements(0.0),
                );
            }
        }
        Some(path)
    }
}

/// A box with its corners, top left first and clockwise, rounded by quarter ellipses of those
/// radii, each one curve as Figma draws it: an ellipse where the radii are half the box.
fn rounded(
    [width, height]: [f64; 2],
    [top_left, top_right, bottom_right, bottom_left]: [[f64; 2]; 4],
) -> BezPath {
    // How far along its tangents a cubic's handles are for a quarter circle.
    const ARC: f64 = 0.552_284_749_830_793_4;
    let mut path = BezPath::new();
    let mut quarter = |from: [f64; 2], corner: [f64; 2], to: [f64; 2]| {
        let toward = |end: [f64; 2]| {
            (
                end[0] + (corner[0] - end[0]) * ARC,
                end[1] + (corner[1] - end[1]) * ARC,
            )
        };
        if path.elements().is_empty() {
            path.move_to((from[0], from[1]));
        } else {
            path.line_to((from[0], from[1]));
        }
        path.curve_to(toward(from), toward(to), (to[0], to[1]));
    };
    quarter(
        [width - top_right[0], 0.0],
        [width, 0.0],
        [width, top_right[1]],
    );
    quarter(
        [width, height - bottom_right[1]],
        [width, height],
        [width - bottom_right[0], height],
    );
    quarter(
        [bottom_left[0], height],
        [0.0, height],
        [0.0, height - bottom_left[1]],
    );
    quarter([0.0, top_left[1]], [0.0, 0.0], [top_left[0], 0.0]);
    path.close_path();
    path
}

fn matrix(Affine { a, b, c, d, tx, ty }: Affine) -> Matrix {
    Matrix::new([a, b, c, d, tx, ty])
}

/// The layer whose paint a vector takes: the topmost a group shows, for a group.
fn painted(mut layer: &Layer) -> &Layer {
    while layer.fits_children && layer.boolean.is_none() {
        match layer.children.iter().rev().find(|child| child.visible) {
            Some(child) => layer = child,
            None => break,
        }
    }
    layer
}

/// The outlines of a vector's stroke, as Figma saves them: twice the weight for a stroke on one
/// side, what is inside then cut from an outside one when it is saved, and from an inside one
/// when it is drawn.
fn stroked(paint: &Layer, network: &Network) -> Option<Vec<Outline>> {
    let weight = f64::from(paint.stroke_weight);
    if paint.strokes.is_empty() || weight <= 0.0 {
        return Some(Vec::new());
    }
    let mut line = BezPath::new();
    for outline in network.outlines() {
        line.extend(boolean::path_of(&outline, [1.0, 1.0]));
    }
    let filled = network.filled();
    let area = if filled.is_empty() {
        None
    } else {
        Some(boolean::covered(&filled, [1.0, 1.0])?)
    };
    let sided = paint.stroke_side != StrokeSide::Center && area.is_some();
    let mut band = boolean::band(&line, if sided { weight * 2.0 } else { weight })?;
    if let Some(area) = area.filter(|_| paint.stroke_side == StrokeSide::Outside) {
        band = boolean::outside(&band, &area)?;
    }
    Some(vec![boolean::outline(&band)])
}
