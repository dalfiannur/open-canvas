//! The pieces the sections are made of.

use rune::{El, Icon, col, el, icon, row};
use rune_kit_core::{NumberField, NumberFieldState};

use super::{GAP, HALF};
use crate::editor::{
    Editor,
    chrome::{rule, title, words},
};

/// The room a field's prefix holds for an icon laid over it.
pub(in crate::editor) const ICON_ROOM: &str = "     ";

pub(in crate::editor) fn label(content: impl Into<String>, editor: &Editor) -> El {
    words(content, editor.tokens().muted)
}

/// A section of the panel: its title, what acts on it, and `body` under them.
pub(in crate::editor) fn section(
    editor: &Editor,
    name: &str,
    actions: Vec<El>,
    body: Vec<El>,
) -> El {
    let t = editor.tokens();
    let filled = !body.is_empty();
    let header = row()
        .w_full()
        .h(40.0)
        .pl(16.0)
        .pr(8.0)
        .gap(4.0)
        .center_y()
        .child(title(name, t.text))
        .child(el().grow(1.0))
        .children(actions);
    let mut section = col().key(format!("section-{name}")).w_full().child(header);
    if filled {
        section = section.child(
            col()
                .w_full()
                .pl(16.0)
                .pr(8.0)
                .pb(12.0)
                .gap(GAP)
                .children(body),
        );
    }
    section.child(rule(t.border))
}

/// Two fields side by side, with what stands in the column of icons.
pub(in crate::editor) fn pair(first: El, second: El, icon: Option<El>) -> El {
    row()
        .gap(GAP)
        .center_y()
        .child(first)
        .child(second)
        .children(icon)
}

/// A number field with its name inside it, which scrubs when dragged.
pub(in crate::editor) fn number(name: &str, state: &NumberFieldState) -> NumberField {
    NumberField::new(state)
        .prefix(name)
        .label(name)
        .decimals(2)
        .scrub(true)
        .scrub_whole_field(true)
        .height(24.0)
        .width(Some(HALF))
}

/// `field`, which holds [`ICON_ROOM`] for it, with `glyph` at its start.
pub(in crate::editor) fn iconed(editor: &Editor, field: El, glyph: &'static Icon) -> El {
    row().child(field).child(
        row()
            .pin(Some(5.0), Some(4.0), None, None)
            .child(icon(glyph, 16.0).color(editor.tokens().muted)),
    )
}

/// A box of choices shown as icons, one of them or none chosen.
pub(in crate::editor) fn icon_segments(
    editor: &Editor,
    key: &str,
    name: &str,
    options: &[(&'static Icon, &'static str)],
    chosen: Option<usize>,
    width: f32,
    pick: impl Fn(&mut Editor, usize) + Copy + 'static,
) -> El {
    let t = editor.tokens();
    let mut segments = row()
        .key(key.to_owned())
        .w(width)
        .h(24.0)
        .radius(5.0)
        .fill(t.field)
        .label(name);
    for (at, &(glyph, option)) in options.iter().enumerate() {
        let mut segment = row()
            .key(format!("{key}-{option}"))
            .grow(1.0)
            .h_full()
            .radius(5.0)
            .center()
            .label(option)
            .help(option.to_owned())
            .on_press(move |editor: &mut Editor| pick(editor, at))
            .child(icon(glyph, 16.0).color(t.text));
        if chosen == Some(at) {
            segment = segment.fill(t.panel).border(1.0, t.border);
        }
        segments = segments.child(segment);
    }
    segments
}

/// A full-width box with what stands in the column of icons.
pub(in crate::editor) fn pair_with(wide: El, icon: El) -> El {
    row().gap(GAP).center_y().child(wide).child(icon)
}
