//! The pages: their list in the sidebar, one added, renamed, or deleted, and the shown one's
//! color.

use open_pencil_native_model::{history::Property, paint::Rgba};
use rune::{
    DragPayload, El, Key, PayloadHover, PayloadHoverPhase, ScrollSpec, TextEdit, Tx, col, el, row,
    text_input,
};
use rune_kit_core::{Menu, MenuItem};

use super::{
    Editor,
    canvas::SELECTION,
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

/// The page a drag of its row carries.
#[derive(Debug, Clone, Copy)]
struct DraggedPage(usize);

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
        let order = document.page_order();
        let before = order
            .iter()
            .rev()
            .find(|&&page| document.comes_before(page, self.page));
        if let Some(&page) = before.or_else(|| order.first()) {
            self.show_page(page);
        }
    }

    /// Shows the page after the shown one, or the one before it.
    pub(super) fn turn_page(&mut self, forward: bool) {
        let Some(document) = &self.document else {
            return;
        };
        let order = document.page_order();
        let Some(at) = order.iter().position(|&page| page == self.page) else {
            return;
        };
        let to = if forward {
            order.get(at + 1)
        } else {
            at.checked_sub(1).and_then(|before| order.get(before))
        };
        if let Some(&page) = to {
            self.show_page(page);
        }
    }

    /// Adds a copy of a page after it and shows it, or says why it cannot.
    fn duplicate_page(&mut self, page: usize) {
        self.chrome.popup = None;
        self.stop_writing();
        let Some(document) = &mut self.document else {
            return;
        };
        self.history.seal();
        match document.duplicate_page(page) {
            Ok(copy) => {
                self.history.add_page(copy);
                self.edited();
                self.show_page(copy);
            }
            Err(refusal) => self.notice = Some(refusal.to_string()),
        }
    }

    /// Marks where a page dragged over the row of `page` would go: above or below it.
    fn hover_page(&mut self, page: usize, hover: &PayloadHover) {
        match hover.point() {
            Some(point) if hover.phase() != PayloadHoverPhase::Leave => {
                self.page_drop = Some((page, point.y > point.h / 2.0));
            }
            _ => {
                if self.page_drop.is_some_and(|(over, _)| over == page) {
                    self.page_drop = None;
                }
            }
        }
    }

    /// Moves the page a drag carries above or below the row of `page`, as one step.
    fn drop_page(&mut self, page: usize, payload: &DragPayload, below: bool) {
        self.page_drop = None;
        let Some(&DraggedPage(moved)) = payload.downcast_ref() else {
            return;
        };
        let Some(document) = &mut self.document else {
            return;
        };
        let order = document.page_order();
        let before = if below {
            order
                .iter()
                .position(|&at| at == page)
                .and_then(|at| order.get(at + 1).copied())
        } else {
            Some(page)
        };
        let moves = document.page_moves(moved, before);
        self.history.seal();
        if self.history.order_pages(&mut document.pages, moves) {
            self.edited();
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
        for position in document.page_order() {
            let page = &document.pages[position];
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
                .drag_payload(DraggedPage(position))
                .drag_preview_label(page.name.clone())
                .accepts_payload(|_: &Self, payload| {
                    payload.downcast_ref::<DraggedPage>().is_some()
                })
                .on_payload_hover(move |editor: &mut Self, hover, _| {
                    editor.hover_page(position, hover);
                })
                .on_payload_drop(move |editor: &mut Self, payload, point, _| {
                    editor.drop_page(position, payload, point.y > point.h / 2.0);
                })
                .on_secondary_press(move |editor: &mut Self, press, _| {
                    editor.chrome.menu_at = [press.x, press.y];
                    editor.chrome.popup = Some(Popup::Page(position));
                })
                .child(words(page.name.as_str(), t.text).truncate());
            let mut entry = if position == self.page {
                entry.fill(t.field)
            } else {
                entry.hover(t.hover)
            };
            if let Some((_, below)) = self.page_drop.filter(|&(over, _)| over == position) {
                let line = el().fill(SELECTION).w_full().h(2.0);
                let at = if below { ROW_HEIGHT - 2.0 } else { 0.0 };
                entry = entry.child(line.absolute(0.0, at));
            }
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
                MenuItem::new("Duplicate")
                    .key("duplicate-page")
                    .on_select(move |editor: &mut Self| editor.duplicate_page(position)),
            )
            .item(
                MenuItem::new("Delete")
                    .key("delete-page")
                    .on_select(move |editor: &mut Self| editor.delete_page(position)),
            )
    }
}
