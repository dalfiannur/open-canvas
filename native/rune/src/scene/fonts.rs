//! The font a text layer is set in: the bundled Inter, a family installed on this machine, or a
//! face fetched from Google Fonts.

use std::{collections::HashMap, sync::LazyLock};

use open_pencil_native_model::text::Font;
use rune::Family;

use super::{Builder, INTER};
use crate::webfonts::{Face, WebFonts};

/// The bundled Inter, by the name it carries: asked for as "Inter" or as the window's own font,
/// one installed on the machine would stand in for it. It is registered for the whole process,
/// as a page is built and measured before the window has its fonts.
fn bundled_inter() -> Family {
    static BUNDLED: LazyLock<Family> = LazyLock::new(|| {
        rune::text::add_font(INTER)
            .first()
            .map_or(Family::Sans, |name| Family::intern(name))
    });
    *BUNDLED
}

/// The fonts one build draws from.
pub(super) struct Fonts<'a> {
    web: &'a WebFonts,
    /// The families looked up among the installed ones, each once; none for one that is not.
    installed: HashMap<String, Option<Family>>,
}

impl<'a> Fonts<'a> {
    pub(super) fn new(web: &'a WebFonts) -> Self {
        Self {
            web,
            installed: HashMap::new(),
        }
    }

    fn installed(&mut self, name: &str) -> Option<Family> {
        // Inter is the bundled font, the same on every machine; a layer naming none gets it too.
        if name.is_empty() || name.eq_ignore_ascii_case("Inter") {
            return Some(bundled_inter());
        }
        if let Some(&found) = self.installed.get(name) {
            return found;
        }
        let found = rune::text::installed_families()
            .iter()
            .any(|installed| installed.name().eq_ignore_ascii_case(name))
            .then(|| Family::intern(name));
        self.installed.insert(name.to_owned(), found);
        found
    }
}

impl Builder<'_> {
    /// The family to set text in `font` in, noting a face that has to be fetched.
    pub(super) fn family(&mut self, font: &Font) -> Family {
        if let Some(family) = self.fonts.installed(&font.family) {
            return family;
        }
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "a CSS weight is 1 to 1000"
        )]
        let face = Face {
            family: font.family.clone(),
            weight: font.weight as u16,
            italic: font.italic,
        };
        if !self.fonts.web.has(&face) {
            self.notes.missing_font(&face);
        }
        self.fonts.web.family(&face).unwrap_or_else(bundled_inter)
    }
}
