//! How a frame's timeline plays, as `motionTimelineOf` reads it from the record
//! (`packages/fig/src/node-change/motion/read.ts`): a file keeps the duration only when it is not
//! the 2 s default, and the playback switches beside the frame's video settings. The TypeScript
//! stays the reference, and `packages/fig/tests/crate/layers.test.ts` compares the two.

use open_pencil_fig::model::NodeChange;
use serde::Serialize;

/// The duration of a timeline that saved none, in seconds (`DEFAULT_MOTION_TIMELINE`).
const DEFAULT_DURATION: f64 = 2.0;

/// A file counts time in microseconds.
const MICROSECONDS_PER_SECOND: f64 = 1_000_000.0;

/// A frame's timeline (`MotionTimeline`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Timeline {
    duration: f64,
    autoplay: bool,
    #[serde(rename = "loop")]
    looping: bool,
    muted: bool,
}

/// The timeline a record keeps, if it keeps a duration or playback switches.
#[must_use]
pub fn timeline(record: &NodeChange) -> Option<Timeline> {
    let duration = record.timeline_duration();
    let playback = record.video_playback();
    if duration.is_none() && playback.is_none() {
        return None;
    }
    #[expect(clippy::cast_precision_loss, reason = "a duration is read as a double")]
    let seconds = duration.map_or(DEFAULT_DURATION, |micros| {
        micros as f64 / MICROSECONDS_PER_SECOND
    });
    Some(Timeline {
        duration: seconds,
        autoplay: playback
            .and_then(|playback| playback.autoplay)
            .unwrap_or(true),
        looping: playback
            .and_then(|playback| playback.media_loop)
            .unwrap_or(true),
        muted: playback
            .and_then(|playback| playback.muted)
            .unwrap_or(false),
    })
}
