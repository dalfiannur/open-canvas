//! The Assets tab: the file's main components, each placed by a press or a drag to the canvas.

use rune::{El, ScrollSpec, col, icon, row};

use super::{rule, title, words};
use crate::editor::{Editor, components::CarriedComponent, icons};

const ROW_HEIGHT: f32 = 32.0;

impl Editor {
    pub(super) fn assets_tab(&self) -> El {
        let t = self.tokens();
        let components = self
            .document
            .as_ref()
            .map(|document| document.components(&self.history))
            .unwrap_or_default();
        if components.is_empty() {
            return self.empty_tab("Assets", "This file has no components yet.");
        }
        let mut list = col()
            .key("assets")
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .px(8.0)
            .py(4.0)
            .scroll(ScrollSpec::default());
        for component in components {
            let guid = component.guid;
            list = list.child(
                row()
                    .key(guid.to_string())
                    .w_full()
                    .h(ROW_HEIGHT)
                    .px(8.0)
                    .gap(8.0)
                    .radius(5.0)
                    .center_y()
                    .hover(t.hover)
                    .label(format!("Insert {}", component.name))
                    .on_press(move |editor: &mut Self, tx: &mut rune::Tx| {
                        editor.insert_component(guid, tx);
                    })
                    .drag_payload(CarriedComponent(guid))
                    .drag_preview_label(component.name.clone())
                    .child(icon(&icons::COMPONENT, 16.0).color(t.component))
                    .child(words(component.name, t.text).truncate()),
            );
        }
        col()
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .child(
                row()
                    .w_full()
                    .h(40.0)
                    .px(16.0)
                    .center_y()
                    .child(title("Local components", t.text)),
            )
            .child(rule(t.border))
            .child(list)
    }
}
