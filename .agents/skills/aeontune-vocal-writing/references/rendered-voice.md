# Check an isolated rendered voice

Render a single mixed voice stem, with the same time origin as the project. Make a JSON file with one interval per intended syllable in seconds from the start of the stem, for example `[[0.25, 0.6], [0.7, 1.1]]`. Use the intended vowel and its end, excluding planned rests. Keep repeats separate. Choose sustained, pitched intervals when inspecting a beep or whistle.

```sh
npm run voices:stem -- lead.wav syllables.json
npm run voices:stem -- lead.wav syllables.json --reference aligned-lead.wav
```

The optional reference must have the same time origin and syllable positions. Its sustain supplies the baseline for the cough count. Without it, inspect each syllable's sustain fraction. A reference-free beep or whistle count flags syllables to audition. The time and the denominator matter when comparing versions. Measure vocals separately from drums, backing and reverb where possible.

Sustain is the fraction of 5 ms mid-band blocks within 8 dB of the peak. With a reference, a loss greater than 0.25 flags a possible cough. For partials the command uses complete Hann windows (about 85 ms), sums the power of both channels and takes the median share over active windows in each syllable. A beep needs at least 90% in one partial of the 150–6000 Hz band. A whistle needs more than 35% of the band above 650 Hz in one partial above 1 kHz. A −45 dB power floor excludes quiet frames and weak upper bands. The result counts syllables, so compare counts only over the same intervals. Short or quiet spans without a usable spectrum show `n/a`; a brief whistle can elude a syllable median. Use a shorter marked span around a reported sound.
