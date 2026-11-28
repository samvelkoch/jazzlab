Drum kit samples for the band (played through the speakers only):

- **Unruly Drums** by Karoryfer Samples: https://github.com/sfzinstruments/karoryfer.unruly-drums (branch main, Samples/).
  Licence: the repository's LICENSE is «CC0 1.0 Universal» (Creative Commons Legal Code, CC0 1.0 Universal).
  Used: ride (20" ride, bow, velocity layers 3 and 6), hi-hat (14" hats, foot chick layers 3 and 5 for the jazz grooves;
  closed, stick tip, layers 3 and 6 for the sixteenth-note grooves), kick (20" kick, clean, layers 3 and 6), snare (14"
  snare, centre, layers 3 and 6), brush tap (14" snare, brush, centre, layers 3 and 5), side-stick for the rim and
  cross-stick kinds (14" snare, layers 3 and 5), tom (the 14" snare played as a tom, clean, layer 4), brush swish (0.7 s
  of the 14" snare's brush stir dl2, faded in and out). Round robin 1 of each. Each hit is the close mic plus the
  overheads summed to mono (overheads at 0.7).
- **Versilian Community Sample Library (VCSL)** by Versilian Studios LLC: https://github.com/sgossner/VCSL.
  Licence: the repository's LICENSE is «CC0 1.0 Universal»; its README: «This collection is under a Creative Commons 0 license.»
  Used: hand clap (Idiophones/Struck Idiophones/Claps/Clap_rr1.wav) and shaker (Shaker, Small:
  Mid_ShakerHighFaster_Down_rr1.wav and _Up_rr1.wav).
- **Surdo**: no CC0 surdo was found. `surdo-1` is made here from the Unruly Drums kick (clean, layer 5) pitched down
  five semitones (resampled, so it is also longer and darker).

Changes: cut (0.2–1.5 s, the swish 0.7 s) with a fade at the end, leading silence trimmed, peak-normalised, converted to
mono MP3 (80 kbit/s). `map.json` maps the app's drum kinds to these files (velocity layers) with a level per file, measured
so each kind sits where the synthesised drum of that kind sat against the double bass. Rebuild: `scripts/band_samples.py`.
