# AeonTune drum samples

The AeonTune owner supplied these recordings and authorized their distribution in the public AeonTune repository and website. The samples are separate from the AGPL-3.0-only software license. This notice grants no additional license for standalone sample redistribution. See [Licensing](../../docs/LICENSING.md).

The studio plays none of these. The TR-909 recordings were the kit **Kaleva** up to version 0.1.117, and are here to be compared with the model that replaced them ([ADR 0039](../../docs/adr/0039-kaleva-is-a-model.md)). They go away when that is over. Tuoni had recordings of a TR-808 here up to version 0.1.116 ([ADR 0038](../../docs/adr/0038-tuoni-is-a-model.md)). The kit contains one one-shot per instrument at its original tuning, in 44.1 kHz mono 16-bit PCM. The WAVs retain the source audio with ancillary metadata removed. Long near-silent tails were shortened with a 10 ms fade at the cut. The [voice map](../drum-sounds.ts) contains the note assignments.

| Voice | TR-909 source |
| --- | --- |
| BD | BassDrum909-tune050-attack075-decay050 |
| SD | SnareDrum909-tune050-tone050-snappy075 |
| CP | HandClap909-shot1 |
| CH | ClosedHat909-decay050 |
| OH | OpendHat909-decay075 |
| CY | Crash909-tune050 |
| RS | RimShot909-accent080 |
| LT | LowTom909-tune050-decay050 |
| MT | MidTom909-tune050-decay050 |
| HT | HiTom909-tune050-decay050 |
| RD | Ride909-tune050 |

The levels that they had in the studio are in [`kaleva-levels.ts`](../spike/kaleva-levels.ts), and how a recording was tuned and made longer is in [`kaleva-takes.ts`](../spike/kaleva-takes.ts).
