// Pure helpers for the endless «what next» queue of the home screen and the «Дальше» links (no DOM, no store:
// testable in node). next.js feeds them from the store and the chapters' track files.

/** The learning order of a track: its `path` when present, else its sections flattened (the display order). */
export const learningOrder = (track) => (Array.isArray(track.path) && track.path.length ? track.path : track.sections.flatMap((s) => s.items));

/** The next unfinished items in learning order (`order`), at most `max`.
 *  A check-up is never a fresh item. A performance is offered only once every item before it in `order` is done
 *  (`done(id)`; a check-up does not count). A tune track has many melody items, so at most one `melody` item and at
 *  most one `form` item with a `melody` are taken (the earliest of each); the others come once it is passed. At most one
 *  `solo` item (improvisation) is taken, like a melody.
 *  `skip(id)` = true for items that must not be offered (done, or already in the queue as a review);
 *  `done(id)` = item done-ness alone (defaults to `skip`). */
export function freshItems(order, items, skip, max, done = skip) {
  const out = [];
  let mel = false, formMel = false, solo = false, allBefore = true;
  for (const id of order) {
    if (out.length >= max) break;
    const it = items[id];
    if (!it || it.kind === 'diag') continue;
    const before = allBefore; // every item before this one is done
    if (!done(id)) allBefore = false;
    if (skip(id)) continue;
    if (it.kind === 'perform' && !before) continue;
    if (it.kind === 'melody') { if (mel) continue; mel = true; }
    else if (it.kind === 'solo') { if (solo) continue; solo = true; }
    else if (it.kind === 'form' && it.melody) { if (formMel) continue; formMel = true; }
    out.push(id);
  }
  return out;
}

/** Reviews at the head of the queue (the warm-up) and the number of new items between two later reviews. */
export const WARMUP = 2, WEAVE = 2;

/** The endless queue: what to do next, in order.
 *  - `order`: item ids in learning order over the learner's chapter and then the following chapters;
 *  - `items`: id -> item ({ kind, melody, … }) for the rules of freshItems (unknown ids are skipped);
 *  - `isDone(id)`: item done-ness; `due`: review ids that are due, oldest first; `ahead`: the other reviews, nearest
 *    date first (used only when nothing is left to learn and nothing is due);
 *  - `exclude`: the open item, never returned; `limit`: how many to return.
 *  Up to WARMUP due reviews first, then new items in learning order with one more due review after every WEAVE new
 *  ones; when new items run out, the rest of the due reviews. With every item done and nothing due: the review whose
 *  date is nearest (`early`), else (no review at all) the items again in learning order (`early`).
 *  Returns [{ id, review, early? }]; empty only when the course has no items. Moving on does not reorder anything. */
export function upNext({ order, items, isDone, due = [], ahead = [], exclude = null, limit = 4 }) {
  const known = (id) => !!items[id] && id !== exclude;
  const dueIds = due.filter(known);
  const dueSet = new Set(due);
  const fresh = freshItems(order.filter((id) => id !== exclude), items, (id) => isDone(id) || dueSet.has(id), Infinity, isDone);
  const out = [];
  let d = 0, f = 0;
  const review = () => out.push({ id: dueIds[d++], review: true });
  while (d < Math.min(WARMUP, dueIds.length)) review();
  while (out.length < limit && (f < fresh.length || d < dueIds.length)) {
    if (f < fresh.length) {
      out.push({ id: fresh[f++], review: false });
      if (f % WEAVE === 0 && d < dueIds.length && out.length < limit) review();
    } else review();
  }
  if (!out.length) {
    const early = ahead.filter(known);
    const again = early.length ? early : order.filter((id) => known(id) && items[id].kind !== 'diag');
    again.slice(0, limit).forEach((id) => out.push({ id, review: true, early: true }));
  }
  return out.slice(0, limit);
}

/** What «Продолжить» on the home opens. `head` = the first entry of upNext; `pointer` = the item left unfinished (an
 *  id, already checked to be not passed) or null; `firstToday` = no «Продолжить» pressed yet this calendar day.
 *  The first «Продолжить» of a day warms up on a due review; after that it is the unfinished item, else the head. */
export function homeTarget({ head, pointer = null, firstToday = false }) {
  if (firstToday && head && head.review && !head.early) return head;
  if (pointer) return { id: pointer, review: false };
  return head || null;
}
