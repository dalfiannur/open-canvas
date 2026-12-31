//! The pages: their list in the sidebar, one added, renamed, or deleted, and the shown one's
//! color.

use open_pencil_native_model::{document::Page, history::Property, paint::Rgba};
use rune::{El, Key, ScrollSpec, TextEdit, Tx, col, row, text_input};
use rune_kit_core::{Menu, MenuItem};

use super::{
    Editor,
    chrome::{Popup, words},
    inspector::Picked,
};

const ROW_HEIGHT: f32 = 32.0;
/// The most the list of pages takes before it scrolls.
const PAGES_HEIGHT: f32 = 160.0;
/// The field a page's name is typed in.
const NAME: &str = "page-name";

/// Figma's canvas where a page says no color of its own, dark or light.
const CANVAS: [Rgba; 2] = [
    Rgba([245.0 / 255.0, 245.0 / 255.0, 245.0 / 255.0, 1.0]),
    Rgba([30.0 / 255.0, 30.0 / 255.0, 30.0 / 255.0, 1.0]),
];

/// Whether a page is one to show: neither deleted nor a library's canvas.
pub(super) fn listed(page: &Page) -> bool {
    !page.internal && !page.removed
}

impl Editor {
    /// What the shown page's canvas is painted.
    pub(super) fn page_color(&self) -> Rgba {
        self.current_page()
            .and_then(|page| page.background)
            .unwrap_or(CANVAS[usize::from(self.dark.get())])
    }

    pub(super) fn open_page_picker(&mut self) {
        if matches!(self.inspector.picker, Some((Picked::Page, _))) {
            self.inspector.picker = None;
            return;
        }
        let color = self.page_color();
        self.show_color(Picked::Page, color);
    }

    pub(super) fn paint_page(&mut self, color: Rgba) {
        let Some(document) = &mut self.document else {
            return;
        };
        let value = Property::PageColor(Some(color));
        if self
            .history
            .set_page(&mut document.pages, self.page, &value)
        {
            self.edited();
        }
    }

    /// Adds a page after the others and shows it.
    pub(super) fn add_page(&mut self) {
        self.stop_writing();
        let Some(document) = &mut self.document else {
            return;
        };
        match document.add_page() {
            Ok(page) => {
                self.history.add_page(page);
                self.edited();
                self.show_page(page);
            }
            Err(refusal) => self.notice = Some(refusal.to_string()),
        }
    }

    /// Deletes a page with all it holds, or says why it cannot.
    fn delete_page(&mut self, page: usize) {
        self.chrome.popup = None;
        self.stop_writing();
        let Some(document) = &mut self.document else {
            return;
        };
        if let Err(refusal) = document.removable_page(page, &self.history) {
            self.notice = Some(refusal.to_string());
            return;
        }
        self.history.seal();
        if self
            .history
            .set_page(&mut document.pages, page, &Property::PageRemoved(true))
        {
            self.edited();
            self.leave_removed_page();
        }
    }

    /// Shows the page before a deleted one that is shown, or else the one after it.
    pub(super) fn leave_removed_page(&mut self) {
        let Some(document) = &self.document else {
            return;
        };
        if !document
            .pages
            .get(self.page)
            .is_some_and(|page| page.removed)
        {
            return;
        }
        let before = document.pages[..self.page].iter().rposition(listed);
        if let Some(page) = before.or_else(|| document.pages.iter().position(listed)) {
            self.show_page(page);
        }
    }

    /// Shows the page after the shown one, or the one before it.
    pub(super) fn turn_page(&mut self, forward: bool) {
        let Some(document) = &self.document else {
            return;
        };
        let found = if forward {
            let after = self.page + 1;
            document
                .pages
                .get(after..)
                .and_then(|pages| pages.iter().position(listed))
                .map(|at| after + at)
        } else {
            document.pages[..self.page].iter().rposition(listed)
        };
        if let Some(page) = found {
            self.show_page(page);
        }
    }

    /// Types another name for a page over the one it has.
    fn begin_page_rename(&mut self, page: usize, tx: &mut Tx) {
        self.chrome.popup = None;
        let Some(name) = self
            .document
            .as_ref()
            .and_then(|document| document.pages.get(page))
            .map(|page| page.name.clone())
        else {
            return;
        };
        let mut edit = TextEdit::new(name);
        edit.set_selection(0, edit.text.len());
        self.page_name = edit;
        self.renaming_page = Some(page);
        tx.focus(NAME, false);
    }

    /// Takes the typed name, unless it is empty.
    fn end_page_rename(&mut self) {
        let Some(page) = self.renaming_page.take() else {
            return;
        };
        let name = self.page_name.text.trim().to_owned();
        let Some(document) = &mut self.document else {
            return;
        };
        if name.is_empty() {
            return;
        }
        self.history.seal();
        if self
            .history
            .set_page(&mut document.pages, page, &Property::PageName(name))
        {
            self.edited();
        }
        self.history.seal();
    }

    pub(super) fn page_list(&self, overlays: &mut Vec<El>) -> El {
        let t = self.tokens();
        let mut list = col()
            .key("pages")
            .w_full()
            .max_h(PAGES_HEIGHT)
            .px(8.0)
            .pb(4.0)
            .scroll(ScrollSpec::default());
        let Some(document) = &self.document else {
            return list;
        };
        for (position, page) in document.pages.iter().enumerate() {
            if !listed(page) {
                continue;
            }
            let entry = row()
                .key(format!("page-{position}"))
                .w_full()
                .h(ROW_HEIGHT)
                .px(8.0)
                .radius(5.0)
                .center_y();
            if self.renaming_page == Some(position) {
                list = list.child(
                    entry.fill(t.field).child(
                        text_input(&self.page_name, self.kit().ty.ui_compact)
                            .key(NAME)
                            .color(t.text)
                            .w_full()
                            .on_edit(|editor: &mut Self| &mut editor.page_name)
                            .on_key_preview(|editor: &mut Self, event, tx| {
                                if event.key == Key::Escape {
                                    editor.renaming_page = None;
                                    tx.blur();
                                    return true;
                                }
                                false
                            })
                            .on_submit(|editor: &mut Self, tx| {
                                editor.end_page_rename();
                                tx.blur();
                            })
                            .on_focus_change(|editor: &mut Self, focused, _| {
                                if !focused {
                                    editor.end_page_rename();
                                }
                            }),
                    ),
                );
                continue;
            }
            let entry = entry
                .label(page.name.as_str())
                .on_press(move |editor: &mut Self| editor.show_page(position))
                .on_double_press(move |editor: &mut Self, tx: &mut Tx| {
                    editor.begin_page_rename(position, tx);
                })
                .on_secondary_press(move |editor: &mut Self, press, _| {
                    editor.chrome.menu_at = [press.x, press.y];
                    editor.chrome.popup = Some(Popup::Page(position));
                })
                .child(words(page.name.as_str(), t.text).truncate());
            let entry = if position == self.page {
                entry.fill(t.field)
            } else {
                entry.hover(t.hover)
            };
            list = list.child(entry);
        }
        if let Some(popup @ Popup::Page(position)) = self.chrome.popup {
            let [x, y] = self.chrome.menu_at;
            self.page_menu(position)
                .at(x, y)
                .on_close(move |editor: &mut Self| {
                    if editor.chrome.popup == Some(popup) {
                        editor.chrome.popup = None;
                    }
                })
                .build_overlay(&self.menu_kit, overlays);
        }
        list
    }

    /// What a right click on a page's row offers.
    fn page_menu(&self, position: usize) -> Menu {
        Menu::new("page-menu")
            .open(true)
            .min_width(160.0)
            .item(MenuItem::new("Rename").key("rename-page").on_select_tx(
                move |editor: &mut Self, tx| {
                    editor.begin_page_rename(position, tx);
                },
            ))
            .item(
                MenuItem::new("Delete")
                    .key("delete-page")
                    .on_select(move |editor: &mut Self| editor.delete_page(position)),
            )
    }
}
