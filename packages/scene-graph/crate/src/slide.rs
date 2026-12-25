//! What a slide keeps besides its layers, as `extractSlideSettings` reads it from the record
//! (`packages/fig/src/node-change/slides/`): whether presenting skips it, its speaker notes as
//! plain text, and the transition that moves the deck on. The TypeScript stays the reference, and
//! `packages/fig/tests/crate/layers.test.ts` compares the two.

use open_pencil_fig::model::{
    EasingType, InteractionType, NavigationType, NodeChange, NodeType, PrototypeAction,
    PrototypeEvent, VariableData, VariableDataType,
};
use serde::Serialize;
use serde_json::Value;

use crate::records::{id_of, kiwi_name};
use crate::variables::{CubicBezier, Easing, EasingCurve, Id, Spring, SpringKind};

/// The styles a slide's transition takes (`SLIDE_TRANSITION_STYLES`); a record's
/// `INSTANT_TRANSITION` reads as `NONE`.
const TRANSITION_STYLES: [&str; 23] = [
    "NONE",
    "DISSOLVE",
    "SLIDE_FROM_LEFT",
    "SLIDE_FROM_RIGHT",
    "SLIDE_FROM_BOTTOM",
    "SLIDE_FROM_TOP",
    "PUSH_FROM_LEFT",
    "PUSH_FROM_RIGHT",
    "PUSH_FROM_BOTTOM",
    "PUSH_FROM_TOP",
    "MOVE_FROM_LEFT",
    "MOVE_FROM_RIGHT",
    "MOVE_FROM_TOP",
    "MOVE_FROM_BOTTOM",
    "SLIDE_OUT_TO_LEFT",
    "SLIDE_OUT_TO_RIGHT",
    "SLIDE_OUT_TO_TOP",
    "SLIDE_OUT_TO_BOTTOM",
    "MOVE_OUT_TO_LEFT",
    "MOVE_OUT_TO_RIGHT",
    "MOVE_OUT_TO_TOP",
    "MOVE_OUT_TO_BOTTOM",
    "SMART_ANIMATE",
];

/// What moves the deck on from a slide: a click, or `delay` seconds passing
/// (`SlideTransitionTiming`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Timing {
    OnClick,
    AfterDelay {
        delay: f64,
        #[serde(rename = "delayVariableId", skip_serializing_if = "Option::is_none")]
        delay_variable_id: Option<Id>,
    },
}

/// How a deck moves on from a slide (`SlideTransition`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Transition {
    pub style: String,
    pub duration: f64,
    pub easing: Easing,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_variable_id: Option<Id>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub easing_variable_id: Option<Id>,
    pub timing: Timing,
}

/// What a slide keeps besides its layers (`SlideSettings`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Slide {
    pub skipped: bool,
    pub notes: String,
    pub transition: Option<Transition>,
}

/// The decimal with the fewest digits that a 32-bit float stores as the same number, which is
/// what a file's float was written from (`float32Decimal`).
#[must_use]
pub fn float32_decimal(value: f64) -> f64 {
    if !value.is_finite() {
        return value;
    }
    #[expect(
        clippy::cast_possible_truncation,
        reason = "the file stores a 32-bit float"
    )]
    let stored = value as f32;
    for digits in 0..9 {
        let decimal = format!("{:.digits$e}", f64::from(stored))
            .parse::<f64>()
            .unwrap_or(value);
        #[expect(
            clippy::cast_possible_truncation,
            reason = "the file stores a 32-bit float"
        )]
        if decimal as f32 == stored {
            return decimal;
        }
    }
    value
}

/// The variable a record's field follows, if it names one (`variableOf`).
#[must_use]
pub fn variable_of(data: Option<&VariableData>) -> Option<Id> {
    let data = data?;
    if data.data_type != Some(VariableDataType::Alias) {
        return None;
    }
    data.value
        .as_deref()?
        .alias
        .as_deref()?
        .guid
        .as_ref()
        .map(id_of)
}

/// An action's easing: its name and, for a custom curve or spring, the numbers in
/// `easingFunction` (`easingFromAction`).
fn easing_of(kind: Option<&EasingType>, saved: &[f64]) -> Easing {
    let numbers: Vec<f64> = saved.iter().copied().map(float32_decimal).collect();
    let curve = match (kind, numbers.as_slice()) {
        (Some(EasingType::CustomCubic), &[x1, y1, x2, y2, ..]) => {
            return Easing {
                easing: EasingCurve::CustomCubic,
                bezier: Some(CubicBezier { x1, y1, x2, y2 }),
                spring: None,
            };
        }
        (Some(EasingType::CustomSpring), &[mass, stiffness, damping, ..]) => {
            return Easing {
                easing: EasingCurve::CustomSpring,
                bezier: None,
                spring: Some(Spring {
                    stiffness,
                    damping,
                    mass,
                    kind: Some(SpringKind::Physical),
                    platform: None,
                }),
            };
        }
        (Some(EasingType::InCubic), _) => EasingCurve::InCubic,
        (Some(EasingType::InoutCubic), _) => EasingCurve::InoutCubic,
        (Some(EasingType::Linear), _) => EasingCurve::Linear,
        (Some(EasingType::InBackCubic), _) => EasingCurve::InBackCubic,
        (Some(EasingType::OutBackCubic), _) => EasingCurve::OutBackCubic,
        (Some(EasingType::InoutBackCubic), _) => EasingCurve::InoutBackCubic,
        (Some(EasingType::Spring), _) => EasingCurve::Spring,
        (Some(EasingType::GentleSpring), _) => EasingCurve::GentleSpring,
        (Some(EasingType::SpringPresetOne), _) => EasingCurve::SpringPresetOne,
        (Some(EasingType::SpringPresetTwo), _) => EasingCurve::SpringPresetTwo,
        (Some(EasingType::SpringPresetThree), _) => EasingCurve::SpringPresetThree,
        (Some(EasingType::Hold), _) => EasingCurve::Hold,
        (Some(EasingType::EaseIn), _) => EasingCurve::EaseIn,
        // A custom curve without its numbers, an unknown name, and none at all.
        _ => EasingCurve::OutCubic,
    };
    Easing::preset(curve)
}

/// What a transition's event says moves the deck on; `None` for any other kind of event.
fn timing_of(event: &PrototypeEvent) -> Option<Timing> {
    match event.interaction_type.as_ref()? {
        InteractionType::OnClick => Some(Timing::OnClick),
        InteractionType::AfterTimeout => Some(Timing::AfterDelay {
            delay: float32_decimal(event.transition_timeout.unwrap_or(0.0)),
            delay_variable_id: variable_of(event.transition_timeout_var.as_deref()),
        }),
        _ => None,
    }
}

/// The transition an interaction is, if it has the one action that navigates a slide on.
fn transition_of(event: &PrototypeEvent, actions: &[PrototypeAction]) -> Option<Transition> {
    let [action] = actions else {
        return None;
    };
    if action.navigation_type != Some(NavigationType::Navigate) {
        return None;
    }
    let style = match kiwi_name(action.transition_type.as_ref()?).as_str() {
        "INSTANT_TRANSITION" => "NONE".to_owned(),
        name if TRANSITION_STYLES.contains(&name) => name.to_owned(),
        _ => return None,
    };
    let timing = timing_of(event)?;
    Some(Transition {
        style,
        duration: float32_decimal(action.transition_duration.unwrap_or(0.0)),
        easing: easing_of(
            action.easing_type.as_ref(),
            action.easing_function.as_deref().unwrap_or_default(),
        ),
        duration_variable_id: variable_of(action.transition_duration_var.as_deref()),
        easing_variable_id: variable_of(action.easing_var.as_deref()),
        timing,
    })
}

/// The first interaction that moves the deck on, as the reader finds a slide's transition.
fn transition(record: &NodeChange) -> Option<Transition> {
    record
        .prototype_interactions()?
        .iter()
        .filter(|interaction| interaction.is_deleted != Some(true))
        .find_map(|interaction| {
            transition_of(
                interaction.event.as_deref()?,
                interaction.actions.as_deref()?,
            )
        })
}

/// The parts of Figma's Lexical notes that hold their text.
#[derive(Default)]
struct Notes {
    kind: Option<String>,
    text: Option<String>,
    children: Vec<Self>,
}

impl Notes {
    /// A node as the notes schema reads it: an object whose `type` and `text` are strings and
    /// whose `children` are nodes, anything else left out. A field of another type refuses the
    /// whole record.
    fn read(value: &Value) -> Option<Self> {
        let Some(object) = value.as_object() else {
            // The schema takes an array as an object without fields.
            return value.is_array().then(Self::default);
        };
        let string = |key: &str| match object.get(key) {
            None => Some(None),
            Some(Value::String(text)) => Some(Some(text.clone())),
            Some(_) => None,
        };
        let children = match object.get("children") {
            None => Vec::new(),
            Some(Value::Array(children)) => children
                .iter()
                .map(Self::read)
                .collect::<Option<Vec<_>>>()?,
            Some(_) => return None,
        };
        Some(Self {
            kind: string("type")?,
            text: string("text")?,
            children,
        })
    }

    fn is(&self, kind: &str) -> bool {
        self.kind.as_deref() == Some(kind)
    }

    fn plain_text(&self) -> String {
        if self.is("linebreak") {
            return "\n".to_owned();
        }
        self.text.clone().unwrap_or_else(|| {
            self.children
                .iter()
                .map(Self::plain_text)
                .collect::<String>()
        })
    }

    /// Notes as plain text, a line for each block; a list's items, nested ones too, are blocks.
    fn lines(&self) -> Vec<String> {
        let mut lines = Vec::new();
        for child in &self.children {
            if child.is("list") {
                lines.extend(child.lines());
                continue;
            }
            let (lists, inline): (Vec<_>, Vec<_>) =
                child.children.iter().partition(|node| node.is("list"));
            if lists.is_empty() {
                lines.push(child.plain_text());
                continue;
            }
            let text: String = inline.iter().map(|node| node.plain_text()).collect();
            if !text.is_empty() {
                lines.push(text);
            }
            lines.extend(lists.iter().flat_map(|list| list.lines()));
        }
        lines
    }
}

/// A slide's speaker notes as plain text, a paragraph per line (`extractNotes`); empty for notes
/// that do not read.
fn notes(saved: Option<&str>) -> String {
    let root = saved
        .and_then(|text| serde_json::from_str::<Value>(text).ok())
        .and_then(|value| Notes::read(value.as_object()?.get("root")?));
    root.map(|root| root.lines().join("\n")).unwrap_or_default()
}

/// The settings of a slide's record; `None` for any other record (`extractSlideSettings`).
#[must_use]
pub fn slide(record: &NodeChange) -> Option<Slide> {
    (record.r#type() == Some(&NodeType::Slide)).then(|| Slide {
        skipped: record.is_skipped_slide() == Some(true),
        notes: notes(record.slide_speaker_notes().map(String::as_str)),
        transition: transition(record),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_float_reads_as_the_decimal_it_was_written_from() {
        assert!((float32_decimal(f64::from(0.3_f32)) - 0.3).abs() < f64::EPSILON);
        assert!((float32_decimal(f64::from(1.5_f32)) - 1.5).abs() < f64::EPSILON);
        assert!((float32_decimal(f64::from(0.58_f32)) - 0.58).abs() < f64::EPSILON);
        assert!(float32_decimal(f64::NAN).is_nan());
    }

    #[test]
    fn notes_put_each_item_of_a_nested_list_on_a_line_of_its_own() {
        let text = |value: &str| serde_json::json!({ "type": "text", "text": value });
        let item =
            |children: Vec<Value>| serde_json::json!({ "type": "listitem", "children": children });
        let list =
            |children: Vec<Value>| serde_json::json!({ "type": "list", "children": children });
        let root = serde_json::json!({
            "type": "root",
            "children": [
                list(vec![
                    item(vec![text("A")]),
                    item(vec![list(vec![item(vec![text("B")]), item(vec![text("C")])])]),
                ]),
                { "type": "paragraph", "children": [text("D"), { "type": "linebreak" }, text("E")] },
            ],
        });
        let saved = serde_json::json!({ "root": root }).to_string();
        assert_eq!(notes(Some(&saved)), "A\nB\nC\nD\nE");
    }

    #[test]
    fn notes_that_do_not_read_are_empty() {
        assert_eq!(notes(Some("{")), "");
        assert_eq!(notes(Some(r#"{"root":{"children":[{"text":1}]}}"#)), "");
        assert_eq!(notes(None), "");
    }
}
