// Local persistence (this device only). Every access is guarded: storage can be unavailable
// (private mode, blocked site data) and the app must still work.
import { dayKey, addToDay } from './days.js';
import { clampLatency } from './timing.js';

export const PREFIX = 'jazzlab:';
const mem = new Map();

export const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(PREFIX + key); return v === null ? fallback : JSON.parse(v); }
    catch (e) { return mem.has(key) ? mem.get(key) : fallback; }
  },
  set(key, value) {
    mem.set(key, value);
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (e) { /* memory only */ }
  }
};

// ---- progress ----
// progress = { [exerciseId]: { stages: {notes: true, tempo: true, memory: true}, bestTempo: 84, last: ISO } }
export function progress() { return store.get('progress', {}); }
export function exProgress(id) { return progress()[id] || { stages: {}, bestTempo: 0 }; }
export function updateEx(id, fn) {
  const all = progress();
  const cur = all[id] || { stages: {}, bestTempo: 0 };
  all[id] = { ...fn(cur), last: new Date().toISOString() };
  store.set('progress', all);
  store.set('lastExercise', id);
}
export const isDone = (p) => !!(p && p.stages && (p.stages.tempo || p.stages.done));
/** Done-ness of a track item (the track screen and today's queue). A left-hand pattern is passed only «by heart»:
 *  that is where its spaced review starts, so stopping at «in tempo» would leave it off review for good.
 *  A performance has no pass: it counts as done once it has a recorded run (perform.js keeps `runs`).
 *  Every other kind (and the Riffs course, which keeps isDone) passes as before. */
export const itemDone = (item, p) => (item && item.kind === 'pattern' ? !!(p && p.stages && p.stages.memory)
  : item && item.kind === 'perform' ? !!(p && p.runs >= 1) : isDone(p));

// ---- history by day (days.js): seconds, passes, reviews, choruses ----
/** Add counters to the day of `now` (a day starts at 04:00). */
export function logDay(delta, now = new Date()) { store.set('days', addToDay(store.get('days', {}), dayKey(now), delta)); }
export function days() { return store.get('days', {}); }

// ---- practice time (seconds), counted only while actually playing ----
let lastActive = 0, pending = 0, flushT = 0;
export function practiceSeconds() { return store.get('practiceSec', 0) + pending; }
/** Seconds not yet written (they are added to today's row on the next flush). */
export const pendingSeconds = () => pending;
/** Call on every note / playback tick. Counts up to 5 s of wall time per call. */
export function markActive() {
  const now = Date.now();
  if (lastActive) pending += Math.min(5, (now - lastActive) / 1000);
  lastActive = now;
  if (!flushT) flushT = setTimeout(() => {
    store.set('practiceSec', store.get('practiceSec', 0) + pending);
    if (pending > 0) logDay({ sec: pending });
    pending = 0; flushT = 0;
  }, 5000);
}
export function idle() { lastActive = 0; }

// ---- spaced review ----
// review = { [itemId]: { due: ISO, interval: days, n: successes in a row, last: ISO } }
// Every call that changes the schedule is logged for the day: a first pass as `passed`, a pass of a due item as
// `reviewsOk`, a failure that moves the item back as `reviewsFail` (a repeated failure on the same day changes nothing).
export const REVIEW_STEPS = [1, 3, 7, 14, 30];
export function reviews() { return store.get('review', {}); }
/** Called when an item is passed (first time or on review). ok=false sends it back to day 1. */
export function scheduleReview(id, ok, now = new Date()) {
  const all = reviews();
  const cur = all[id] || { n: 0 };
  // passing again before the due date is practice, not a review: keep the schedule as it is
  if (ok && cur.due && new Date(cur.due) > now) return cur;
  const n = ok ? Math.min(cur.n + 1, REVIEW_STEPS.length) : 0;
  const days = REVIEW_STEPS[Math.max(0, Math.min(n, REVIEW_STEPS.length) - 1)] || REVIEW_STEPS[0];
  const due = new Date(now); due.setHours(4, 0, 0, 0); due.setDate(due.getDate() + (ok ? days : 1));
  const changed = due.toISOString() !== cur.due || n !== cur.n;
  all[id] = { due: due.toISOString(), interval: ok ? days : 1, n, last: now.toISOString() };
  store.set('review', all);
  if (changed) logDay(ok ? (cur.due ? { reviewsOk: 1 } : { passed: 1 }) : { reviewsFail: 1 }, now);
  return all[id];
}
/** Ids due today or earlier, earliest first. */
export function dueReviews(now = new Date()) {
  const all = reviews();
  return Object.keys(all).filter((id) => new Date(all[id].due) <= now).sort((a, b) => new Date(all[a].due) - new Date(all[b].due));
}
/** "In long-term memory" = interval of 14 days or more. */
export const longTerm = (r) => !!(r && r.interval >= 14);

// ---- «left unfinished» and the day's first «Продолжить» (the home's target, queue.js homeTarget) ----
// 'unfinished' = the id of the last opened track item that was not passed. Opening another not-passed item moves it;
// a passed item does not count (the pointer is read through `isDone`, so passing the item clears it).
// 'homeDay' = the day key (days.js, the day starts at 04:00) of the last «Продолжить» pressed on the home.
/** An item screen opened: `passed` = the item is already done (then the pointer stays where it is). */
export function noteOpened(id, passed) { if (id && !passed) store.set('unfinished', id); }
/** The unfinished item, or null; a pointer to an item that has been passed meanwhile is cleared. */
export function unfinishedId(isDone) {
  const id = store.get('unfinished', null);
  if (!id) return null;
  if (isDone(id)) { store.set('unfinished', null); return null; }
  return id;
}
/** True until «Продолжить» has been pressed on the home this calendar day. */
export const firstContinueToday = (now = new Date()) => store.get('homeDay', null) !== dayKey(now);
export function noteContinue(now = new Date()) { store.set('homeDay', dayKey(now)); }

// ---- timing offset (timing.js): settings.latencyMs, ms subtracted from every input time ----
export const latencyMs = () => clampLatency(store.get('settings', {}).latencyMs);
export function setLatencyMs(v) { const ms = clampLatency(v); store.set('settings', { ...store.get('settings', {}), latencyMs: ms }); return ms; }
