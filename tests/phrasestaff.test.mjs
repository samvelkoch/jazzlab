// The phrase on the staff («Ноты» on the lick and question-and-answer screens): lick notes → the exercise shape createStaff
// draws, plus the staff index of each ribbon step. Run: node tests/phrasestaff.test.mjs
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { phraseToStaff, phraseSteps } from '../app/js/music/lickfb.js';
import { lickNotes, lickSpell } from '../app/js/music/forms.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const l1 = JSON.parse(readFileSync(join(root, 'content/licks/l1.json'), 'utf8'));
const notes = lickNotes(l1, 'C7');
const spelled = (e) => e.name || lickSpell(e.m, e.deg); // the lick screen's spelling (keys, ribbon)

// l1 in C: bar 1 = E♭4 E4 G4 (a quarter) B♭4 G4 F4 E♭4, bar 2 = C4 (a half); fingers 2 3 4 5 4 3 2 1
{
  const { ex, at } = phraseToStaff(notes, spelled);
  assert.equal(ex.per, 8); assert.equal(ex.beats, 4); assert.equal(ex.bars.length, 2);
  assert.deepEqual(ex.dyn, []);
  const b1 = ex.bars[0].rh, b2 = ex.bars[1].rh;
  assert.deepEqual(b1.map((e) => e.notes), [['Eb4'], ['E4'], ['G4'], ['Bb4'], ['G4'], ['F4'], ['Eb4']]);
  assert.deepEqual(b1.map((e) => e.t), [0, 1, 2, 4, 5, 6, 7]);
  assert.deepEqual(b1.map((e) => e.d), [1, 1, 2, 1, 1, 1, 1]);
  assert.deepEqual(b2.map((e) => [e.t, e.d, e.notes]), [[0, 4, ['C4']]]);
  assert.deepEqual([...b1, ...b2].map((e) => e.f), [[2], [3], [4], [5], [4], [3], [2], [1]]);
  assert.ok(ex.bars.every((b) => b.lh.length === 0));
  // step k of the ribbon → the staff index (bar * 8 + slot)
  assert.equal(at.length, phraseSteps(notes).length);
  assert.deepEqual(at, [0, 1, 2, 4, 5, 6, 7, 8]);
  // flats stay flats (drawn as ♭ on the staff, the same spelling as the ribbon)
  assert.deepEqual(phraseSteps(notes, spelled).map((s) => s.name), [...b1, ...b2].map((e) => e.notes[0]));
}
// a short phrase still gets its bars; a note is cut at the barline and at the next onset; one slot = one chord
{
  const { ex, at } = phraseToStaff([{ t: 6, d: 4, m: 64, f: 3, name: 'E4' }, { t: 2, d: 6, m: 60, f: 1, name: 'C4' }, { t: 2, d: 2, m: 67, f: 5, name: 'G4' }]);
  assert.equal(ex.bars.length, 2);
  assert.deepEqual(ex.bars[0].rh.map((e) => [e.t, e.d, e.notes, e.f]), [[2, 4, ['C4', 'G4'], [1, 5]], [6, 2, ['E4'], [3]]]);
  assert.deepEqual(ex.bars[1].rh, []);
  assert.deepEqual(at, [2, 2, 6]);
}
// no fingers: an empty finger list; a phrase longer than 2 bars gets more bars
{
  const { ex } = phraseToStaff([{ t: 17, d: 1, m: 62, f: 0, name: 'D4' }]);
  assert.equal(ex.bars.length, 3);
  assert.deepEqual(ex.bars[2].rh.map((e) => [e.t, e.f]), [[1, []]]);
}
