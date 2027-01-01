# AeonTune drum samples

The AeonTune owner supplied these recordings and authorized their distribution in the public AeonTune repository and website. The samples are separate from the AGPL-3.0-only software license. This notice grants no additional license for standalone sample redistribution. See [Licensing](../../docs/LICENSING.md).

The TR-808 recordings are the kit **Tuoni** (`tr-808`) and the TR-909 recordings the kit **Kaleva** (`tr-909`). Each kit contains one one-shot per instrument at its original tuning, in 44.1 kHz mono 16-bit PCM. The WAVs retain the source audio with ancillary metadata removed. Long near-silent tails were shortened with a 10 ms fade at the cut. The [voice map](../drum-kit.ts) contains note assignments and playback levels.

| Voice | TR-808 source | TR-909 source |
| --- | --- | --- |
| BD | BD5050 | BassDrum909-tune050-attack075-decay050 |
| SD | SD5050 | SnareDrum909-tune050-tone050-snappy075 |
| CP | CP | HandClap909-shot1 |
| CH | CH | ClosedHat909-decay050 |
| OH | OH50 | OpendHat909-decay075 |
| CY | CY5050 | Crash909-tune050 |
| RS | RS | RimShot909-accent080 |
| LT | LT50 | LowTom909-tune050-decay050 |
| MT | MT50 | MidTom909-tune050-decay050 |
| HT | HT50 | HiTom909-tune050-decay050 |
| RD | — | Ride909-tune050 |
| CB | CB | — |
| HC | HC50 | — |
| MC | MC50 | — |
| LC | LC50 | — |
| MA | MA | — |
| CL | CL | — |

The kick and the snare can be tuned and made longer ([ADR 0023](../../docs/adr/0023-kick-and-snare-controls.md)). The files stay as they are: the browser takes the recording apart when a control is turned. `RECORDINGS` in [`recorded.ts`](../drum-synth/recorded.ts) has the course of the phase of these four files, so a new recording needs a new one. The hi-hats can be tuned, made longer and made brighter too ([ADR 0033](../../docs/adr/0033-hi-hat-controls-and-noise-hats.md)), and [`recorded-hat.ts`](../drum-synth/recorded-hat.ts) reads all that it needs from the recording itself.
