//! The XML the reader walks: the root element of a source, and an element's children and
//! attributes, as `@xmldom/xmldom` gave them to the TypeScript reader.

use roxmltree::{Document, Node, ParsingOptions};

/// A parsed document, holding the source it borrows from.
pub struct Xml<'input>(Document<'input>);

impl<'input> Xml<'input> {
    /// The document of `source`, or `None` when it is not well-formed XML. DOCTYPEs are read, since
    /// draw.io's SVG exports start with one.
    pub fn parse(source: &'input str) -> Option<Self> {
        let options = ParsingOptions {
            allow_dtd: true,
            ..ParsingOptions::default()
        };
        Document::parse_with_options(source, options).ok().map(Self)
    }

    pub fn root(&self) -> Node<'_, 'input> {
        self.0.root_element()
    }
}

/// The element children of `element`, named `name` when given.
pub fn children<'a, 'input>(
    element: Node<'a, 'input>,
    name: Option<&'a str>,
) -> impl Iterator<Item = Node<'a, 'input>> {
    element.children().filter(move |child| {
        child.is_element() && name.is_none_or(|name| local_name(*child) == name)
    })
}

pub fn local_name<'a>(element: Node<'a, '_>) -> &'a str {
    element.tag_name().name()
}

/// An attribute's value, `None` when the element has no such attribute.
pub fn attribute<'a>(element: Node<'a, '_>, name: &str) -> Option<&'a str> {
    element.attribute(name)
}

/// All of an element's attributes but those in `except`, by qualified name, in the order
/// written. Namespace declarations are not among them.
pub fn attributes(element: Node<'_, '_>, except: &[&str]) -> Vec<(String, String)> {
    element
        .attributes()
        .filter_map(|attribute| {
            let name = match attribute
                .namespace()
                .and_then(|namespace| element.lookup_prefix(namespace))
            {
                Some(prefix) if !prefix.is_empty() => format!("{prefix}:{}", attribute.name()),
                _ => attribute.name().to_owned(),
            };
            (!except.contains(&name.as_str())).then(|| (name, attribute.value().to_owned()))
        })
        .collect()
}

/// The text inside an element, all of it, as `textContent` joins it.
pub fn text_content(element: Node<'_, '_>) -> String {
    element
        .descendants()
        .filter(Node::is_text)
        .filter_map(|node| node.text())
        .collect()
}
