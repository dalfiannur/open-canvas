//! A layer's relative width and height, as `extractRelativeSizes` reads them
//! (`packages/fig/src/node-change/relative-size.ts`). Figma keeps only the size, as fixed; Open
//! Canvas's plugin data keeps the share beside the size it laid out at. The TypeScript stays the
//! reference, and `packages/fig/tests/crate/layers.test.ts` compares the two.

use open_pencil_fig::model::NodeChange;
use serde::Serialize;
use serde_json::Value;

use crate::records::plugin_value;

/// How far a saved size may drift and still match, once both are the file's 32-bit floats.
const SIZE_TOLERANCE: f64 = 0.01;

/// The most a layer's side may be (`MAX_LAYOUT_LENGTH`) and a relative size's percent
/// (`MAX_RELATIVE_PERCENT`).
const MAX_LAYOUT_LENGTH: f64 = 1_000_000.0;
const MAX_RELATIVE_PERCENT: f64 = 10_000.0;

/// A size as a percentage of its basis.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RelativeSize {
    percent: f64,
    basis: &'static str,
}

/// A layer's relative sizes.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelativeSizes {
    pub relative_width: Option<RelativeSize>,
    pub relative_height: Option<RelativeSize>,
}

/// A saved relative size with the size it laid out at.
struct Saved {
    relative: RelativeSize,
    size: f64,
}

fn number(value: &Value, least: f64, most: f64) -> Option<f64> {
    value
        .as_f64()
        .filter(|number| number.is_finite() && (least..=most).contains(number))
}

/// One side's saved size: `None` for a side left out, `Err` for one that does not read.
fn saved_side(value: Option<&Value>) -> Result<Option<Saved>, ()> {
    let Some(value) = value else {
        return Ok(None);
    };
    let entry = value.as_object().ok_or(())?;
    let percent = number(entry.get("percent").ok_or(())?, 0.0, MAX_RELATIVE_PERCENT).ok_or(())?;
    let basis = match entry.get("basis").and_then(Value::as_str) {
        Some("PARENT") => "PARENT",
        Some("VIEWPORT") => "VIEWPORT",
        _ => return Err(()),
    };
    let size = number(entry.get("size").ok_or(())?, 0.0, MAX_LAYOUT_LENGTH).ok_or(())?;
    Ok(Some(Saved {
        relative: RelativeSize { percent, basis },
        size,
    }))
}

/// Both sides' saved sizes; none for plugin data that does not read as them.
fn saved_sizes(record: &NodeChange) -> (Option<Saved>, Option<Saved>) {
    let read = || {
        let value: Value = serde_json::from_str(plugin_value(record, "relativeSize")?).ok()?;
        let object = value.as_object()?;
        Some((
            saved_side(object.get("width")).ok()?,
            saved_side(object.get("height")).ok()?,
        ))
    };
    read().unwrap_or((None, None))
}

/// A share counts while the record's size still is the size it was laid out at; once someone
/// resized the layer in Figma, the size is its own (`matching`).
fn matching(saved: Option<Saved>, size: Option<f64>) -> Option<RelativeSize> {
    let (saved, size) = (saved?, size?);
    // Kiwi writes sizes as 32-bit floats.
    #[expect(
        clippy::cast_possible_truncation,
        reason = "the file's sizes are 32-bit"
    )]
    let stored = |size: f64| f64::from(size as f32);
    ((stored(saved.size) - stored(size)).abs() <= SIZE_TOLERANCE).then_some(saved.relative)
}

#[must_use]
pub fn relative_sizes(record: &NodeChange) -> RelativeSizes {
    let (width, height) = saved_sizes(record);
    let size = record.size();
    RelativeSizes {
        relative_width: matching(width, size.map(|size| size.x)),
        relative_height: matching(height, size.map(|size| size.y)),
    }
}
