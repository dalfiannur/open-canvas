//! What tells two readings of a design apart.

use std::collections::BTreeSet;

use open_pencil_native_model::{
    document::{Document, Page},
    history::{PaintList, effect_entries},
};

use super::*;

/// How the pages of `read` differ from those of `shown`, which may not have read them all.
pub(super) fn compare(shown: &Document, read: &Document) -> BTreeSet<String> {
    let mut found = BTreeSet::new();
    let pages = |document: &Document| -> Vec<Page> {
        document
            .page_order()
            .into_iter()
            .map(|at| document.pages[at].clone())
            .collect()
    };
    let styles = |document: &Document| -> Vec<_> {
        let listed = document.styles().map(|style| {
            let color = style
                .paints
                .first()
                .map(|entry| entry.fill.representative().0);
            let size = style.text.as_ref().map(|text| text.size);
            let effects = style.effects.clone();
            (style.guid, style.name.clone(), color, size, effects)
        });
        listed.collect()
    };
    if styles(shown) != styles(read) {
        found.insert(format!(
            "styles {:?} read {:?}",
            styles(shown),
            styles(read)
        ));
    }
    let (shown, read) = (pages(shown), pages(read));
    let names =
        |pages: &[Page]| -> Vec<String> { pages.iter().map(|page| page.name.clone()).collect() };
    if names(&shown) != names(&read) {
        found.insert(format!("pages {:?} read {:?}", names(&shown), names(&read)));
        return found;
    }
    for (shown, read) in shown.iter().zip(&read) {
        if shown.background != read.background {
            found.insert(format!("{}: color", shown.name));
        }
        if !shown.layers.is_empty() {
            layers_differ(&shown.name, &shown.layers, &read.layers, &mut found);
        }
    }
    found
}

/// Whether two lengths are the same to what a file holds.
fn close(a: f64, b: f64) -> bool {
    (a - b).abs() <= a.abs().max(b.abs()).max(1.0) * 1e-4
}

fn all_close(a: &[f64], b: &[f64]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(&a, &b)| close(a, b))
}

fn layers_differ(at: &str, shown: &[Layer], read: &[Layer], found: &mut BTreeSet<String>) {
    let names = |layers: &[Layer]| -> Vec<String> {
        layers.iter().map(|layer| layer.name.clone()).collect()
    };
    if names(shown) != names(read) {
        found.insert(format!("{at}: {:?} read {:?}", names(shown), names(read)));
        return;
    }
    for (shown, read) in shown.iter().zip(read) {
        let at = format!("{at}/{}#{}", shown.name, shown.id);
        let mut differ = |what: &str, same: bool| {
            if !same {
                found.insert(format!("{at}: {what}"));
            }
        };
        let t = |layer: &Layer| {
            let t = layer.transform;
            [t.a, t.b, t.c, t.d, t.tx, t.ty]
        };
        differ("kind", shown.kind == read.kind);
        differ("visible", shown.visible == read.visible);
        differ("opacity", close(shown.opacity.into(), read.opacity.into()));
        differ("place", all_close(&t(shown), &t(read)));
        differ("size", all_close(&shown.size, &read.size));
        differ(
            "radii",
            all_close(
                &shown.corner_radii.map(f64::from),
                &read.corner_radii.map(f64::from),
            ),
        );
        for list in [PaintList::Fills, PaintList::Strokes] {
            let paints = |layer: &Layer| -> Vec<f64> {
                list.entries(layer)
                    .iter()
                    .flat_map(|entry| {
                        let mut color = entry.fill.representative().0.map(f64::from).to_vec();
                        color.push(f64::from(u8::from(entry.shown)));
                        color
                    })
                    .collect()
            };
            differ(
                if list == PaintList::Fills {
                    "fills"
                } else {
                    "strokes"
                },
                all_close(&paints(shown), &paints(read)),
            );
        }
        differ(
            "stroke weight",
            close(shown.stroke_weight.into(), read.stroke_weight.into()),
        );
        differ("stroke side", shown.stroke_side == read.stroke_side);
        differ("effects", effect_entries(shown) == effect_entries(read));
        match (&shown.text, &read.text) {
            (Some(one), Some(other)) => {
                differ("characters", one.characters == other.characters);
                differ("font size", close(one.size.into(), other.size.into()));
            }
            (one, other) => differ("text", one.is_none() == other.is_none()),
        }
        let stack = |layer: &Layer| {
            layer.stack.as_deref().map(|stack| {
                let [top, right, bottom, left] = stack.padding;
                (
                    stack.direction,
                    [stack.gap, stack.line_gap, top, right, bottom, left],
                )
            })
        };
        differ(
            "auto layout",
            match (stack(shown), stack(read)) {
                (Some((one, a)), Some((other, b))) => one == other && all_close(&a, &b),
                (one, other) => one.is_none() == other.is_none(),
            },
        );
        differ("absolute", shown.place.absolute == read.place.absolute);
        differ(
            "constraints",
            shown.place.constraints == read.place.constraints,
        );
        differ("group", shown.fits_children == read.fits_children);
        differ("clips", shown.clips == read.clips);
        differ("instance", shown.component == read.component);
        differ("styles", shown.styles == read.styles);
        layers_differ(&at, &shown.children, &read.children, found);
    }
}
