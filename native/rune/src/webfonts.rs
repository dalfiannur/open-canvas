//! Fonts a document names that this machine does not have, from Google Fonts. Each face is asked
//! for once, read from the user's cache folder or downloaded off the UI thread, and registered
//! when the window is next woken.

use std::{
    collections::{HashMap, HashSet},
    fmt, fs,
    path::{Path, PathBuf},
    sync::mpsc::{Receiver, Sender, channel},
    time::Duration,
};

use rune::{Family, Waker};
use ureq::{
    Agent,
    tls::{RootCerts, TlsConfig, TlsProvider},
};

/// Google Fonts' stylesheet of a family. To a client it does not know as a browser it names
/// whole TrueType files, one per face, and needs no key.
const STYLESHEETS: &str = "https://fonts.googleapis.com/css2";
/// Where the files a stylesheet names are served from.
const FILES: &str = "https://fonts.gstatic.com/";
const TIMEOUT: Duration = Duration::from_secs(30);
/// The largest file taken for a font.
const LARGEST: u64 = 32 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Face {
    pub family: String,
    /// The CSS weight.
    pub weight: u16,
    pub italic: bool,
}

impl fmt::Display for Face {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let italic = if self.italic { " italic" } else { "" };
        write!(f, "{} {}{italic}", self.family, self.weight)
    }
}

type Loaded = Vec<(Face, Result<Vec<u8>, String>)>;

/// How faces reach the window once it can be woken.
struct Link {
    cache: Option<PathBuf>,
    download: bool,
    waker: Waker,
    sender: Sender<Loaded>,
    loaded: Receiver<Loaded>,
}

/// The faces fetched this session.
#[derive(Default)]
pub struct WebFonts {
    /// The family each registered face's file names itself.
    faces: HashMap<Face, Family>,
    asked: HashSet<Face>,
    /// None until connected, when nothing is fetched.
    link: Option<Link>,
}

impl WebFonts {
    /// Fetches faces from now on: from `cache`, and from Google Fonts where `download` allows.
    /// `waker` is called when some have arrived.
    pub fn connect(&mut self, cache: Option<PathBuf>, download: bool, waker: Waker) {
        let (sender, loaded) = channel();
        self.link = Some(Link {
            cache,
            download,
            waker,
            sender,
            loaded,
        });
    }

    /// Whether this very face is registered.
    #[must_use]
    pub fn has(&self, face: &Face) -> bool {
        self.faces.contains_key(face)
    }

    /// The registered family to set `face` in, another face of it standing in until it arrives.
    #[must_use]
    pub fn family(&self, face: &Face) -> Option<Family> {
        self.faces
            .get(face)
            .or_else(|| {
                self.faces
                    .iter()
                    .find(|(other, _)| other.family == face.family)
                    .map(|(_, family)| family)
            })
            .copied()
    }

    /// Asks for the faces not asked for yet.
    pub fn want(&mut self, faces: impl Iterator<Item = Face>) {
        let Some(link) = &self.link else {
            return;
        };
        let new: Vec<Face> = faces
            .filter(|face| self.asked.insert(face.clone()))
            .collect();
        if new.is_empty() {
            return;
        }
        let (cache, download) = (link.cache.clone(), link.download);
        let (sender, waker) = (link.sender.clone(), link.waker.clone());
        let started = rune::task::spawn_background("fonts", move || {
            let agent = download.then(agent);
            let loaded = new
                .into_iter()
                .map(|face| {
                    let bytes = load(&face, cache.as_deref(), agent.as_ref());
                    (face, bytes)
                })
                .collect();
            // The window is gone if this fails, and nothing waits for the fonts.
            if sender.send(loaded).is_ok() {
                waker();
            }
        });
        if let Err(error) = started {
            eprintln!("fonts: {error}");
        }
    }

    /// Registers what has arrived, and says whether any face did.
    pub fn receive(&mut self) -> bool {
        let Some(link) = &self.link else {
            return false;
        };
        let mut registered = false;
        for (face, bytes) in link.loaded.try_iter().flatten() {
            let family = bytes.and_then(|bytes| {
                rune::text::add_font(bytes)
                    .first()
                    .map(|name| Family::intern(name))
                    .ok_or_else(|| "not a font".to_owned())
            });
            match family {
                Ok(family) => {
                    self.faces.insert(face, family);
                    registered = true;
                }
                Err(error) => eprintln!("font {face}: {error}: set in Inter"),
            }
        }
        registered
    }
}

/// An HTTPS client over the system's TLS and certificates.
fn agent() -> Agent {
    Agent::config_builder()
        .timeout_global(Some(TIMEOUT))
        .https_only(true)
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .build()
        .into()
}

/// The face's file, from the cache or else downloaded and kept there.
fn load(face: &Face, cache: Option<&Path>, agent: Option<&Agent>) -> Result<Vec<u8>, String> {
    // The name comes from the document and goes into a path and an address.
    if !is_family_name(&face.family) {
        return Err("not a Google Fonts family name".to_owned());
    }
    let cached = cache.map(|folder| folder.join(file_name(face)));
    if let Some(bytes) = cached.as_deref().and_then(|path| fs::read(path).ok()) {
        return Ok(bytes);
    }
    let agent = agent.ok_or("not in the font cache, and downloads are off")?;
    let bytes = download(face, agent)?;
    if let Some(path) = cached
        && let Err(error) = keep(&path, &bytes)
    {
        eprintln!("font {face}: not cached: {error}");
    }
    Ok(bytes)
}

fn download(face: &Face, agent: &Agent) -> Result<Vec<u8>, String> {
    let family = face.family.replace(' ', "+");
    let exact = format!(
        "{STYLESHEETS}?family={family}:ital,wght@{},{}",
        u8::from(face.italic),
        face.weight
    );
    let text = |url: &str| agent.get(url).call()?.body_mut().read_to_string();
    let stylesheet = match text(&exact) {
        // A family without this weight or slant has its regular face.
        Err(ureq::Error::StatusCode(400)) => text(&format!("{STYLESHEETS}?family={family}")),
        answer => answer,
    }
    .map_err(|error| match error {
        ureq::Error::StatusCode(400) => "not on Google Fonts".to_owned(),
        error => error.to_string(),
    })?;
    let url = file_url(&stylesheet).ok_or("the stylesheet names no font file")?;
    agent
        .get(url)
        .call()
        .and_then(|mut response| {
            response
                .body_mut()
                .with_config()
                .limit(LARGEST)
                .read_to_vec()
        })
        .map_err(|error| error.to_string())
}

/// The first font file a stylesheet names, if Google Fonts serves it.
fn file_url(stylesheet: &str) -> Option<&str> {
    let (_, rest) = stylesheet.split_once("src: url(")?;
    let (url, _) = rest.split_once(')')?;
    url.starts_with(FILES).then_some(url)
}

fn is_family_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == ' ' || c == '-')
}

fn file_name(face: &Face) -> String {
    let italic = if face.italic { "i" } else { "" };
    format!("{}-{}{italic}.ttf", face.family, face.weight)
}

/// Writes a cached file whole: a half-written one would be read as the font.
fn keep(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let part = path.with_extension("part");
    fs::write(&part, bytes)?;
    fs::rename(part, path)
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, mpsc};

    use super::*;

    fn face(family: &str, weight: u16) -> Face {
        Face {
            family: family.into(),
            weight,
            italic: false,
        }
    }

    #[test]
    fn a_cached_face_is_registered_without_the_network_and_a_missing_one_is_not() {
        let cache = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/test-fonts");
        let cached = face("Cached Family", 700);
        keep(&cache.join(file_name(&cached)), crate::scene::INTER).unwrap();
        let (woken, wakes) = mpsc::channel();
        let mut fonts = WebFonts::default();
        fonts.connect(
            Some(cache),
            false,
            Arc::new(move || woken.send(()).unwrap()),
        );

        let absent = face("Absent Family", 400);
        fonts.want([cached.clone(), absent.clone()].into_iter());
        wakes.recv_timeout(Duration::from_secs(10)).unwrap();
        assert!(fonts.receive());
        assert!(fonts.has(&cached) && !fonts.has(&absent));
        // Another weight of the family is set in the face at hand meanwhile.
        assert_eq!(
            fonts.family(&face("Cached Family", 400)),
            fonts.family(&cached)
        );
        assert_eq!(fonts.family(&absent), None);

        // Neither is asked for again.
        fonts.want([cached, absent].into_iter());
        assert!(wakes.recv_timeout(Duration::from_millis(200)).is_err());
    }

    #[test]
    fn only_a_font_file_of_google_fonts_is_taken_from_a_stylesheet() {
        let file = "https://fonts.gstatic.com/s/roboto/v1/a.ttf";
        let sheet = format!("@font-face {{\n  src: url({file}) format('truetype');\n}}");
        assert_eq!(file_url(&sheet), Some(file));
        assert_eq!(file_url("src: url(https://example.com/a.ttf)"), None);
        assert!(!is_family_name("../../etc"));
        assert!(!is_family_name("Roboto&display=swap"));
        assert!(is_family_name("M PLUS 1p"));
    }
}
