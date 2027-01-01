# ADR 0034: The name of an instrument is not its ID

Status: accepted, 2027-01-01 ([#222](https://github.com/aeontune/aeontune/issues/222)). The owner chose the names of the instruments and of the knob. The names of the programs are proposals that follow the same rule.

Context: several instruments, kits and controls carried the product names of other makers. Songs save the ID of their sounds, and six of the IDs are such names too. The app and the server are deployed on their own, and people keep `.aeon` files, so a file can meet an older or a newer app.

Decision:

- **What people read and what a file holds are two things.** A sound has an ID that never changes, and a name that can. Only names changed:

  | ID | Name before | Name now |
  | --- | --- | --- |
  | `acid` | TB-303 | Hiisi |
  | `tr-808` | TR-808 | Tuoni |
  | `tr-909` | TR-909 | Kaleva |
  | `tr-606` | TR-606 | Sampsa |
  | `cr-78` | CR-78 | Mielikki |
  | `c64` | C-64 | Ahjo Kantele |
  | `sid` | SID | Ahjo Vasara |
  | `tune`, a control of Ilmatar | Autotune | Hard tune |
  | `north-lead` of Otava | North Lead | Northern Lead |
  | `acid-64` of Ahjo Kantele | Acid 64 | Acid Bass |
  | `wobble-64` of Ahjo Kantele | Wobble 64 | Wobble Bass |
  | `clavi-64` of Ahjo Kantele | Clavi 64 | Clav |
  | `gm-008-clavinet` of General MIDI | Clavinet | Clavi |

- **Code keys a sound by its ID.** The kits were keyed by their labels, and the ID was the label in lower case. Now `KITS` has the IDs and `KIT_NAMES` the names. A program whose ID came from its name has the old ID in `SAVED_IDS` beside the list.
- **Everything else in a file stays too**, such as the field `tb303` with the panel of Hiisi and the names of lanes. The code of that field, `shared/tb303-settings.ts`, keeps its name.
- **The name of a new instrument, kit, program or control is no product name of another maker.** `test/product-names.test.ts` has a list of such names and fails when a label contains one. The list is not complete.
- **Whoever writes files sees both.** `npm run aeon` and `npm run match` print the name with the ID, such as Kaleva (`tr-909`), and so do the skills and the list of instruments.
- **A product is named where it says what AeonTune works with or models**, in plain text, and the trademark notice on the Licenses page covers it: the TD-3 and SynthTribe, REX and ReCycle, and the chip that Ahjo Kantele follows in the documentation of its code. The guide tells the old names, so that people find their instrument.

Alternatives that were not taken:

- New IDs as well. The app would have to read the old ones for good, and an app from before the change could not open a new song.
- Names without a list of old ones. Songs and habits from before would lead nowhere.

Consequences:

- Songs open and sound as before, in both directions. A track keeps the name that its project gives it, so a track that somebody called TB-303 is still called that.
- Search in the code for a kit needs its ID. The table above and the one in [the project model](../PROJECT_MODEL.md) lead from one to the other.
- Nobody has searched a trademark register for the new names. That belongs to the check that [Licensing](../LICENSING.md) asks for.
