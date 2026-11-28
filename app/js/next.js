// The endless queue in the app: the pure rules of queue.js fed from the store and the chapters' track files.
// main.js registers how to load a chapter (its raw track file for order and kinds, its model for titles and links).
// Used by the home (target + «Дальше по пути»), the header link «Дальше →» and the end panel («Дальше: …»).
import { upNext, homeTarget, learningOrder } from './queue.js';
import { store, progress, itemDone, reviews, dueReviews, unfinishedId, firstContinueToday } from './store.js';
import { homeChapter } from './path.js';

let src = null;
/** `chapters()` -> Promise of the chapter entries of content/index.json in order; `raw(id)` -> Promise of a track file;
 *  `model(id)` -> Promise of a loaded track model ({ items: { id: { title, does, href, … } } }). */
export function setCourseSource(s) { src = s; }

/** Every chapter's items, the learning order from `current` (default: the learner's chapter) on, done-ness, reviews. */
export async function courseScope(current = null) {
  if (!src) return null;
  const chapters = await src.chapters();
  const raws = await Promise.all(chapters.map((c) => src.raw(c.id).catch(() => null)));
  const cur = current || homeChapter(store.get('settings', {}), chapters);
  const k = Math.max(0, chapters.findIndex((c) => c.id === cur));
  const items = {}, chapterOf = {};
  chapters.forEach((c, i) => { const r = raws[i]; if (r && r.items) Object.entries(r.items).forEach(([id, it]) => { items[id] = it; chapterOf[id] = c.id; }); });
  const order = chapters.slice(k).flatMap((c, i) => { const r = raws[k + i]; return r && r.items ? learningOrder(r).filter((id) => r.items[id]) : []; });
  const prog = progress(), rev = reviews();
  const isDone = (id) => !!items[id] && itemDone(items[id], prog[id]);
  const due = dueReviews().filter((id) => items[id]);
  const dueSet = new Set(due);
  const ahead = Object.keys(rev).filter((id) => items[id] && !dueSet.has(id) && rev[id].due).sort((a, b) => new Date(rev[a].due) - new Date(rev[b].due));
  return { chapters, raws, current: cur, items, chapterOf, order, isDone, due, ahead };
}

/** A queue entry with its item from the chapter's model ({ id, review, early, item, chapter }); null when it cannot load. */
async function resolve(scope, e) {
  if (!e) return null;
  const model = await src.model(scope.chapterOf[e.id]).catch(() => null);
  const item = model && model.items[e.id];
  return item ? { ...e, item, chapter: scope.chapterOf[e.id] } : null;
}

/** The queue from `scope`, resolved: at most `limit` entries, never `exclude`. */
export async function upcoming(scope, { exclude = null, limit = 4 } = {}) {
  if (!scope) return [];
  const q = upNext({ order: scope.order, items: scope.items, isDone: scope.isDone, due: scope.due, ahead: scope.ahead, exclude, limit });
  return (await Promise.all(q.map((e) => resolve(scope, e)))).filter(Boolean);
}

/** «Дальше» from an open item: the head of the queue other than that item (computed now, so after a stored result). */
export async function nextAfter(openId) {
  try {
    const scope = await courseScope();
    const [e] = await upcoming(scope, { exclude: openId, limit: 1 });
    return e || null;
  } catch (err) { return null; }
}

/** The home: the target of «Продолжить» (homeTarget) and the next `more` entries of the queue after it. */
export async function homePlan(current, more = 3) {
  const scope = await courseScope(current);
  if (!scope) return { scope, target: null, list: [] };
  const [head] = upNext({ order: scope.order, items: scope.items, isDone: scope.isDone, due: scope.due, ahead: scope.ahead, limit: 1 });
  const pointer = unfinishedId(scope.isDone);
  const t = homeTarget({ head, pointer: pointer && scope.items[pointer] ? pointer : null, firstToday: firstContinueToday() });
  const target = await resolve(scope, t);
  const list = await upcoming(scope, { exclude: target ? target.id : null, limit: more });
  return { scope, target, list };
}
