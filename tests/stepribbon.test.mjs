// The step ribbon's steps: a phrase in playing order, one step per note. Run: node tests/stepribbon.test.mjs
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { phraseSteps } from '../app/js/music/lickfb.js';
import { lickNotes } from '../app/js/music/forms.js';
import { noteName } from '../app/js/music/notes.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const l1 = JSON.parse(readFileSync(join(root, 'content/licks/l1.json'), 'utf8'));
const notes = lickNotes(l1, 'C7');

// l1 in C: E♭4(2) E4(3) G4(4) B♭4(5) G4(4) F4(3) E♭4(2) C4(1); E♭4 and G4 come twice, so they are two steps each
{
  const s = phraseSteps(notes, (e) => e.name);
  assert.deepEqual(s.map((x) => x.name), ['Eb4', 'E4', 'G4', 'Bb4', 'G4', 'F4', 'Eb4', 'C4']);
  assert.deepEqual(s.map((x) => x.f), [2, 3, 4, 5, 4, 3, 2, 1]);
  assert.deepEqual(s.map((x) => x.m), [63, 64, 67, 70, 67, 65, 63, 60]);
}
// the user's naming mode is the caller's: Russian names without the octave
{
  const s = phraseSteps(notes, (e) => noteName(e.name, 'ru'));
  assert.deepEqual(s.map((x) => x.name), ['Ми♭', 'Ми', 'Соль', 'Си♭', 'Соль', 'Фа', 'Ми♭', 'До']);
}
// names off: empty names; no finger → null; order by time even when the input is not sorted
{
  const s = phraseSteps([{ t: 2, m: 64, f: 0 }, { t: 0, m: 60, f: 1 }, { t: 2, m: 67, f: 3 }]);
  assert.deepEqual(s, [{ name: '', f: 1, m: 60 }, { name: '', f: null, m: 64 }, { name: '', f: 3, m: 67 }]);
}
console.log('stepribbon: ok');
