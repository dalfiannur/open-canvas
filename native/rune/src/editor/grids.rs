//! The `Layout guide` section: the selected frame's squares, columns, and rows, added, removed,
//! and set in a popover beside the panel. The popover of a guide style edits its guides the same
//! way.

use open_pencil_native_model::{
    document::Layer,
    grids::{ADDED_GRID, GridAlign, GridPattern, LayoutGrid, can_grid},
    history::Property,
    styles::StyleSlot,
};
use rune::{El, Icon, col, icon, row};
use rune_kit_core::{NumberField, NumberFieldState, SegmentedControl};

use super::{
    Editor,
    chrome::{icon_button, words},
    icons,
    inspector::{CONTENT, HALF, Picked, WIDE, label, number, pair, section},
};

/// The patterns, as their buttons name them.
const PATTERNS: [(GridPattern, &str); 3] = [
    (GridPattern::Grid, "Grid"),
    (GridPattern::Columns, "Columns"),
    (GridPattern::Rows, "Rows"),
];

const ALIGNS: [GridAlign; 4] = [
    GridAlign::Stretch,
    GridAlign::Min,
    GridAlign::Center,
    GridAlign::Max,
];

/// The count a guide that is `Auto` takes once it no longer can be.
const COUNT: u32 = 5;

pub(super) fn glyph(pattern: GridPattern) -> &'static Icon {
    match pattern {
        GridPattern::Grid => &icons::SQUARES,
        GridPattern::Columns => &icons::COLUMNS,
        GridPattern::Rows => &icons::ROWS,
    }
}

/// A number of the open guide.
#[derive(Debug, Clone, Copy)]
enum Measure {
    Count,
    Size,
    Offset,
    Gutter,
}

/// Which guide is open, and what its fields hold.
#[derive(Default)]
pub(super) struct GridFields {
    pub(super) open: Option<usize>,
    /// The guide style whose guides are set, in its popover; else the selected layer's.
    pub(super) style: Option<u64>,
    fields: [NumberFieldState; 4],
}

impl Editor {
    /// Every guide of what is edited, those switched off too.
    fn edited_grids(&self) -> Option<Vec<(LayoutGrid, bool)>> {
        match self.inspector.grids.style {
            Some(guid) => Some(self.document.as_ref()?.style(guid)?.grids.clone()),
            None => self.selected_layer().map(|layer| layer.grids.clone()),
        }
    }

    /// The guide at `index` among all of those edited.
    pub(super) fn grid(&self, index: usize) -> Option<LayoutGrid> {
        let grids = self.edited_grids()?;
        grids.get(index).map(|&(grid, _)| grid)
    }

    /// Gives what is edited these guides, each shown or not.
    fn set_grids(&mut self, change: impl FnOnce(&mut Vec<(LayoutGrid, bool)>)) {
        let Some(mut grids) = self.edited_grids() else {
            return;
        };
        change(&mut grids);
        match self.inspector.grids.style {
            Some(guid) => self.edit_style(false, guid, |style| style.grids = grids),
            None => self.edit(|_| Property::Grids(grids)),
        }
    }

    /// Changes the guide at `index`.
    pub(super) fn set_grid(&mut self, index: usize, change: impl FnOnce(&mut LayoutGrid)) {
        self.set_grids(|grids| {
            if let Some((grid, _)) = grids.get_mut(index) {
                change(grid);
            }
        });
    }

    /// Adds, removes, or switches a guide of `style`, or of the selected layer, as a step of its
    /// own.
    fn step_grids(
        &mut self,
        style: Option<u64>,
        change: impl FnOnce(&mut Vec<(LayoutGrid, bool)>),
    ) {
        if self.inspector.grids.style != style {
            self.close_grid();
            self.inspector.grids.style = style;
        }
        self.history.seal();
        self.set_grids(change);
        self.history.seal();
    }

    pub(super) fn close_grid(&mut self) {
        self.inspector.grids = GridFields::default();
        self.inspector.picker = None;
    }

    /// Opens the settings of the guide at `index`, or closes them where they are open.
    fn toggle_grid(&mut self, style: Option<u64>, index: usize) {
        let open = self.inspector.grids.style == style && self.inspector.grids.open == Some(index);
        self.close_effect();
        self.close_grid();
        if !open {
            self.open_grid(style, index);
        }
    }

    fn open_grid(&mut self, style: Option<u64>, index: usize) {
        self.inspector.grids.style = style;
        let Some(grid) = self.grid(index) else {
            return;
        };
        let values = [
            grid.count.map(f64::from),
            Some(f64::from(grid.size)),
            Some(f64::from(grid.offset)),
            Some(f64::from(grid.gutter)),
        ];
        self.inspector.grids = GridFields {
            open: Some(index),
            style,
            fields: values.map(NumberFieldState::new),
        };
        self.show_color(Picked::Grid(index), grid.color);
    }

    /// Adds a grid of squares after the guides, and opens it.
    pub(super) fn add_grid(&mut self, style: Option<u64>) {
        let index = match style {
            Some(guid) => self
                .document
                .as_ref()
                .and_then(|document| Some(document.style(guid)?.grids.len())),
            None => self.selected_layer().map(|layer| layer.grids.len()),
        };
        let Some(index) = index else {
            return;
        };
        self.close_effect();
        self.step_grids(style, |grids| grids.push((ADDED_GRID, true)));
        // Guides that are hidden would not show the one added.
        self.chrome.grids_hidden = false;
        self.open_grid(style, index);
    }

    fn show_grid(&mut self, style: Option<u64>, index: usize, shown: bool) {
        self.step_grids(style, |grids| {
            if let Some(grid) = grids.get_mut(index) {
                grid.1 = shown;
            }
        });
    }

    fn remove_grid(&mut self, style: Option<u64>, index: usize) {
        self.close_grid();
        self.step_grids(style, |grids| {
            if index < grids.len() {
                grids.remove(index);
            }
        });
    }

    /// Changes the open guide's kind, how it lies, or whether it counts itself, and reads its
    /// fields again.
    fn choose_grid(&mut self, index: usize, change: impl FnOnce(&mut LayoutGrid)) {
        let style = self.inspector.grids.style;
        self.history.seal();
        self.set_grid(index, change);
        self.history.seal();
        self.open_grid(style, index);
    }

    fn grid_field(&self, index: usize, measure: Measure, prefix: &str, name: &str) -> El {
        let at = measure as usize;
        let field: NumberField = number(prefix, &self.inspector.grids.fields[at])
            .label(name)
            .on_edit(move |editor: &mut Self| &mut editor.inspector.grids.fields[at])
            .on_change(move |editor: &mut Self, value| {
                if let Some(value) = value {
                    editor.measure_grid(index, measure, value);
                }
            });
        let field = match measure {
            Measure::Count => field.min(1.0),
            Measure::Size => field.min(1.0),
            Measure::Gutter => field.min(0.0),
            Measure::Offset => field,
        };
        field
            .build(self.kit())
            .key(format!("grid-{}", name.to_lowercase()))
    }

    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "a guide's measures are f32, and its count small and positive"
    )]
    fn measure_grid(&mut self, index: usize, measure: Measure, value: f64) {
        self.set_grid(index, |grid| match measure {
            Measure::Count => grid.count = Some(value.max(1.0).round() as u32),
            Measure::Size => grid.size = value.max(1.0) as f32,
            Measure::Offset => grid.offset = value as f32,
            Measure::Gutter => grid.gutter = value.max(0.0) as f32,
        });
    }

    fn grid_settings(&self, index: usize, grid: LayoutGrid) -> El {
        let kit = self.kit();
        let labels = PATTERNS.map(|(_, name)| name);
        let picked = PATTERNS.iter().position(|&(held, _)| held == grid.pattern);
        let mut patterns = SegmentedControl::new(&labels, picked);
        for at in 0..labels.len() {
            patterns = patterns.segment_key(at, format!("grid-pattern-{at}"));
        }
        let patterns = patterns.label("Guide kind").width(Some(WIDE)).on_pick(
            move |editor: &mut Self, picked, _| {
                editor.choose_grid(index, |grid| grid.pattern = PATTERNS[picked].0);
            },
        );
        let mut settings = col()
            .key(format!("grid-settings-{index}"))
            .gap(6.0)
            .child(patterns.build(kit).key("grid-pattern"));
        if grid.pattern == GridPattern::Grid {
            let size = self.grid_field(index, Measure::Size, "Size", "Size");
            return self.color_picker("Guide", settings.child(size));
        }
        let rows = grid.pattern == GridPattern::Rows;
        let stretch = grid.align == GridAlign::Stretch;
        let sides = if rows {
            ["Stretch", "Top", "Center", "Bottom"]
        } else {
            ["Stretch", "Left", "Center", "Right"]
        };
        let picked = ALIGNS.iter().position(|&align| align == grid.align);
        let mut aligns = SegmentedControl::new(&sides, picked);
        for at in 0..sides.len() {
            aligns = aligns.segment_key(at, format!("grid-align-{at}"));
        }
        let aligns = aligns.label("Guide type").width(Some(WIDE)).on_pick(
            move |editor: &mut Self, picked, _| {
                editor.choose_grid(index, |grid| {
                    grid.align = ALIGNS[picked];
                    // Columns that fill their frame are counted.
                    if grid.align == GridAlign::Stretch {
                        grid.count.get_or_insert(COUNT);
                    }
                });
            },
        );
        let mut count = row().gap(8.0).center_y().child(self.grid_field(
            index,
            Measure::Count,
            "Count",
            "Count",
        ));
        if !stretch {
            let auto = grid.count.is_none();
            let name = if auto { "Set count" } else { "Auto count" };
            let t = self.tokens();
            count = count.child(
                row()
                    .key("grid-auto")
                    .h(24.0)
                    .px(8.0)
                    .radius(5.0)
                    .center_y()
                    .fill(if auto { t.toggled } else { t.field })
                    .label(name)
                    .on_press(move |editor: &mut Self| {
                        editor.choose_grid(index, |grid| {
                            grid.count = auto.then_some(COUNT);
                        });
                    })
                    .child(words("Auto", if auto { t.brand } else { t.text })),
            );
        }
        settings = settings
            .child(count)
            .child(aligns.build(kit).key("grid-align"));
        let (side, margin) = (
            if rows { "Height" } else { "Width" },
            if stretch { "Margin" } else { "Offset" },
        );
        let measured = if stretch {
            row()
                .w(HALF)
                .h(24.0)
                .center_y()
                .child(label(format!("{side} Auto"), self))
        } else {
            self.grid_field(index, Measure::Size, side, side)
        };
        let offset = self.grid_field(index, Measure::Offset, margin, margin);
        let gutter = self.grid_field(index, Measure::Gutter, "Gutter", "Gutter");
        let settings = settings.child(pair(measured, offset, None)).child(gutter);
        self.color_picker("Guide", settings)
    }

    /// A row for each guide of `style`, or of the selected layer: what it is, whether it shows,
    /// and its removal. The layer's open one is set in a popover, a style's under its row.
    pub(super) fn grid_rows(
        &self,
        style: Option<u64>,
        grids: &[(LayoutGrid, bool)],
        overlays: &mut Vec<El>,
    ) -> Vec<El> {
        let t = self.tokens();
        let fields = &self.inspector.grids;
        let (key, named_as) = if style.is_some() {
            ("style-guide", "style guide")
        } else {
            ("guide", "guide")
        };
        let mut body = Vec::new();
        for (index, &(grid, shown)) in grids.iter().enumerate() {
            let named = grid.label();
            let opened = fields.style == style && fields.open == Some(index);
            let open = row()
                .key(format!("{key}-{index}"))
                .w(CONTENT - 24.0)
                .h(24.0)
                .px(4.0)
                .gap(8.0)
                .radius(5.0)
                .center_y()
                .fill(if opened { t.toggled } else { t.field })
                .label(format!("{named} settings"))
                .on_press(move |editor: &mut Self| editor.toggle_grid(style, index))
                .child(icon(glyph(grid.pattern), 16.0).color(t.muted))
                .child(words(named, if shown { t.text } else { t.faint }));
            let (eye, does) = if shown {
                (&icons::EYE, "Hide")
            } else {
                (&icons::EYE_OFF, "Show")
            };
            let eye = icon_button(self, eye, &format!("{does} {named_as} {index}"), false)
                .on_press(move |editor: &mut Self| editor.show_grid(style, index, !shown));
            let remove = icon_button(
                self,
                &icons::MINUS,
                &format!("Remove {named_as} {index}"),
                false,
            )
            .on_press(move |editor: &mut Self| editor.remove_grid(style, index));
            body.push(
                row()
                    .key(format!("{key}-row-{index}"))
                    .center_y()
                    .child(open)
                    .child(eye)
                    .child(remove),
            );
            if !opened {
                continue;
            }
            let settings = col().w_full().child(self.grid_settings(index, grid));
            if style.is_some() {
                body.push(settings);
            } else {
                self.floating(
                    "guide-popover",
                    format!("guide-{index}"),
                    settings,
                    Self::close_grid,
                    overlays,
                );
            }
        }
        body
    }

    /// The `Layout guide` section of a frame, a component, or an instance.
    pub(super) fn grid_section(&self, layer: &Layer, overlays: &mut Vec<El>) -> Option<El> {
        if !can_grid(layer) {
            return None;
        }
        let styles = self.style_button(StyleSlot::Grid, overlays);
        let add = icon_button(self, &icons::PLUS, "Add layout guide", false)
            .on_press(|editor: &mut Self| editor.add_grid(None));
        // A followed style stands for the guides it gives.
        let body = match self.followed_style(layer, StyleSlot::Grid) {
            Some(style) => vec![self.style_row(StyleSlot::Grid, style)],
            None => self.grid_rows(None, &layer.grids, overlays),
        };
        Some(section(self, "Layout guide", vec![styles, add], body))
    }
}
