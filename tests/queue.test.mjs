// The endless queue (app/js/queue.js upNext / homeTarget): warm-up, weave, exclude, chapters, all done, empty course.
import assert from 'node:assert/strict';
import { upNext, homeTarget, WARMUP, WEAVE } from '../app/js/queue.js';

const mk = (ids, kind = 'lick') => Object.fromEntries(ids.map((id) => [id, { kind }]));
// two chapters: a1..a4 then b1..b3, in learning order
const items = { ...mk(['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3']), r1: { kind: 'lick' }, r2: { kind: 'lick' }, r3: { kind: 'lick' }, r4: { kind: 'lick' } };
const order = ['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3'];
const doneSet = (ids) => (id) => ids.includes(id);
const ids = (q) => q.map((e) => e.id);

assert.equal(WARMUP, 2); assert.equal(WEAVE, 2);

// warm-up: at most 2 due reviews first (oldest first), then new items
let q = upNext({ order, items, isDone: doneSet(['r1', 'r2', 'r3', 'r4']), due: ['r1', 'r2', 'r3', 'r4'], limit: 4 });
assert.deepEqual(ids(q), ['r1', 'r2', 'a1', 'a2'], 'warm-up of 2, then new');
assert.deepEqual(q.map((e) => e.review), [true, true, false, false]);

// weave: one more due review after every 2 new items, the rest of the reviews once the new ones run out
q = upNext({ order, items, isDone: doneSet(['r1', 'r2', 'r3', 'r4']), due: ['r1', 'r2', 'r3', 'r4'], limit: 20 });
assert.deepEqual(ids(q), ['r1', 'r2', 'a1', 'a2', 'r3', 'a3', 'a4', 'r4', 'b1', 'b2', 'b3']);
q = upNext({ order, items, isDone: doneSet(['r1']), due: ['r1'], limit: 4 });
assert.deepEqual(ids(q), ['r1', 'a1', 'a2', 'a3'], 'one review due: it is the whole warm-up');
q = upNext({ order: ['a1'], items, isDone: doneSet(['r1', 'r2', 'r3']), due: ['r1', 'r2', 'r3'], limit: 9 });
assert.deepEqual(ids(q), ['r1', 'r2', 'a1', 'r3'], 'new items run out: the remaining reviews follow');

// done items are skipped; the first unfinished one is the head
q = upNext({ order, items, isDone: doneSet(['a1', 'a2']), limit: 2 });
assert.deepEqual(ids(q), ['a3', 'a4']);

// exclude: the open item is never returned (neither as new nor as review), the rest keep their order
q = upNext({ order, items, isDone: doneSet(['a1']), exclude: 'a2', limit: 3 });
assert.deepEqual(ids(q), ['a3', 'a4', 'b1'], 'skipping the open item does not reorder anything');
q = upNext({ order, items, isDone: doneSet(['r1', 'r2', 'r3']), due: ['r1', 'r2', 'r3'], exclude: 'r1', limit: 3 });
assert.deepEqual(ids(q), ['r2', 'r3', 'a1'], 'the open review is not offered again');

// cross-chapter: when the chapter is done the queue goes on into the next one
q = upNext({ order, items, isDone: doneSet(['a1', 'a2', 'a3', 'a4']), limit: 2 });
assert.deepEqual(ids(q), ['b1', 'b2']);

// all done: due reviews; with none due, the nearest review flagged early; with no review at all, the items again
const all = doneSet([...order, 'r1', 'r2']);
q = upNext({ order, items, isDone: all, due: ['r2'], ahead: ['r1'], limit: 3 });
assert.deepEqual(q, [{ id: 'r2', review: true }]);
q = upNext({ order, items, isDone: all, due: [], ahead: ['r1', 'r2'], limit: 1 });
assert.deepEqual(q, [{ id: 'r1', review: true, early: true }], 'nearest review, early');
q = upNext({ order, items, isDone: all, due: [], ahead: ['r1'], exclude: 'r1', limit: 2 });
assert.deepEqual(ids(q), ['a1', 'a2'], 'never empty while the course has items');
assert.ok(q.every((e) => e.early));

// empty course
assert.deepEqual(upNext({ order: [], items: {}, isDone: () => false }), []);

// the kind rules of freshItems still hold: a check-up is never offered, one melody at a time, a performance waits
const its = { d: { kind: 'diag' }, m1: { kind: 'melody' }, m2: { kind: 'melody' }, x: { kind: 'lick' }, p: { kind: 'perform' } };
q = upNext({ order: ['d', 'm1', 'm2', 'x', 'p'], items: its, isDone: () => false, limit: 9 });
assert.deepEqual(ids(q), ['m1', 'x']);

// home target: the first «Продолжить» of a day warms up on a due review; later the unfinished item, else the head
const head = { id: 'r1', review: true };
assert.deepEqual(homeTarget({ head, pointer: 'a3', firstToday: true }), head);
assert.deepEqual(homeTarget({ head, pointer: 'a3', firstToday: false }), { id: 'a3', review: false });
assert.deepEqual(homeTarget({ head: { id: 'a1', review: false }, pointer: 'a3', firstToday: true }), { id: 'a3', review: false }, 'nothing due: the unfinished item');
assert.deepEqual(homeTarget({ head, pointer: null, firstToday: false }), head);
assert.deepEqual(homeTarget({ head: { id: 'r1', review: true, early: true }, pointer: 'a3', firstToday: true }), { id: 'a3', review: false }, 'an early review is no warm-up');
assert.equal(homeTarget({ head: null }), null);

console.log('ok: queue (warm-up, weave, exclude, chapters, all done, home target)');
