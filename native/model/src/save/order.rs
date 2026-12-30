//! Sibling positions: strings of printable ASCII that sort as the siblings come, so that one
//! moves by taking a string between its neighbours'.

/// The new positions of siblings given in the order they are to have, by their index: as many as
/// possible keep the position they have, and none where a neighbour leaves no room, as `!` leaves
/// none before it.
pub(super) fn between_kept(positions: &[&[u8]]) -> Vec<(usize, Vec<u8>)> {
    let kept = rising(positions);
    let mut moved = Vec::new();
    let mut low: Vec<u8> = Vec::new();
    let mut kept_at = 0;
    for (index, position) in positions.iter().enumerate() {
        if kept.get(kept_at) == Some(&index) {
            kept_at += 1;
            low = position.to_vec();
            continue;
        }
        let high = kept.get(kept_at).map(|&next| positions[next]);
        low = between(&low, high);
        moved.push((index, low.clone()));
    }
    let mut placed = positions.to_vec();
    for (index, position) in &moved {
        placed[*index] = position;
    }
    if placed.windows(2).all(|pair| pair[0] < pair[1]) {
        return moved;
    }
    let mut low = Vec::new();
    (0..positions.len())
        .map(|index| {
            low = between(&low, None);
            (index, low.clone())
        })
        .collect()
}

/// The indices of a longest strictly rising run among `positions`.
fn rising(positions: &[&[u8]]) -> Vec<usize> {
    // The least last position of a rising run of each length, and the one before each.
    let mut tails: Vec<usize> = Vec::new();
    let mut before = vec![None; positions.len()];
    for (index, position) in positions.iter().enumerate() {
        let length = tails.partition_point(|&tail| positions[tail] < *position);
        before[index] = length.checked_sub(1).map(|shorter| tails[shorter]);
        if length == tails.len() {
            tails.push(index);
        } else {
            tails[length] = index;
        }
    }
    let mut run: Vec<usize> =
        std::iter::successors(tails.last().copied(), |&at| before[at]).collect();
    run.reverse();
    run
}

/// The printable characters, from `!` to `~`, and one past each end.
const BEFORE: u8 = b'!' - 1;
const AFTER: u8 = b'~' + 1;

/// A string that sorts after `low` and before `high`, or after `low` alone.
pub(super) fn between(low: &[u8], mut high: Option<&[u8]>) -> Vec<u8> {
    let mut out = Vec::new();
    for digit in 0.. {
        let below = low.get(digit).copied().unwrap_or(BEFORE);
        let above = high
            .and_then(|high| high.get(digit).copied())
            .unwrap_or(AFTER);
        if below + 1 < above {
            out.push(u8::midpoint(below, above).max(below + 1));
            break;
        }
        if below == BEFORE {
            // Nothing is left of `low`: take what `high` allows, and go on below it.
            out.push(above.min(b'!'));
            if above > b'!' {
                high = None;
            }
        } else {
            out.push(below);
            // Once under `high`, only `low` bounds what follows.
            if below < above {
                high = None;
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_string_fits_between_any_two_neighbours() {
        let pairs: [(&str, Option<&str>); 7] = [
            ("", None),
            ("", Some("!")),
            ("", Some("\"")),
            ("a", Some("b")),
            ("a!", Some("a\"")),
            ("~~", None),
            ("az", Some("b")),
        ];
        for (low, high) in pairs {
            // Nothing sorts before "!" alone, which Figma does not write.
            if high == Some("!") {
                continue;
            }
            let found = between(low.as_bytes(), high.map(str::as_bytes));
            assert!(found.as_slice() > low.as_bytes(), "{low:?} < {found:?}");
            if let Some(high) = high {
                assert!(found.as_slice() < high.as_bytes(), "{found:?} < {high:?}");
            }
        }
    }

    #[test]
    fn siblings_that_go_before_the_lowest_position_all_take_new_ones() {
        let positions: [&[u8]; 3] = [b"P", b"!", b"a"];
        let moved = between_kept(&positions);
        assert_eq!(moved.len(), 3);
        assert!(moved.windows(2).all(|pair| pair[0].1 < pair[1].1));
    }

    #[test]
    fn one_moved_sibling_is_the_one_given_a_new_position() {
        let positions: [&[u8]; 4] = [b"d", b"a", b"b", b"c"];
        let moved = between_kept(&positions);
        assert_eq!(moved.len(), 1);
        assert_eq!(moved[0].0, 0);
        assert!(moved[0].1.as_slice() < b"a".as_slice());
    }
}
