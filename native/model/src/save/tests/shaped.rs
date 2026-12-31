//! Making lines, polygons, and stars, and setting their numbers, through a save and back.

use super::{
    removed::{names, saved},
    *,
};
use crate::{history::Property, regular::Regular, view::hit_near};

/// The layer of this name of a document's first page.
fn found<'a>(document: &'a Document, name: &str) -> &'a Layer {
    all(&document.pages[0].layers)
        .into_iter()
        .find(|layer| layer.name == name)
        .unwrap()
}

fn made(document: &mut Document, history: &mut History, kind: NewLayer) -> (u32, String) {
    let layer = if kind == NewLayer::Line {
        let ends = [[-200.0, -200.0], [-100.0, -100.0]];
        document.create_line(0, None, ends, &mut Doubled)
    } else {
        document.create(0, None, kind, [300.0, 20.0], None, &mut Doubled)
    }
    .unwrap();
    let (id, name) = (layer.id, layer.name.clone());
    assert!(history.append(&mut document.pages, 0, None, layer, &mut Doubled));
    history.seal();
    (id, name)
}

#[test]
fn shapes_are_made_from_their_numbers_and_read_back() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let before = names(&document);
    let (line, line_name) = made(&mut document, &mut history, NewLayer::Line);
    let (polygon, _) = made(&mut document, &mut history, NewLayer::Polygon);
    let (star, star_name) = made(&mut document, &mut history, NewLayer::Star);
    let shape = |document: &Document, id: u32| document.pages[0].layer(id).unwrap().regular;
    assert_eq!(shape(&document, line), Some(Regular::Line));
    assert_eq!(
        shape(&document, polygon),
        Some(Regular::Polygon { sides: 3 })
    );
    let drawn = document.pages[0].layer(line).unwrap();
    assert!((drawn.size[0] - 141.0).abs() < f64::EPSILON && drawn.size[1].abs() < 1e-9);
    // Half way along the slant, a little beside it.
    assert_eq!(
        hit_near(&document.pages[0], [-148.0, -152.0], 5.0),
        Some(line)
    );
    assert_eq!(hit_near(&document.pages[0], [-120.0, -180.0], 5.0), None);

    let six = Property::Regular(Regular::Polygon { sides: 6 });
    assert!(history.set(&mut document.pages, 0, polygon, &six, &mut Doubled));
    let deep = Property::Regular(Regular::Star {
        points: 8,
        inner: 0.6,
    });
    assert!(history.set(&mut document.pages, 0, star, &deep, &mut Doubled));
    assert!(document.pages[0].layer(polygon).unwrap().resizable());
    let wider = Property::Size([150.0, 100.0]);
    history.set(&mut document.pages, 0, star, &wider, &mut Doubled);
    let read = saved(&mut document);
    for name in [&line_name, &star_name] {
        let [was, now] = [found(&document, name), found(&read, name)];
        assert_eq!(now.regular, was.regular);
        assert_eq!(now.size, was.size);
        assert_eq!(now.kind, was.kind);
    }
    assert_eq!(
        found(&read, &star_name).regular,
        Some(Regular::Star {
            points: 8,
            inner: 0.6
        })
    );
    assert_eq!(differing(&document, &read), Vec::<u32>::new());

    while history.undo(&mut document.pages).is_some() {}
    let read = saved(&mut document);
    assert_eq!(names(&read), before);
}
