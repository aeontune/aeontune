# Vocal and speech research (post-v1)

Investigate SoulX-Singer first for score-conditioned singing. Candidate upstream: https://github.com/Soul-AILab/SoulX-Singer and https://huggingface.co/Soul-AILab/SoulX-Singer . Verify actual input format, language support, licenses for code/weights/voices, reference-voice consent, GPU requirements, throughput and reproducibility before choosing it. DiffSinger is a comparison candidate. No integration is committed.

Desired workflow: melody written in piano roll or AI-generated -> lyrics/syllables aligned to notes -> voice selection -> render to WAV -> aligned audio clip. Preserve source notes and lyrics so users can regenerate just a phrase. Assess pitch, timing, pronunciation, artifacts and quality in a mix. Speech candidates include Kokoro or an external TTS API; synthetic/robot voice via local DSP, vocoder, formant shifting, bitcrushing and pitch control.

The local DSP route has a first spike: [Vipunen](../client/engines/vipunen/README.md), a rule-based formant voice through a channel vocoder, with the words on the notes ([ADR 0013](adr/0013-words-on-notes.md)). The `lyric` of a note is also where a later singing model would find its words.

The second step on that route is [Ilmatar](../client/engines/ilmatar/README.md), a voice that hums and sings with modelled vocal folds, mouth and nose in place of the vocoder ([ADR 0022](adr/0022-ilmatar-singing-voice.md)). It takes its words from Vipunen and needs no service, weights or voice of a person. It covers hums, held vowels, backing vocals and tuned leads. A neural singer stays a candidate for natural lead vocals.

The [vocal processor](AUDIO_ENGINE.md#vocal-processor) is an insert that treats a voice after it is made or recorded: pitch, S, level and doubles ([ADR 0028](adr/0028-vocal-processor.md)). It makes no voice of its own.

Run GPU synthesis outside the ordinary Render Node service via a separate Python worker or authorized inference endpoint. Use job IDs, cancellation, progress, signed asset access and explicit cost limits. Never clone a voice without appropriate permission. WAV stem exports should preserve song/section alignment, sample rate and source metadata. Future audio tracks must not alter MIDI-only project behavior.
