//! The font a text layer is set in: the bundled Inter, or a family installed on this machine.

use std::collections::HashMap;

use rune::Family;

use super::Builder;

/// The families a build has looked up, each once; none for one that is not installed.
#[derive(Default)]
pub(super) struct Fonts(HashMap<String, Option<Family>>);

impl Fonts {
    fn find(&mut self, name: &str) -> Option<Family> {
        // Inter is the bundled font, the same on every machine; a layer naming none gets it too.
        if name.is_empty() || name.eq_ignore_ascii_case("Inter") {
            return Some(Family::Sans);
        }
        if let Some(&found) = self.0.get(name) {
            return found;
        }
        let found = rune::text::installed_families()
            .iter()
            .any(|installed| installed.name().eq_ignore_ascii_case(name))
            .then(|| Family::intern(name));
        self.0.insert(name.to_owned(), found);
        found
    }
}

impl Builder<'_> {
    /// The family to set text naming `name` in, noting one this machine does not have.
    pub(super) fn family(&mut self, name: &str) -> Family {
        self.fonts.find(name).unwrap_or_else(|| {
            self.notes.missing_font(name);
            Family::Sans
        })
    }
}
