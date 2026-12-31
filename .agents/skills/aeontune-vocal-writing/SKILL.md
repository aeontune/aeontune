---
name: aeontune-vocal-writing
description: Write or repair a sung part for AeonTune's Ilmatar or Vipunen, from words and a melody or from a supplied vocal recording. Use for syllable timing, pronunciation, vocoder harmony, voice settings and listening comparisons.
---

# Writing a sung part

**Heard** means a listener identified the fault or approved a choice. **Measured** means a render or recording supported the observation. **Try** marks a suggestion that needs a listening comparison. Record those distinctions in your own notes.

## Choose who sings

**Heard.** An Ilmatar lead with backing worked for a whole song. An unplanned change of singer between adjacent lines stood out. Keep the lead's identity across the verse, build and chorus. Vipunen's House programs worked for a vocoder where one mouth articulates a chord.

- **New vocal.** Mark the intended syllable stresses, melody, breath spaces and where the harmony enters. One centred Ilmatar lead is a starting point for sung words. Add a Vipunen chord where the arrangement calls for a machine voice. Work directly from the score through the steps below.
- **Copy of a supplied recording.** Map bar one and the phrases first. Check for unison, an octave, a chord sharing one articulation, or independent voices. Inspect both lead and backing and the stereo mix. Use the [recording reference](references/recording.md) for time and pitch evidence. Keep ambiguous wordless answers as listening questions.

## Put the words on the clock

1. Write one row per syllable with its written word, sung piece, vowel onset, end and pitch in integer ticks. Derive the lead and doubles from the same rows. Keep readable words in the project's line-level lyrics. Only note lyrics go to the mouths.
2. Count the last word and every repeat. Mark where the voice should fall silent, including gaps between repeated words. A correct first beat can hide a late ending. When moving a whole word, move its end with it and check the gap to the next word.
3. Put Ilmatar's note on the vowel. Its consonants anticipate the beat. Connect notes within a phrase (the engine joins gaps up to 80 ms). Leave room for the first consonant at the beginning of a song. Vipunen starts consonants on the note. For a copy, measure the lead-in and advance articulated notes accordingly. **Measured** starting estimates were 80 ms and up to 120 ms for a long consonant cluster. Leave pitch-only changes on the beat.
4. Use a whole-bar pattern that contains the complete word and its held notes. In the [song kit](../aeontune-aeon-files/SKILL.md), `words(line(...), 'glow- _ z')` assigns three onsets. A hyphen continues a word, `_` carries its vowel, and `+` joins words on one onset. Chord notes starting together take one piece. For a melisma with an audible final consonant, put the coda on a short final note and check the whole word with `say`. Connect the notes all the way to that coda.

## Set the melody, harmony and program

**Heard.** Inconsistent notes across repeats made a melody hard to follow. A backing chord could cover a correctly pitched lead. Write the lead first, compare repeated lines, then voice the chord underneath it.

Give notes that begin, move and end together one chord track. Split out any voice that holds past the others, moves independently, or needs its own gain or pan. For a vocoder, try a centred lead and a wider, quieter upper chord with less hiss. Check moving harmony within each syllable as well as at the phrase end.

- **Ilmatar.** Start with `studio-voice`; try `hard-tune` for stepped pitches and `backing-choir` for a stack. `turns: 0` keeps long notes on the written pitch. `color` controls swells. Use the size, tension, breath and bright lanes for a section change, placing the first point in the preceding rest. Ilmatar has no fine tuning. Breath adds air to a pitched line; it cannot produce a true whisper.
- **Vipunen.** Start with `house-lead` or `house-chord`. Try `chrome-voice` for more presence or `satin-voice` for a softer line. Keep `announcer` for speech. For a clearer chord, try reducing dry `speech` and noise first. Adjust `response` for continuity and recheck consonants. Use the formant, noise, pink, triangle, deess, smooth and bright lanes for local changes.
- Read the [instrument catalogue](../aeontune-aeon-files/references/instruments.md#vipunen-vipunen) for exact IDs and ranges. On a shared track, note velocities can change the chord balance. For independent fades use separate tracks and `song.group(...)` for a common fade, EQ or reverb.

## Check the spelling and levels

Run the words in the patch language before rendering, including repeated syllables and their final consonants. This prints the phones the engines request. Use the [checked spellings](references/spelling.md) to try alternatives for the **whole word**. Keep the ordinary spelling in the readable lyrics.

```sh
npm run say -- "glow- _ z blue+fog" --language en
```

Set level phrase by phrase in the mix. Measure lead and chord on their individual mixed stems. Take the RMS difference over the same active phrase, then over each shared vowel. A quiet backing track can still reach the lead on a single short syllable. Try moving only the backing if it obscures the melody. The channel's `tone` has a low cut and four EQ bands. Try cutting excess bass before boosting the top. On Vipunen use `deess` first for a sharp S. The [vocal insert](../../../docs/adr/0028-vocal-processor.md) can de-ess, compress or tune a **single** voice. Keep it off chords and combined backing buses. Use only the stages needed, then level-match and compare.

## When a listener reports a fault

| What they hear | What to inspect | What to change and check |
| --- | --- | --- |
| Drags | Last syllable, every repeat, vowel attack and tail against its intended rest | Realign the late word and its end. Shorten the gate or release if the pause is filled. |
| Coughs | Burst at the start, then little sustained vowel in the midrange | Give the vowel more time. Try faster consonants on short notes and check for kick ducking. |
| Beeps | A held vowel collapses to one partial on a particular pitch | Try a nearby vowel spelling, check the phones and render every repeat at its own pitch. |
| Whistles | One high partial dominates the upper band | Try a small size or brightness move on that syllable. Check whether the low cut exposed the overtone. |
| Distorted | Clipping in the mix, or energy between partials on an isolated vocoder note | Check headroom first. For grain, try more smoothing or a slower response and compare at equal level. |
| Breaks up | Deep valleys inside voiced words, especially on a speech program | Start from a House program, connect notes and ease the response. Preserve the gaps that articulate stops. |
| Dull | Heavy compression to control one loud word | Ease compression and lower that word with the volume lane. |
| Words unclear | Wrong phones, dry speech masking a chord, or consonants covering a short vowel | Check spelling and timing before changing the patch. Compare the dry lead at equal level. |
| Chord shines through | Backing rivals lead on active vowels | Separate the melody, centre it and lower the backing for that phrase. |
| Changes voice | Patch switch or a lane moving during the first consonant | Restore the lead patch and move the timbre change into the preceding pause. |

## Checks before listening

The following observations came from **one or two songs**. Use them to locate a few moments to audition. They are evidence for a comparison, never pass marks for a new song.

- **Time.** A repeat about 35 ms late escaped a phrase-average check. Inspect offsets on each word, including its end. Repeated notes meant to separate showed about 20 dB of space in a reference, versus only 4–5 dB between joined vowels.
- **Cough.** Measure the fraction of a syllable where 200–3000 Hz stays within 8 dB of its own peak. A loss of more than 0.25 of the syllable against an aligned reference flagged short bursts. A sustained consonant or an intentional stop needs its own interpretation.
- **Beep and whistle.** A strongest partial carrying about 90% of 150–6000 Hz on a held vowel was heard as a beep. A peak above 1 kHz carrying over 35% of the energy above 650 Hz flagged possible whistles. Check loudness as well as the share.
- **Balance.** A chord 2–7 dB below a lead still came through in one mix. **Try** more separation on the offending words. For a copy, line levels within about 0.5 dB of a matched reference have been achievable. Compare the full mix too.

Validate with `npm run aeon -- song.aeon`. Render the mix and individual voices with [the render command](../aeontune-song-conversion/SKILL.md#9-compare-and-listen). `npm run voices -- house-chord` measures a program on its fixed test phrases. To measure a song stem, see [checks for an isolated render](references/rendered-voice.md).

Give the owner two level-matched versions of the same places and the full mixes for balance. Name the bar and timestamp, with one question per place. Change one reported fault in a new revision. Measurements cannot decide whether a listener understands the words, whether a singer sounds human or which version belongs in the song.
