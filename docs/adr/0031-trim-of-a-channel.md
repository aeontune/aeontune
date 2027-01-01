# ADR 0031: The trim of a channel stands in front of its effects

Status: proposed, 2027-01-01 ([#207](https://github.com/aeontune/aeontune/issues/207)). Verified by measurement and in a browser. Nobody has judged it by ear yet.

Names have changed since: TR-808 is Tuoni, TR-909 is Kaleva, TR-606 is Sampsa, CR-78 is Mielikki and the kit SID is Ahjo Vasara ([ADR 0034](0034-names-apart-from-ids.md)).

Context: the fader of a track and of a group, and the `volume` lane, end at 0 dB. With the fader there a drum kit plays at −23 to −27 LUFS ([below](#levels-of-the-drum-kits)), and converted songs needed 8 to 15 dB more for their drums. They took it from the makeup gain of a compressor, which hides a level in an effect and does not reach the compressors that listen to the drums. Saved songs have to sound as they did.

Decision:

- **A track and a group have an optional `trimDb` from −24 to +24 dB.** It covers the 15 dB that songs needed with room to spare, and goes down as far for a sound that is too hot for an effect. A trim of 0 is left out. The schema version stays 2, because a project without the field means what it meant, and nothing is migrated.
- **The fader and the `volume` lane keep their meaning**: a gain from 0 to 1 ([ADR 0018](0018-volume-and-pan-lanes-replace-the-fader.md)). The trim multiplies with either. It is now the way to turn a whole automated track up or down without moving its points.
- **The trim comes before the inserts**: instrument, filter, low cut, equalizer, trim, inserts, width, fader, pan. It brings a quiet sound to the level that the threshold of a compressor and the drive of an overdrive are made for. Without inserts that react to level the place makes no difference. A plain level behind a compressor exists already, as its make-up.
- **A sidechain hears the trim of its source.** The trim corrects the source, as its filter and equalizer do, and a compressor hears those too ([ADR 0016](0016-sidechain-before-inserts.md)). A quiet kick that is raised to a usual level then ducks the bass as a usual kick does. The fader, the lane, mute and solo still do not change the ducking.
- **In a group both count**: the trims of the tracks first, then that of the group on their sum, before the inserts of the group.
- **A stem as in the mix and one without effects have the trim**, as they have the fader. **A raw stem and a pattern do not**, because they hold the instrument alone. The gain of an audio clip belongs to the clip and stays in a raw stem.
- **The limiter of the master stays the protection of the output** ([ADR 0020](0020-master-bus.md)). Channels compute with floats, so a channel above full scale does not clip on its way there.
- **It has no lane.** The level of a place in the song is the `volume` lane.
- **No node is added.** The trim is the gain of a node that every channel has, and nothing is written to it while the trim is 0, so songs without one keep their samples. A change glides with the time constant of the fader.

Alternatives that were not taken:

- A fader that goes above 0 dB: the lane would either end below the fader or change the meaning of every saved point.
- A trim behind the inserts: a plain level, but a quiet kit would stay below the thresholds, and the makeup gain of a compressor does that already.
- A trim that a sidechain does not hear: raising a kit would leave its ducking weak, and each compressor that listens to it would need a threshold of its own.
- Louder kits: every saved song with one would change.

Consequences:

- Raising a track drives its compressor harder, so +6 dB there can give less than +6 dB of output. Use make-up for the level behind it.
- Moving level from makeup to trim in an existing song changes its compression and its ducking. Nothing does that by itself.
- The meter of a channel reads behind the fader, so it shows the trim. Its scale still ends at 0 dBFS, and a channel can be louder than that.
- A version of the app from before this change opens such a project and drops the trim without a word. MIDI export leaves it out, and it does nothing on a MIDI track.

Measured with `npm run render`: a trim of ±12 dB moves a track by ±12.000 dB, and +6 dB on a track and +6 dB on its group give +12.000 dB. Raw stems are the same samples with and without it. A pad that ducks under a kit is 1.6 dB quieter when the kit has +12 dB.

## Levels of the drum kits

One bar at velocity 100 with four kicks, two snares, seven closed hats and one open hat, repeated eight times at 120 BPM, with the fader at 0 dB (version 0.1.106). The single sounds have bars of their own.

| Kit | Pattern, LUFS | True peak, dBTP | Kick | Snare | Closed hat | Open hat |
| --- | --- | --- | --- | --- | --- | --- |
| Chip | −23.4 | −7.8 | −24.5 | −30.3 | −32.2 | −32.8 |
| TR-808 | −24.0 | −6.8 | −25.6 | −29.9 | −31.6 | −29.9 |
| SID | −24.0 | −7.1 | −24.9 | −27.7 | −31.8 | −34.1 |
| Hex | −25.3 | −6.2 | −26.3 | −29.8 | −31.8 | −34.4 |
| GM | −25.3 | −5.6 | −26.3 | −29.8 | −31.8 | −34.1 |
| TR-909 | −25.6 | −7.2 | −26.6 | −30.6 | −31.6 | −34.4 |
| TR-606 | −26.1 | −3.8 | −27.7 | −30.5 | −31.8 | −34.1 |
| CR-78 | −26.6 | −8.0 | −28.3 | −30.4 | −31.7 | −34.0 |

The kits lie within 3.2 LU of each other, and the CR-78 is the quietest. The difference between them is smaller than the 8 to 15 dB that songs needed, so the trim is for every kit and not for one. Their levels stay as they are. Toms, claps and percussion were not compared.
