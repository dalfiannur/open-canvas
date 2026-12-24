//! A draw.io file as XML draw.io opens: each page a `<diagram>` holding its model uncompressed,
//! as draw.io itself saves by default, so the file diffs and reads as text.

use crate::Error;
use crate::model::{Cell, File, Geometry, Page, Point};
use crate::style::format_style;
use crate::text::number_string;

/// What the writer puts on `<mxfile>`, so draw.io knows who wrote it.
const HOST: &str = "Open Canvas";

/// An element under construction. Setting an attribute again replaces its value where it stood.
struct Element {
    name: &'static str,
    attributes: Vec<(String, String)>,
    children: Vec<Self>,
}

impl Element {
    fn new(name: &'static str) -> Self {
        Self {
            name,
            attributes: Vec::new(),
            children: Vec::new(),
        }
    }

    fn set(&mut self, name: &str, value: &str) {
        match self
            .attributes
            .iter_mut()
            .find(|(existing, _)| existing == name)
        {
            Some((_, current)) => value.clone_into(current),
            None => self.attributes.push((name.to_owned(), value.to_owned())),
        }
    }

    fn set_number(&mut self, name: &str, value: f64) {
        if value != 0.0 {
            self.set(name, &number_string(value));
        }
    }

    fn with(mut self, child: Self) -> Self {
        self.children.push(child);
        self
    }

    fn write(&self, out: &mut String) {
        out.push('<');
        out.push_str(self.name);
        for (name, value) in &self.attributes {
            out.push(' ');
            out.push_str(name);
            out.push_str("=\"");
            escape_attribute(value, out);
            out.push('"');
        }
        if self.children.is_empty() {
            out.push_str("/>");
            return;
        }
        out.push('>');
        for child in &self.children {
            child.write(out);
        }
        out.push_str("</");
        out.push_str(self.name);
        out.push('>');
    }
}

/// An attribute's value as `@xmldom/xmldom` escapes it, which keeps line breaks and tabs through
/// a read.
fn escape_attribute(value: &str, out: &mut String) {
    for character in value.chars() {
        match character {
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '&' => out.push_str("&amp;"),
            '"' => out.push_str("&quot;"),
            '\n' => out.push_str("&#10;"),
            '\t' => out.push_str("&#9;"),
            '\r' => out.push_str("&#13;"),
            other => out.push(other),
        }
    }
}

fn point(at: Point, as_name: Option<&str>) -> Element {
    let mut element = Element::new("mxPoint");
    element.set("x", &number_string(at.x));
    element.set("y", &number_string(at.y));
    if let Some(as_name) = as_name {
        element.set("as", as_name);
    }
    element
}

fn geometry(value: &Geometry) -> Element {
    let mut element = Element::new("mxGeometry");
    element.set_number("x", value.x);
    element.set_number("y", value.y);
    element.set_number("width", value.width);
    element.set_number("height", value.height);
    if value.relative {
        element.set("relative", "1");
    }
    element.set("as", "geometry");
    if let Some(at) = value.source_point {
        element.children.push(point(at, Some("sourcePoint")));
    }
    if let Some(at) = value.target_point {
        element.children.push(point(at, Some("targetPoint")));
    }
    if !value.points.is_empty() {
        let mut points = Element::new("Array");
        points.set("as", "points");
        points.children = value.points.iter().map(|&at| point(at, None)).collect();
        element.children.push(points);
    }
    if let Some(at) = value.offset {
        element.children.push(point(at, Some("offset")));
    }
    element
}

/// A cell as draw.io writes it, wrapped in a `UserObject` when it carries attributes.
fn cell_element(cell: &Cell) -> Element {
    let mut element = Element::new("mxCell");
    let wrapped = !cell.attributes.is_empty();
    if !wrapped {
        element.set("id", &cell.id);
        element.set("value", &cell.value);
    }
    let style = format_style(&cell.style);
    if !style.is_empty() {
        element.set("style", &style);
    }
    element.set(cell.kind.attribute(), "1");
    if !cell.visible {
        element.set("visible", "0");
    }
    element.set("parent", &cell.parent);
    if let Some(source) = cell.source.as_deref().filter(|source| !source.is_empty()) {
        element.set("source", source);
    }
    if let Some(target) = cell.target.as_deref().filter(|target| !target.is_empty()) {
        element.set("target", target);
    }
    element.children.push(geometry(&cell.geometry));
    if !wrapped {
        return element;
    }
    let mut wrapper = Element::new("UserObject");
    wrapper.set("label", &cell.value);
    for (name, value) in cell.attributes.iter() {
        wrapper.set(name, value);
    }
    wrapper.set("id", &cell.id);
    wrapper.with(element)
}

fn page_element(page: &Page) -> Element {
    let mut diagram = Element::new("diagram");
    diagram.set("id", &page.id);
    diagram.set("name", &page.name);
    let mut model = Element::new("mxGraphModel");
    for (name, value) in page.attributes.iter() {
        model.set(name, value);
    }
    let mut root = Element::new("root");
    let mut root_cell = Element::new("mxCell");
    root_cell.set("id", &page.root_id);
    root.children.push(root_cell);
    for layer in &page.layers {
        let mut element = Element::new("mxCell");
        element.set("id", &layer.id);
        if !layer.name.is_empty() {
            element.set("value", &layer.name);
        }
        if layer.locked {
            element.set("style", "locked=1;");
        }
        if !layer.visible {
            element.set("visible", "0");
        }
        element.set("parent", &page.root_id);
        root.children.push(element);
    }
    root.children.extend(page.cells.iter().map(cell_element));
    diagram.with(model.with(root))
}

/// A draw.io file as XML. A file with pages that could not be read is refused, since writing it
/// would drop them.
pub fn write_file(file: &File) -> Result<String, Error> {
    if !file.unreadable.is_empty() {
        return Err(Error::new(format!(
            "Could not write the draw.io pages {}",
            file.unreadable.join(", ")
        )));
    }
    let mut root = Element::new("mxfile");
    root.set("host", HOST);
    root.children = file.pages.iter().map(page_element).collect();
    let mut out = String::new();
    root.write(&mut out);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::inflate::Budget;
    use crate::read::parse_file;

    #[test]
    fn writes_what_reads_back_the_same() {
        let source = r##"<mxfile><diagram id="p" name="A &amp; B"><mxGraphModel grid="1"><root>
          <mxCell id="0"/><mxCell id="1" parent="0"/>
          <UserObject label="x&#10;y" link="https://example.com" id="b"><mxCell style="ellipse;fillColor=#fff;" vertex="1" parent="1" visible="0">
            <mxGeometry x="0.5" y="-3" width="120" height="60" as="geometry"><Array as="points"><mxPoint x="1" y="2"/></Array></mxGeometry>
          </mxCell></UserObject>
          <mxCell id="e" edge="1" parent="1" source="b"><mxGeometry relative="1" as="geometry">
            <mxPoint x="500" y="90" as="targetPoint"/><mxPoint x="2" y="-8" as="offset"/></mxGeometry></mxCell>
        </root></mxGraphModel></diagram></mxfile>"##;
        let file = parse_file(source, &mut Budget::new(1 << 20)).expect("a draw.io file");
        let written = write_file(&file).unwrap();
        assert!(
            written.starts_with(r#"<mxfile host="Open Canvas"><diagram id="p" name="A &amp; B">"#)
        );
        assert!(
            written.contains(r#"<UserObject label="x&#10;y" link="https://example.com" id="b">"#)
        );
        assert_eq!(parse_file(&written, &mut Budget::new(1 << 20)), Some(file));
    }

    #[test]
    fn refuses_a_file_with_pages_it_could_not_read() {
        let file = File {
            pages: Vec::new(),
            unreadable: vec!["One".to_owned(), "Two".to_owned()],
        };
        assert_eq!(
            write_file(&file).unwrap_err().to_string(),
            "Could not write the draw.io pages One, Two"
        );
    }
}
