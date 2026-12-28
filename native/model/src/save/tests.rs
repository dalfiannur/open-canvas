use open_pencil_fig::Document as FigDocument;

use super::{fields::Fields, *};
use crate::{
    document::Shape,
    paint::{Fill, Rgba},
    text::Style,
};

/// A design whose first page is mostly instances, one of them scaled.
const DESIGN: &[u8] = include_bytes!("../../../../tests/fixtures/gold-preview.fig");
/// A text layer of the first page that is inside no instance.
const HEADLINE: &str = "World's largest";

fn open(file: &[u8]) -> Document {
    let mut document = Document::open(file.to_vec()).unwrap();
    document.load_page(0).unwrap();
    document
}

fn each(layers: &mut [Layer], edit: &mut dyn FnMut(&mut Layer)) {
    for layer in layers {
        edit(layer);
        each(&mut layer.children, edit);
    }
}

fn all(layers: &[Layer]) -> Vec<&Layer> {
    layers
        .iter()
        .flat_map(|layer| std::iter::once(layer).chain(all(&layer.children)))
        .collect()
}

fn pick(document: &Document, wanted: impl Fn(&Layer) -> bool) -> u32 {
    all(&document.pages[0].layers)
        .into_iter()
        .find(|layer| wanted(layer))
        .unwrap()
        .id
}

fn layer(document: &mut Document, id: u32) -> &mut Layer {
    document.pages[0].find_mut(id).unwrap()
}

fn solid(layer: &Layer) -> bool {
    matches!(layer.fills.first(), Some(Fill::Solid(_)))
}

/// The ids of the first page's layers that the two documents show differently.
fn differing(a: &Document, b: &Document) -> Vec<u32> {
    let (a, b) = (all(&a.pages[0].layers), all(&b.pages[0].layers));
    assert_eq!(a.len(), b.len());
    a.iter()
        .zip(b)
        .filter(|(a, b)| !differences(a, b).is_empty())
        .map(|(a, _)| a.id)
        .collect()
}

#[test]
fn an_untouched_document_saves_as_its_own_bytes() {
    assert_eq!(open(DESIGN).encode().unwrap(), DESIGN);
}

#[test]
fn every_record_is_written_back_as_the_bytes_it_was_read_from() {
    let fig = FigDocument::open(DESIGN).unwrap();
    for record in &fig.index.records {
        let fields = Fields::parse(
            &fig.schema,
            fig.index.ids.node_change,
            &fig.message,
            record.span.start as usize,
        )
        .unwrap();
        assert_eq!(fields.encode(), fig.message[record.span.range()]);
    }
}

#[test]
fn edits_come_back_and_nothing_else_changes() {
    let mut document = open(DESIGN);
    let headline = pick(&document, |layer| layer.name == HEADLINE);
    let inside = pick(&document, |layer| {
        layer.in_instance && layer.text.is_some() && solid(layer)
    });
    let edited = layer(&mut document, headline);
    edited.name = "Judul".into();
    edited.transform.tx += 40.5;
    edited.size[0] += 8.0;
    let text = edited.text.as_mut().unwrap();
    text.characters = "Halo\ndunia".into();
    text.size = 42.0;
    let edited = layer(&mut document, inside);
    edited.opacity = 0.25;
    edited.fills[0] = Fill::Solid(Rgba([1.0, 0.0, 0.0, 0.5]));
    edited.text.as_mut().unwrap().characters = "Di dalam instance".into();

    let saved = open(&document.encode().unwrap());
    assert_eq!(differing(&document, &saved), Vec::<u32>::new());
    let mut changed = differing(&open(DESIGN), &saved);
    changed.sort_unstable();
    let mut wanted = [headline, inside];
    wanted.sort_unstable();
    assert_eq!(changed, wanted);
}

/// Each kind of edit on many layers at once, among them layers of a scaled instance, layers whose
/// component properties bind them, and layers that take a style: the save reads its own file back
/// and fails for any edit that does not return.
#[test]
fn every_kind_of_edit_comes_back_across_a_page() {
    let mut document = open(DESIGN);
    let mut at = 0;
    each(&mut document.pages[0].layers, &mut |layer| {
        at += 1;
        match at % 9 {
            0 => layer.name.push_str(" edited"),
            1 => layer.visible = !layer.visible,
            2 => layer.opacity = 0.5,
            3 => {
                if solid(layer) {
                    layer.fills[0] = Fill::Solid(Rgba([1.0, 0.0, 0.0, 0.5]));
                }
            }
            4 => {
                if let Some(Fill::Solid(color)) = layer.strokes.first_mut() {
                    *color = Rgba([0.0, 1.0, 0.0, 1.0]);
                }
            }
            5 => {
                if let Some(text) = &mut layer.text {
                    text.characters = "Baru\nsekali".into();
                    text.size += 3.0;
                }
            }
            6 => {
                if !matches!(layer.shape, Shape::None | Shape::Outlines) {
                    layer.corner_radii = [7.0; 4];
                }
            }
            7 => {
                if !layer.strokes.is_empty() {
                    layer.stroke_weight += 1.0;
                }
            }
            _ => {
                if !layer.in_instance {
                    layer.transform.ty += 12.25;
                    layer.size[1] += 4.5;
                }
            }
        }
    });
    // Saving reads the file back and fails for an edit that is not in it.
    document.encode().unwrap();
}

#[test]
fn a_layer_inside_an_instance_cannot_be_moved() {
    let mut document = open(DESIGN);
    let inside = pick(&document, |layer| layer.in_instance);
    layer(&mut document, inside).transform.tx += 1.0;
    let Err(SaveError::Unwritable(edits)) = document.encode() else {
        panic!("a move inside an instance has no place in the file");
    };
    assert_eq!(edits.len(), 1);
    assert!(edits[0].ends_with(": position"), "{edits:?}");
}

#[test]
fn a_saved_document_takes_more_edits_and_takes_them_back() {
    let mut document = open(DESIGN);
    let headline = pick(&document, |layer| layer.name == HEADLINE);
    let before = layer(&mut document, headline).opacity;
    layer(&mut document, headline).opacity = 0.5;
    let file = document.encode().unwrap();
    document.rebase(file).unwrap();
    assert_eq!(document.encode().unwrap(), document.images.file());

    layer(&mut document, headline).opacity = before;
    let file = document.encode().unwrap();
    assert_eq!(differing(&open(DESIGN), &open(&file)), Vec::<u32>::new());
}

/// The stretches of a text set otherwise than its layer, with how each is set.
fn styled(layer: &Layer) -> Vec<(String, Style)> {
    let text = layer.text.as_ref().unwrap();
    let (shown, segments) = text.shown();
    segments
        .into_iter()
        .filter_map(|segment| Some((shown[segment.range].to_owned(), segment.style?.clone())))
        .collect()
}

#[test]
fn styled_ranges_stay_on_their_words_when_text_before_them_changes() {
    let file = include_bytes!("../../../../tests/fixtures/material3.fig");
    // Only its "Getting started" page is read: the first one is far larger.
    let mut document = Document::open(file.to_vec()).unwrap();
    let page = document
        .pages
        .iter()
        .position(|page| page.name == "Getting started")
        .unwrap();
    document.load_page(page).unwrap();
    // Typed at the start, a character takes the first one's style, so the text starts plain.
    let mixed = all(&document.pages[page].layers)
        .into_iter()
        .find(|layer| {
            !layer.in_instance
                && layer.text.as_ref().is_some_and(|text| {
                    let (_, segments) = text.shown();
                    segments.first().is_some_and(|first| first.style.is_none())
                })
        })
        .unwrap()
        .id;
    let edited = document.pages[page].find_mut(mixed).unwrap();
    let before = styled(edited);
    edited
        .text
        .as_mut()
        .unwrap()
        .characters
        .insert_str(0, "Note: ");
    assert_eq!(styled(edited), before);

    let file = document.encode().unwrap();
    document.rebase(file).unwrap();
    assert_eq!(
        styled(document.pages[page].find_mut(mixed).unwrap()),
        before
    );
}

/// Figma refuses a Zstandard frame that does not say how large it decompresses.
#[test]
fn the_saved_message_states_its_size() {
    let mut document = open(DESIGN);
    let headline = pick(&document, |layer| layer.name == HEADLINE);
    layer(&mut document, headline).opacity = 0.5;
    let file = document.encode().unwrap();
    let archive = rawzip::ZipArchive::from_slice(&file).unwrap();
    let entry = archive
        .entries()
        .map(Result::unwrap)
        .find(|entry| entry.file_path().as_bytes() == b"canvas.fig")
        .unwrap();
    let canvas = archive.get_entry(entry.wayfinder()).unwrap().data();
    let schema = u32::from_le_bytes(canvas[12..16].try_into().unwrap()) as usize;
    let frame = &canvas[16 + schema + 4..];
    assert_eq!(frame[..4], [0x28, 0xb5, 0x2f, 0xfd]);
    let descriptor = frame[4];
    let states_size = descriptor >> 6 != 0 || descriptor & 0x20 != 0;
    assert!(states_size, "frame descriptor {descriptor:#04x}");
}
