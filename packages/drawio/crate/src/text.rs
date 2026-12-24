//! The text rules the format leans on, as JavaScript applies them where the TypeScript reader
//! and writer did: percent decoding, `parseFloat`, the shortest number `String` writes, and
//! Base64 as `js-base64` takes it.

/// What a `%` escape run decodes to when it is UTF-8, else `None`.
fn decode_escapes(run: &str) -> Option<String> {
    let bytes = (0..run.len())
        .step_by(3)
        .map(|at| u8::from_str_radix(run.get(at + 1..at + 3)?, 16).ok())
        .collect::<Option<Vec<u8>>>()?;
    String::from_utf8(bytes).ok()
}

fn is_escape(bytes: &[u8], at: usize) -> bool {
    bytes.get(at) == Some(&b'%')
        && bytes.get(at + 1).is_some_and(u8::is_ascii_hexdigit)
        && bytes.get(at + 2).is_some_and(u8::is_ascii_hexdigit)
}

/// The text with its percent escapes decoded. A stray `%` is kept as it is, and an escape run
/// that is not valid UTF-8 stays encoded, so neither stops the rest of the text from decoding.
pub fn percent_decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut result = String::with_capacity(text.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] != b'%' {
            // Copy the run of ordinary characters up to the next `%`.
            let end = text[at..].find('%').map_or(bytes.len(), |next| at + next);
            result.push_str(&text[at..end]);
            at = end;
        } else if is_escape(bytes, at) {
            let mut end = at;
            while is_escape(bytes, end) {
                end += 3;
            }
            let run = &text[at..end];
            result.push_str(&decode_escapes(run).unwrap_or_else(|| run.to_owned()));
            at = end;
        } else {
            // A `%` that does not start an escape is the text "%", as `%25` decodes.
            result.push('%');
            at += 1;
        }
    }
    result
}

/// The code points windows-1252 gives bytes `0x80..=0x9F`; the other bytes are Latin-1. This is
/// what `TextDecoder('latin1')` decodes, as the Encoding Standard defines that label.
const WINDOWS_1252_HIGH: [char; 32] = [
    '\u{20AC}', '\u{81}', '\u{201A}', '\u{192}', '\u{201E}', '\u{2026}', '\u{2020}', '\u{2021}',
    '\u{2C6}', '\u{2030}', '\u{160}', '\u{2039}', '\u{152}', '\u{8D}', '\u{17D}', '\u{8F}',
    '\u{90}', '\u{2018}', '\u{2019}', '\u{201C}', '\u{201D}', '\u{2022}', '\u{2013}', '\u{2014}',
    '\u{2DC}', '\u{2122}', '\u{161}', '\u{203A}', '\u{153}', '\u{9D}', '\u{17E}', '\u{178}',
];

pub fn latin1(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|&byte| match byte {
            0x80..=0x9F => WINDOWS_1252_HIGH[usize::from(byte - 0x80)],
            _ => char::from(byte),
        })
        .collect()
}

/// UTF-8 as `TextDecoder` reads it: a leading byte order mark dropped, and bytes that are not
/// UTF-8 replaced.
pub fn utf8(bytes: &[u8]) -> String {
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    String::from_utf8_lossy(bytes).into_owned()
}

/// The number `Number.parseFloat` reads from the start of `text`, if there is one: its digits,
/// then any fraction and exponent that follow, and nothing after them.
pub fn parse_float(text: &str) -> Option<f64> {
    let text = text.trim_start();
    let bytes = text.as_bytes();
    let mut end = usize::from(matches!(bytes.first(), Some(b'+' | b'-')));
    let digits = |from: usize| {
        bytes[from..]
            .iter()
            .take_while(|byte| byte.is_ascii_digit())
            .count()
    };
    let whole = digits(end);
    end += whole;
    let mut fraction = 0;
    if bytes.get(end) == Some(&b'.') {
        fraction = digits(end + 1);
        if whole > 0 || fraction > 0 {
            end += 1 + fraction;
        }
    }
    if whole == 0 && fraction == 0 {
        return None;
    }
    if matches!(bytes.get(end), Some(b'e' | b'E')) {
        let sign = usize::from(matches!(bytes.get(end + 1), Some(b'+' | b'-')));
        let exponent = digits(end + 1 + sign);
        if exponent > 0 {
            end += 1 + sign + exponent;
        }
    }
    text[..end].parse().ok()
}

/// A finite number as JavaScript's `String` writes it.
pub fn number_string(value: f64) -> String {
    if value == 0.0 {
        return "0".to_owned();
    }
    if value.is_nan() {
        return "NaN".to_owned();
    }
    if value.is_infinite() {
        return if value < 0.0 { "-Infinity" } else { "Infinity" }.to_owned();
    }
    let sign = if value < 0.0 { "-" } else { "" };
    // The shortest digits that read back as the number, and where its decimal point goes.
    let scientific = format!("{:e}", value.abs());
    let (mantissa, exponent) = scientific.split_once('e').unwrap_or((&scientific, "0"));
    let digits: String = mantissa.chars().filter(char::is_ascii_digit).collect();
    let point = exponent.parse::<i32>().unwrap_or(0) + 1;
    let length = i32::try_from(digits.len()).unwrap_or(i32::MAX);
    let body = if length <= point && point <= 21 {
        format!(
            "{digits}{}",
            "0".repeat(usize::try_from(point - length).unwrap_or(0))
        )
    } else if 0 < point && point <= 21 {
        let (whole, fraction) = digits.split_at(usize::try_from(point).unwrap_or(0));
        format!("{whole}.{fraction}")
    } else if -6 < point && point <= 0 {
        format!(
            "0.{}{digits}",
            "0".repeat(usize::try_from(-point).unwrap_or(0))
        )
    } else {
        let exponent = point - 1;
        let sign = if exponent < 0 { '-' } else { '+' };
        let (first, rest) = digits.split_at(1);
        let rest = if rest.is_empty() {
            String::new()
        } else {
            format!(".{rest}")
        };
        format!("{first}{rest}e{sign}{}", exponent.abs())
    };
    format!("{sign}{body}")
}

fn base64_value(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'+' | b'-' => Some(62),
        b'/' | b'_' => Some(63),
        _ => None,
    }
}

/// The bytes of Base64 text, which may be the standard or the URL-safe alphabet, padded or not,
/// with whitespace anywhere; `None` when it is neither alphabet's.
pub fn base64_decoded(text: &str) -> Option<Vec<u8>> {
    let compact: Vec<u8> = text
        .bytes()
        .filter(|byte| !byte.is_ascii_whitespace())
        .collect();
    let end = compact
        .iter()
        .rposition(|&byte| byte != b'=')
        .map_or(0, |last| last + 1);
    let body = &compact[..end];
    let standard = body
        .iter()
        .all(|&byte| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/'));
    let url_safe = body
        .iter()
        .all(|&byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'));
    if !standard && !url_safe {
        return None;
    }
    let mut bytes = Vec::with_capacity(body.len() / 4 * 3 + 2);
    let (mut bits, mut held) = (0u32, 0u32);
    for &byte in body {
        bits = (bits << 6) | u32::from(base64_value(byte)?);
        held += 6;
        if held >= 8 {
            held -= 8;
            bytes.push(u8::try_from((bits >> held) & 0xFF).unwrap_or(0));
        }
    }
    Some(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_escapes_but_keeps_what_is_not_one() {
        assert_eq!(percent_decoded("%3Cb%3E%C3%A9"), "<b>é");
        assert_eq!(percent_decoded("50% done %zz %4"), "50% done %zz %4");
        // An escape run that is not UTF-8 stays encoded; the rest still decodes.
        assert_eq!(percent_decoded("%FF%3C ok %3E"), "%FF%3C ok >");
        assert_eq!(percent_decoded("%25%25"), "%%");
    }

    #[test]
    fn reads_the_number_javascript_does() {
        assert_eq!(parse_float("12px"), Some(12.0));
        assert_eq!(parse_float("  -.5e1x"), Some(-5.0));
        assert_eq!(parse_float("1e"), Some(1.0));
        assert_eq!(parse_float("1."), Some(1.0));
        assert_eq!(parse_float("."), None);
        assert_eq!(parse_float("Infinity"), None);
        assert_eq!(parse_float(""), None);
    }

    #[test]
    fn writes_the_number_javascript_does() {
        for (value, text) in [
            (0.0, "0"),
            (-0.0, "0"),
            (40.0, "40"),
            (-0.3, "-0.3"),
            (0.1 + 0.2, "0.30000000000000004"),
            (1e21, "1e+21"),
            (123_456_789_012_345_680_000.0, "123456789012345680000"),
            (1e-7, "1e-7"),
            (1.5e-7, "1.5e-7"),
            (0.000_001, "0.000001"),
        ] {
            assert_eq!(number_string(value), text);
        }
    }

    #[test]
    fn decodes_both_base64_alphabets_and_refuses_a_mix() {
        assert_eq!(base64_decoded("aGk="), Some(b"hi".to_vec()));
        assert_eq!(base64_decoded(" aG\nk"), Some(b"hi".to_vec()));
        assert_eq!(base64_decoded("-_8"), Some(vec![0xFB, 0xFF]));
        assert_eq!(base64_decoded("a+-b"), None);
        assert_eq!(base64_decoded("not base64 %%%"), None);
    }

    #[test]
    fn decodes_the_latin1_label_as_windows_1252() {
        assert_eq!(latin1(&[0x80, 0x95, 0xE9, 0x41]), "€•éA");
        assert_eq!(utf8(&[0xEF, 0xBB, 0xBF, 0x41, 0xFF]), "A\u{FFFD}");
    }
}
