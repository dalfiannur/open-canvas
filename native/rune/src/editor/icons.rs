//! The interface's icons, drawn on a 16 point grid with hairline strokes.

use rune::Icon;

/// An icon of strokes and dots in the current color; `$body` holds its elements.
macro_rules! icons {
    ($($name:ident: $body:literal;)*) => {
        $(pub(super) static $name: Icon = Icon {
            name: concat!("op-", stringify!($name)),
            view: 16.0,
            body: $body,
        };)*
    };
}

icons! {
    // The navigation bar.
    LOGO: r#"<path d="M10.5 2.5l3 3-8 8-3.5.5.5-3.5z M9 4l3 3" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    FILE: r#"<path d="M4.5 2.5h5l3 3v8h-8z M9.5 2.5v3h3" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    AGENTS: r#"<path d="M8 2.5c.6 3.200 2.300 4.900 5.500 5.500-3.200.6-4.900 2.300-5.500 5.500-.6-3.200-2.300-4.900-5.500-5.500 3.200-.6 4.900-2.300 5.500-5.500z" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    ASSETS: r#"<circle cx="8" cy="8" r="5.5" stroke="currentColor" fill="none"/><path d="M8 5.500v5M5.500 8h5" stroke="currentColor"/>"#;
    TOOLS: r#"<path d="M2.500 5.500h11v8h-11z M6 5.500v-2h4v2 M2.500 8.500h11" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    VARIABLES: r#"<path d="M8 2.500l5 2.750v5.500L8 13.500l-5-2.750v-5.500z" stroke="currentColor" fill="none" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.500" stroke="currentColor" fill="none"/>"#;
    HELP: r#"<circle cx="8" cy="8" r="5.5" stroke="currentColor" fill="none"/><path d="M6.500 6.500a1.500 1.500 0 1 1 2.100 1.400c-.400.200-.6.500-.6.900v.400" stroke="currentColor" fill="none"/><circle cx="8" cy="11" r=".6" fill="currentColor"/>"#;

    // The toolbar.
    MOVE: r#"<path d="M3.500 3.500l9.500 3.700-4.100 1.700-1.700 4.100z" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    HAND: r#"<path d="M5.500 8.500v-4a1 1 0 0 1 2 0v3-4a1 1 0 0 1 2 0v4-3a1 1 0 0 1 2 0v4-2a1 1 0 0 1 2 0v3.500c0 2.500-1.800 4-4.200 4-1.800 0-2.800-.8-3.800-2.500l-2-3.200c-.500-1 .7-1.800 1.500-1l1.500 1.700" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    SCALE: r#"<path d="M9 3.500h3.500V7 M12.500 3.500L8 8 M7 3.500H3.500v9h9V9" stroke="currentColor" fill="none"/>"#;
    FRAME: r#"<path d="M5.500 2.500v11M10.500 2.500v11M2.500 5.500h11M2.500 10.500h11" stroke="currentColor"/>"#;
    SECTION: r#"<path d="M2.500 2.500h11v11h-11z M2.500 6.500h4v-4" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    SLICE: r#"<path d="M3 11l8-8 2 2-7 7z M3 11l-.5 2.500 3.500-1.500" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    RECTANGLE: r#"<rect x="3" y="3" width="10" height="10" rx="1" stroke="currentColor" fill="none"/>"#;
    LINE: r#"<path d="M3 13L13 3" stroke="currentColor" stroke-linecap="round"/>"#;
    ARROW: r#"<path d="M3 13L12.500 3.500 M7 3.500h5.500V9" stroke="currentColor" fill="none" stroke-linecap="round"/>"#;
    ELLIPSE: r#"<circle cx="8" cy="8" r="5.5" stroke="currentColor" fill="none"/>"#;
    POLYGON: r#"<path d="M8 3l5.500 9.500h-11z" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    STAR: r#"<path d="M8 2l1.700 3.900 4.200.4-3.200 2.800 1 4.200L8 11.100l-3.700 2.200 1-4.200-3.200-2.800 4.200-.4z" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    IMAGE: r#"<rect x="2.500" y="2.500" width="11" height="11" rx="1" stroke="currentColor" fill="none"/><path d="M2.500 11l3.500-3.500 3 3 2-2 2.500 2.500" stroke="currentColor" fill="none"/><circle cx="10" cy="6" r="1" fill="currentColor"/>"#;
    PEN: r#"<path d="M3 3l7 1.500 2.500 5-3 3-5-2.500z M3 3l4.500 4.500 M9.500 12.500l1 1 3-3-1-1" stroke="currentColor" fill="none" stroke-linejoin="round"/><circle cx="8" cy="8" r="1" stroke="currentColor" fill="none"/>"#;
    PENCIL: r#"<path d="M10.500 2.500l3 3-8 8H2.500v-3z M9 4l3 3" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    TEXT: r#"<path d="M3 5V3.500h10V5 M8 3.500v9 M6 12.500h4" stroke="currentColor" fill="none"/>"#;
    COMMENT: r#"<path d="M8 2.500a5.500 5.500 0 1 1 0 11H2.500V8A5.500 5.500 0 0 1 8 2.500z" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    ACTIONS: r#"<path d="M6.500 4c.4 2.600 1.900 4.100 4.500 4.500-2.600.4-4.100 1.900-4.500 4.500-.4-2.600-1.900-4.100-4.500-4.500C4.600 8.100 6.100 6.600 6.500 4z M11.500 11v3M10 12.500h3" stroke="currentColor" fill="none" stroke-linejoin="round"/><circle cx="12" cy="4" r="1.500" stroke="currentColor" fill="none"/>"#;
    DEV: r#"<path d="M5 4.500L1.500 8 5 11.500 M11 4.500L14.500 8 11 11.500 M9.500 3.500l-3 9" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    CHEVRON: r#"<path d="M5.500 6.750L8 9.250l2.500-2.500" stroke="currentColor" fill="none"/>"#;
    CHEVRON_RIGHT: r#"<path d="M6.750 5.500L9.250 8l-2.500 2.500" stroke="currentColor" fill="none"/>"#;

    // Layers.
    GROUP: r#"<path d="M2.500 4.500v-2h2 M7 2.500h2 M11.500 2.500h2v2 M13.500 7v2 M13.500 11.500v2h-2 M9 13.500H7 M4.500 13.500h-2v-2 M2.500 9V7" stroke="currentColor" fill="none"/>"#;
    COMPONENT: r#"<path d="M8 1.500L10 3.500 8 5.500 6 3.500z M12.500 6l2 2-2 2-2-2z M8 10.500l2 2-2 2-2-2z M3.500 6l2 2-2 2-2-2z" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    INSTANCE: r#"<path d="M8 2.500L13.500 8 8 13.500 2.500 8z" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    DETACH: r#"<path d="M8 2.500L13.500 8 8 13.500 2.500 8z M2.500 2.500l11 11" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    VECTOR: r#"<path d="M3.500 12.500C4 7 7 4 12.500 3.500" stroke="currentColor" fill="none"/><rect x="2" y="11" width="3" height="3" stroke="currentColor" fill="none"/><rect x="11" y="2" width="3" height="3" stroke="currentColor" fill="none"/>"#;
    SQUARES: r#"<path d="M2.500 2.500h11v11h-11z M6.200 2.500v11 M9.800 2.500v11 M2.500 6.200h11 M2.500 9.800h11" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    ROWS: r#"<rect x="3" y="3.500" width="10" height="3.500" rx=".5" stroke="currentColor" fill="none"/><rect x="3" y="9" width="10" height="3.500" rx=".5" stroke="currentColor" fill="none"/>"#;
    COLUMNS: r#"<rect x="3.500" y="3" width="3.500" height="10" rx=".5" stroke="currentColor" fill="none"/><rect x="9" y="3" width="3.500" height="10" rx=".5" stroke="currentColor" fill="none"/>"#;
    UNION: r#"<path d="M2 2h8v4h4v8H6v-4H2z" fill="currentColor"/>"#;
    SUBTRACT: r#"<path d="M2 2h8v4H6v4H2z" fill="currentColor"/><path d="M6.500 6.500h7v7h-7z" stroke="currentColor" fill="none"/>"#;
    INTERSECT: r#"<path d="M6 6h4v4H6z" fill="currentColor"/><path d="M2.500 2.500h7v7h-7z M6.500 6.500h7v7h-7z" stroke="currentColor" fill="none"/>"#;
    EXCLUDE: r#"<path d="M2 2h8v4H6v4H2z" fill="currentColor"/><path d="M10 6h4v8H6v-4h4z" fill="currentColor"/>"#;

    // Panels.
    SIDEBAR: r#"<rect x="2.500" y="3" width="11" height="10" rx="1.500" stroke="currentColor" fill="none"/><path d="M6.500 3v10" stroke="currentColor"/>"#;
    SEARCH: r#"<circle cx="7" cy="7" r="4" stroke="currentColor" fill="none"/><path d="M10 10l3.500 3.500" stroke="currentColor"/>"#;
    PLUS: r#"<path d="M8 3.500v9M3.500 8h9" stroke="currentColor"/>"#;
    UNLINK: r#"<path d="M7 4.500l1-1a2.500 2.500 0 013.500 3.500l-1 1M9 11.500l-1 1a2.500 2.500 0 01-3.500-3.500l1-1M3 5l2 .500M5 3l.500 2M13 11l-2-.500M11 13l-.500-2" stroke="currentColor" fill="none"/>"#;
    PROPERTY: r#"<rect x="2.500" y="5" width="11" height="6" rx="3" stroke="currentColor" fill="none"/><circle cx="10.500" cy="8" r="1.500" fill="currentColor"/>"#;
    ADD_VARIANT: r#"<path d="M6 1.500L10.500 6 6 10.500 1.500 6z" stroke="currentColor" fill="none" stroke-linejoin="round"/><path d="M11.500 9v5M9 11.500h5" stroke="currentColor"/>"#;
    MINUS: r#"<path d="M3.500 8h9" stroke="currentColor"/>"#;
    EYE: r#"<path d="M2 8s2-3.500 6-3.500S14 8 14 8s-2 3.500-6 3.500S2 8 2 8z" stroke="currentColor" fill="none"/><circle cx="8" cy="8" r="1.500" stroke="currentColor" fill="none"/>"#;
    EYE_OFF: r#"<path d="M2 7c1 1.800 3 3 6 3s5-1.200 6-3 M4.500 9.200L3.500 11 M8 10v2 M11.500 9.200l1 1.800" stroke="currentColor" fill="none"/>"#;
    COLLAPSE: r#"<path d="M3 4.500h10M6 8h7M6 11.500h7" stroke="currentColor"/>"#;
    MORE: r#"<circle cx="3.500" cy="8" r="1" fill="currentColor"/><circle cx="8" cy="8" r="1" fill="currentColor"/><circle cx="12.500" cy="8" r="1" fill="currentColor"/>"#;
    PLAY: r#"<path d="M4.500 3l8.500 5-8.500 5z" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    MASKED: r#"<path d="M5 2.500v8.500h7 M9.500 8.500L12 11l-2.500 2.500" stroke="currentColor" fill="none"/>"#;
    MASK: r#"<circle cx="9" cy="7" r="4.500" stroke="currentColor" fill="none"/><path d="M4 7.500H2.500v6h6V12" stroke="currentColor" fill="none" stroke-dasharray="1.500 1"/>"#;
    CODE: r#"<path d="M5.500 4.500L2 8l3.500 3.500 M10.500 4.500L14 8l-3.500 3.500" stroke="currentColor" fill="none"/>"#;
    STYLES: r#"<circle cx="5" cy="5" r="1.600" stroke="currentColor" fill="none"/><circle cx="11" cy="5" r="1.600" stroke="currentColor" fill="none"/><circle cx="5" cy="11" r="1.600" stroke="currentColor" fill="none"/><circle cx="11" cy="11" r="1.600" stroke="currentColor" fill="none"/>"#;

    // Position.
    ALIGN_LEFT: r#"<path d="M3.500 2.500v11" stroke="currentColor"/><path d="M5 5h8v2H5z M5 9h5v2H5z" fill="currentColor"/>"#;
    ALIGN_CENTER: r#"<path d="M8 2.500v11" stroke="currentColor"/><path d="M4 5h8v2H4z M5.500 9h5v2h-5z" fill="currentColor"/>"#;
    ALIGN_RIGHT: r#"<path d="M12.500 2.500v11" stroke="currentColor"/><path d="M3 5h8v2H3z M6 9h5v2H6z" fill="currentColor"/>"#;
    ALIGN_TOP: r#"<path d="M2.500 3.500h11" stroke="currentColor"/><path d="M5 5h2v8H5z M9 5h2v5H9z" fill="currentColor"/>"#;
    ALIGN_MIDDLE: r#"<path d="M2.500 8h11" stroke="currentColor"/><path d="M5 4h2v8H5z M9 5.500h2v5H9z" fill="currentColor"/>"#;
    ALIGN_BOTTOM: r#"<path d="M2.500 12.500h11" stroke="currentColor"/><path d="M5 3h2v8H5z M9 6h2v5H9z" fill="currentColor"/>"#;
    ANGLE: r#"<path d="M3.500 3.500v9h9 M3.500 8a4.500 4.500 0 0 1 4.500 4.500" stroke="currentColor" fill="none"/>"#;
    FLIP_H: r#"<path d="M8 2.500v11 M6 5L2.500 11H6z M10 5l3.500 6H10z" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    FLIP_V: r#"<path d="M2.500 8h11 M5 6l6-3.500V6z M5 10l6 3.500V10z" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    ROTATE: r#"<path d="M8 6.500l3.500 3.500L8 13.500 4.500 10z M5 4.500c2-2.500 6-2 7 1 M12.500 3v2.700H9.800" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    CONSTRAINTS: r#"<path d="M5.500 2.500h5 M5.500 13.500h5 M2.500 5.500v5 M13.500 5.500v5 M8 5.500v5 M5.500 8h5" stroke="currentColor" fill="none"/>"#;
    ABSOLUTE: r#"<path d="M3 5.500V3h2.500 M10.500 3H13v2.500 M13 10.500V13h-2.500 M5.500 13H3v-2.500" stroke="currentColor" fill="none"/><rect x="6" y="6" width="4" height="4" stroke="currentColor" fill="none"/>"#;

    // Layout and appearance.
    RESIZE_TO_FIT: r#"<path d="M3 3l3.500 3.500M6.500 3.500v3h-3 M13 3L9.500 6.500M9.500 3.500v3h3 M3 13l3.500-3.500M3.500 9.500h3v3 M13 13L9.500 9.500M12.500 9.500h-3v3" stroke="currentColor" fill="none"/>"#;
    AUTO_LAYOUT: r#"<rect x="2.500" y="2.500" width="4" height="11" rx=".5" stroke="currentColor" fill="none"/><rect x="9" y="2.500" width="4" height="4" rx=".5" stroke="currentColor" fill="none"/><path d="M11 9v5M8.500 11.500h5" stroke="currentColor"/>"#;
    FLOW_RIGHT: r#"<path d="M3 8h10 M9.500 4.500L13 8l-3.500 3.500" stroke="currentColor" fill="none"/>"#;
    FLOW_DOWN: r#"<path d="M8 3v10 M4.500 9.500L8 13l3.500-3.500" stroke="currentColor" fill="none"/>"#;
    WRAP: r#"<path d="M3 4.500h8a2.500 2.500 0 0 1 0 5H5 M7 7.500l-2 2 2 2" stroke="currentColor" fill="none"/>"#;
    LINK: r#"<path d="M6 6.500V5a2 2 0 0 1 4 0v1.500 M6 9.500V11a2 2 0 0 0 4 0V9.500" stroke="currentColor" fill="none" stroke-linecap="round"/>"#;
    OPACITY: r#"<rect x="3" y="3" width="10" height="10" rx="2" stroke="currentColor" fill="none"/><path d="M10 6h.01M10 10h.01M8 8h.01M10 8h.01M8 10h.01M6 10h.01" stroke="currentColor" stroke-linecap="round" stroke-width="1.400"/>"#;
    RADIUS: r#"<path d="M3.500 13V8a4.500 4.500 0 0 1 4.500-4.500h5" stroke="currentColor" fill="none"/>"#;
    CORNERS: r#"<path d="M3 6V4a1 1 0 0 1 1-1h2 M10 3h2a1 1 0 0 1 1 1v2 M13 10v2a1 1 0 0 1-1 1h-2 M6 13H4a1 1 0 0 1-1-1v-2" stroke="currentColor" fill="none"/>"#;
    DROPLET: r#"<path d="M8 2.500s4 4.500 4 7a4 4 0 0 1-8 0c0-2.500 4-7 4-7z" stroke="currentColor" fill="none" stroke-linejoin="round"/>"#;
    PADDING_H: r#"<path d="M3.500 3v10 M12.500 3v10" stroke="currentColor"/><rect x="6.500" y="6" width="3" height="4" stroke="currentColor" fill="none"/>"#;
    PADDING_V: r#"<path d="M3 3.500h10 M3 12.500h10" stroke="currentColor"/><rect x="6" y="6.500" width="4" height="3" stroke="currentColor" fill="none"/>"#;
    GAP: r#"<path d="M3.500 3v10 M12.500 3v10 M8 5v6" stroke="currentColor"/>"#;
    SIDES: r#"<path d="M5 2.500h6 M5 13.500h6 M2.500 5v6 M13.500 5v6" stroke="currentColor"/>"#;

    // Typography.
    LINE_HEIGHT: r#"<path d="M3 3h10 M3 13h10 M5.500 10.500L8 5l2.500 5.500 M6.500 9h3" stroke="currentColor" fill="none"/>"#;
    LETTER_SPACING: r#"<path d="M3 3v10 M13 3v10 M5.500 11L8 5l2.500 6 M6.500 9h3" stroke="currentColor" fill="none"/>"#;
    TEXT_LEFT: r#"<path d="M3 4h10 M3 8h6 M3 12h8" stroke="currentColor"/>"#;
    TEXT_CENTER: r#"<path d="M3 4h10 M5 8h6 M4 12h8" stroke="currentColor"/>"#;
    TEXT_RIGHT: r#"<path d="M3 4h10 M7 8h6 M5 12h8" stroke="currentColor"/>"#;
    TEXT_TOP: r#"<path d="M3 3.500h10 M8 13V6.500 M5.500 9L8 6.500 10.500 9" stroke="currentColor" fill="none"/>"#;
    TEXT_MIDDLE: r#"<path d="M3 8h10 M8 2v4 M6 4l2 2 2-2 M8 14v-4 M6 12l2-2 2 2" stroke="currentColor" fill="none"/>"#;
    TEXT_BOTTOM: r#"<path d="M3 12.500h10 M8 3v6.500 M5.500 7L8 9.500 10.500 7" stroke="currentColor" fill="none"/>"#;
}
