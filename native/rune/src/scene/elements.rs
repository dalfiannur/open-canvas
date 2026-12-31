//! The built items as Rune elements.

use open_pencil_native_model::text::Align as TextAlign;
use rune::{Align, BlendMode, El, LineHeightMode, canvas, el, text};

use super::{Item, blend::blended_el, cull::Viewport};

pub(super) fn items_to_els(items: &[Item], size: (f32, f32), view: Viewport) -> Vec<El> {
    let mut els = Vec::new();
    add(items, size, view, &mut els);
    els
}

/// Adds the elements of the items the view shows. A layer's items go into its container's list,
/// so that skipping one costs no element of its own.
fn add(items: &[Item], size: (f32, f32), view: Viewport, out: &mut Vec<El>) {
    for item in items {
        let el = match item {
            Item::Layer { bounds, items } => {
                if view.shows(*bounds) {
                    add(items, size, view, out);
                }
                continue;
            }
            // Text too small to read is a smudge that costs a glyph each.
            Item::Text { largest, .. } if largest * view.zoom < 1.0 => continue,
            Item::Stroke { width, .. } if !view.draws(*width) => continue,
            // A canvas with no size of its own is culled by where its corner is.
            Item::Run(shape) | Item::Stroke { shape, .. } => canvas(shape.clone())
                .size(size.0, size.1)
                .absolute(0.0, 0.0),
            Item::Text {
                at,
                width,
                wrap,
                align,
                style,
                largest: _,
                fixed_lines,
                color,
                characters,
                rich: runs,
                max_lines,
            } => {
                let mut t = text(characters.as_str());
                if let Some(runs) = runs {
                    // Not `rich`, which wraps whatever the layer says.
                    t = t
                        .spans(runs.spans.clone())
                        .span_styles(runs.styles.iter().cloned())
                        .text_decorations(runs.lines.iter().copied());
                }
                let mut t = t.font(*style).color(*color).w(*width);
                if *fixed_lines {
                    t = t.line_height_mode(LineHeightMode::Absolute);
                }
                if let Some(lines) = *max_lines {
                    t = if *wrap {
                        t.max_lines(lines)
                    } else {
                        t.truncate()
                    };
                }
                let t = match align {
                    TextAlign::Left => t.align(Align::Start),
                    TextAlign::Center => t.align(Align::Center),
                    TextAlign::Right => t.align(Align::End),
                };
                (if *wrap { t.wrap() } else { t }).absolute(at[0], at[1])
            }
            Item::Masked {
                rect,
                content,
                mask,
            } => el()
                .absolute(rect[0], rect[1])
                .size(rect[2], rect[3])
                .clip_corners([0.0; 4])
                // A layer opacity below one draws the subtree on a layer of its own, which the
                // mask's blend takes as its backdrop; without one, `DstIn` clears the window.
                .layer_opacity(0.9999)
                .children(items_to_els(
                    content,
                    (rect[2], rect[3]),
                    view.within(rect[0], rect[1]),
                ))
                .child(
                    el().absolute(0.0, 0.0)
                        .size(rect[2], rect[3])
                        .blend_mode(BlendMode::DstIn)
                        .children(items_to_els(
                            mask,
                            (rect[2], rect[3]),
                            view.within(rect[0], rect[1]),
                        )),
                ),
            Item::Blended {
                blend,
                bounds,
                items,
            } => blended_el(*blend, *bounds, size, items_to_els(items, size, view)),
            Item::Raster {
                size: [w, h],
                pixels,
            } => el().absolute(0.0, 0.0).size(*w, *h).pixels(pixels),
            Item::Box {
                rect,
                radii,
                shadow,
                knockout,
                backdrop,
            } => {
                let mut boxed = el()
                    .absolute(rect[0], rect[1])
                    .size(rect[2], rect[3])
                    .corners(*radii);
                if let Some(shadow) = shadow {
                    boxed = boxed.box_shadow(*shadow);
                }
                if *knockout {
                    boxed = boxed.shadow_outside();
                }
                if *backdrop > 0.0 {
                    boxed = boxed.backdrop_blur(*backdrop);
                }
                boxed
            }
            Item::Layered { blur, casts, items } => {
                let mut layered = el()
                    .absolute(0.0, 0.0)
                    .size(size.0, size.1)
                    .blur(*blur)
                    .children(items_to_els(items, size, view));
                for cast in casts {
                    layered = layered.drop_shadow(cast.x, cast.y, cast.blur, cast.color);
                }
                layered
            }
            Item::Turned {
                at,
                size,
                matrix: [a, b, c, d],
                items,
            } => el()
                .absolute(at[0], at[1])
                .size(size[0], size[1])
                .origin(0.0, 0.0)
                .transform_matrix([*a, *b, *c, *d, 0.0, 0.0])
                // Its layer is in view, and the view's box is not in its space.
                .children(items_to_els(
                    items,
                    (size[0], size[1]),
                    Viewport {
                        visible: [f32::MIN, f32::MIN, f32::MAX, f32::MAX],
                        zoom: view.zoom,
                    },
                )),
            Item::Clip { rect, radii, items } => el()
                .absolute(rect[0], rect[1])
                .size(rect[2], rect[3])
                .clip_corners(*radii)
                .children(items_to_els(
                    items,
                    (rect[2], rect[3]),
                    view.within(rect[0], rect[1]),
                )),
        };
        out.push(el);
    }
}
