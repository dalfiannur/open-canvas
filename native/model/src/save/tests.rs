use open_pencil_fig::Document as FigDocument;

use super::{fields::Fields, *};
use crate::{
    create::NewLayer,
    document::Shape,
    history::{History, Property},
    layout::{Measure, Sizing},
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
    // A value of its own takes a layer off the style that gave it, as `History` does.
    edited.styles.text = None;
    edited.name = "Judul".into();
    edited.transform.tx += 40.5;
    edited.size[0] += 8.0;
    let text = edited.text.as_mut().unwrap();
    text.characters = "Halo\ndunia".into();
    text.size = 42.0;
    let edited = layer(&mut document, inside);
    edited.styles.fill = None;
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
                    layer.styles.fill = None;
                    layer.fills[0] = Fill::Solid(Rgba([1.0, 0.0, 0.0, 0.5]));
                }
            }
            4 => {
                layer.styles.stroke = None;
                if let Some(Fill::Solid(color)) = layer.strokes.first_mut() {
                    *color = Rgba([0.0, 1.0, 0.0, 1.0]);
                }
            }
            5 => {
                if let Some(text) = &mut layer.text {
                    layer.styles.text = None;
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

/// What layout moves and resizes inside instances, nested and scaled ones among them, is kept as
/// the layout the instance saves.
#[test]
fn layers_inside_instances_keep_where_layout_puts_them() {
    let mut document = open(DESIGN);
    let mut moved = Vec::new();
    each(&mut document.pages[0].layers, &mut |layer| {
        if layer.in_instance {
            layer.transform.tx += 1.5;
            layer.size[0] += 2.0;
            moved.push(layer.id);
        }
    });
    assert!(!moved.is_empty());

    let saved = open(&document.encode().unwrap());
    assert_eq!(differing(&document, &saved), Vec::<u32>::new());
    assert_eq!(differing(&open(DESIGN), &saved).len(), moved.len());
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

#[test]
fn corners_rounded_one_by_one_come_back_and_are_undone() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    // One layer of the file's own, and one that only an instance's override can round.
    let ids = [false, true].map(|in_instance| {
        pick(&document, |layer| {
            layer.in_instance == in_instance && layer.shape == Shape::Rectangle
        })
    });
    let radii = Property::Radii([4.0, 0.0, 12.0, 2.0]);
    for id in ids {
        assert!(history.set(&mut document.pages, 0, id, &radii, &mut Doubled));
    }
    let file = document.encode().unwrap();
    assert_eq!(differing(&document, &open(&file)), Vec::<u32>::new());
    document.rebase(file).unwrap();

    while history.undo(&mut document.pages).is_some() {}
    let file = document.encode().unwrap();
    assert_eq!(differing(&open(DESIGN), &open(&file)), Vec::<u32>::new());
}

/// Sizes every text twice as large as it is.
struct Doubled;

impl Measure for Doubled {
    fn text(&mut self, layer: &Layer, width: Option<f64>) -> Option<[f64; 2]> {
        Some([width.unwrap_or(layer.size[0] * 2.0), layer.size[1] * 2.0])
    }
}

/// An edit through the history, as the window makes it: a turn among siblings, new characters in
/// a text that sizes to them, and a size by hand where the frame hugged, with all they lay out.
#[test]
fn laid_out_edits_come_back() {
    let mut document = open(DESIGN);
    let page = &document.pages[0];
    let row = pick(&document, |layer| {
        !layer.in_instance && layer.stack.is_some() && layer.children.len() > 1
    });
    let order: Vec<u32> = page
        .layer(row)
        .unwrap()
        .children
        .iter()
        .map(|child| child.id)
        .collect();
    let text = pick(&document, |layer| {
        let hugged = page
            .parent_of(layer.id)
            .and_then(|parent| parent.stack.as_ref())
            .is_some_and(|stack| stack.hug[1]);
        !layer.in_instance && layer.text.as_ref().is_some_and(|t| t.auto_height) && hugged
    });
    let hugging = pick(&document, |layer| {
        !layer.in_instance && layer.stack.as_ref().is_some_and(|stack| stack.hug[0])
    });
    let size = page.layer(hugging).unwrap().size;

    let mut history = History::default();
    let mut edit = |id, property| {
        assert!(history.set(&mut document.pages, 0, id, &property, &mut Doubled));
        history.seal();
    };
    edit(row, Property::Sizing(Sizing::default()));
    edit(order[0], Property::Order(order.len() - 1));
    edit(text, Property::Characters("Lebih panjang".into()));
    edit(hugging, Property::Size([size[0] + 24.0, size[1]]));

    let file = document.encode().unwrap();
    let saved = open(&file);
    assert_eq!(differing(&document, &saved), Vec::<u32>::new());
    // A layer read anew is told by what it is, its id by when it was read.
    let named = |document: &Document| -> Vec<String> {
        let row = document.pages[0].layer(row).unwrap();
        row.children
            .iter()
            .map(|child| child.name.clone())
            .collect()
    };
    assert_eq!(named(&saved), named(&document));
    assert_ne!(named(&saved), named(&open(DESIGN)));
    // Taking the file in keeps the ids the layers had.
    document.rebase(file).unwrap();
    let kept: Vec<u32> = document.pages[0]
        .layer(row)
        .unwrap()
        .children
        .iter()
        .map(|child| child.id)
        .collect();
    assert_eq!(kept.last(), Some(&order[0]));
    assert_eq!(document.encode().unwrap(), document.images.file());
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
    // One text, "a bold word and a red one", with "bold" in Bold and "red" in red.
    let mut document = open(include_bytes!("../../fixtures/text-styles.fig"));
    let mixed = pick(&document, |layer| layer.text.is_some());
    let before = styled(layer(&mut document, mixed));
    let words: Vec<_> = before.iter().map(|(word, _)| word.as_str()).collect();
    assert_eq!(words, ["bold", "red"]);

    let text = layer(&mut document, mixed).text.as_mut().unwrap();
    text.characters.insert_str(0, "Note: ");
    assert_eq!(styled(layer(&mut document, mixed)), before);

    let file = document.encode().unwrap();
    document.rebase(file).unwrap();
    assert_eq!(styled(layer(&mut document, mixed)), before);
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

mod cast;
mod combined;
mod components;
mod constrained;
mod created;
mod duplicated;
mod flattened;
mod grouped;
mod guided;
mod hidden;
mod masked;
mod moved;
mod paged;
mod painted;
mod pasted;
mod removed;
mod resized;
mod shaped;
mod shared;
mod stacked;
mod styled;
mod turned;
mod variants;
