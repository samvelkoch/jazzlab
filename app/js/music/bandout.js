// Where the band sounds (spec docs/specs/2026-11-28-usage-round-design.md, part C, «Instrument interface with two backends»):
// the screens' schedulers (screens/jam.js mountSolo, screens/session.js mountPartner) hand every band event to one object
//   out.note(part, m, time, dur, vel[, { voice }])   part: 'bass' | 'comp' | 'pad' | 'partner'
//   out.drum(kind, time, vel)
//   out.start() / out.stop() / out.setVol(vg)
// time is the audio clock (audio.now()), vel 0..1 already scaled by the band volume, as the speakers always took it.
//   'speakers' (default): the calls of before (audio.bassNote / voiceNote / saxNote / clarinetNote, the piano voice through
//     the old play1: a connected MIDI piano on channel 1 when settings.pianoSnd, else the sampled piano); C3: the comp / pad
//     voices sampled (organ, guitar, vibes) once loaded, the drums the sampled kit (audio.kitDrum) once loaded, else drum.
//   'piano': the same events to the Roland FP-30X on their own channels, the MIDI timestamp for the same musical time
//     (performance.now() + (time - audio.now()) * 1000, as play1 always did); a part in band.outOff, a part with no
//     channel, or any note the output refuses (it went away) sounds from the speakers instead.
// Channel 1 (0-based 0) is the learner's: never a Program Change or a volume change there.
//
// Channels and tones (Roland «FP-30X MIDI Implementation» v1.00; MSB / LSB / PC as printed, PC 1-based → sent as PC − 1):
//   part      channel (1-based / 0-based)   tone
//   bass      2 / 1                         AcousticBass     121 / 0 / 33
//   comp      3 / 2                         by compVoice: piano → Piano 1 121/0/1, organ → Combo Jz.Org 0/70/19,
//                                           guitar → Nylon-str.Gt 121/0/25, vibes → Vibraphone 121/0/12
//   pad       4 / 3                         by padVoice (else compVoice), the same four
//   partner   5 / 4                         sax → Tenor Sax 121/0/67, clarinet → Clarinet 121/0/72, piano → Piano 1,
//                                           bass → AcousticBass; the drummer has no channel of his own (his fills: drums)
//   drums     10 / 9                        Brush Set 120/0/41 when the groove has brush / tap hits, else Jazz Set 120/0/33
// Channel 10 as the rhythm part is the GM2 default, not stated in the document: the instrument check lets the user hear it.
// On start: per channel Reset All Controllers, Bank Select + Program Change, Volume (CC7: band volume × part balance),
// Reverb send (CC91, a little). The count-in (4 beats, ≥ 0.12 s ahead) lies between them and the first band note, so the
// program has landed before it is needed; the musical grid is not moved. On stop: All Notes Off / All Sounds Off (midi.silence).
// Pure parts (bandPlan, drumNote, vel127, volCC, routeOf, backendOf, checkPlan) and the backends take audio / midi injected:
// no DOM here (tests/bandout.test.mjs).
import { slotTick } from './jam.js';
import { grooveBar } from './drums.js';

export const PARTS = ['bass', 'comp', 'pad', 'partner', 'drums'];
export const CH = { bass: 1, comp: 2, pad: 3, partner: 4, drums: 9 }; // 0-based
/** The tones as printed in the document: [msb, lsb, pc (1-based)]. */
export const TONES = {
  bass: [121, 0, 33], piano: [121, 0, 1], organ: [0, 70, 19], guitar: [121, 0, 25], vibes: [121, 0, 12],
  sax: [121, 0, 67], clarinet: [121, 0, 72],
  jazzKit: [120, 0, 33], brushKit: [120, 0, 41], standardKit: [120, 0, 1]
};
/** The app's drum kinds (audio.drum) → GM2 drum-map note numbers. ONE table, to correct after the test on the piano.
 *  brush / tap: the Brush Set's «Brush Swish» (38) and brush slap (40); hat: the pedal hat (44) for the jazz feels, the
 *  closed hat (42) where a groove runs sixteenths (grid 16: second line, funk). */
export const DRUM_NOTES = {
  kinds: { ride: 51, hat: 44, kick: 36, rim: 37, cross: 37, shaker: 70, snare: 38, brush: 38, tap: 40, clap: 39, tom: 45, surdo: 41 },
  hatGrid16: 42
};
/** Part balance for CC7 (× the band volume). */
export const BALANCE = { bass: 0.9, comp: 0.75, pad: 0.6, partner: 0.9, drums: 0.8 };
export const REVERB = 30; // CC91 (the piano's default 40)
export const DRUM_LEN = 0.1; // s, a drum note's note-off

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
/** 0..1 → MIDI velocity 1..127 (0 → 20, 1 → 127; anything else clamped). */
export const vel127 = (v) => clamp(Math.round(20 + 107 * (Number.isFinite(v) ? v : 0)), 1, 127);
/** CC7 of a part at band volume vg (0..1). The partner does not follow the band volume (he never did on the speakers). */
export const volCC = (part, vg) => clamp(Math.round(127 * (BALANCE[part] == null ? 0.8 : BALANCE[part]) * (part === 'partner' ? 1 : clamp(vg, 0, 1))), 0, 127);

/** The drum kit of a groove: the Brush Set when it has brush or tap hits, else the Jazz Set. */
export function kitOf(groove) {
  const kinds = new Set(((groove && groove.hits) || []).flatMap((b) => Object.keys(b)));
  return kinds.has('brush') || kinds.has('tap') ? 'brushKit' : 'jazzKit';
}
/** The note of a drum kind (grid = the groove's grid); null for an unknown kind. */
export function drumNote(kind, grid = 8) {
  if (kind === 'hat' && grid === 16) return DRUM_NOTES.hatGrid16;
  const n = DRUM_NOTES.kinds[kind];
  return n == null ? null : n;
}
const PARTNER_TONE = { sax: 'sax', clarinet: 'clarinet', piano: 'piano', bass: 'bass' };
const voiceTone = (v) => (TONES[v] && ['piano', 'organ', 'guitar', 'vibes'].includes(v) ? v : 'piano');
/** The channel plan of a style (resolveStyle) and a partner (null for «Один»; 'drums' has no channel):
 *  [{ part, ch (0-based), tone, msb, lsb, pc (0-based) }]. pad only when the style has pad cells. */
export function bandPlan(style, partner = null) {
  const out = [];
  const add = (part, tone) => { const [msb, lsb, pc] = TONES[tone]; out.push({ part, ch: CH[part], tone, msb, lsb, pc: pc - 1 }); };
  add('bass', 'bass');
  add('comp', voiceTone(style.compVoice));
  if (style.pad && style.pad.length) add('pad', voiceTone(style.padVoice || style.compVoice));
  if (partner && PARTNER_TONE[partner]) add('partner', PARTNER_TONE[partner]);
  add('drums', kitOf(style.groove));
  return out;
}
/** 'piano' when the user chose the piano and an output exists, else 'speakers'. */
export const backendOf = (mode, canPlay) => (mode === 'piano' && canPlay ? 'piano' : 'speakers');
/** Where one part sounds. */
export const routeOf = (part, { mode, canPlay, outOff = [] }) => (backendOf(mode, canPlay) === 'piano' && !(outOff || []).includes(part) ? 'piano' : 'speakers');

/** The speakers: the calls of before. setup = { style, partner, pianoSnd }; audio = music/audio.js; midi = { state,
 *  sendNote, silence }; voiceFor = music/jam.js voiceFor. parts = the parts that sound here (null = all: pianoOut passes
 *  the ones it leaves to the speakers).
 *  C3: start() loads the sample sets these parts need (the style's comp / pad voice, the kit), nothing else; until a set
 *  has arrived its notes are the piano (voiceFor / voiceNote) and its drums the synthesised audio.drum. Start is not held
 *  back: the count-in usually covers the load, a slow network hears a few bars of the stand-ins.
 *  drum: the kit sample of the kind (a grid-16 hat = the closed hat, 'hat16'), else audio.drum. vg = the band volume the
 *  velocities arrive scaled by (setVol follows it): the kit picks its layer by the unscaled velocity. */
export function speakersOut({ setup, audio, midi, voiceFor, vg = 1, perfNow = () => performance.now(), parts = null }) {
  let sentMidi = false, level = clamp(vg, 0.05, 1);
  const here = (p) => !parts || parts.includes(p);
  const grid = setup.style && setup.style.groove ? setup.style.groove.grid : 8;
  const dGain = setup.style && setup.style.drumGain != null ? setup.style.drumGain : 1;
  // the piano voice: a connected MIDI piano on channel 1 (settings.pianoSnd), else the sampled piano
  function play1(m, time, dur, v) {
    if (setup.pianoSnd && midi.state().canPlay) { const onMs = perfNow() + (time - audio.now()) * 1000; if (midi.sendNote(m, 25 + 130 * v, onMs, onMs + dur * 1000)) { sentMidi = true; return; } }
    audio.pianoNote(m, time, dur, v);
  }
  return {
    kind: 'speakers',
    start() {
      sentMidi = false;
      const st = setup.style || {}, vs = new Set();
      if (here('comp') && st.compVoice) vs.add(st.compVoice);
      if (here('pad') && st.pad && st.pad.length) vs.add(st.padVoice || st.compVoice);
      vs.forEach((v) => { if (v && v !== 'piano' && audio.preloadVoice) audio.preloadVoice(v); });
      if (here('drums') && audio.preloadKit) audio.preloadKit();
    },
    stop() { if (sentMidi) midi.silence(); sentMidi = false; },
    setVol(v) { level = clamp(v, 0.05, 1); },
    note(part, m, time, dur, vel, opts = {}) {
      if (part === 'bass') { audio.bassNote(m, time, dur, vel); return; }
      if (part === 'partner') {
        const p = setup.partner;
        if (p === 'drums') return;
        if (p === 'sax') audio.saxNote(m, time, dur, vel); else if (p === 'clarinet') audio.clarinetNote(m, time, dur, vel);
        else if (p === 'bass') audio.bassNote(m, time, dur, vel); else play1(m, time, dur, vel);
        return;
      }
      const style = setup.style;
      const voice = opts.voice || voiceFor(part === 'pad' ? style.padVoice || style.compVoice : style.compVoice, audio.voiceReady);
      if (voice === 'piano') play1(m, time, dur, vel); else audio.voiceNote(voice, m, time, dur, vel);
    },
    drum(kind, time, vel) {
      // the layer goes by the groove's own velocity: vel arrives scaled by the band volume and the style's drumGain
      const k = kind === 'hat' && grid === 16 ? 'hat16' : kind;
      if (!(audio.kitDrum && audio.kitDrum(k, time, vel, clamp(vel / (level * dGain), 0, 1)))) audio.drum(kind, time, vel);
    }
  };
}

/** The piano: the band's parts on their channels; outOff parts (and every note the output refuses) on the speakers.
 *  vg = the band volume (0..1) the band's velocities arrive scaled by (not the partner's): on the piano the level is CC7,
 *  the velocity the dynamics. */
export function pianoOut({ setup, audio, midi, voiceFor, outOff = [], vg = 1, perfNow = () => performance.now() }) {
  const plan = bandPlan(setup.style, setup.partner).filter((p) => !outOff.includes(p.part));
  const onPiano = new Set(plan.map((p) => p.part));
  const spk = speakersOut({ setup, audio, midi, voiceFor, vg, perfNow, parts: PARTS.filter((p) => !onPiano.has(p)) });
  const grid = setup.style.groove ? setup.style.groove.grid : 8;
  let level = clamp(vg, 0.05, 1), live = false;
  const msOf = (time) => perfNow() + (time - audio.now()) * 1000;
  const unscale = (part, vel) => (part === 'partner' ? vel : vel / level); // the partner's velocities come unscaled
  return {
    kind: 'piano', plan,
    start() {
      spk.start(); live = true;
      if (midi.bandLock) midi.bandLock(true);
      const at = perfNow();
      plan.forEach((p) => {
        midi.sendCC(p.ch, 121, 0, at);
        midi.sendProgram(p.ch, p.msb, p.lsb, p.pc, at);
        midi.sendCC(p.ch, 7, volCC(p.part, level), at);
        midi.sendCC(p.ch, 91, REVERB, at);
      });
    },
    stop() {
      if (live) midi.silence();
      live = false; spk.stop();
      if (midi.bandLock) midi.bandLock(false);
    },
    setVol(v) {
      level = clamp(v, 0.05, 1); spk.setVol(v);
      if (live) plan.forEach((p) => midi.sendCC(p.ch, 7, volCC(p.part, level)));
    },
    note(part, m, time, dur, vel, opts = {}) {
      if (!onPiano.has(part) || !midi.state().canPlay) { spk.note(part, m, time, dur, vel, opts); return; }
      const on = msOf(time);
      if (!midi.sendNote(m, vel127(unscale(part, vel)), on, on + dur * 1000, CH[part])) spk.note(part, m, time, dur, vel, opts);
    },
    drum(kind, time, vel) {
      const n = drumNote(kind, grid);
      if (!onPiano.has('drums') || n == null || !midi.state().canPlay) { spk.drum(kind, time, vel); return; }
      const on = msOf(time);
      if (!midi.sendNote(n, vel127(unscale('drums', vel)), on, on + DRUM_LEN * 1000, CH.drums)) spk.drum(kind, time, vel);
    }
  };
}

/** The backend for a run: band = the stored band choices ({ out, outOff }). */
export function createBandOut({ band = {}, setup, audio, midi, voiceFor, vg = 1, perfNow }) {
  const canPlay = !!(midi && midi.state && midi.state().canPlay);
  const args = { setup, audio, midi, voiceFor, vg, perfNow, outOff: Array.isArray(band.outOff) ? band.outOff : [] };
  return backendOf(band.out, canPlay) === 'piano' ? pianoOut(args) : speakersOut(args);
}

// ---------- the instrument check: two bars of each, through the piano ----------
export const CHECKS = ['bass', 'organ', 'guitar', 'vibes', 'sax', 'clarinet', 'drums', 'brushes'];
const CHECK_BPM = 112;
/** What a check button plays. grooves = jam.grooves (the real swing and brush patterns, through the real note map).
 *  Returns { id, part, ch, tone, msb, lsb, pc (0-based), notes: [{ at (s from the start), m, dur, v (1..127) }] }. */
export function checkPlan(id, grooves = {}) {
  const beat = 60 / CHECK_BPM, bar = 4 * beat;
  const q = (ms, len = 0.9, v = 0.6) => ms.map((m, i) => ({ at: i * beat, m, dur: beat * len, v: vel127(v) }));
  let part, tone, notes;
  if (id === 'bass') { part = 'bass'; tone = 'bass'; notes = q([36, 40, 43, 45, 46, 45, 43, 40]); } // a walking line on C7
  else if (id === 'organ' || id === 'guitar' || id === 'vibes') {
    part = id === 'vibes' ? 'pad' : 'comp'; tone = id; // the vibes on the pad channel: both chord channels get heard
    notes = [[0, [52, 58, 62]], [2, [52, 58, 62]], [4, [51, 57, 62]], [6, [51, 57, 60]]]
      .flatMap(([b, ms]) => ms.map((m) => ({ at: b * beat, m, dur: beat * 1.8, v: vel127(0.55) }))); // C9, F9 shells
  } else if (id === 'sax' || id === 'clarinet') {
    part = 'partner'; tone = id;
    notes = [60, 63, 65, 66, 67, 70, 72, 70, 67, 65, 63, 60].map((m, i) => ({ at: i * beat / 2, m, dur: i === 11 ? beat * 2 : beat / 2 * 0.9, v: vel127(0.65) }));
  } else if (id === 'drums' || id === 'brushes') {
    part = 'drums';
    const gr = grooves[id === 'brushes' ? 'brush' : 'swing'];
    tone = id === 'brushes' ? 'brushKit' : 'jazzKit';
    notes = [];
    if (gr) for (let b = 0; b < 2; b++) grooveBar(gr, b).forEach((x) => {
      const n = drumNote(x.kind, gr.grid);
      if (n != null) notes.push({ at: b * bar + slotTick(x.t, gr.grid, id === 'drums') / 48 * bar, m: n, dur: DRUM_LEN, v: vel127(x.v) });
    });
  } else return null;
  const [msb, lsb, pc] = TONES[tone];
  return { id, part, ch: CH[part], tone, msb, lsb, pc: pc - 1, notes: notes.sort((a, b) => a.at - b.at) };
}
/** Play a check through the piano now (program, volume, then the notes 150 ms later). Returns the plan or null. */
export function playCheck(id, { midi, grooves, vg = 0.65, perfNow = () => performance.now() }) {
  const p = checkPlan(id, grooves);
  if (!p || !midi.state().canPlay) return null;
  const at = perfNow();
  midi.sendCC(p.ch, 121, 0, at);
  midi.sendProgram(p.ch, p.msb, p.lsb, p.pc, at);
  midi.sendCC(p.ch, 7, volCC(p.part, vg), at);
  midi.sendCC(p.ch, 91, REVERB, at);
  const t0 = at + 150;
  p.notes.forEach((n) => midi.sendNote(n.m, n.v, t0 + n.at * 1000, t0 + (n.at + n.dur) * 1000, p.ch));
  return p;
}
