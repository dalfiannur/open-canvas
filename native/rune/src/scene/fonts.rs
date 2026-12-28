//! The font a text layer is set in: the bundled Inter, a family installed on this machine, or a
//! face fetched from Google Fonts.

use std::collections::HashMap;

use open_pencil_native_model::text::Font;
use rune::Family;

use super::Builder;
use crate::webfonts::{Face, WebFonts};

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
            return Some(Family::Sans);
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
        self.fonts.web.family(&face).unwrap_or(Family::Sans)
    }
}
