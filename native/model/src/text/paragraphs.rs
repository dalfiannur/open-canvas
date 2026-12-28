//! A text's paragraphs: which are list items, how they are marked, and the space between them.
//! Figma keeps one `textData.lines` entry per paragraph, naming by `styleId` an override that
//! holds the paragraph's own spacing.

use std::sync::Arc;

use open_pencil_fig::model::{LineType, NodeChange, TextData};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ListType {
    #[default]
    None,
    Unordered,
    Ordered,
    Checklist,
}

/// One paragraph's settings; what it leaves unset is the text's.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Paragraph {
    pub list: ListType,
    /// How deeply a list item nests, from 1.
    pub level: u8,
    pub checked: bool,
    /// Space below, before the next paragraph.
    pub spacing: Option<f32>,
    /// The first line's indent.
    pub indent: Option<f32>,
    /// Space below, before the next list item.
    pub list_spacing: Option<f32>,
}

/// How a text's paragraphs are set apart.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Paragraphs {
    pub spacing: f32,
    pub indent: f32,
    pub list_spacing: f32,
    /// List items stand one level back, their markers outside the box.
    pub hanging_list: bool,
    /// By paragraph, the last one standing for those past it, as saving an edited text writes
    /// them. Empty when every paragraph is plain and follows the text.
    lines: Arc<[Paragraph]>,
}

/// A list item paragraph and what marks it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
    pub list: ListType,
    pub level: u8,
    pub checked: bool,
    /// Its number and a period, a bullet, or nothing for a checklist's box.
    pub marker: String,
    /// The paragraph starting the group of items this one belongs to, whose first character
    /// styles the group's markers and indents.
    pub group: usize,
}

/// The paragraphs of a text's items.
#[derive(Debug, Default)]
pub struct Items {
    /// By paragraph; none for a plain one.
    pub items: Vec<Option<Item>>,
    /// The digits of the largest number of a top-level ordered item, which widen every ordered
    /// item's indent.
    pub digits: u32,
}

impl Paragraphs {
    pub(super) fn read(fields: &NodeChange, data: &TextData) -> Self {
        #[expect(clippy::cast_possible_truncation, reason = "spacing is in pixels")]
        let pixels = |value: Option<f64>| value.map(|value| value as f32);
        let entry = |id: i32| {
            data.style_override_table.iter().flatten().find(|entry| {
                entry
                    .style_id()
                    .is_some_and(|of| i64::from(of) == id.into())
            })
        };
        let mut lines: Vec<Paragraph> = data
            .lines
            .iter()
            .flatten()
            .map(|line| {
                let list = match line.line_type {
                    Some(LineType::OrderedList) => ListType::Ordered,
                    Some(LineType::UnorderedList) => ListType::Unordered,
                    Some(LineType::Checklist) => ListType::Checklist,
                    _ => ListType::None,
                };
                let own = line.style_id.filter(|&id| id != 0).and_then(entry);
                Paragraph {
                    list,
                    // A list item nests 1 to 5 deep.
                    level: u8::try_from(line.indentation_level.unwrap_or(0).clamp(1, 5))
                        .unwrap_or(1),
                    checked: line.is_line_checked == Some(true),
                    spacing: pixels(own.and_then(NodeChange::paragraph_spacing)),
                    indent: pixels(own.and_then(NodeChange::paragraph_indent)),
                    list_spacing: pixels(own.and_then(NodeChange::list_spacing)),
                }
            })
            .collect();
        let plain = |line: &Paragraph| {
            line.list == ListType::None
                && line.spacing.is_none()
                && line.indent.is_none()
                && line.list_spacing.is_none()
        };
        if lines.iter().all(plain) {
            lines.clear();
        }
        Self {
            spacing: pixels(fields.paragraph_spacing()).unwrap_or(0.0),
            indent: pixels(fields.paragraph_indent()).unwrap_or(0.0),
            list_spacing: pixels(fields.list_spacing()).unwrap_or(0.0),
            hanging_list: fields.hanging_list() == Some(true),
            lines: lines.into(),
        }
    }

    #[must_use]
    pub fn get(&self, paragraph: usize) -> Paragraph {
        self.lines
            .get(paragraph)
            .or_else(|| self.lines.last())
            .cloned()
            .unwrap_or_default()
    }

    /// Whether any paragraph is a list item or set apart from the others.
    #[must_use]
    pub fn any(&self) -> bool {
        self.spacing != 0.0 || self.indent != 0.0 || !self.lines.is_empty()
    }

    /// The list items among `count` paragraphs, numbered as Figma numbers them: each level
    /// counts its own, a deeper item leaves the count above it running, a shallower one restarts
    /// those below, and a plain paragraph or an item of another list type restarts.
    #[must_use]
    pub fn items(&self, count: usize) -> Items {
        let mut found = Items::default();
        // The list type and number at each level.
        let mut counts: Vec<Option<(ListType, u32)>> = Vec::new();
        let mut group = None;
        let mut largest = 0;
        for paragraph in 0..count {
            let line = self.get(paragraph);
            if line.list == ListType::None {
                counts.clear();
                group = None;
                found.items.push(None);
                continue;
            }
            let level = usize::from(line.level.max(1));
            counts.resize(level, None);
            let continues = counts[level - 1].filter(|(list, _)| *list == line.list);
            let number = continues.map_or(1, |(_, number)| number + 1);
            counts[level - 1] = Some((line.list, number));
            let shallower = counts[..level - 1].iter().any(Option::is_some);
            let group = match group {
                Some(start) if continues.is_some() || shallower => start,
                _ => *group.insert(paragraph),
            };
            if line.list == ListType::Ordered && level == 1 {
                largest = largest.max(number);
            }
            found.items.push(Some(Item {
                list: line.list,
                level: line.level.max(1),
                checked: line.list == ListType::Checklist && line.checked,
                marker: match line.list {
                    ListType::Unordered => "\u{2022}".to_owned(),
                    ListType::Ordered => format!("{}.", number_at(number, level)),
                    ListType::Checklist | ListType::None => String::new(),
                },
                group,
            }));
        }
        found.digits = largest.checked_ilog10().map_or(0, |log| log + 1);
        found
    }
}

/// An ordered item's number as its level writes it: decimal, then letters, then roman
/// numerals, repeating as they nest.
fn number_at(number: u32, level: usize) -> String {
    match (level - 1) % 3 {
        1 => alphabetic(number),
        2 => roman(number),
        _ => number.to_string(),
    }
}

fn alphabetic(number: u32) -> String {
    let mut letters = Vec::new();
    let mut rest = number;
    while rest > 0 {
        letters.push(char::from(
            b'a' + u8::try_from((rest - 1) % 26).unwrap_or(0),
        ));
        rest = (rest - 1) / 26;
    }
    letters.into_iter().rev().collect()
}

fn roman(number: u32) -> String {
    const DIGITS: [(u32, &str); 13] = [
        (1000, "m"),
        (900, "cm"),
        (500, "d"),
        (400, "cd"),
        (100, "c"),
        (90, "xc"),
        (50, "l"),
        (40, "xl"),
        (10, "x"),
        (9, "ix"),
        (5, "v"),
        (4, "iv"),
        (1, "i"),
    ];
    let mut rest = number;
    let mut numeral = String::new();
    for (amount, digits) in DIGITS {
        while rest >= amount {
            numeral.push_str(digits);
            rest -= amount;
        }
    }
    numeral
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paragraphs(lines: &[(ListType, u8)]) -> Paragraphs {
        Paragraphs {
            lines: lines
                .iter()
                .map(|&(list, level)| Paragraph {
                    list,
                    level,
                    ..Paragraph::default()
                })
                .collect(),
            ..Paragraphs::default()
        }
    }

    fn markers(items: &Items) -> Vec<&str> {
        items
            .items
            .iter()
            .map(|item| item.as_ref().map_or("", |item| item.marker.as_str()))
            .collect()
    }

    #[test]
    fn numbers_each_level_and_restarts_after_a_plain_paragraph() {
        use ListType::{None, Ordered, Unordered};
        let list = paragraphs(&[
            (Ordered, 1),
            (Ordered, 2),
            (Ordered, 2),
            (Ordered, 3),
            (Ordered, 1),
            (Ordered, 2),
            (None, 1),
            (Ordered, 1),
            (Unordered, 1),
        ]);
        let items = list.items(9);
        assert_eq!(
            markers(&items),
            ["1.", "a.", "b.", "i.", "2.", "a.", "", "1.", "\u{2022}"]
        );
        let groups: Vec<_> = items
            .items
            .iter()
            .flatten()
            .map(|item| item.group)
            .collect();
        assert_eq!(groups, [0, 0, 0, 0, 0, 0, 7, 8]);
        assert_eq!(items.digits, 1);
    }

    #[test]
    fn the_last_line_stands_for_the_paragraphs_past_it() {
        let items = paragraphs(&[(ListType::Ordered, 1)]).items(12);
        assert_eq!(items.items.len(), 12);
        assert_eq!(markers(&items)[11], "12.");
        assert_eq!(items.digits, 2);
        assert_eq!((alphabetic(28), roman(14)), ("ab".into(), "xiv".into()));
    }
}
