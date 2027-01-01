# Sounds of AeonTune

Generated from the code of the studio by `npm run aeon -- --instruments`. Do not edit.

## Drum machines

The `presetId` of a track on channel 9 with its name in the studio, and the MIDI pitches that have a sound. The controls are those of `drumShapes`, whose ranges are in [format.md](format.md).

### `tr-808` (Tuoni)

36/35 Kick, 38/40 Snare, 39 Clap, 42/44 Closed hi-hat, 46 Open hi-hat, 37 Rim, 41/43 Low tom, 45/47 Mid tom, 48/50 High tom, 49/57 Crash, 56 Cowbell, 62 High conga, 63 Mid conga, 64 Low conga, 70 Maracas, 75 Claves.

Controls: 36 `tune`, `length`, `body`, `fall`; 38 `tune`, `length`; 42 `tune`, `length`, `tone`; 46 `tune`, `length`, `tone`.

### `tr-909` (Kaleva)

36/35 Kick, 38/40 Snare, 39 Clap, 42/44 Closed hi-hat, 46 Open hi-hat, 37 Rim, 41/43 Low tom, 45/47 Mid tom, 48/50 High tom, 49/57 Crash, 51/53/59 Ride.

Controls: 36 `tune`, `length`, `body`, `fall`; 38 `tune`, `length`; 42 `tune`, `length`, `tone`; 46 `tune`, `length`, `tone`.

### `tuoni-model` (Tuoni model)

36/35 Kick, 38/40 Snare, 39 Clap, 42/44 Closed hi-hat, 46 Open hi-hat, 37 Rim, 41/43 Low tom, 45/47 Mid tom, 48/50 High tom, 49/57 Crash, 56 Cowbell, 62 High conga, 63 Mid conga, 64 Low conga, 70 Maracas, 75 Claves.

Controls: 36 `tune`, `length`, `body`, `fall`; 38 `tune`, `length`; 42 `tune`, `length`, `tone`; 46 `tune`, `length`, `tone`.

### `cr-78` (Mielikki)

36/35 Kick, 38/40 Snare, 42/44 Closed hi-hat, 46 Open hi-hat, 37 Rim, 49/57 Crash, 56 Cowbell, 60 High bongo, 61 Low bongo, 64 Low conga, 70 Maracas, 75 Claves, 54 Tambourine, 73 Güiro, 81 Metallic beat.

Controls: 36 `tune`, `length`, `body`; 38 `tune`, `length`; 42 `tune`, `length`, `tone`; 46 `tune`, `length`, `tone`.

### `tr-606` (Sampsa)

36/35 Kick, 38/40 Snare, 42/44 Closed hi-hat, 46 Open hi-hat, 41/43 Low tom, 48/50 High tom, 49/57 Crash.

Controls: 36 `tune`, `length`, `body`, `fall`; 38 `tune`, `length`; 42 `tune`, `length`, `tone`; 46 `tune`, `length`, `tone`.

### `chip` (Chip)

36/35 Kick, 38/40 Snare, 39 Clap, 42/44 Closed hi-hat, 46 Open hi-hat, 37 Rim, 41/43 Low tom, 45/47 Mid tom, 48/50 High tom, 49/57 Crash, 51/53/59 Ride, 56 Cowbell, 75 Claves.

Controls: 36 `tune`, `length`, `body`, `fall`; 38 `tune`, `length`; 42 `tune`, `length`, `tone`; 46 `tune`, `length`, `tone`.

### `sid` (Ahjo Vasara)

36/35 Kick, 38/40 Snare, 39 Clap, 42/44 Closed hi-hat, 46 Open hi-hat, 37 Rim, 41/43 Low tom, 45/47 Mid tom, 48/50 High tom, 49/57 Crash, 56 Cowbell.

Controls: 36 `tune`, `length`, `body`, `fall`; 38 `tune`, `length`; 42 `tune`, `length`, `tone`; 46 `tune`, `length`, `tone`.

### `hex` (Hex)

36/35 Kick, 38/40 Snare, 39 Clap, 42/44 Closed hi-hat, 46 Open hi-hat, 37 Rim, 41/43 Low tom, 45/47 Mid tom, 48/50 High tom, 49/57 Crash.

Controls: 36 `tune`, `length`, `body`, `fall`; 38 `tune`, `length`; 42 `tune`, `length`, `tone`; 46 `tune`, `length`, `tone`.

### `kohina` (Kohina)

36/35 Kick, 38/40 Snare, 39 Clap, 42/44 Closed hi-hat, 46 Open hi-hat, 49/57 Crash.

Controls: 36 `tune`, `length`, `body`, `fall`; 38 `tune`, `length`; 42 `tune`, `length`, `tone`; 46 `tune`, `length`, `tone`.

### `gm` (GM)

36/35 Kick, 38/40 Snare, 39 Clap, 42/44 Closed hi-hat, 46 Open hi-hat, 37 Rim, 41/43 Low tom, 45/47 Mid tom, 48/50 High tom, 49/57 Crash, 51/53/59 Ride, 56 Cowbell, 60 High bongo, 61 Low bongo, 62 Mute high conga, 63 Open high conga, 64 Low conga, 70 Maracas, 75 Claves, 54 Tambourine, 73 Short güiro, 81 Open triangle, 52 Chinese cymbal, 55 Splash cymbal, 58 Vibraslap, 65 High timbale, 66 Low timbale, 67 High agogo, 68 Low agogo, 69 Cabasa, 71 Short whistle, 72 Long whistle, 74 Long güiro, 76 High wood block, 77 Low wood block, 78 Mute cuíca, 79 Open cuíca, 80 Mute triangle.

Controls: 36 `tune`, `length`, `body`, `fall`; 38 `tune`, `length`; 42 `tune`, `length`, `tone`; 46 `tune`, `length`, `tone`.

## Instruments

The `presetId` of a melodic track. The `program` of its `patch` is one of the programs, and
`values` holds only the controls that are turned away from the program. The value of a switch
is the number before its name. The first program is the default. A name in parentheses is what the
studio shows, where it is not the ID.

### `otava` (Otava)

Programs:

- Arp: `plough-pluck`, `gate-runner`, `hollow-step`, `glass-bell`, `soft-lantern`, `bright-arp`, `octave-hopper`, `blip-stream`, `night-runner`, `sync-sparks`, `rubber-square`, `acid-thread`, `fifth-cascade`, `tin-rain`, `slow-tide`, `triplet-chimes`, `wobble-steps`
- Lead: `north-lead` (Northern Lead), `sync-blade`, `square-one`, `soft-whistle`, `storm-lead`
- Pad: `seven-sisters`, `polar-strings`, `dark-hall`, `glass-pad`, `tidal-sweep`, `warm-pad`
- Bass: `deep-sub`, `rolling-bass`, `rubber-bass`, `growl-bass`
- Stab: `warehouse-stab`, `fifth-stab`, `organ-stab`, `brass-stab`

Controls:

- `osc1Wave`: 0 Super saw, 1 Saw, 2 Pulse, 3 Triangle, 4 Noise
- `detune`: 0 to 1 (±1.2 ct to ±196.2 ct)
- `superMix`: 0 to 1 (0% to 100%)
- `spread`: 0 to 1 (0% to 100%)
- `pulseWidth`: 0.05 to 0.95 (5% to 95%)
- `osc2Wave`: 0 Saw, 1 Pulse, 2 Triangle
- `osc2Semi`: -24 to 24 (-24 st to +24 st)
- `osc2Fine`: -50 to 50 (-50.0 ct to +50.0 ct)
- `osc2Mod`: 0 Off, 1 Ring, 2 Sync
- `balance`: 0 to 1 (100:0 to 0:100)
- `sub`: 0 to 1 (0% to 100%)
- `level`: -24 to 6 (-24.0 dB to +6.0 dB)
- `filterType`: 0 LP 24, 1 LP 12, 2 BP, 3 HP
- `cutoff`: 0 to 1 (20.0 Hz to 20.0 kHz)
- `resonance`: 0 to 1 (0% to 100%)
- `keyFollow`: 0 to 1 (0% to 100%)
- `envDepth`: -1 to 1 (-8.0 oct to +8.0 oct)
- `velCutoff`: 0 to 1 (0% to 100%)
- `fAttack`: 0 to 1 (0.5 ms to 4.00 s)
- `fDecay`: 0 to 1 (3.0 ms to 12.0 s)
- `fSustain`: 0 to 1 (0% to 100%)
- `fRelease`: 0 to 1 (3.0 ms to 12.0 s)
- `aAttack`: 0 to 1 (0.5 ms to 4.00 s)
- `aDecay`: 0 to 1 (3.0 ms to 12.0 s)
- `aSustain`: 0 to 1 (0% to 100%)
- `aRelease`: 0 to 1 (3.0 ms to 12.0 s)
- `velLevel`: 0 to 1 (0% to 100%)
- `lfoWave`: 0 Triangle, 1 Sine, 2 Saw, 3 Square, 4 Random
- `lfoSync`: 0 Free, 1 1/1, 2 1/2, 3 1/4, 4 1/8, 5 1/8T, 6 1/16, 7 1/16T, 8 1/32
- `lfoRate`: 0 to 1 (0.05 Hz to 20.0 Hz)
- `lfoPitch`: 0 to 1 (±0 ct to ±12.0 st)
- `lfoFilter`: 0 to 1 (±0.0 oct to ±4.0 oct)
- `lfoAmp`: 0 to 1 (0% to 100%)
- `lfoPw`: 0 to 1 (±0% to ±45%)
- `arpMode`: 0 Off, 1 Up, 2 Down, 3 Up-down, 4 Random
- `arpRate`: 0 1/4, 1 1/8, 2 1/8T, 3 1/16, 4 1/16T, 5 1/32
- `arpOctaves`: 1 1, 2 2, 3 3, 4 4
- `arpGate`: 5 to 100 (5% to 100%)
- `chorus`: 0 to 1 (0% to 100%)
- `chorusRate`: 0 to 1 (0.10 Hz to 5.00 Hz)
- `delayTime`: 0 1/16, 1 1/8T, 2 1/8, 3 1/8D, 4 1/4
- `delayFeedback`: 0 to 1 (0% to 90%)
- `delayMix`: 0 to 1 (0% to 100%)
- `voiceMode`: 0 Poly, 1 Mono, 2 Legato
- `glide`: 0 to 1 (0.0 ms to 1.20 s)
- `octave`: -2 -2, -1 -1, 0 0, 1 +1, 2 +2

### `ukko` (Ukko)

Programs:

- Wobble: `thunder-wobble`, `eighth-wub`, `triplet-roll`, `sixteenth-chop`, `dotted-lurch`, `half-time-sweep`, `bear-growl`, `yoi`, `vowel-talker`, `reese-wobble`, `robot-voice`, `neuro-notch`, `sub-wobble`, `accelerator`, `metal-jaw`, `steady-wub`, `hollow-wub`, `talking-wub`, `torn-wub`, `wire-wub`, `wide-wub`
- Arp: `wub-climb`, `wub-ladder`, `wub-chatter`, `wub-triplets`, `wub-answer`
- Riser: `uplifter-2` (Uplifter 2 Bars), `uplifter-4` (Uplifter 4 Bars), `uplifter-8` (Uplifter 8 Bars), `pitch-riser-4` (Pitch Riser 4 Bars), `pitch-riser-8` (Pitch Riser 8 Bars), `downlifter-2` (Downlifter 2 Bars), `downlifter-4` (Downlifter 4 Bars), `sub-drop`, `impact`, `siren`, `laser-zap`, `wobble-riser`, `reverse-swell`, `tension-rise`
- Bass: `sub-sine`, `sub-bass`, `reese`, `rubber-bass`, `fm-donk`, `saw-bass`, `fold-bass`
- Lead: `sync-lead`, `storm-lead`, `vowel-lead`, `pulse-lead`
- Pluck: `glass-pluck`, `phase-pluck`, `digital-pluck`
- Pad: `northern-pad`, `vowel-choir`, `pwm-strings`, `metal-haze`

Controls:

- `aTable`: 0 Basic, 1 Harmonic, 2 Vowel, 3 PWM, 4 Sync, 5 FM growl, 6 Metallic, 7 Digital, 8 Phase, 9 Fold
- `aPos`: 0 to 1 (0 % to 100 %)
- `aOct`: -3 -3, -2 -2, -1 -1, 0 0, 1 +1, 2 +2, 3 +3
- `aSemi`: -12 to 12 (-12 st to +12 st)
- `aFine`: -100 to 100 (-100 ct to +100 ct)
- `aLevel`: 0 to 1 (-inf dB to 0.0 dB)
- `aUni`: 1 1, 2 2, 3 3, 4 4, 5 5
- `aDetune`: 0 to 1 (0.0 ct to 100.0 ct)
- `bTable`: 0 Basic, 1 Harmonic, 2 Vowel, 3 PWM, 4 Sync, 5 FM growl, 6 Metallic, 7 Digital, 8 Phase, 9 Fold
- `bPos`: 0 to 1 (0 % to 100 %)
- `bOct`: -3 -3, -2 -2, -1 -1, 0 0, 1 +1, 2 +2, 3 +3
- `bSemi`: -12 to 12 (-12 st to +12 st)
- `bFine`: -100 to 100 (-100 ct to +100 ct)
- `bLevel`: 0 to 1 (-inf dB to 0.0 dB)
- `bUni`: 1 1, 2 2, 3 3, 4 4, 5 5
- `bDetune`: 0 to 1 (0.0 ct to 100.0 ct)
- `bMod`: 0 Off, 1 On
- `subLevel`: 0 to 1 (-inf dB to 0.0 dB)
- `subOct`: -2 -2, -1 -1, 0 0
- `noiseLevel`: 0 to 1 (-inf dB to 0.0 dB)
- `fType`: 0 LP 12, 1 LP 24, 2 Band, 3 High, 4 Notch
- `fMode`: 0 Classic, 1 Steady
- `cutoff`: 0 to 1 (20.0 Hz to 20.0 kHz)
- `reso`: 0 to 1 (Q 0.5 to Q 20.0)
- `fDrive`: 0 to 1 (0.0 dB to +24.0 dB)
- `keyFollow`: 0 to 1 (0 % to 100 %)
- `velCut`: 0 to 1 (0.0 oct to +6.0 oct)
- `dCurve`: 0 Soft, 1 Hard, 2 Fold, 3 Rectify, 4 Crush
- `dAmount`: 0 to 1 (0.0 dB to +36.0 dB)
- `ampA`: 0 to 1 (1.0 ms to 8.00 s)
- `ampD`: 0 to 1 (5.0 ms to 10.00 s)
- `ampS`: 0 to 1 (0 % to 100 %)
- `ampR`: 0 to 1 (5.0 ms to 10.00 s)
- `modA`: 0 to 1 (1.0 ms to 8.00 s)
- `modD`: 0 to 1 (5.0 ms to 10.00 s)
- `modS`: 0 to 1 (0 % to 100 %)
- `modR`: 0 to 1 (5.0 ms to 10.00 s)
- `modCut`: -1 to 1 (-8.0 oct to +8.0 oct)
- `modPos`: -1 to 1 (-100 % to +100 %)
- `l1Shape`: 0 Sine, 1 Triangle, 2 Saw up, 3 Saw down, 4 Square, 5 S&H
- `l1Sync`: 0 Hz, 1 1/1, 2 1/2D, 3 1/2, 4 1/4D, 5 1/2T, 6 1/4, 7 1/8D, 8 1/4T, 9 1/8, 10 1/16D, 11 1/8T, 12 1/16, 13 1/32D, 14 1/16T, 15 1/32
- `l1Rate`: 0 to 1 (0.05 Hz to 40.0 Hz)
- `l1Retrig`: 0 Off, 1 On
- `l1Motion`: 0 Off, 1 Rolling, 2 Dotted, 3 Answer, 4 Speed-up, 5 Half-time, 6 Broken, 7 Triplets
- `l1Pos`: -1 to 1 (-100 % to +100 %)
- `l1Cut`: -1 to 1 (-5.0 oct to +5.0 oct)
- `l1Level`: -1 to 1 (-100 % to +100 %)
- `l2Shape`: 0 Sine, 1 Triangle, 2 Saw up, 3 Saw down, 4 Square, 5 S&H
- `l2Sync`: 0 Hz, 1 1/1, 2 1/2D, 3 1/2, 4 1/4D, 5 1/2T, 6 1/4, 7 1/8D, 8 1/4T, 9 1/8, 10 1/16D, 11 1/8T, 12 1/16, 13 1/32D, 14 1/16T, 15 1/32
- `l2Rate`: 0 to 1 (0.05 Hz to 40.0 Hz)
- `l2Retrig`: 0 Off, 1 On
- `l2Pitch`: -1 to 1 (-24.00 st to +24.00 st)
- `l2Cut`: -1 to 1 (-5.0 oct to +5.0 oct)
- `rLength`: 0 1/16, 1 1/8, 2 1 beat, 3 2 beats, 4 1 bar, 5 2 bars, 6 4 bars, 7 8 bars, 8 16 bars
- `rDir`: 0 Rise, 1 Fall
- `rCurve`: -1 to 1 (-100 % to +100 %)
- `rPitch`: -48 to 48 (-48.0 st to +48.0 st)
- `rCut`: -1 to 1 (-10.0 oct to +10.0 oct)
- `rPos`: -1 to 1 (-100 % to +100 %)
- `rNoise`: -1 to 1 (-100 % to +100 %)
- `rRate`: -1 to 1 (-5.0 oct to +5.0 oct)
- `rLevel`: -1 to 1 (-100 % to +100 %)
- `mode`: 0 Legato, 1 Mono, 2 Poly
- `glide`: 0 to 1 (0.0 ms to 2.00 s)
- `spread`: 0 to 1 (0 % to 100 %)
- `volume`: -36 to 12 (-36.0 dB to +12.0 dB)
- `spaceMix`: 0 to 1 (0 % to 100 %)
- `spaceSize`: 0 to 1 (400 ms to 8.00 s)
- `arpMode`: 0 Off, 1 Up, 2 Down, 3 Up-down, 4 Random
- `arpRate`: 0 1/4, 1 1/8, 2 1/8T, 3 1/16, 4 1/16T, 5 1/32
- `arpOctaves`: 1 1, 2 2, 3 3, 4 4
- `arpGate`: 5 to 100 (5 % to 100 %)

Lanes with the values of these controls: `ukko.subLevel`, `ukko.cutoff`, `ukko.reso`, `ukko.l1Sync`, `ukko.l1Rate`, `ukko.l1Motion`, `ukko.l1Cut`.

### `turso` (Turso)

Programs:

- Rolling: `rolling-tide`, `undertow`, `long-swell`, `acid-current`
- Offbeat: `offbeat-buoy`, `wooden-pier`, `octave-gull`
- Plucked: `plucked-line`, `taut-net`, `drip`
- Funk: `slapping-waves`, `quack`, `finger-bass`
- Distorted: `grinding-ice`, `folding-hull`, `iron-chain`, `growler`
- Deep: `deep-calm`, `sea-floor`, `sounding-line`

Controls:

- `sub`: 0 to 1 (0% to 100%)
- `subOctave`: 0 As played, 1 Octave down, 2 Steady
- `subWarmth`: 0 to 1 (0% to 100%)
- `subHold`: 0 to 1 (0% to 100%)
- `subFeel`: 0 to 1 (0% to 100%)
- `body`: 0 to 1 (0% to 100%)
- `wave`: 0 Saw, 1 Pulse, 2 Triangle, 3 FM, 4 Metal FM
- `shape`: 0 to 1 (0% to 100%)
- `second`: 0 to 1 (0% to 100%)
- `interval`: 0 Unison, 1 Octave up, 2 Octave down, 3 Fifth up
- `detune`: 0 to 1 (0.0 ct to 50.0 ct)
- `lowCut`: 0 to 1 (20 Hz to 400 Hz)
- `click`: 0 to 1 (0% to 100%)
- `clickType`: 0 Knock, 1 Pick, 2 Slap, 3 Blip
- `clickTone`: 0 to 1 (150 Hz to 6.0 kHz)
- `clickLength`: 0 to 1 (4.0 ms to 120 ms)
- `cutoff`: 0 to 1 (80 Hz to 20.0 kHz)
- `resonance`: 0 to 1 (0% to 100%)
- `envMod`: 0 to 1 (0.0 oct to 6.0 oct)
- `decay`: 0 to 1 (30 ms to 1.8 s)
- `track`: 0 to 1 (0% to 100%)
- `slope`: 0 12 dB, 1 24 dB
- `drive`: 0 to 1 (0.0 dB to 42.0 dB)
- `driveType`: 0 Warm, 1 Hard, 2 Fold
- `tone`: 0 to 1 (500 Hz to 16.0 kHz)
- `velocityTone`: 0 to 1 (0% to 100%)
- `velocityLevel`: 0 to 1 (0% to 100%)
- `ghost`: 0 to 1 (0% to 100%)
- `accent`: 0 to 1 (0% to 100%)
- `buildUp`: 0 to 1 (0% to 100%)
- `muteMode`: 0 Off, 1 Under 1/64, 2 Under 1/32, 3 Under 1/16, 4 All
- `muteTime`: 0 to 1 (15 ms to 180 ms)
- `glide`: 0 to 1 (10 ms to 400 ms)
- `attack`: 0 to 1 (0.5 ms to 100 ms)
- `bodyDecay`: 0 to 1 (50 ms to 4.0 s)
- `sustain`: 0 to 1 (0% to 100%)
- `release`: 0 to 1 (8.0 ms to 480 ms)
- `wobble`: 0 to 1 (0.0 oct to 5.0 oct)
- `wobbleRate`: 0 1/4, 1 1/8 dotted, 2 1/8, 3 1/8 triplet, 4 1/16, 5 1/16 triplet, 6 1/32
- `width`: 0 to 1 (0% to 100%)
- `volume`: 0 to 1 (0% to 100%)

Lanes with the values of these controls: `turso.sub`, `turso.wobble`, `turso.wobbleRate`.

### `louhi` (Louhi)

Programs:

- Bass: `struck-pipes`, `round-floor`, `wooden-barge`, `hollow-growl`, `hollow-log`, `offbeat-pier`, `sliding-ice`, `deep-tick`
- House: `offbeat-stab`, `short-chord`, `garage-door`, `midnight-stab`, `slow-lantern`
- Organ: `all-pipes-open`, `soft-candle`, `blue-smoke`, `sunday-morning`, `burning-hull`, `kitchen-organ`
- Techno: `glass-sixteenths`, `rusted-engine`, `dry-pulse`, `filtered-run`, `dark-drone`, `metal-strike`

Controls:

- `bar16`: 0 to 1 (0.0 to 8.0)
- `bar513`: 0 to 1 (0.0 to 8.0)
- `bar8`: 0 to 1 (0.0 to 8.0)
- `bar4`: 0 to 1 (0.0 to 8.0)
- `bar223`: 0 to 1 (0.0 to 8.0)
- `bar2`: 0 to 1 (0.0 to 8.0)
- `bar135`: 0 to 1 (0.0 to 8.0)
- `bar113`: 0 to 1 (0.0 to 8.0)
- `bar1`: 0 to 1 (0.0 to 8.0)
- `percussion`: 0 to 1 (0% to 100%)
- `harmonic`: 0 8′, 1 5⅓′, 2 4′, 3 2⅔′
- `strike`: 0 to 1 (0% to 100%)
- `percussionDecay`: 0 to 1 (30 ms to 3.0 s)
- `percussionMode`: 0 Every, 1 First
- `click`: 0 to 1 (0% to 100%)
- `clickTone`: 0 to 1 (500 Hz to 8.0 kHz)
- `attack`: 0 to 1 (1.0 ms to 500 ms)
- `fade`: 0 to 1 (50 ms to 4.0 s)
- `hold`: 0 to 1 (0% to 100%)
- `release`: 0 to 1 (6.0 ms to 1.2 s)
- `drive`: 0 to 1 (0.0 dB to 36.0 dB)
- `cutoff`: 0 to 1 (80 Hz to 20.0 kHz)
- `resonance`: 0 to 1 (0% to 100%)
- `envMod`: 0 to 1 (0.0 oct to 6.0 oct)
- `envDecay`: 0 to 1 (30 ms to 1.8 s)
- `movement`: 0 Off, 1 Chorus, 2 Rotary
- `depth`: 0 to 1 (0% to 100%)
- `speed`: 0 Slow, 1 Fast
- `mode`: 0 Poly, 1 Mono
- `slide`: 0 to 1 (10 ms to 400 ms)
- `velocityPercussion`: 0 to 1 (0% to 100%)
- `velocityStrike`: 0 to 1 (0% to 100%)
- `velocityFilter`: 0 to 1 (0% to 100%)
- `velocityLevel`: 0 to 1 (0% to 100%)
- `arpMode`: 0 Off, 1 Up, 2 Down, 3 Up-down, 4 Random
- `arpRate`: 0 1/4, 1 1/8, 2 1/8T, 3 1/16, 4 1/16T, 5 1/32
- `arpOctaves`: 1 1, 2 2, 3 3, 4 4
- `arpGate`: 5 to 100 (5% to 100%)
- `volume`: 0 to 1 (0% to 100%)

Lanes with the values of these controls: `louhi.bar16`, `louhi.bar513`, `louhi.bar8`, `louhi.percussion`, `louhi.percussionDecay`, `louhi.strike`, `louhi.cutoff`, `louhi.speed`.

### `kullervo` (Kullervo)

Programs:

- Pad: `kullervo-dawn`, `neon-rain`, `tuonela-river`, `winter-cathedral`, `amber-dusk`, `glass-horizon`, `long-shadow`, `frost-choir`, `midnight-tide`, `ember-drift`, `iron-vault`, `hollow-halls`, `slow-sunrise`
- Brass: `rooftop-brass`, `bronze-horn`, `herald-swell`, `war-horn`, `grand-fanfare`, `velvet-brass`, `fifth-legion`
- Strings: `silver-strings`, `machine-strings`, `cold-violins`, `slow-bow`, `octave-strings`, `analog-strings`, `raw-saw-strings`, `vintage-strings`, `chorus-strings`, `ensemble-74`, `warm-strings`, `high-strings`, `cello-section`, `marcato-strings`, `tremolo-strings`, `pizzicato`, `string-swell`
- Sweep: `slow-sweep`, `falling-sweep`, `overtone-sweep`, `resonant-tide`, `bar-sweep`, `hollow-sweep`, `polar-wind`, `closing-sweep`, `wide-sweep`
- Arp: `hollow-pulse`, `signal-fire`, `dusk-runner`, `glass-stairs`, `clockwork-ember`, `cold-circuit`, `night-highway`, `slow-tide-run`, `acid-ladder`, `ramp-runner`, `wide-pluck`, `marimba-run`, `quarter-bells`, `velvet-steps`, `brass-sentry`, `static-rain`, `octave-engine`, `fifth-cascade`, `data-stream`, `chapel-steps`, `hummingbird`, `harp-run`
- Bass: `ladder-bass`, `pulse-engine`, `night-drive`, `rubber-growl`, `low-thunder`, `octave-stalker`
- Lead: `solar-glide`, `unison-blade`, `whistling-wire`, `herdsman-call`, `stacked-fifths`
- Keys: `tine-dream`, `spark-keys`, `soft-mallet`, `poly-pluck`, `organ-loft`

Controls:

- `osc1Wave`: 0 Saw, 1 Pulse, 2 Triangle, 3 Sine
- `osc2Wave`: 0 Saw, 1 Pulse, 2 Triangle, 3 Sine
- `osc2Semi`: -24 to 24 (-24 st to +24 st)
- `osc2Fine`: -50 to 50 (-50.0 ct to +50.0 ct)
- `pulseWidth`: 0.05 to 0.95 (5% to 95%)
- `spread`: 0 to 1 (0% to 100%)
- `balance`: 0 to 1 (100:0 to 0:100)
- `sub`: 0 to 1 (0% to 100%)
- `noise`: 0 to 1 (0% to 100%)
- `level`: -24 to 6 (-24.0 dB to +6.0 dB)
- `cutoff`: 0 to 1 (20.0 Hz to 20.0 kHz)
- `resonance`: 0 to 1 (0% to 100%)
- `drive`: 0 to 1 (0.0 dB to +24.0 dB)
- `highPass`: 0 to 1 (Off to 2.00 kHz)
- `keyFollow`: 0 to 1 (0% to 100%)
- `envDepth`: -1 to 1 (-8.0 oct to +8.0 oct)
- `velCutoff`: 0 to 1 (0% to 100%)
- `fAttack`: 0 to 1 (1.0 ms to 10.0 s)
- `fDecay`: 0 to 1 (5.0 ms to 20.0 s)
- `fSustain`: 0 to 1 (0% to 100%)
- `fRelease`: 0 to 1 (5.0 ms to 20.0 s)
- `aAttack`: 0 to 1 (1.0 ms to 10.0 s)
- `aDecay`: 0 to 1 (5.0 ms to 20.0 s)
- `aSustain`: 0 to 1 (0% to 100%)
- `aRelease`: 0 to 1 (5.0 ms to 20.0 s)
- `velLevel`: 0 to 1 (0% to 100%)
- `lfoWave`: 0 Triangle, 1 Sine, 2 Saw, 3 Square, 4 Random
- `lfoSync`: 0 Free, 1 1/1, 2 1/2, 3 1/4, 4 1/8, 5 1/8T, 6 1/16, 7 1/16T, 8 1/32
- `lfoRate`: 0 to 1 (0.05 Hz to 20.0 Hz)
- `lfoFade`: 0 to 1 (0.0 ms to 5.00 s)
- `lfoPitch`: 0 to 1 (±0 ct to ±12.0 st)
- `lfoPw`: 0 to 1 (±0% to ±45%)
- `lfoFilter`: 0 to 1 (±0.0 oct to ±4.0 oct)
- `voiceMode`: 0 Poly, 1 Mono, 2 Legato
- `unison`: 1 1, 2 2, 3 3, 4 4
- `detune`: 0 to 1 (±0.0 ct to ±60.0 ct)
- `drift`: 0 to 1 (0% to 100%)
- `glide`: 0 to 1 (0.0 ms to 2.00 s)
- `octave`: -2 -2, -1 -1, 0 0, 1 +1, 2 +2
- `arpMode`: 0 Off, 1 Up, 2 Down, 3 Up-down, 4 Random
- `arpRate`: 0 1/4, 1 1/8, 2 1/8T, 3 1/16, 4 1/16T, 5 1/32
- `arpOctaves`: 1 1, 2 2, 3 3, 4 4
- `arpGate`: 5 to 100 (5% to 100%)
- `ensembleType`: 0 I, 1 II, 2 Ens
- `ensemble`: 0 to 1 (0% to 100%)
- `delayTime`: 0 1/16, 1 1/8T, 2 1/8, 3 1/8D, 4 1/4
- `delayFeedback`: 0 to 1 (0% to 90%)
- `delayMix`: 0 to 1 (0% to 100%)
- `reverb`: 0 to 1 (0% to 100%)
- `reverbTime`: 0 to 1 (800 ms to 12.0 s)

### `ilmarinen` (Ilmarinen)

Programs:

- Riff: `tight-riff`, `dark-chug`, `heavy-double`, `machine-chug`, `bright-crunch`, `narrow-band`
- Power chord: `power-fifths`, `heavy-fifths`, `low-fourths`, `octave-riff`
- Lead: `singing-lead`, `slow-bends`, `octave-lead`, `wah-lead`
- Chords: `open-chords`, `crunch-chords`, `dark-wall`
- Flanger and wah: `flanger-wall`, `jet-wall`, `swirling-drive`, `wah-wall` (Auto-wah wall), `talking-chords`, `wah-riff`

Controls:

- `pick`: 0 to 1 (0% to 100%)
- `pickTone`: 0 to 1 (900 Hz to 9.0 kHz)
- `pickPosition`: 0 to 1 (0% to 100%)
- `voices`: 0 Mono, 1 Chords
- `chord`: 0 Single, 1 Fifth, 2 Fourth, 3 Octave, 4 Fifth + octave
- `sustain`: 0 to 1 (0% to 100%)
- `damp`: 0 to 1 (0% to 100%)
- `glide`: 0 to 1 (5.0 ms to 400 ms)
- `muteMode`: 0 Off, 1 Under 1/32, 2 Under 1/16, 3 Under 1/8, 4 All
- `muteTime`: 0 to 1 (20 ms to 120 ms)
- `muteTone`: 0 to 1 (0% to 100%)
- `tight`: 0 to 1 (40 Hz to 800 Hz)
- `drive`: 0 to 1 (6.0 dB to 54.0 dB)
- `lowCut`: 0 to 1 (50 Hz to 250 Hz)
- `voice`: 0 to 1 (800 Hz to 2.8 kHz)
- `presence`: 0 to 1 (0.0 dB to 12.0 dB)
- `tone`: 0 to 1 (400 Hz to 12.0 kHz)
- `cabinet`: 0 to 1 (2.5 kHz to 8.0 kHz)
- `flanger`: 0 Off, 1 Before drive, 2 After drive
- `flangerRate`: 0 to 1 (0.05 Hz to 12.0 Hz)
- `flangerDepth`: 0 to 1 (0% to 100%)
- `flangerFeedback`: 0 to 1 (0% to 90%)
- `flangerMix`: 0 to 1 (0% to 100%)
- `wah`: 0 Off, 1 Before drive, 2 After drive
- `wahPedal`: 0 to 1 (280 Hz to 2.8 kHz)
- `wahEnvelope`: 0 to 1 (0% to 100%)
- `wahRate`: 0 to 1 (0.10 Hz to 12.0 Hz)
- `wahSweep`: 0 to 1 (0% to 100%)
- `wahPeak`: 0 to 1 (0% to 100%)
- `width`: 0 to 1 (0% to 100%)
- `detune`: 0 to 1 (0.0 ct to 20.0 ct)
- `loose`: 0 to 1 (0.0 ms to 25.0 ms)
- `accent`: 0 to 1 (+0.0 dB to +12.0 dB)
- `velocity`: 0 to 1 (0% to 100%)
- `volume`: 0 to 1 (0% to 100%)

Lanes with the values of these controls: `ilmarinen.tone`.

### `c64` (Ahjo Kantele)

Programs:

- Lead: `pwm-lead`, `loader-lead`, `twin-pulse`, `sync-lead`, `sync-sweep`, `ring-lead`, `triangle-flute`, `hollow-lead`, `octave-lead`, `glide-lead`, `wah-lead`, `lazy-lead`
- Bass: `filter-bass`, `pulse-bass`, `click-bass`, `triangle-sub`, `acid-64` (Acid Bass), `buzz-bass`, `hard-bass`, `rubber-bass`, `wobble-64` (Wobble Bass)
- Arp: `chord-arp`, `slow-chord`, `ladder-chord`, `arp-pluck`, `wide-chord`, `major-shimmer`, `minor-shimmer`, `seventh-shimmer`, `octave-bubble`, `fifth-bubble`
- Keys: `pulse-pluck`, `clavi-64` (Clav), `harpsichord`, `ring-bell`, `marimba`, `soft-keys`, `chip-organ`
- Pad: `pwm-strings`, `fat-strings`, `glass-pad`, `notch-pad`, `sweep-pad`
- Drums: `kick`, `snare`, `tom`, `hi-hat`, `open-hat`, `cowbell`
- FX: `laser`, `falling-bomb`, `explosion`, `pickup`, `siren`, `alarm`, `mainframe`, `wind`

Controls:

- `o1Wave`: 0 Off, 1 Triangle, 2 Saw, 3 Pulse, 4 Noise, 5 Tri+Saw, 6 Tri+Pulse, 7 Saw+Pulse, 8 Tri+Saw+Pulse
- `o1Tune`: -24 to 24 (-24 st to +24 st)
- `o1Fine`: -50 to 50 (-50.0 ct to +50.0 ct)
- `o1Pw`: 0 to 1 (0% to 100%)
- `o1Sync`: 0 Off, 1 On
- `o1Ring`: 0 Off, 1 On
- `o1Filter`: 0 Off, 1 On
- `o1Attack`: 0 to 15 (0 · 2.0 ms to 15 · 8.00 s)
- `o1Decay`: 0 to 15 (0 · 6.0 ms to 15 · 24.0 s)
- `o1Sustain`: 0 to 15 (0 to 15)
- `o1Release`: 0 to 15 (0 · 6.0 ms to 15 · 24.0 s)
- `o1Delay`: 0 to 32 (0 fr to 32 fr)
- `o2Wave`: 0 Off, 1 Triangle, 2 Saw, 3 Pulse, 4 Noise, 5 Tri+Saw, 6 Tri+Pulse, 7 Saw+Pulse, 8 Tri+Saw+Pulse
- `o2Tune`: -24 to 24 (-24 st to +24 st)
- `o2Fine`: -50 to 50 (-50.0 ct to +50.0 ct)
- `o2Pw`: 0 to 1 (0% to 100%)
- `o2Sync`: 0 Off, 1 On
- `o2Ring`: 0 Off, 1 On
- `o2Filter`: 0 Off, 1 On
- `o2Attack`: 0 to 15 (0 · 2.0 ms to 15 · 8.00 s)
- `o2Decay`: 0 to 15 (0 · 6.0 ms to 15 · 24.0 s)
- `o2Sustain`: 0 to 15 (0 to 15)
- `o2Release`: 0 to 15 (0 · 6.0 ms to 15 · 24.0 s)
- `o2Delay`: 0 to 32 (0 fr to 32 fr)
- `o3Wave`: 0 Off, 1 Triangle, 2 Saw, 3 Pulse, 4 Noise, 5 Tri+Saw, 6 Tri+Pulse, 7 Saw+Pulse, 8 Tri+Saw+Pulse
- `o3Tune`: -24 to 24 (-24 st to +24 st)
- `o3Fine`: -50 to 50 (-50.0 ct to +50.0 ct)
- `o3Pw`: 0 to 1 (0% to 100%)
- `o3Sync`: 0 Off, 1 On
- `o3Ring`: 0 Off, 1 On
- `o3Filter`: 0 Off, 1 On
- `o3Attack`: 0 to 15 (0 · 2.0 ms to 15 · 8.00 s)
- `o3Decay`: 0 to 15 (0 · 6.0 ms to 15 · 24.0 s)
- `o3Sustain`: 0 to 15 (0 to 15)
- `o3Release`: 0 to 15 (0 · 6.0 ms to 15 · 24.0 s)
- `o3Delay`: 0 to 32 (0 fr to 32 fr)
- `filterMode`: 0 Off, 1 LP, 2 BP, 3 HP, 4 Notch, 5 LP+BP, 6 BP+HP, 7 All
- `cutoff`: 0 to 2047 (0 to 2047)
- `resonance`: 0 to 15 (0 to 15)
- `keyTrack`: 0 to 1 (0% to 100%)
- `fEnv`: -1 to 1 (-2047 to +2047)
- `fAttack`: 0 to 1 (0.0 ms to 2.00 s)
- `fDecay`: 0 to 1 (20 ms to 8.00 s)
- `fSustain`: 0 to 1 (0% to 100%)
- `vibRate`: 0 to 1 (1.00 Hz to 16.0 Hz)
- `vibDepth`: 0 to 1 (±0 ct to ±200 ct)
- `vibDelay`: 0 to 1 (0.0 ms to 2.00 s)
- `pwmRate`: 0 to 1 (0.05 Hz to 20.0 Hz)
- `pwmDepth`: 0 to 1 (±0% to ±48%)
- `lfoWave`: 0 Triangle, 1 Saw, 2 Square, 3 Random
- `lfoSync`: 0 Free, 1 1/1, 2 1/2, 3 1/4, 4 1/8, 5 1/8T, 6 1/16, 7 1/16T, 8 1/32
- `lfoRate`: 0 to 1 (0.05 Hz to 20.0 Hz)
- `lfoPitch`: 0 to 1 (±0 ct to ±24.0 st)
- `lfoCutoff`: 0 to 1 (±0 to ±1023)
- `pitchEnv`: -48 to 48 (-48 st to +48 st)
- `pitchTime`: 0 to 1 (10 ms to 3.00 s)
- `pitchTarget`: 0 All, 1 Osc 1, 2 Osc 2, 3 Osc 3
- `glide`: 0 to 1 (0.0 ms to 1.20 s)
- `table`: 0 Off, 1 Octave blip, 2 Fifth blip, 3 Noise click, 4 Pulse start, 5 Saw start, 6 Major, 7 Minor, 8 Sus 4, 9 Diminished, 10 Seventh, 11 Minor 7th, 12 Octaves, 13 Fifths, 14 Kick, 15 Snare, 16 Tom
- `tableSpeed`: 1 to 8 (1 fr to 8 fr)
- `mode`: 0 Mono, 1 Legato, 2 Poly, 3 Arp up, 4 Arp down, 5 Arp up-down
- `arpSpeed`: 1 to 8 (1 fr to 8 fr)
- `arpOctaves`: 1 1, 2 2, 3 3
- `octave`: -2 -2, -1 -1, 0 0, 1 +1, 2 +2
- `model`: 0 Early, 1 Late
- `speed`: 0 1×, 1 2×, 2 4×, 3 8×
- `hardRestart`: 0 Off, 1 On
- `velocity`: 0 to 1 (0% to 100%)
- `level`: -24 to 12 (-24.0 dB to +12.0 dB)

### `sampo` (Sampo)

Programs:

- Loop: `loop`, `loop-dry` (Dry Cut), `loop-long` (Long Tails)
- Shaped: `tight`, `ticks`, `soft` (Soft Attack)
- Filtered: `muffled`, `plucked`, `radio`, `thin`
- Effect: `reversed`, `octave-down`, `octave-up`

Controls:

- `transpose`: -24 to 24 (-24 st to +24 st)
- `fine`: -50 to 50 (-50.0 ct to +50.0 ct)
- `direction`: 0 Forward, 1 Reverse
- `mode`: 0 Note, 1 Slice
- `tail`: 0 to 1 (Off to 3.00 s)
- `filterType`: 0 Off, 1 LP, 2 BP, 3 HP
- `cutoff`: 0 to 1 (20 Hz to 20.0 kHz)
- `resonance`: 0 to 1 (0% to 100%)
- `envDepth`: -1 to 1 (-6.0 oct to +6.0 oct)
- `fDecay`: 0 to 1 (3.0 ms to 9.00 s)
- `attack`: 0 to 1 (0.0 ms to 2.00 s)
- `decay`: 0 to 1 (3.0 ms to 9.00 s)
- `sustain`: 0 to 1 (0% to 100%)
- `release`: 0 to 1 (3.0 ms to 9.00 s)
- `velocity`: 0 to 1 (0% to 100%)
- `level`: -24 to 12 (-24.0 dB to +12.0 dB)

### `vipunen` (Vipunen)

Programs:

- Robot: `speaking-machine`, `old-computer`, `deep-machine`, `small-machine`, `radio-voice`, `announcer`
- Choir: `machine-choir`, `glass-choir`, `air-choir`, `silk-choir`
- Effect: `whisper`, `slow-tongue`
- Lead: `clear-lead`, `warm-lead`, `high-lead`
- Soft: `silk-voice`, `velvet-voice`, `breath-voice`, `night-voice`
- House: `house-lead`, `house-chord`, `chrome-voice`, `satin-voice`

Controls:

- `language`: 0 English, 1 Finnish, 2 French, 3 German
- `speed`: 0.5 to 2 (×0.50 to ×2.00)
- `sibilance`: 0 to 1 (0% to 100%)
- `deess`: 0 to 1 (Off to -18.0 dB)
- `speech`: 0 to 1 (0% to 100%)
- `wave`: 0 Saw, 1 Pulse
- `triangle`: 0 to 1 (0% to 100%)
- `octave`: -2 -2, -1 -1, 0 0, 1 +1, 2 +2
- `detune`: 0 to 1 (±0.0 ct to ±35.0 ct)
- `vibrato`: 0 to 1 (±0 ct to ±60 ct)
- `noise`: 0 to 1 (0% to 100%)
- `pink`: 0 to 1 (0% to 100%)
- `bands`: 0 8, 1 12, 2 16, 3 24
- `formant`: -12 to 12 (-12.0 st to +12.0 st)
- `bright`: -1 to 1 (-3.0 dB/oct to +3.0 dB/oct)
- `response`: 0 to 1 (6.0 ms to 300 ms)
- `smooth`: 0 to 1 (0% to 100%)
- `spread`: 0 to 1 (0% to 100%)
- `attack`: 0 to 1 (1.0 ms to 1.00 s)
- `release`: 0 to 1 (10 ms to 3.00 s)
- `lowcut`: 0 to 1 (Off to 800 Hz)
- `compress`: 0 to 1 (0% to 100%)
- `level`: -24 to 6 (-24.0 dB to +6.0 dB)

Lanes with the values of these controls: `vipunen.formant`, `vipunen.noise`, `vipunen.pink`, `vipunen.triangle`, `vipunen.deess`, `vipunen.smooth`, `vipunen.bright`.

### `ilmatar` (Ilmatar)

Programs:

- Lead: `studio-voice`, `high-studio-voice`, `deep-studio-voice`, `free-voice`, `high-free-voice`
- Hard tune: `hard-tune`, `high-hard-tune`, `deep-hard-tune`, `turning-tune`
- Soft: `soft-voice`, `high-soft-voice`, `deep-soft-voice`
- Hum: `humming`, `high-humming`, `deep-humming`, `tuned-humming`
- Vowel: `ooh`, `aah`, `tuned-oh`
- Choir: `backing-choir`, `high-choir`, `deep-choir`, `humming-choir`, `tuned-doubles`

Controls:

- `language`: 0 English, 1 Finnish, 2 French, 3 German
- `sound`: 0 Mm, 1 Ooh, 2 Aah, 3 Oh, 4 Eh, 5 Ee
- `speed`: 0.5 to 2 (×0.50 to ×2.00)
- `sibilance`: 0 to 1 (0% to 100%)
- `tune`: 0 to 1 (140 ms to 5 ms)
- `vibrato`: 0 to 1 (0% to 100%)
- `turns`: 0 to 1 (0% to 100%)
- `octave`: -2 -2, -1 -1, 0 0, 1 +1, 2 +2
- `size`: -6 to 8 (-6.0 st to +8.0 st)
- `color`: 0 to 1 (0% to 100%)
- `tension`: 0 to 1 (0% to 100%)
- `breath`: 0 to 1 (0% to 100%)
- `inhale`: 0 to 1 (0% to 100%)
- `nose`: 0 to 1 (0% to 100%)
- `bright`: 0 to 1 (0% to 100%)
- `voices`: 0 1, 1 2, 2 3, 3 4
- `spread`: 0 to 1 (0% to 100%)
- `attack`: 0 to 1 (8 ms to 480 ms)
- `release`: 0 to 1 (30 ms to 1.20 s)
- `compress`: 0 to 1 (0% to 100%)
- `level`: -24 to 6 (-24.0 dB to +6.0 dB)

Lanes with the values of these controls: `ilmatar.size`, `ilmatar.tension`, `ilmatar.breath`, `ilmatar.bright`.

### `general-midi` (General MIDI)

Programs:

- Piano: `gm-001-acoustic-grand-piano`, `gm-002-bright-acoustic-piano`, `gm-003-electric-grand-piano`, `gm-004-honky-tonk-piano`, `gm-005-electric-piano-1`, `gm-006-electric-piano-2`, `gm-007-harpsichord`, `gm-008-clavinet` (Clavi)
- Chromatic Percussion: `gm-009-celesta`, `gm-010-glockenspiel`, `gm-011-music-box`, `gm-012-vibraphone`, `gm-013-marimba`, `gm-014-xylophone`, `gm-015-tubular-bells`, `gm-016-dulcimer`
- Organ: `gm-017-drawbar-organ`, `gm-018-percussive-organ`, `gm-019-rock-organ`, `gm-020-church-organ`, `gm-021-reed-organ`, `gm-022-accordion`, `gm-023-harmonica`, `gm-024-tango-accordion`
- Guitar: `gm-025-acoustic-guitar-nylon`, `gm-026-acoustic-guitar-steel`, `gm-027-electric-guitar-jazz`, `gm-028-electric-guitar-clean`, `gm-029-electric-guitar-muted`, `gm-030-overdriven-guitar`, `gm-031-distortion-guitar`, `gm-032-guitar-harmonics`
- Bass: `gm-033-acoustic-bass`, `gm-034-electric-bass-finger`, `gm-035-electric-bass-pick`, `gm-036-fretless-bass`, `gm-037-slap-bass-1`, `gm-038-slap-bass-2`, `gm-039-synth-bass-1`, `gm-040-synth-bass-2`
- Strings: `gm-041-violin`, `gm-042-viola`, `gm-043-cello`, `gm-044-contrabass`, `gm-045-tremolo-strings`, `gm-046-pizzicato-strings`, `gm-047-orchestral-harp`, `gm-048-timpani`
- Ensemble: `gm-049-string-ensemble-1`, `gm-050-string-ensemble-2`, `gm-051-synth-strings-1`, `gm-052-synth-strings-2`, `gm-053-choir-aahs`, `gm-054-voice-oohs`, `gm-055-synth-voice`, `gm-056-orchestra-hit`
- Brass: `gm-057-trumpet`, `gm-058-trombone`, `gm-059-tuba`, `gm-060-muted-trumpet`, `gm-061-french-horn`, `gm-062-brass-section`, `gm-063-synth-brass-1`, `gm-064-synth-brass-2`
- Reed: `gm-065-soprano-sax`, `gm-066-alto-sax`, `gm-067-tenor-sax`, `gm-068-baritone-sax`, `gm-069-oboe`, `gm-070-english-horn`, `gm-071-bassoon`, `gm-072-clarinet`
- Pipe: `gm-073-piccolo`, `gm-074-flute`, `gm-075-recorder`, `gm-076-pan-flute`, `gm-077-blown-bottle`, `gm-078-shakuhachi`, `gm-079-whistle`, `gm-080-ocarina`
- Synth Lead: `gm-081-lead-1-square`, `gm-082-lead-2-sawtooth`, `gm-083-lead-3-calliope`, `gm-084-lead-4-chiff`, `gm-085-lead-5-charang`, `gm-086-lead-6-voice`, `gm-087-lead-7-fifths`, `gm-088-lead-8-bass-lead`
- Synth Pad: `gm-089-pad-1-new-age`, `gm-090-pad-2-warm`, `gm-091-pad-3-polysynth`, `gm-092-pad-4-choir`, `gm-093-pad-5-bowed`, `gm-094-pad-6-metallic`, `gm-095-pad-7-halo`, `gm-096-pad-8-sweep`
- Synth Effects: `gm-097-fx-1-rain`, `gm-098-fx-2-soundtrack`, `gm-099-fx-3-crystal`, `gm-100-fx-4-atmosphere`, `gm-101-fx-5-brightness`, `gm-102-fx-6-goblins`, `gm-103-fx-7-echoes`, `gm-104-fx-8-sci-fi`
- Ethnic: `gm-105-sitar`, `gm-106-banjo`, `gm-107-shamisen`, `gm-108-koto`, `gm-109-kalimba`, `gm-110-bagpipe`, `gm-111-fiddle`, `gm-112-shanai`
- Percussive: `gm-113-tinkle-bell`, `gm-114-agogo`, `gm-115-steel-drums`, `gm-116-woodblock`, `gm-117-taiko-drum`, `gm-118-melodic-tom`, `gm-119-synth-drum`, `gm-120-reverse-cymbal`
- Sound Effects: `gm-121-guitar-fret-noise`, `gm-122-breath-noise`, `gm-123-seashore`, `gm-124-bird-tweet`, `gm-125-telephone-ring`, `gm-126-helicopter`, `gm-127-applause`, `gm-128-gunshot`

Controls:

- `volume`: -24 to 6 (-24.0 dB to +6.0 dB)
- `vibrato`: 0 to 1 (±0 ct to ±60 ct)
- `bright`: -1 to 1 (-2.0 oct to +2.0 oct)
- `attack`: -1 to 1 (×0.25 to ×4.00)
- `release`: -1 to 1 (×0.25 to ×4.00)

### `midi` (MIDI)

Programs:

- MIDI: `external`

Controls:

- `channel`: 1 1, 2 2, 3 3, 4 4, 5 5, 6 6, 7 7, 8 8, 9 9, 10 10, 11 11, 12 12, 13 13, 14 14, 15 15, 16 16
