# Usage round: keys, «open and practise», the band (2026-11-28)

Three independent pieces of work that came out of the user's own practice with the app. Each ships as its own PR, in
this order: **A. Keys**, **B. Home without a time budget**, **C. The band**. Mockups of A and B, chosen by the user:
`docs/mockups/2026-11-28-usage-fixes/index.html`.

## Why

The user (adult self-learner, Roland FP-30X over MIDI) reported after real use:

1. The 10 / 20 / 40 minute budget failed. He does not know how long he will stay in an exercise or how much time he
   has. He wants to open the app and start or continue, nothing else. After an exercise it is unclear what to do:
   repeat or go on.
2. He wants more options for playing with a band, «the best of iReal Pro for our goals»: a rich background, different
   feels for blues, jazz and bossa, grouped as style packs (iReal has 12 blues styles). He does not tell «аккомпанемент»
   and «джем» apart. He gave the how to us: «расширяй, переделывай, ограничений нет».
3. Coloured keys merge: a black key and the white keys next to it become one purple blob (`#/t/blues/qa-l10`).
4. On a lick (`#/t/blues/lick-l1`) he cannot see in which order to play the purple keys.
5. He asked what the FP-30X MIDI implementation gives us.
6. He likes Piano Marvel's Practice mode: no rhythm, step by step through the notes; a wrong press is shown as a red
   note on the staff, the right one turns green.

## Goals, non-goals, anti-goals

Goals
- A key that must be pressed is always readable as one key, black or white.
- The order of a phrase is visible before and while playing it.
- Home: one action, «Продолжить». After an exercise: one obvious next action.
- One band screen, style packs per genre, more instruments, and the band can sound from the FP-30X itself.

Non-goals
- Teaching the sustain pedal, MIDI clock sync, recording the band to a file.
- Odd metres: every form stays in 4/4.
- Copying iReal Pro's style names, patterns or look.

Anti-goals (a failure even if it works)
- Any time budget, timer or «session length» choice coming back to the home screen.
- A second numbering on the keys that competes with the finger digits.
- A band screen with more knobs in view than now: packs must reduce choice at first sight, not add to it.
- New UI outside the «Обложка» language (zero radius, ink rules, `--hot` only for now / the one primary block, hand
  colours only for hands, text tabs). See `docs/specs/2026-11-21-path-and-visual-language-design.md`.

## Constraints

- Vanilla ES modules, no build step, GitHub Pages from `main`. Pure music logic stays DOM-free and tested in node
  (`tests/*.test.mjs`); `tests/words.test.mjs` must keep passing for any new exercise text.
- Never write a melody from memory; band parts are generated patterns, not transcriptions.
- Samples must be CC0 or equally free, credited in a `CREDITS.md` next to them (as `app/samples/bass/CREDITS.md`).
  The list of files and sources is shown to the user before anything is downloaded.
- What the FP-30X does (from Roland's «MIDI Implementation», v1.00, read on 2026-11-28):
  receives 16 channels, GM2 tones by Bank Select (CC0 / CC32) + Program Change, per-channel Volume (CC7), Pan (CC10),
  Reverb send (CC91); tone list has AcousticBass (121/0/PC33), Combo Jz.Org (0/70/PC19), Nylon-str.Gt (121/0/PC25),
  Vibraphone (121/0/PC12), Tenor Sax (121/0/PC67), Clarinet (121/0/PC72), Trumpet (121/0/PC57), drum sets Jazz Set
  (120/0/PC33) and Brush Set (120/0/PC41) with a per-note drum map. Transmits Hold (CC64, 0–127), Sostenuto, Soft,
  note-off velocity. The document has no MIDI clock and no Local Control. **Not stated in the document:** that the
  drum part is channel 10 (GM2 default, must be confirmed on the instrument), and the latency of Bluetooth MIDI.

## Approaches

**A. Black and white merge** — three were mocked: (A) the black key gets a darker tone of the fill and a 2px ink
outline; (B) a white key is filled only below the black keys; (C) the black key stays black with a coloured block.
The user picked **A**.

**A. Order of a phrase** — (A) running highlight only; (B) numbered path above the keys (numbers collide on the way
back: «1·7»); (C) keys show only now + next, a ribbon of steps under them. The user picked **C plus the «Показать»
run of A**.

**B. Home** — (1) keep the budget but hide it in settings: still a decision the user cannot make; (2) a fixed daily
list without minutes: still ends and still asks «how much»; (3) an endless queue behind one «Продолжить» button.
Picked **3** (the user left it to us after seeing the mockup).

**C. Band sound** — (1) only new samples in the app; (2) only the piano's own GM2 tones over MIDI; (3) both behind one
instrument interface. Picked **3** (our call): 1 alone ignores a free, well-synchronised sound source the user owns;
2 alone leaves the app silent without the piano and depends on unverified facts (drum channel, Bluetooth latency).

## A. Keys

1. **Solid fill on a black key.** Every state that fills a key with a solid colour (`on-*`, `tg-*`, and the `mk-*`
   fills: third, seventh, tension, bass, hit, wrong, and jam / qa «home») draws a black key as: the fill colour mixed
   with ~35% black, plus a 2px `--key-ink` outline on its sides and bottom. White keys are unchanged. One rule in
   `app/css/app.css`, not per screen. Finger badge on a black key: 22px.
2. **Step ribbon** (new shared piece, used wherever a screen now shows all notes of a phrase at once: the lick overview
   and «Ноты» stage in `screens/lick.js`, the phrase display in `screens/qa.js:131`).
   - Keys show only **now** (solid, finger) and **next** (the existing tint form). Nothing else of the phrase is filled.
   - Under the keyboard, one row of steps in playing order: number, note name (the user's naming setting), finger:
     «1 ми♭ п.2 → 2 ми п.3 → …». Ink rules, no pills. The current step sits on `--hot`. A repeated key is simply two
     steps. Clicking a step moves now / next to it. On a phone the row scrolls sideways and keeps the current step in view.
   - A text button «Показать» plays the phrase once in its rhythm at a slow tempo: sound, the solid fill and the
     ribbon's current step move together. It never judges.
   - In stages that follow the learner's playing, the ribbon's current step follows the cursor.
3. **Rhythm stage: no key marks.** While a screen's stage is «Ритм» (pitch does not matter), the keyboard carries no
   colour at all. Applies to the lick and exercise screens.
4. **Practice feedback on the notes** (Piano Marvel's Practice mode; our «Ноты» stage already waits for the right
   key without tempo). Add to the wait mode of `screens/exercise.js` and the lick «Ноты» stage: a wrong press is drawn
   at the current step as a red note (on the staff where there is a staff, on the lick's roll otherwise) and stays
   until the right key is pressed; the right note then turns green and the cursor moves on. Key flashes stay as they are.

Left to the builder: the ribbon's module name and markup, exact «Показать» tempo, how the red note is drawn on the roll.

## B. Home without a time budget

1. **Remove** the 10 / 20 / 40 control, `settings.budget`, `BUDGETS`, `budgetLimits` and the «N минут» figure of the
   mix line. A stored `settings.budget` is ignored.
2. **The queue is endless and has one head.** A pure function (in `app/js/queue.js`, tested in node) returns the
   ordered «what next» list from the path model and the review data:
   - first up to 2 reviews that are due (oldest due first) as a warm-up;
   - then the next unfinished exercise of the path in learning order;
   - after that, further due reviews are woven in: one after every 2 new exercises;
   - the soft lock of steps stays as it is.
3. **Home** (mockup frame 1): the single `--hot` block is a button. Cap «<глава> · шаг N из M», display word
   «ПРОДОЛЖИТЬ», the exercise title, and one muted line saying where the user stopped (the stage, when the exercise
   has stages and was started) or «повтор» for a review. Target: the exercise the user left unfinished last time if
   there is one, otherwise the head of the queue. Under a 1px rule, «Дальше по пути»: the next 3 items of the queue,
   each with its title and `does` line, reviews marked «повтор». No numbers of minutes anywhere. Practice time stays
   in the history screen only.
4. **After an exercise** (mockup frames 2а / 2б), one shared end panel for every screen that can pass an item:
   - passed: cap «Засчитано», the result line the screen already produces, primary `--hot` block «Дальше: <title>»,
     then text buttons «Ещё раз» and «На главную»;
   - not passed: cap «Пока не засчитано», the screen's own reason line, primary «Ещё раз», then «Дальше: <title>»
     and «На главную».
   - «Дальше» is the head of the queue computed after this result is stored.
   - While an exercise is open, its header keeps a quiet «Дальше →» link (same target), so the user can move on at any
     moment without passing.

Left to the builder: where the «left unfinished» pointer is stored, which screens need the end panel wired (all that
call the store's pass / review functions), the wording keys in `i18n.js`.

## C. The band

### One screen

`#/band` and `#/band/<formId>` replace `#/jam` and `#/session` (old routes redirect; old stored settings are read once).
At the top, text tabs **«Один» / «С партнёром»**. «Один» is today's accompaniment: the band loops, the keys show what
sounds good. «С партнёром» is today's jam session with its formats (вопрос-ответ, четвёрки, сессия) and partners.
Form, style, tempo and volume are shared by both tabs and remembered. The «Играть» page gets one row «Бэнд» instead
of two.

### Style packs

`content/jam.json` becomes `jazzlab-jam/2`: `packs: [{ id, title, styles: [styleId] }]` plus the styles. The screen
shows the pack tabs (Блюз · Свинг · Босса) and, under them, the styles of the chosen pack as a text list with a one-line
description each; a form opens on its own genre's pack and default style. Any style still plays over any form.

| Pack | Style | Feel | Band |
|---|---|---|---|
| Блюз | Медленный 12/8 | triplets | brushes, bass on the beats, organ pad, piano fills in the gaps |
| | Чикагский шаффл | swung eighths | sticks, backbeat on 2 and 4, shuffle bass, piano comp |
| | Буги | swung eighths | today's boogie |
| | Новый Орлеан | straight, second-line | marching snare, bass on 1 and the «and» of 2, piano |
| | Госпел | triplets | organ, claps on 2 and 4, bass |
| | Фанк-блюз | straight sixteenths | syncopated bass, tight drums, organ stabs |
| Свинг | Два удара | swing | bass in half notes, ride, sparse comp |
| | Свинг | swing | today's swing with the walking bass |
| | Быстрый свинг | swing, 160+ | walking bass, ride, short comp |
| | Баллада щётками | straight | today's ballad on the brush kit |
| | Органное трио | swing | organ comp, walking bass, ride |
| Босса | Босса | straight | today's bossa, comp on nylon guitar |
| | Медленная босса | straight | the same, softer, vibraphone pad |
| | Самба | straight sixteenths | faster, surdo-like kick, guitar |

The rhythm patterns are our own and generic to each idiom. Tempo defaults and the cells (3–4 per layer, levels 1–3 as
today) are the builder's, reviewed by the lead for musical sense before merge.

### Engine

- **Per-layer grid.** Today everything is in eighth slots. A style's layers (`drums`, `bass`, `comp`, optional `pad`)
  each declare `grid: 8 | 12 | 16` (eighths, triplet eighths, sixteenths); a slot's time is its fraction of the bar.
  `swing` applies to grid 8 only. The partner's phrases, the learner's palette and the form strip stay in eighths.
- **Drums are data.** A drum pattern is content: `{ grid, bars, hits: { ride: [...], snare: [...], ... } }` with
  velocities, replacing the three hard-coded grooves of `app/js/music/drums.js` (which become three patterns with the
  same output; `tests` pin that). New kinds as needed: snare, brush swish / tap, clap, cross-stick, tom.
- **Comp and pad instrument per style**: `piano | organ | guitar | vibes`.
- **Instrument interface with two backends.** One function family «play note / hit of part P at time T» that the band
  screen calls; behind it:
  - *Speakers* (default): Web Audio samples. New sample sets: organ, nylon guitar, vibraphone, a brush kit and the new
    drum kinds, loaded lazily per style.
  - *Piano* (when a MIDI output is connected and the user turns it on): the same events go to the FP-30X on separate
    channels: bass ch 2, comp ch 3, pad ch 4, partner ch 5, drums ch 10. On start the app sends Bank Select + Program
    Change, Volume and Reverb send per channel; on stop All Notes Off on each. Channel 1 (the learner's own playing)
    is never touched. Drum kinds map to the kit's note numbers from the document's drum map.
  - A setting on the band screen, «Звук бэнда: колонки / пианино», remembered. It appears only when a MIDI output
    exists. The 2026-11 decision «the band's bass always from the speakers» is replaced by this switch.
- **Instrument check.** A small section in the existing diagnostics screen: one button per part (bass, organ, guitar,
  vibes, sax, drums) that plays two bars through the piano, so the user can confirm on the real instrument that the
  drum channel and the tones are right. If drums do not sound on channel 10, drums fall back to the speakers.

### Order inside C

C1: one screen + packs UI over today's five styles (no new sound). C2: per-layer grid + data drums + the new styles on
existing sounds where possible. C3: new samples. C4: the MIDI backend and the instrument check. Each is a PR.

Left to the builder: the JSON shapes beyond what is written here, sample sources (shown to the user before download),
how old `jam` / `session` settings are migrated.

## Settled after the builder check (the lead's calls, 2026-11-28)

B
- **The old one-tap session goes away.** `startSession` / `sessionNext` / `sessionAdvance` / `endSession` in
  `store.js`, the «Начать / Продолжить / Закончить занятие» button of `track.js` and `sessionChip` of `ui.js` are
  removed; the header's «Дальше →» link takes the chip's place on every screen that had it. `todayQueue` moves out of
  `screens/track.js` into the pure queue function of `queue.js` (reusing `freshItems`).
- **«Дальше» never points at the item you are on**: it is the first item of the queue other than the open one.
  Moving on does not reorder anything: the skipped item keeps its place in learning order.
- **«Left unfinished»** is one pointer: the last opened item that is not passed. Opening another item moves it;
  passing the item clears it.
- **Warm-up versus unfinished.** On the first «Продолжить» of a calendar day, if reviews are due, the target is a
  review (up to 2 in a row, each reached by «Дальше»); after them, and on every later «Продолжить» of that day, the
  target is the unfinished pointer, else the queue head.
- **Scope of the queue.** It runs along the chapter the user is in; when that chapter's path is done it goes on into
  the next chapter (the soft lock only warns, as today). When every path is done: due reviews; with none due, the
  review whose date is nearest (labelled «повтор заранее»). The queue is never empty while the course has items.
- **End panel.** Shown when a screen has produced a judged result. Screens that only ever pass (no failed state)
  show the «Засчитано» variant; leaving without a result shows no panel, the header link is enough.

C
- **Style ids are kept**: `slow-blues` becomes «Медленный 12/8» (its drums move to grid 12), `swing`, `boogie`,
  `bossa` stay, `ballad` becomes «Баллада щётками». Default styles of the forms do not change; stored ids keep working.
- **Layer grids.** An event's `t` and `d` are in its own layer's slots. The generated walking bass always stays on
  grid 8.
- **Instrument check** lives on the band screen, in its settings next to «Звук бэнда» (not in `screens/diag.js`,
  which is the skills check-up).
- **MIDI.** `sendNote` takes a channel; the band uses channels 2–5 and 10, the echo filter keeps looking at channel 1
  only. In piano mode band events are sent with MIDI timestamps for the same musical time as the speaker events; the
  learner's `latencyMs` calibration is not changed. Whether piano mode needs its own offset is found out in the live
  test, not designed now.

## What is not decided here

- Capturing the sustain pedal (CC64) in recordings: possible, not part of this round.
- Whether the band from the piano becomes the default: decide after the user has tried it on the instrument.
