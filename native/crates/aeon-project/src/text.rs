//! Text as JavaScript counts and tests it

/// White space and line ends of JavaScript. Rust has one more and lacks the byte order mark.
fn is_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

pub fn is_blank(text: &str) -> bool {
    text.chars().all(is_space)
}

pub fn trim(text: &str) -> &str {
    text.trim_matches(is_space)
}

/// The length in the units of a string in JavaScript
pub fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

/// Characters of the Unicode category Cf, which change how a line is laid out and are not seen
const FORMAT: [(u32, u32); 21] = [
    (0xad, 0xad),
    (0x600, 0x605),
    (0x61c, 0x61c),
    (0x6dd, 0x6dd),
    (0x70f, 0x70f),
    (0x890, 0x891),
    (0x8e2, 0x8e2),
    (0x180e, 0x180e),
    (0x200b, 0x200f),
    (0x202a, 0x202e),
    (0x2060, 0x2064),
    (0x2066, 0x206f),
    (0xfeff, 0xfeff),
    (0xfff9, 0xfffb),
    (0x110bd, 0x110bd),
    (0x110cd, 0x110cd),
    (0x13430, 0x1343f),
    (0x1bca0, 0x1bca3),
    (0x1d173, 0x1d17a),
    (0xe0001, 0xe0001),
    (0xe0020, 0xe007f),
];

/// Whether a character has no place in a line of words: a control, a format or a line separator
pub fn is_unprintable(c: char) -> bool {
    let code = c as u32;
    c.is_control()
        || matches!(c, '\u{2028}' | '\u{2029}')
        || FORMAT.iter().any(|&(from, to)| (from..=to).contains(&code))
}

/// An ID: a letter or a digit, and up to 99 more with hyphens and underscores
pub fn is_id(text: &str) -> bool {
    text.len() <= 100
        && text.starts_with(|c: char| c.is_ascii_alphanumeric())
        && text
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}

/// The name of a lane that turns a control of an engine, such as `turso.wobble`
pub fn is_control_lane(name: &str) -> bool {
    let Some((engine, control)) = name.split_once('.') else {
        return false;
    };
    engine.split('-').all(|part| {
        !part.is_empty()
            && part
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
    }) && control.len() <= 32
        && control.starts_with(|c: char| c.is_ascii_alphabetic())
        && control.bytes().all(|c| c.is_ascii_alphanumeric())
}
