//! The top of the right sidebar: who is here, presenting and sharing, the Design and Prototype
//! tabs, and the zoom.

use rune::{Color, El, col, el, icon, row};
use rune_kit_core::Placement;

use super::{Popup, icon_button, menu::Command, rule, title, words};
use crate::editor::{Editor, icons};

impl Editor {
    fn sidebar_tab(&self, name: &'static str, prototype: bool) -> El {
        let t = self.tokens();
        let on = self.chrome.prototype == prototype;
        let tab = row()
            .key(format!("right-{name}"))
            .h(24.0)
            .px(8.0)
            .radius(5.0)
            .center_y()
            .label(name)
            .on_press(move |editor: &mut Self| editor.chrome.prototype = prototype);
        if on {
            tab.fill(t.field).child(title(name, t.text))
        } else {
            tab.hover(t.hover).child(words(name, t.muted))
        }
    }

    pub(in crate::editor) fn topbar(&self, overlays: &mut Vec<El>) -> El {
        let t = self.tokens();
        let avatar = col()
            .key("avatar")
            .size(24.0, 24.0)
            .radius(12.0)
            .center()
            .fill(Color::srgb(0xff_cd29))
            .label("Account")
            .on_press(|editor: &mut Self| editor.soon("Multiplayer"))
            .child(words("O", Color::BLACK));
        let present = icon_button(self, &icons::PLAY, "Present", false)
            .on_press(|editor: &mut Self| editor.soon("Presenting"));
        let share = row()
            .key("Share")
            .h(32.0)
            .px(12.0)
            .radius(5.0)
            .center()
            .fill(t.brand)
            .label("Share")
            .on_press(|editor: &mut Self| editor.soon("Sharing"))
            .child(title("Share", Color::WHITE));
        let zoom = row()
            .key("zoom")
            .h(24.0)
            .px(4.0)
            .gap(2.0)
            .radius(5.0)
            .center_y()
            .hover(t.hover)
            .label("Zoom and view options")
            .child(words(format!("{:.0}%", self.view.zoom * 100.0), t.text))
            .child(icon(&icons::CHEVRON, 14.0).color(t.muted));
        let views = [
            (("Zoom in", "Ctrl++", Command::ZoomIn), None),
            (("Zoom out", "Ctrl+\u{2212}", Command::ZoomOut), None),
            (("Zoom to fit", "Shift+1", Command::ZoomFit), None),
            (("Zoom to 100%", "Ctrl+0", Command::ZoomActual), None),
            (("", "", Command::Soon("")), None),
            (("Pixel preview", "", Command::Soon("Pixel preview")), None),
            (
                ("Property labels", "", Command::Soon("Property labels")),
                None,
            ),
        ];
        col()
            .w_full()
            .child(
                row()
                    .w_full()
                    .h(48.0)
                    .px(12.0)
                    .gap(8.0)
                    .center_y()
                    .child(avatar)
                    .child(el().grow(1.0))
                    .child(present)
                    .child(share),
            )
            .child(
                row()
                    .w_full()
                    .h(40.0)
                    .px(8.0)
                    .gap(4.0)
                    .center_y()
                    .child(self.sidebar_tab("Design", false))
                    .child(self.sidebar_tab("Prototype", true))
                    .child(el().grow(1.0))
                    .child(self.dropdown(
                        Popup::Zoom,
                        zoom,
                        &views,
                        Placement::BottomEnd,
                        overlays,
                    )),
            )
            .child(rule(t.border))
    }
}
