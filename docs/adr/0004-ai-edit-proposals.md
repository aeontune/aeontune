# ADR 0004: AI edits are notes for one range, applied by our own code

Status: accepted, 2026-12-29.

Context: A language model must not be able to change locked tracks, notes that the user wrote or parts of the song that the user did not choose. Projects store shared patterns, repeats and transposition, so a model that edits patterns or clips directly could change music elsewhere without anyone noticing.

Decision: a provider gets the musical context of one track and 1–16 whole bars, and returns only a summary and notes with times from the start of those bars. It gets no IDs and cannot refer to anything else. The deterministic `replace-range` edit puts the notes into the project. It takes protected notes from the project itself, not from the answer. The studio applies the edit to a copy for comparison and commits it only when the user accepts.

Consequences: a wrong or hostile answer can at worst propose bad notes in the chosen bars. The same edit serves the mock, any later provider and local generators. A held note that crosses the edge of the bars refuses the edit, so the user has to choose more bars. The request format has its own version, separate from the project schema.

Update, 2026-12-29 (format version 2): a request can hold several tracks for the same bars and allow new chords. Answers are matched to tracks by their order, so a provider still gets no IDs. Chords have no owner or lock in the project, so they change only when the user allows it for that request. All tracks and chords are one edit: if one of them cannot change, nothing does. Tracks that keep notes under new chords are named to the user, and are never changed without being chosen.

Update, 2026-12-29: songs from a description follow the same idea. A provider returns a small plan with sections, chords and a motif, and the local generator writes the notes. This keeps answers short and every plan playable. The cost is that a new song can only have the parts and rhythms that the generator knows. Edits of chosen bars can add others later.

Update, 2026-12-29: the studio asks for several versions of one edit and shows them side by side. Each version is a separate request, so the format stays the same and one bad answer does not refuse the others. The cost is that the musical context is sent once for each version.
