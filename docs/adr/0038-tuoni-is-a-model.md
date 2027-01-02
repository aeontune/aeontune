# ADR 0038: Tuoni is a model, and its recordings are gone

Accepted 2027-01-02 in [#227](https://github.com/aeontune/aeontune/issues/227). The model had been on trial beside the recordings of the TR-808, and the owner chose it as the only Tuoni.

Decision:

- **The model takes the ID `tr-808`.** An ID never changes ([ADR 0034](0034-names-apart-from-ids.md)), so every song with Tuoni plays the model from now on. This breaks the rule that a saved song sounds the same, on purpose and at the word of the owner. A second kit for old songs would have kept 1.3 MB of recordings and a name that nobody could tell from the first.
- **The levels move with it.** Each sound of the model is as loud as its recording was, within half a decibel over its loudest 50 ms. Drum volumes and controls of a song stay as they are.
- **`tuoni-model` is read as Tuoni.** It was the ID of the trial, in 0.1.112 to 0.1.116. An unknown drum machine was always Tuoni, and a test now holds that for this ID.
- **The recordings leave the repository, and what was measured from them stays.** `tools/tuoni-measurements.json` has levels over time in bands, pitches and lengths, and no sound. `npm run fit` and the tests compare the model with them, so the sound cannot drift unseen. The files are in the history up to version 0.1.116.
- **The listening page goes too.** It had nothing left to compare.

Consequences:

- Tuoni loads without a download. Its kick, snare and hats are made again at a new pitch or length, click and noise included, where the recordings had to be taken apart.
- Kaleva was then the only kit with recordings, until [ADR 0039](0039-kaleva-is-a-model.md).
- The page computes the kit, 35 to 42 ms the first time on a fast machine. It was not measured on a phone.
- Converted songs with Tuoni were matched to the recordings. Their drums can need another look by ear.
