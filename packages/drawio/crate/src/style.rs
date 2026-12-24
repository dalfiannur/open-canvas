//! A `style` string as its names and pairs, and back as draw.io writes it. The TypeScript side
//! keeps the same functions in `packages/drawio/src/style.ts` for the importers that read styles
//! cell by cell; a change here is made there too.

use crate::model::Style;
use crate::pairs::Pairs;

/// A `style` string as its style names and its pairs.
pub fn parse_style(style: &str) -> Style {
    let mut result = Style {
        names: Vec::new(),
        values: Pairs::default(),
    };
    for part in style.split(';') {
        let text = part.trim();
        if text.is_empty() {
            continue;
        }
        match text.split_once('=') {
            Some((key, value)) => result.values.set(key, value),
            None => result.names.push(text.to_owned()),
        }
    }
    result
}

/// A style as draw.io writes it: its names, then `key=value;` pairs, in order.
pub fn format_style(style: &Style) -> String {
    let mut text = String::new();
    for name in &style.names {
        text.push_str(name);
        text.push(';');
    }
    for (key, value) in style.values.iter() {
        text.push_str(key);
        text.push('=');
        text.push_str(value);
        text.push(';');
    }
    text
}

/// Whether the style turns `key` on, as `key=1` does.
pub fn style_flag(style: &Style, key: &str) -> bool {
    style.values.get(key) == Some("1")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_names_from_pairs_and_formats_them_back() {
        let style = parse_style("ellipse; whiteSpace=wrap;;html=1;label=a=b");
        assert_eq!(style.names, ["ellipse"]);
        assert_eq!(style.values.get("label"), Some("a=b"));
        assert_eq!(
            format_style(&style),
            "ellipse;whiteSpace=wrap;html=1;label=a=b;"
        );
        assert!(style_flag(&style, "html"));
        assert!(!style_flag(&style, "whiteSpace"));
    }
}
