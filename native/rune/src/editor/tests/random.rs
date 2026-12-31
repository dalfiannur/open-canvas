//! Sessions of actions picked at random, each from a seed, through the keys, the pointer, and the
//! panels: whatever they make is saved, read again, and found as the window shows it, and all of
//! it undone is the design as it was opened.

use std::{fmt::Write as _, path::Path};

use open_pencil_native_model::{
    document::Document,
    paint::{Effect, Fill, Rgba},
    styles::{StyleKind, StyleSlot},
};

use self::compare::compare;
use super::*;

mod compare;

/// How many sessions are run, and how many actions each takes.
const SEEDS: std::ops::Range<u64> = 0..6;
const STEPS: usize = 60;
/// Saves within a session.
const EVERY: usize = 25;

/// A small generator of its own, so that a seed names one session everywhere.
struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: usize) -> usize {
        // xorshift64*
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        let value = self.0.wrapping_mul(0x2545_f491_4f6c_dd1d) >> 32;
        usize::try_from(value).unwrap() % sides.max(1)
    }

    fn pick<T: Clone>(&mut self, from: &[T]) -> Option<T> {
        (!from.is_empty()).then(|| from[self.roll(from.len())].clone())
    }
}

struct Session {
    rt: Runtime<Editor>,
    dice: Dice,
    seed: u64,
    done: Vec<String>,
}

fn chord(rt: &mut Runtime<Editor>, key: char, shift: bool, alt: bool) {
    rt.key(KeyEvent {
        key: Key::Command(key),
        mods: Mods {
            cmd: true,
            shift,
            alt,
            ..Mods::NONE
        },
    });
    settle(rt);
}

/// The ids of the layers of the shown page, and of what they hold, but what instances hold.
fn layers_of(editor: &Editor) -> Vec<u32> {
    fn walk(layers: &[Layer], found: &mut Vec<u32>) {
        for layer in layers.iter().filter(|layer| !layer.in_instance) {
            found.push(layer.id);
            walk(&layer.children, found);
        }
    }
    let mut found = Vec::new();
    if let Some(page) = editor.current_page() {
        walk(&page.layers, &mut found);
    }
    found
}

impl Session {
    fn new(seed: u64) -> Self {
        let folder = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target/test-saves")
            .join(format!("{seed}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let design = folder.join("design.fig");
        std::fs::copy(FIXTURE, &design).unwrap();
        let mut rt = app(Some(design)).headless_runtime(WINDOW, Env::default());
        settle(&mut rt);
        Self {
            rt,
            dice: Dice(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1),
            seed,
            done: Vec::new(),
        }
    }

    fn note(&mut self, action: impl Into<String>) {
        self.done.push(action.into());
    }

    fn story(&self) -> String {
        let mut story = format!("seed {}:\n", self.seed);
        for (at, action) in self.done.iter().enumerate() {
            let _ = writeln!(story, "  {at} {action}");
        }
        story
    }

    /// Clicks the element keyed `key`, where there is one in view.
    fn click(&mut self, key: &str) -> bool {
        // Sections that grew take a moment to be where they are pressed.
        self.rt.frame(1.0);
        self.rt.frame(2.0);
        // A long panel runs past the bottom of the window.
        let found = self.rt.find(key).is_some_and(|(_, y)| y < WINDOW.1 - 16.0);
        if found {
            self.note(format!("click {key}"));
            self.rt.click(key);
            settle(&mut self.rt);
        }
        found
    }

    fn type_into(&mut self, key: &str, value: usize) {
        if self.rt.find(key).is_some() {
            self.note(format!("type {value} into {key}"));
            enter(&mut self.rt, key, &value.to_string());
        }
    }

    fn select(&mut self) {
        let layers = layers_of(&self.rt.state);
        let Some(first) = self.dice.pick(&layers) else {
            return;
        };
        let mut chosen = vec![first];
        // Sometimes its siblings with it.
        if self.dice.roll(3) == 0 {
            let page = self.rt.state.current_page().unwrap();
            let siblings = page
                .parent_of(first)
                .map_or(&page.layers, |parent| &parent.children);
            chosen.extend(
                siblings
                    .iter()
                    .filter(|layer| layer.id != first && !layer.in_instance)
                    .take(2)
                    .map(|layer| layer.id),
            );
        }
        self.note(format!("select {chosen:?}"));
        self.rt.state.choose(chosen);
        self.rt.invalidate();
        settle(&mut self.rt);
    }

    /// A window point of the canvas.
    fn point(&mut self) -> [f32; 2] {
        let [left, top] = canvas_corner(&self.rt);
        let [width, height] = self.rt.state.size;
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "window points"
        )]
        let [across, down] = [width, height - 80.0].map(|side| side as usize);
        #[expect(clippy::cast_precision_loss, reason = "window points")]
        let at = [
            left + 10.0 + self.dice.roll(across - 20) as f32,
            top + 10.0 + self.dice.roll(down - 20) as f32,
        ];
        at
    }

    fn travel(&mut self) -> [f32; 2] {
        #[expect(clippy::cast_precision_loss, reason = "a short travel")]
        let by = [0, 1].map(|_| self.dice.roll(120) as f32 - 40.0);
        by
    }

    fn act(&mut self) {
        press(&mut self.rt, Key::Escape);
        if self.dice.roll(10) < 7 {
            self.select();
        }
        match self.dice.roll(40) {
            0 | 1 => {
                let tool = self.dice.pick(&["r", "f", "o", "l", "t"]).unwrap();
                let (from, by) = (self.point(), self.travel());
                self.note(format!("draw {tool} at {from:?} by {by:?}"));
                press(&mut self.rt, Key::Text(tool.into()));
                drag(&mut self.rt, from, by);
                if tool == "t" {
                    press(&mut self.rt, Key::Text("a".into()));
                }
                press(&mut self.rt, Key::Escape);
            }
            2 => {
                self.note("delete");
                press(&mut self.rt, Key::Delete);
            }
            3 => {
                self.note("duplicate");
                chord(&mut self.rt, 'd', false, false);
            }
            4 => {
                self.note("group");
                chord(&mut self.rt, 'g', false, false);
            }
            5 => {
                self.note("ungroup");
                chord(&mut self.rt, 'g', true, false);
            }
            6 => {
                self.note("frame selection");
                chord(&mut self.rt, 'g', false, true);
            }
            7 => {
                self.note("auto layout");
                self.rt.key(KeyEvent {
                    key: Key::Text("A".into()),
                    mods: Mods {
                        shift: true,
                        ..Mods::NONE
                    },
                });
                settle(&mut self.rt);
            }
            8 => {
                self.note("make component");
                chord(&mut self.rt, 'k', false, true);
            }
            9 => {
                self.note("detach");
                chord(&mut self.rt, 'b', false, true);
            }
            10 => {
                self.note("copy");
                chord(&mut self.rt, 'c', false, false);
            }
            11 => {
                self.note("cut");
                chord(&mut self.rt, 'x', false, false);
            }
            12 | 13 => {
                self.note("paste");
                chord(&mut self.rt, 'v', false, false);
            }
            14 => {
                let key = self.dice.pick(&["]", "["]).unwrap();
                self.note(format!("restack {key}"));
                press(&mut self.rt, Key::Text(key.into()));
            }
            15 => {
                let key = self.dice.pick(&[Key::Left, Key::Down, Key::Right]).unwrap();
                self.note(format!("nudge {key:?}"));
                press(&mut self.rt, key);
            }
            16 => {
                let button = self
                    .dice
                    .pick(&["Flip horizontal", "Flip vertical", "Rotate 90\u{b0}"])
                    .unwrap();
                self.click(button);
            }
            17 => {
                let key = self.dice.pick(&["x", "y", "width", "height"]).unwrap();
                let value = 1 + self.dice.roll(300);
                self.type_into(key, value);
            }
            18 => {
                let key = self.dice.pick(&["opacity", "rotation"]).unwrap();
                let value = self.dice.roll(100);
                self.type_into(key, value);
            }
            19 => {
                let button = self
                    .dice
                    .pick(&[
                        "Add Fill",
                        "Add Stroke",
                        "Add Effect",
                        "Hide Fill 0",
                        "Show Fill 0",
                        "Hide Stroke 0",
                        "Remove Fill 0",
                        "Remove Stroke 0",
                        "Hide Effect 0",
                        "Remove Effect 0",
                    ])
                    .unwrap();
                self.click(button);
            }
            20 => {
                if self.click("stroke-position") {
                    let side = self.dice.pick(&["Inside", "Center", "Outside"]).unwrap();
                    self.click(side);
                }
            }
            21 => {
                self.click("clip");
            }
            22 => {
                if self.rt.find("Constrain right").is_none() {
                    self.click("Constraints");
                }
                let side = self
                    .dice
                    .pick(&[
                        "Constrain right",
                        "Constrain bottom",
                        "Constrain center horizontally",
                        "Constrain left",
                    ])
                    .unwrap();
                self.click(side);
            }
            23 => {
                // Drags from the selected layer, or from where nothing is chosen.
                let from = match self.rt.state.selected() {
                    Some(id) => middle_of(&self.rt, id),
                    None => self.point(),
                };
                let by = self.travel();
                self.note(format!("drag {from:?} by {by:?}"));
                drag(&mut self.rt, from, by);
            }
            24 => {
                if let Some(id) = self.rt.state.selected()
                    && layer(&self.rt.state, id).text.is_some()
                {
                    self.note("write");
                    press(&mut self.rt, Key::Enter);
                    press(&mut self.rt, Key::Text("z".into()));
                    press(&mut self.rt, Key::Escape);
                }
            }
            25 => {
                self.click("Add new page");
            }
            26 => {
                let key = self.dice.pick(&[Key::PageUp, Key::PageDown]).unwrap();
                self.note(format!("turn {key:?}"));
                press(&mut self.rt, key);
            }
            27 => {
                let order = self.rt.state.document.as_ref().unwrap().page_order();
                let page = self.dice.pick(&order).unwrap();
                if let Some((x, y)) = self.rt.find(&format!("page-{page}")) {
                    let entry = self
                        .dice
                        .pick(&["duplicate-page", "delete-page", "duplicate-page"])
                        .unwrap();
                    self.note(format!("menu of page {page}"));
                    self.rt.secondary_down(x, y);
                    self.rt.secondary_up(x, y);
                    settle(&mut self.rt);
                    self.click(entry);
                }
            }
            28 => {
                if let Some((x, y)) = self.rt.find("page-0") {
                    let down = if self.dice.roll(2) == 0 { -12.0 } else { 40.0 };
                    let shown = format!("page-{}", self.rt.state.page);
                    if let Some((from_x, from_y)) = self.rt.find(&shown) {
                        self.note(format!("drag {shown} by the first page's row, {down}"));
                        drag(
                            &mut self.rt,
                            [from_x, from_y],
                            [x - from_x, y + down - from_y],
                        );
                    }
                }
            }
            29 | 30 => {
                self.note("undo");
                undo(&mut self.rt);
            }
            31 => {
                self.note("redo");
                redo(&mut self.rt);
            }
            32 => {
                if self.click("tab-Assets") {
                    let document = self.rt.state.document.as_ref().unwrap();
                    let components: Vec<String> = document
                        .components(&self.rt.state.history)
                        .iter()
                        .map(|component| component.guid.to_string())
                        .collect();
                    if !components.is_empty() {
                        let key = components[self.dice.roll(components.len())].clone();
                        self.click(&key);
                    }
                    self.click("tab-File");
                }
            }
            33 => self.pick_style(),
            34 => {
                let detach = self
                    .dice
                    .pick(&[
                        "Detach Fill style",
                        "Detach Stroke style",
                        "Detach Typography style",
                        "Detach Effects style",
                    ])
                    .unwrap();
                self.click(detach);
            }
            35 => self.make_style(),
            36 | 37 => self.edit_a_style(),
            38 => {
                let slot = self.dice.pick(&StyleSlot::ALL).unwrap();
                self.note(format!("add style {slot:?}"));
                self.rt.state.add_style(slot);
                self.rt.invalidate();
                settle(&mut self.rt);
            }
            _ => {
                self.note("select all and go to main");
                chord(&mut self.rt, 'a', false, false);
                chord(&mut self.rt, 'k', true, true);
            }
        }
    }

    /// The styles of the file, of a kind where one is given.
    fn styles(&self, kind: Option<StyleKind>) -> Vec<u64> {
        let document = self.rt.state.document.as_ref().unwrap();
        document
            .styles()
            .filter(|style| kind.is_none_or(|kind| style.kind == kind))
            .map(|style| style.guid)
            .collect()
    }

    /// Gives the selection a style from a section's picker.
    fn pick_style(&mut self) {
        let (button, kind) = self
            .dice
            .pick(&[
                ("Fill styles", StyleKind::Paint),
                ("Stroke styles", StyleKind::Paint),
                ("Text styles", StyleKind::Text),
                ("Effect styles", StyleKind::Effect),
            ])
            .unwrap();
        if self.click(button) {
            let styles = self.styles(Some(kind));
            if let Some(style) = self.dice.pick(&styles) {
                // Searched for, as the list runs past the popover.
                let document = self.rt.state.document.as_ref().unwrap();
                let name = document.style(style).unwrap().name.clone();
                enter(&mut self.rt, "style-search", &name);
                self.click(&format!("pick-{style}"));
            }
        }
    }

    /// Makes a style of the selection's fill, stroke, or text.
    fn make_style(&mut self) {
        let button = self
            .dice
            .pick(&[
                "Fill styles",
                "Stroke styles",
                "Text styles",
                "Effect styles",
            ])
            .unwrap();
        if self.click(button) && self.click("New style") {
            let name = format!("Made {}", self.done.len());
            self.note(format!("name {name}"));
            enter(&mut self.rt, "style-new-name", &name);
        }
    }

    /// Recolors, resizes, renames, or deletes a style of the file.
    fn edit_a_style(&mut self) {
        let styles = self.styles(None);
        let Some(guid) = self.dice.pick(&styles) else {
            return;
        };
        let change = self.dice.roll(4);
        let value = self.dice.roll(40);
        self.note(format!("edit style {guid} {change} {value}"));
        #[expect(clippy::cast_precision_loss, reason = "a small number")]
        let part = value as f32 / 40.0;
        self.rt.state.edit_style(true, guid, |style| match change {
            0 => style.name = format!("Renamed/{value}"),
            1 => style.removed = true,
            _ => {
                if let Some(entry) = style.paints.first_mut() {
                    entry.fill = Fill::Solid(Rgba([part, 1.0 - part, 0.5, 1.0]));
                }
                if let Some(text) = &mut style.text {
                    text.size = 8.0 + part * 40.0;
                }
                for (effect, shown) in &mut style.effects {
                    match effect {
                        Effect::DropShadow { shadow, .. } | Effect::InnerShadow(shadow) => {
                            shadow.radius = part * 30.0;
                        }
                        Effect::LayerBlur(radius) | Effect::BackgroundBlur(radius) => {
                            *radius = part * 30.0;
                        }
                    }
                    *shown = change == 2;
                }
            }
        });
        self.rt.invalidate();
        settle(&mut self.rt);
    }

    /// Fails on anything the window says that tells of a broken document rather than of
    /// something it does not do.
    fn healthy(&self) {
        let state = &self.rt.state;
        assert_eq!(state.error, None, "{}", self.story());
        let broken = [
            "cannot save",
            "Not saved",
            "not updated",
            "no such",
            "cannot be read",
            "does not hold",
            "holds layers its component does not",
            "Cannot detach",
        ];
        if let Some(notice) = &state.notice {
            assert!(
                !broken.iter().any(|sign| notice.contains(sign)),
                "{notice}\n{}",
                self.story()
            );
        }
    }

    /// Saves, and finds in the file what the window shows.
    fn save(&mut self) {
        press(&mut self.rt, Key::Escape);
        self.note("save");
        chord(&mut self.rt, 's', false, false);
        self.healthy();
        let path = self.rt.state.path.clone().unwrap();
        let mut read = Document::open(std::fs::read(&path).unwrap()).unwrap();
        for page in read.page_order() {
            read.load_page(page).unwrap();
        }
        let shown = self.rt.state.document.as_ref().unwrap();
        let differences = compare(shown, &read);
        assert!(
            differences.is_empty(),
            "the file differs: {differences:#?}\n{}",
            self.story()
        );
    }
}

#[test]
fn what_random_sessions_make_is_saved_and_undone_whole() {
    let original = {
        let mut document = Document::open(std::fs::read(FIXTURE).unwrap()).unwrap();
        for page in document.page_order() {
            document.load_page(page).unwrap();
        }
        document
    };
    for seed in SEEDS {
        let mut session = Session::new(seed);
        for step in 1..=STEPS {
            session.act();
            session.healthy();
            if step % EVERY == 0 {
                session.save();
            }
        }
        session.save();

        // Everything taken back, the design is as it was opened.
        session.note("undo everything");
        press(&mut session.rt, Key::Escape);
        let mut left = 4 * STEPS;
        loop {
            let before = session.rt.state.history.mark();
            if before == 0 || left == 0 {
                break;
            }
            undo(&mut session.rt);
            session.healthy();
            left -= 1;
        }
        session.save();
        let read = Document::open(std::fs::read(session.rt.state.path.clone().unwrap()).unwrap());
        let mut read = read.unwrap();
        for page in read.page_order() {
            read.load_page(page).unwrap();
        }
        let differences = compare(&original, &read);
        assert!(
            differences.is_empty(),
            "undone, the file differs: {differences:#?}\n{}",
            session.story()
        );
        // A session that fails leaves its file to be looked at.
        std::fs::remove_dir_all(session.rt.state.path.as_ref().unwrap().parent().unwrap()).unwrap();
    }
}
