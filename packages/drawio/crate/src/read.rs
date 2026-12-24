//! A draw.io document's pages, whether their diagrams are plain or compressed.

use roxmltree::Node;

use crate::inflate::Budget;
use crate::model::{Cell, File, Geometry, Kind, Layer, Page, Point};
use crate::pairs::Pairs;
use crate::style::{parse_style, style_flag};
use crate::text::{base64_decoded, parse_float, percent_decoded, utf8};
use crate::xml::{Xml, attribute, attributes, children, local_name, text_content};

/// What a cell wrapper keeps for itself rather than as the cell's attributes.
const WRAPPER_OWN: [&str; 2] = ["id", "label"];

fn number(element: Node<'_, '_>, name: &str) -> f64 {
    attribute(element, name)
        .and_then(parse_float)
        .filter(|value| value.is_finite())
        .unwrap_or(0.0)
}

fn point_of(element: Node<'_, '_>) -> Point {
    Point {
        x: number(element, "x"),
        y: number(element, "y"),
    }
}

fn read_geometry(cell: Node<'_, '_>) -> Geometry {
    let Some(geometry) = children(cell, Some("mxGeometry")).next() else {
        return Geometry::NONE;
    };
    let points = children(geometry, Some("Array"))
        .find(|element| attribute(*element, "as") == Some("points"));
    let point = |name: &str| {
        children(geometry, Some("mxPoint"))
            .find(|element| attribute(*element, "as") == Some(name))
            .map(point_of)
    };
    Geometry {
        x: number(geometry, "x"),
        y: number(geometry, "y"),
        width: number(geometry, "width"),
        height: number(geometry, "height"),
        relative: attribute(geometry, "relative") == Some("1"),
        points: points
            .map(|points| children(points, Some("mxPoint")).map(point_of).collect())
            .unwrap_or_default(),
        source_point: point("sourcePoint"),
        target_point: point("targetPoint"),
        offset: point("offset"),
    }
}

/// A cell element, and the `UserObject` or `object` around it when there is one.
#[derive(Clone, Copy)]
struct CellElements<'a, 'input> {
    cell: Node<'a, 'input>,
    wrapper: Option<Node<'a, 'input>>,
}

fn cell_elements<'a, 'input>(element: Node<'a, 'input>) -> Option<CellElements<'a, 'input>> {
    match local_name(element) {
        "mxCell" => Some(CellElements {
            cell: element,
            wrapper: None,
        }),
        "UserObject" | "object" => {
            children(element, Some("mxCell"))
                .next()
                .map(|cell| CellElements {
                    cell,
                    wrapper: Some(element),
                })
        }
        _ => None,
    }
}

fn read_cell(elements: CellElements<'_, '_>, id: &str, parent: &str) -> Cell {
    let CellElements { cell, wrapper } = elements;
    let kind = if attribute(cell, "edge") == Some("1") {
        Kind::Edge
    } else {
        Kind::Vertex
    };
    let value = match wrapper {
        Some(wrapper) => attribute(wrapper, "label"),
        None => attribute(cell, "value"),
    };
    let mut cell_attributes = Pairs::default();
    if let Some(wrapper) = wrapper {
        for (name, value) in attributes(wrapper, &WRAPPER_OWN) {
            cell_attributes.set(&name, &value);
        }
    }
    Cell {
        id: id.to_owned(),
        parent: parent.to_owned(),
        kind,
        value: value.unwrap_or_default().to_owned(),
        style: parse_style(attribute(cell, "style").unwrap_or_default()),
        geometry: read_geometry(cell),
        visible: attribute(cell, "visible") != Some("0"),
        source: attribute(cell, "source").map(str::to_owned),
        target: attribute(cell, "target").map(str::to_owned),
        attributes: cell_attributes,
    }
}

/// What a page is called and found by.
struct PageName {
    id: String,
    name: String,
}

/// A model's cells. Its root is the one cell without a parent, and its layers are the cells under
/// the root that are neither shapes nor edges; draw.io names them `0` and `1` by default.
fn read_model(model: Node<'_, '_>, page: PageName) -> Option<Page> {
    let root = children(model, Some("root")).next()?;
    let mut read = Vec::new();
    for element in children(root, None) {
        let Some(elements) = cell_elements(element) else {
            continue;
        };
        let id = attribute(elements.wrapper.unwrap_or(elements.cell), "id");
        if let Some(id) = id.filter(|id| !id.is_empty()) {
            read.push((elements, id, attribute(elements.cell, "parent")));
        }
    }
    let root_id = read
        .iter()
        .find(|(_, _, parent)| parent.is_none_or(str::is_empty))
        .map(|(_, id, _)| *id)?;
    let mut layers = Vec::new();
    let mut cells = Vec::new();
    for (elements, id, parent) in &read {
        let Some(parent) = parent.filter(|parent| !parent.is_empty()) else {
            continue;
        };
        let cell = elements.cell;
        let shown = attribute(cell, "vertex") == Some("1") || attribute(cell, "edge") == Some("1");
        if !shown && parent == root_id {
            layers.push(Layer {
                id: (*id).to_owned(),
                name: attribute(cell, "value").unwrap_or_default().to_owned(),
                visible: attribute(cell, "visible") != Some("0"),
                locked: style_flag(
                    &parse_style(attribute(cell, "style").unwrap_or_default()),
                    "locked",
                ),
            });
        } else if shown {
            cells.push(read_cell(*elements, id, parent));
        }
    }
    let mut page_attributes = Pairs::default();
    for (name, value) in attributes(model, &[]) {
        page_attributes.set(&name, &value);
    }
    Some(Page {
        id: page.id,
        name: page.name,
        attributes: page_attributes,
        root_id: root_id.to_owned(),
        layers,
        cells,
    })
}

/// The XML inside a compressed `<diagram>`: Base64, raw deflate, then percent-encoded text.
fn inflate_diagram(text: &str, budget: &mut Budget) -> Option<String> {
    let encoded = text.trim();
    if encoded.is_empty() {
        return None;
    }
    let packed = base64_decoded(encoded)?;
    let inflated = budget.inflate(&packed).ok()?;
    Some(percent_decoded(&utf8(&inflated)))
}

/// A page read, or the name of one that could not be.
enum Read {
    Page(Page),
    Unreadable(String),
}

fn read_diagram(diagram: Node<'_, '_>, index: usize, budget: &mut Budget) -> Read {
    let name = attribute(diagram, "name")
        .filter(|name| !name.is_empty())
        .map_or_else(|| format!("Page {}", index + 1), str::to_owned);
    let page = PageName {
        id: attribute(diagram, "id").map_or_else(|| format!("page-{}", index + 1), str::to_owned),
        name: name.clone(),
    };
    let model = children(diagram, Some("mxGraphModel")).next();
    let read = match model {
        Some(model) => read_model(model, page),
        None => inflate_diagram(&text_content(diagram), budget).and_then(|xml| {
            let parsed = Xml::parse(&xml)?;
            let root = parsed.root();
            (local_name(root) == "mxGraphModel")
                .then(|| read_model(root, page))
                .flatten()
        }),
    };
    read.map_or(Read::Unreadable(name), Read::Page)
}

/// The pages of a draw.io document from its parsed root, as [`parse_file`] reads them.
pub(crate) fn read_root(root: Node<'_, '_>, budget: &mut Budget) -> Option<File> {
    match local_name(root) {
        "mxGraphModel" => {
            let page = read_model(
                root,
                PageName {
                    id: "page-1".to_owned(),
                    name: "Page 1".to_owned(),
                },
            )?;
            Some(File {
                pages: vec![page],
                unreadable: Vec::new(),
            })
        }
        "mxfile" => {
            let mut file = File {
                pages: Vec::new(),
                unreadable: Vec::new(),
            };
            for (index, diagram) in children(root, Some("diagram")).enumerate() {
                match read_diagram(diagram, index, budget) {
                    Read::Page(page) => file.pages.push(page),
                    Read::Unreadable(name) => file.unreadable.push(name),
                }
            }
            Some(file)
        }
        _ => None,
    }
}

/// The pages of a draw.io file, whether its diagrams are plain or compressed, with the names of
/// pages it could not read: damaged, or past what the file may unpack to. `None` when the source
/// is not a draw.io file.
pub fn parse_file(source: &str, budget: &mut Budget) -> Option<File> {
    let parsed = Xml::parse(source)?;
    read_root(parsed.root(), budget)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(source: &str) -> Option<File> {
        parse_file(source, &mut Budget::new(1 << 20))
    }

    #[test]
    fn reads_layers_cells_and_wrappers_in_order() {
        let file = read(
            r##"<mxfile><diagram id="d" name="One"><mxGraphModel grid="1"><root>
              <mxCell id="0"/><mxCell id="1" parent="0"/>
              <mxCell id="n" value="Notes" style="locked=1;" parent="0" visible="0"/>
              <UserObject label="L" tooltip="T" id="b"><mxCell style="ellipse;" vertex="1" parent="1">
                <mxGeometry x="1.5" y="2" width="3" height="4" as="geometry"/></mxCell></UserObject>
            </root></mxGraphModel></diagram></mxfile>"##,
        )
        .expect("a draw.io file");
        let page = &file.pages[0];
        assert_eq!(
            (page.id.as_str(), page.name.as_str(), page.root_id.as_str()),
            ("d", "One", "0")
        );
        assert_eq!(page.layers.len(), 2);
        assert!(page.layers[1].locked && !page.layers[1].visible);
        let cell = &page.cells[0];
        assert_eq!(
            (cell.id.as_str(), cell.value.as_str(), cell.parent.as_str()),
            ("b", "L", "1")
        );
        assert_eq!(cell.attributes.get("tooltip"), Some("T"));
        assert!((cell.geometry.x - 1.5).abs() < f64::EPSILON);
    }

    #[test]
    fn names_the_page_it_cannot_read_and_rejects_other_xml() {
        let file = read(r#"<mxfile><diagram name="Broken">not base64 %%%</diagram></mxfile>"#)
            .expect("a draw.io file");
        assert_eq!(file.unreadable, ["Broken"]);
        assert!(read("<svg/>").is_none());
        assert!(read("not xml").is_none());
    }
}
