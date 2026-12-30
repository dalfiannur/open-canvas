//! Steps made of several edits, which one undo takes back: the layers of a selection moved,
//! deleted, or duplicated at once.

use super::{History, revert};
use crate::document::Page;

impl History {
    /// Where the steps made from here on begin, for [`History::join`].
    #[must_use]
    pub fn mark(&self) -> usize {
        self.done.len()
    }

    /// Makes one step of those made since `mark`. A drag's step is left `replaceable`: the next
    /// [`History::retake`] takes it back for the drag to make it anew.
    pub fn join(&mut self, mark: usize, replaceable: bool) {
        if self.done.len() <= mark {
            return;
        }
        let later = self.done.split_off(mark + 1);
        let Some(first) = self.done.last_mut() else {
            return;
        };
        // What each step did stays in the order it was done, which taking the whole back
        // runs through the other way.
        for step in later {
            first.follows.push((step.layer, step.value));
            first.follows.extend(step.follows);
            first.also.push(step.layer);
            first.also.extend(step.also);
        }
        first.joined = true;
        self.open = replaceable;
    }

    /// Takes back the step a drag has made so far, so that it goes from the layers as they were
    /// when it began.
    pub fn retake(&mut self, pages: &mut [Page]) {
        if !self.open {
            return;
        }
        self.open = false;
        if let Some(mut step) = self.done.pop_if(|step| step.joined)
            && let Some(page) = pages.get_mut(step.page)
        {
            revert(page, &mut step);
        }
    }

    /// The layers the step last taken back or made again was asked to change.
    #[must_use]
    pub fn travelled(&self) -> &[u32] {
        &self.travelled
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{document::Layer, history::Property, layout::Unmeasured};

    fn places(pages: &[Page]) -> Vec<(u32, f64)> {
        pages[0]
            .layers
            .iter()
            .map(|layer| (layer.id, layer.transform.tx))
            .collect()
    }

    fn pages() -> [Page; 1] {
        [Page::for_test(
            (1..=3).map(Layer::for_test).collect::<Vec<_>>(),
        )]
    }

    #[test]
    fn layers_dragged_together_are_one_step_made_from_where_the_drag_began() {
        let (mut history, mut pages) = (History::default(), pages());
        for x in [5.0, 9.0] {
            history.retake(&mut pages);
            let mark = history.mark();
            for id in [1, 3] {
                history.set(
                    &mut pages,
                    0,
                    id,
                    &Property::Position([x, 0.0]),
                    &mut Unmeasured,
                );
            }
            history.join(mark, true);
        }
        assert_eq!(places(&pages), [(1, 9.0), (2, 0.0), (3, 9.0)]);

        assert_eq!(history.undo(&mut pages), Some((0, 1)));
        assert_eq!(history.travelled(), [1, 3]);
        assert_eq!(places(&pages), [(1, 0.0), (2, 0.0), (3, 0.0)]);
        assert_eq!(history.undo(&mut pages), None);

        history.redo(&mut pages);
        assert_eq!(places(&pages), [(1, 9.0), (2, 0.0), (3, 9.0)]);
    }

    #[test]
    fn layers_removed_together_come_back_where_they_were() {
        let (mut history, mut pages) = (History::default(), pages());
        let mark = history.mark();
        for id in [1, 2] {
            history.remove(&mut pages, 0, id, &mut Unmeasured);
        }
        history.join(mark, false);
        assert_eq!(places(&pages), [(3, 0.0)]);
        assert!(history.restructured());
        assert_eq!(history.removed().count(), 2);

        history.undo(&mut pages);
        assert_eq!(places(&pages), [(1, 0.0), (2, 0.0), (3, 0.0)]);
        history.redo(&mut pages);
        assert_eq!(places(&pages), [(3, 0.0)]);
    }
}
