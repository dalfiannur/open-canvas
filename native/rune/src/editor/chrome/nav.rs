//! The navigation bar: the main menu behind the logo, and the tabs of the left sidebar.

use rune::{El, Icon, TextStyle, col, el, icon, text};

use super::{Tab, rule};
use crate::editor::{Editor, icons};

pub(in crate::editor) const NAV_WIDTH: f32 = 48.0;

const TABS: [(&str, Tab, &Icon); 5] = [
    ("File", Tab::File, &icons::FILE),
    ("Agents", Tab::Agents, &icons::AGENTS),
    ("Assets", Tab::Assets, &icons::ASSETS),
    ("Tools", Tab::Tools, &icons::TOOLS),
    ("Variables", Tab::Variables, &icons::VARIABLES),
];

impl Editor {
    fn nav_tab(&self, (name, tab, glyph): (&'static str, Tab, &'static Icon)) -> El {
        let t = self.tokens();
        let on = self.chrome.tab == tab;
        let ink = if on { t.brand } else { t.muted };
        let mut square = col().size(28.0, 28.0).radius(6.0).center();
        if on {
            square = square.fill(t.toggled);
        }
        col()
            .key(format!("tab-{name}"))
            .w_full()
            .py(4.0)
            .gap(1.0)
            .center()
            .label(name)
            .on_press(move |editor: &mut Self| editor.chrome.tab = tab)
            .child(square.child(icon(glyph, 16.0).color(ink)))
            .child(
                text(name)
                    .font(TextStyle::new(9.0, 500.0).lh(12.0))
                    .color(if on { t.text } else { t.muted }),
            )
    }

    pub(in crate::editor) fn nav(&self, overlays: &mut Vec<El>) -> El {
        let t = self.tokens();
        let logo = col()
            .key("main-menu")
            .size(32.0, 32.0)
            .radius(6.0)
            .center()
            .hover(t.hover)
            .label("Main menu")
            .help("Main menu")
            .child(icon(&icons::LOGO, 20.0).color(t.text));
        let [file, agents, assets, tools, variables] = TABS;
        col()
            .w(NAV_WIDTH)
            .h_full()
            .py(8.0)
            .gap(2.0)
            .center()
            .child(self.main_menu(logo, overlays))
            .child(el().h(8.0))
            .child(self.nav_tab(file))
            .child(self.nav_tab(agents))
            .child(self.nav_tab(assets))
            .child(self.nav_tab(tools))
            .child(rule(t.border).w(24.0))
            .child(self.nav_tab(variables))
            .child(el().grow(1.0))
            .child(
                super::icon_button(self, &icons::HELP, "Help and resources", false)
                    .on_press(|editor: &mut Self| editor.soon("Help")),
            )
    }
}
