# ADR 0039: The player of the native app reads a finished song

Status: accepted, 2027-01-01. Built.

Context: the web version plans notes ahead with a timer and gives them to Web Audio. The native app has to compute the sound itself, inside a callback that may not wait, allocate or lock. Saving a WAV file has to give the same sound as playing.

Decision:

- `aeon-play` takes a finished, read-only copy of the song and finds the notes of each block itself. No timer is involved, so no note can be late.
- A change of the song makes a new copy, which reaches the audio thread through a queue without locks. The old copy goes back through another queue and is freed elsewhere.
- Faders and other single values go through the same queue, and meters and the position come back without locks.
- Playing and saving run the same code. Only the caller differs: a device or a file.
- Instruments of different kinds stand behind one trait inside `aeon-play`. The trait `Instrument` of `aeon-dsp` stays as it is.
- Filters, delays, panning and the oversampling of overdrive come from the browser in the web version. They are written anew, and each is measured alone against Chromium before a whole song is compared.
- The app contains the recordings of Tuoni and Kaleva from `client/samples`. It brings them to the sample rate of the device as Chromium does, and keeps every rendered drum on a shelf, so the audio thread neither computes nor frees one.
- A track whose instrument has no version in Rust yet is silent, is marked **Not available yet** and keeps its data.

Alternative that was not taken: a thread that plans notes ahead, as on the web. It is a second clock that can fall behind, and it would make saving and playing differ.

Measured against the web version in Chromium: Ukko alone gives the same samples. A song made to use the whole mixer differs by less than −100 dBFS in each track, group and in the mix. The limit for a mix is −60 dBFS.

Live sound, in `desktop/devices`:

- A thread of its own owns the device and builds the copies of the song. The screen only sends requests, so it never waits for a device.
- While a knob turns, only the newest copy goes to the audio thread. At most two are on their way.
- The app plays through the device of the system or a chosen one, with the settings that the device has. At another sample rate the song goes on from its place.
- When the device that plays is unplugged, the song stops, so that a loudspeaker does not go on with what headphones played. A chosen device that is back is used from the next start on.
- A pause keeps every note and every tail, as the browser does when it suspends its sound. The player fades out over a few milliseconds and then stands still.
- The device rests 5 seconds after a stop or a pause, so the computer can sleep.

Save WAV makes the files of the web version, with the same names, lengths and loudness. The rules are in `aeon-play`, and `desktop/studio` writes the file. It renders beside playback and can be cancelled at any time. A file is written beside its place and moved there when it is whole, so an error or a cancel never damages a file that was there.

The screens in `desktop/studio` hold no musical logic. While a song plays, only the play marker, the meters and the position are drawn again. The timeline is drawn when the song or the view changes.

Measured on an Apple M5 Max with buffers of about 10 ms: 128 tracks of Ukko without effects need 51 % of the time of the audio thread. With a compressor, a reverb or moving filters on each track they need 107 %, and the sound breaks up. Sharing the channels between cores is the next step when real songs come near that.

Consequences: a large song is copied as a whole at each change, which has to be measured. The song can be edited while it plays from the start.
