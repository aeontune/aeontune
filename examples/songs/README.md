# Example songs

Three songs to open with **Projects → Import project**. They use the synth engines, the drum machines and Hiisi of the studio, and they are the songs to try a change of playback or of the editors with.

| File | Song | Tempo and key | Length | What it uses |
| --- | --- | --- | --- | --- |
| `clockwork-picnic.aeon` | Clockwork Picnic, a bouncy synth novelty tune in the manner of early-1970s synthesizer pop | 130 BPM, G major | 40 bars | Mielikki and Sampsa, Otava (walking bass, lead, counter-melody), Kullervo (pizzicato, analog strings, an arpeggio) |
| `pocket-quest.aeon` | Pocket Quest, the soundtrack of a game that does not exist, with a title theme, a stage, a cavern and a jingle | 140 BPM, A minor | 40 bars | Ahjo Vasara, Chip and Hex drums, Ukko (bass, pulse lead), Otava (two arpeggios, a second voice), Kullervo (bells, pad, keys) |
| `warehouse-sunrise.aeon` | Warehouse Sunrise, breakbeat rave in the manner of early-1990s hardcore | 145 BPM, D minor | 52 bars | Kaleva and Tuoni, Hiisi with automated knobs, Ukko (Reese and wobble bass, hook, riser), Otava (stabs behind an automated filter), Kullervo (pad, sweep, keys, two arpeggios, strings) |

Warehouse Sunrise is the heaviest: fourteen tracks, two arpeggios, a Hiisi line in sixteenths and long reverb tails. Use it to see how playback and editing hold up under load.

## Where they come from

The songs are original works written for AeonTune. They borrow the manner of a style and no melody, bass line or riff of an existing piece. They are part of this repository and under its licence, see [LICENSE](../../LICENSE) and [docs/LICENSING.md](../../docs/LICENSING.md).

Nobody has mixed them by ear. The notes and the levels were written and measured, not listened to, so treat the balance as a starting point.

## Changing them

The files are built from `tools/example-song-*.ts`, where each song is written as lines of notes in a small notation (`tools/example-song-kit.ts`). Nothing in them is random. After a change of a song or of the project schema, build them again:

```bash
npm run examples:songs
```

Add `-- --table` to print what each track plays. `test/example-songs.test.ts` fails when a file is not what its source builds, and checks that every file imports, names sounds that the studio has and compiles to notes inside the song.
