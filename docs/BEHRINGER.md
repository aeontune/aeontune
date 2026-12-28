# Behringer hardware

A study of moving patterns to the Behringer TD-3 and RD series and playing in time with them ([#101](https://github.com/aeontune/aeontune/issues/101)). Nothing here has been tried on real hardware by this project. Statements that others measured on a device are marked _measured_.

## Recommendation

1. **Pattern files first.** They work in every browser, also in Safari on an iPhone, and AeonTune never writes to a device. The TB-303 editor saves a `.seq` file, which the maker's SynthTribe app sends to the TD-3.
2. **Live MIDI next**, for both the TD-3 and the RD series: notes, clock, start and stop. It uses documented messages and overwrites nothing. It needs Web MIDI, so it does not work in Safari.
3. **SysEx transfer later, if at all.** It saves a step on a computer, but it overwrites patterns, needs an extra permission and relies on unofficial documentation. It would have to read the old pattern first, offer it as a backup, ask, write, and read back.
4. **No pattern files for the RD series yet.** We found no usable description of the RD-6 and RD-9 formats.

## What a pattern holds

| | TD-3 | RD-6 | RD-8 | RD-9 |
| --- | --- | --- | --- | --- |
| Steps | 1–16 | 16 | up to 64 | up to 64 |
| Sounds | one line | 8 drums | 11 drums | 11 drums |
| Accent | per note | yes, details open | one row for all drums | details open |
| Per step | note, tie or rest | on or off | probability, flam, repeat | probability, flam, repeat |
| Slide | per note, into the next | – | – | – |
| Triplets | per pattern | per pattern | open | open |
| Memory | 64 patterns | 32 patterns | 16 songs of 16 | 16 songs of 16 |

The RD-6 has a kick, snare, low and high tom, cymbal, clap, and open and closed hi-hat. It has no rim shot, so a rim of an AeonTune pattern has no place there. The RD numbers come from excerpts of the manuals and from community code. Check them in the manuals before building on them.

### AeonTune notes on a TD-3

| AeonTune | TD-3 |
| --- | --- |
| C1 to C4 (MIDI 24–60) | The same note |
| Outside that range | The whole line moves by octaves if it then fits. Otherwise single notes move. |
| Accent, slide, tie, rest | The same |
| Slide with no note after it | No slide |
| Slide on the last step | Glides to the first step when the pattern repeats |
| Several notes on a step | The highest one that starts first, as in the editor |
| Notes between steps | Move onto their step |
| Velocity | Only accent is kept |
| More than 16 steps | One file for each bar. A note held over the bar line ends there. |
| Sound settings and automation | Not kept. The TD-3 has real knobs. |

The editor says next to the **TD-3** button when a bar changes.

## The TD-3 pattern format

The maker has not published it. SysEx messages and `.seq` files hold the same 112 bytes: two bytes `00 00`, then the fields below. Every value takes two bytes with four bits each, the high bits first.

| Offset | Bytes | Field |
| --- | --- | --- |
| 0 | 32 | Pitch of up to 16 notes: MIDI note − 12, with bit 7 set for the highest C. Unused: `18` |
| 32 | 32 | Accent of those notes, 0 or 1 |
| 64 | 32 | Slide of those notes, 0 or 1 |
| 96 | 2 | Triplets, 0 or 1 |
| 98 | 2 | Steps, 1–16 |
| 100 | 2 | 0 |
| 102 | 4 | Start bits for 16 steps |
| 106 | 4 | Rest bits for 16 steps |

- Pitch, accent and slide are lists of notes, not of steps. Rests and ties take no place in them.
- A note has only the start bit. A tie has neither bit, on the step that is tied. A rest has both.
- The bits of steps 5–8, 1–4, 13–16 and 9–12 come in that order. The lowest bit is the first step.
- A `.seq` file starts with `23 98 54 76`, then the name `TD-3` and the version `1.3.7` in UTF-16, each after its length, and the length 112. It is 146 bytes.
- The SysEx message is `F0 00 20 32 00 01 0A 78`, the group 0–3, the pattern 0–15, the 112 bytes and `F7`. `77` instead of `78`, without the data, asks for a pattern.

Sources disagree on ties: one marks the step before the tie. We follow td3-tool, which played a pattern on a TD-3-MO and recorded its MIDI output (_measured_), and lib-behringer-td-3, which read patterns back from one (_measured_).

## Synchronization

- **Clock:** the TD-3 follows MIDI clock (24 per quarter note), start, continue and stop, but only from the input that its clock source is set to (_measured_ over USB on a TD-3-MO). The clock source of the RD series can also be set to MIDI or USB.
- **Notes to a TD-3:** MIDI note 36 is its C without Down or Up. A velocity above the accent threshold plays an accent. Reports give a default of about 95 to 100, so send 127 for accents and 64 for other notes. A slide is a note that starts before the previous one ends. Firmware before 1.2.6 is reported to break slides.
- **Notes to an RD-6:** kick 36, clap 39, snare 40, closed hi-hat 42, low tom 45, open hi-hat 46, high tom 50, cymbal 51. AeonTune exports the snare as 38, so a live connection needs its own table. The notes of the RD-8 and RD-9 can be changed on the device.
- **Timing:** a clock from the browser must be sent ahead with timestamps from the audio clock, not from timers. How steady it is has not been measured.
- **Following an external clock** is left out for now. The playback engine schedules from its own audio clock, and a changing tempo would touch every sound.

## Browsers

| Browser | Web MIDI |
| --- | --- |
| Chrome and Edge | Yes |
| Firefox on a computer | From version 108, after installing a permission add-on |
| Firefox on Android | No |
| Safari on Mac, iPhone and iPad | No ([WebKit bug 107250](https://webkit.org/b/107250)) |

Other browsers on an iPhone use the engine of Safari unless their maker says otherwise. Web MIDI needs HTTPS and asks for permission, and SysEx asks for more. The table is from MDN's browser-compat-data, read in December 2026.

## To try on real hardware

1. Save a bar with an accent, a slide, a tie and rests with the **TD-3** button in the TB-303 editor.
2. In SynthTribe, save the pattern that is on the TD-3 now as a backup.
3. Open the `.seq` file in SynthTribe and send it to that pattern.
4. Compare the steps, the octave and the length, and listen to the tie and the slide.
5. Note the model and firmware version in #101.

## Sources

Only facts about the formats were used. No code, firmware, samples or software was copied.

| Source | License | Used for |
| --- | --- | --- |
| [td3-tool](https://github.com/erikdevos/td3-tool) `docs/` | None stated | TD-3 format, ties, notes, clock |
| [lib-behringer-td-3](https://github.com/newdigate/lib-behringer-td-3) | MIT | Start bits, range, addresses |
| [behringer-td3-editor](https://github.com/subatomicglue/behringer-td3-editor) | MIT | Message layout, lists of notes |
| [synthtribe2midi](https://github.com/james-see/synthtribe2midi) `docs/TD3_SEQ_FORMAT.md` | MIT | `.seq` header |
| [Acid-Injector](https://github.com/echolevel/Acid-Injector) | None stated | `.seq` header |
| [td3-grid](https://github.com/pzuzarte/td3-grid) | None stated | Highest C. Differs on ties |
| [MidiKraft-behringer-rd8](https://github.com/christofmuc/MidiKraft-behringer-rd8) | AGPL-3.0 | What an RD-8 pattern holds |
| [SynthHUB](https://github.com/utajum/SynthHUB) | MIT in its README | Memory and clock sources of the RD series |
| [rd6swing](https://github.com/samstaton/rd6swing) `docs/FIRMWARE.md` | MIT | Triplets of the RD-6 |
| [browser-compat-data](https://github.com/mdn/browser-compat-data) | CC0-1.0 | Browsers |

Many of these build on [Brad Isbell's unofficial notes](https://303patterns.com/td3-midi.html). That page and the maker's manuals could not be opened from the development environment. The RD-6 notes, and the probability, flam and repeat of the RD-9, come from search results that quote the manuals.
