// The drummer as data (content/jam.json `grooves`, jazzlab-jam/2): a groove is { id, grid: 8 | 12 | 16, bars: 1 | 2,
// hits: [ { <kind>: [[t, vel], …] } per bar ] }; t is a slot of the groove's own grid (eighths, triplet eighths, sixteenths),
// kind is an audio.drum kind. A two-bar groove alternates by the parity of the bar counted from the start of the run (the
// bossa clave: bar A on even bars, bar B on odd). Pure: no audio, no DOM (tests/jam.test.mjs). The screens turn the hits
// into times with slotTick (music/jam.js) and play them with audio.drum, scaled by the style's drumGain and the volume.
// The three grooves of before (swing, straight, bossa) are three entries of jam.json with exactly the old hits and velocities;
// BASIC_GROOVES below is the same three for the exercise screens' beat (music/beat.js), which do not load jam.json
// (tests/jam.test.mjs pins both against the old output).

export const GRIDS = [8, 12, 16];

const EIGHTS = (a, b) => [0, 1, 2, 3, 4, 5, 6, 7].map((t) => [t, t % 2 ? b : a]);
export const BASIC_GROOVES = {
  // ride "ding ding-a ding ding-a", hi-hat foot on 2 and 4, a feathered kick on every beat
  swing: { grid: 8, bars: 1, hits: [{ ride: [[0, 0.75], [2, 0.9], [3, 0.55], [4, 0.75], [6, 0.9], [7, 0.55]], hat: [[2, 0.9], [6, 0.9]], kick: [[0, 0.25], [2, 0.25], [4, 0.25], [6, 0.25]] }] },
  // ride eighths, hat on 2 and 4, kick on 1 and 3
  straight: { grid: 8, bars: 1, hits: [{ ride: EIGHTS(0.8, 0.5), hat: [[2, 0.9], [6, 0.9]], kick: [[0, 0.6], [4, 0.45]] }] },
  // shaker eighths, the dotted-quarter + eighth kick, rim on the 3-2 bossa clave over two bars
  bossa: { grid: 8, bars: 2, fill: 'rim', hits: [
    { shaker: EIGHTS(0.55, 0.4), kick: [[0, 0.5], [3, 0.35], [4, 0.5], [7, 0.35]], rim: [[0, 0.6], [3, 0.6], [6, 0.6]] },
    { shaker: EIGHTS(0.55, 0.4), kick: [[0, 0.5], [3, 0.35], [4, 0.5], [7, 0.35]], rim: [[2, 0.6], [5, 0.6]] }
  ] }
};
/** The basic groove of an exercise screen: bossa for a bossa form, else swing or straight by the swing flag. */
export const basicGroove = ({ swing = false, style = null } = {}) => BASIC_GROOVES[style === 'bossa' ? 'bossa' : swing ? 'swing' : 'straight'];

/** The hits of bar `bar` (0-based from the start of the run): [{ kind, t, v }], sorted by t then kind. */
export function grooveBar(groove, bar = 0) {
  const n = groove.hits.length, one = groove.hits[((bar % n) + n) % n] || {};
  const out = [];
  Object.entries(one).forEach(([kind, list]) => list.forEach(([t, v]) => out.push({ kind, t, v })));
  return out.sort((a, b) => a.t - b.t || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
}

/** Problems of a groove (an empty list = fine): grid, bars, slots inside the bar, velocities 0..1, known kinds. */
export function grooveErrors(groove, kinds) {
  const errs = [], g = groove.grid;
  if (!GRIDS.includes(g)) errs.push(`grid ${g}`);
  if (!Array.isArray(groove.hits) || groove.hits.length !== groove.bars || ![1, 2].includes(groove.bars)) errs.push('bars / hits');
  (groove.hits || []).forEach((bar, b) => Object.entries(bar).forEach(([kind, list]) => {
    if (kinds && !kinds.includes(kind)) errs.push(`bar ${b}: kind ${kind}`);
    list.forEach(([t, v]) => {
      if (!Number.isInteger(t) || t < 0 || t >= g) errs.push(`bar ${b}: ${kind} t ${t}`);
      if (!(v > 0 && v <= 1)) errs.push(`bar ${b}: ${kind} v ${v}`);
    });
  }));
  return errs;
}
