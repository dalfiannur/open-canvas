//! Parsing `opencanvas://` links into what the app should open or join.

use url::Url;

#[derive(Debug, PartialEq, Eq)]
pub struct DeepLinkOpen {
    pub file: String,
    pub node: Option<String>,
}

/// A collaboration room to open, from `opencanvas://join?room=<id>`.
#[derive(Debug, PartialEq, Eq)]
pub struct DeepLinkJoin {
    pub room: String,
}

#[derive(Debug, PartialEq, Eq)]
pub enum DeepLink {
    Open(DeepLinkOpen),
    Join(DeepLinkJoin),
}

#[derive(Debug, PartialEq, Eq)]
pub enum DeepLinkError {
    UnknownAction(String),
    MissingFile,
    AbsolutePath,
    ParentSegment,
    BadExtension,
    BadRoom,
}

/// Room IDs are 32 lowercase base36 characters (`ROOM_ID_LENGTH` and `ROOM_ID_CHARS` in
/// `src/constants.ts`); anything else is refused before it reaches the frontend.
const ROOM_ID_LENGTH: usize = 32;

fn is_room_id(room: &str) -> bool {
    room.len() == ROOM_ID_LENGTH
        && room
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
}

/// Whether a URL is one of the app's own links. On macOS the deep-link plugin also reports the
/// `file://` URLs of opened documents.
pub fn is_app_link(url: &Url) -> bool {
    url.scheme() == "opencanvas"
}

pub fn parse_deep_link(url: &Url) -> Result<DeepLink, DeepLinkError> {
    // opencanvas://<action>?…  → host is the action.
    match url.host_str().unwrap_or("") {
        "open" => parse_open_url(url).map(DeepLink::Open),
        "join" => parse_join_url(url).map(DeepLink::Join),
        action => Err(DeepLinkError::UnknownAction(action.to_string())),
    }
}

fn parse_join_url(url: &Url) -> Result<DeepLinkJoin, DeepLinkError> {
    let room = url
        .query_pairs()
        .find(|(key, _)| key == "room")
        .map(|(_, value)| value.into_owned())
        .filter(|room| is_room_id(room))
        .ok_or(DeepLinkError::BadRoom)?;
    Ok(DeepLinkJoin { room })
}

pub fn parse_open_url(url: &Url) -> Result<DeepLinkOpen, DeepLinkError> {
    let action = url.host_str().unwrap_or("");
    if action != "open" {
        return Err(DeepLinkError::UnknownAction(action.to_string()));
    }
    let mut file = None;
    let mut node = None;
    for (k, v) in url.query_pairs() {
        match k.as_ref() {
            "file" => file = Some(v.into_owned()),
            "node" => node = Some(v.into_owned()),
            _ => {}
        }
    }
    let file = file
        .filter(|f| !f.is_empty())
        .ok_or(DeepLinkError::MissingFile)?;
    let is_windows_abs = file.len() > 1 && file.as_bytes()[1] == b':';
    if file.starts_with('/') || file.starts_with('\\') || is_windows_abs {
        return Err(DeepLinkError::AbsolutePath);
    }
    // `.` is refused here as well as in `paths::path_ends_with_segments`: a link that carried one
    // would be queued and then could never match an open tab or a picked file.
    if file.split(['/', '\\']).any(|seg| seg == ".." || seg == ".") {
        return Err(DeepLinkError::ParentSegment);
    }
    let lower = file.to_ascii_lowercase();
    if !(lower.ends_with(".pen") || lower.ends_with(".fig")) {
        return Err(DeepLinkError::BadExtension);
    }
    Ok(DeepLinkOpen {
        file,
        node: node.filter(|n| !n.is_empty()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_only_the_apps_own_scheme() {
        assert!(is_app_link(
            &Url::parse("opencanvas://join?room=x").unwrap()
        ));
        assert!(!is_app_link(
            &Url::parse("openpencil://join?room=x").unwrap()
        ));
        assert!(!is_app_link(&Url::parse("file:///tmp/a.fig").unwrap()));
    }

    fn parse(s: &str) -> Result<DeepLinkOpen, DeepLinkError> {
        parse_open_url(&Url::parse(s).unwrap())
    }

    #[test]
    fn open_with_file_and_node() {
        assert_eq!(
            parse("opencanvas://open?file=web%2Fdesign%2Fhikyo.pen&node=Button%2FPrimary"),
            Ok(DeepLinkOpen {
                file: "web/design/hikyo.pen".into(),
                node: Some("Button/Primary".into())
            })
        );
    }

    #[test]
    fn node_is_optional() {
        assert_eq!(parse("opencanvas://open?file=a.pen").unwrap().node, None);
    }

    const ROOM: &str = "abcdefghijklmnopqrstuvwxyz012345";

    #[test]
    fn join_with_room() {
        assert_eq!(
            parse_deep_link(&Url::parse(&format!("opencanvas://join?room={ROOM}")).unwrap()),
            Ok(DeepLink::Join(DeepLinkJoin { room: ROOM.into() }))
        );
    }

    #[test]
    fn join_refuses_a_room_that_is_not_a_room_id() {
        for url in [
            "opencanvas://join".to_string(),
            "opencanvas://join?room=".to_string(),
            "opencanvas://join?room=short".to_string(),
            format!("opencanvas://join?room={}", ROOM.to_uppercase()),
            format!("opencanvas://join?room={ROOM}x"),
            format!("opencanvas://join?room={}%2F", &ROOM[..31]),
        ] {
            assert_eq!(
                parse_deep_link(&Url::parse(&url).unwrap()),
                Err(DeepLinkError::BadRoom),
                "{url}"
            );
        }
    }

    #[test]
    fn deep_link_routes_open_and_refuses_other_actions() {
        assert!(matches!(
            parse_deep_link(&Url::parse("opencanvas://open?file=a.pen").unwrap()),
            Ok(DeepLink::Open(_))
        ));
        assert_eq!(
            parse_deep_link(&Url::parse("opencanvas://export?file=a.pen").unwrap()),
            Err(DeepLinkError::UnknownAction("export".into()))
        );
    }

    #[test]
    fn unknown_action() {
        assert_eq!(
            parse("opencanvas://export?file=a.pen"),
            Err(DeepLinkError::UnknownAction("export".into()))
        );
    }

    #[test]
    fn missing_file() {
        assert_eq!(parse("opencanvas://open"), Err(DeepLinkError::MissingFile));
    }

    #[test]
    fn dot_segment_refused() {
        // The matcher refuses `.` too, so accepting it here would queue a link that can
        // never resolve against an open tab or a picked file.
        assert_eq!(
            parse("opencanvas://open?file=web%2F.%2Fdesign.pen"),
            Err(DeepLinkError::ParentSegment)
        );
    }

    #[test]
    fn absolute_refused() {
        assert_eq!(
            parse("opencanvas://open?file=%2FUsers%2Fx%2Fa.pen"),
            Err(DeepLinkError::AbsolutePath)
        );
        assert_eq!(
            parse("opencanvas://open?file=C%3A%5Cx%5Ca.pen"),
            Err(DeepLinkError::AbsolutePath)
        );
    }

    #[test]
    fn parent_segment_refused() {
        assert_eq!(
            parse("opencanvas://open?file=..%2Fa.pen"),
            Err(DeepLinkError::ParentSegment)
        );
        // The dots themselves percent-encoded: decoding happens before the check.
        assert_eq!(
            parse("opencanvas://open?file=%2E%2E%2Fa.pen"),
            Err(DeepLinkError::ParentSegment)
        );
    }

    #[test]
    fn extension_checked() {
        assert_eq!(
            parse("opencanvas://open?file=a.txt"),
            Err(DeepLinkError::BadExtension)
        );
        assert!(parse("opencanvas://open?file=a.fig").is_ok());
    }
}
