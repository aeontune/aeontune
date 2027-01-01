# Spelling a note

Run `npm run say -- "we'll weel" --language en`. Each row shows the onset piece and its engine phones. Set the same language on the patch (en, fi, fr and de correspond to 0, 1, 2 and 3). The command uses the piano roll's automatic splitting, explicit hyphens, vowel holds and joined words. When writing with the kit, give `words` one explicit piece per onset.

These English spellings were checked from the phone output only. Choose the row for the sound you intend and keep readable lyrics on the timeline. A slash below separates successive onsets.

| Intended change | Written | Phones | Try | Resulting phones |
| --- | --- | --- | --- | --- |
| Keep the long vowel in a contraction | `we'll` | W EH L | `weel` | W IY L |
| Give the contraction a long O | `don't` | D AH N T | `doant` | D OW N T |
| Keep the S unvoiced across two pieces | `mis-arm` | M IH / Z AA R M | `miss-arm` | M IH / S AA R M |
| Sing a separate short I at the ending | `cragg-ed` | K R AE G / EH D | `cragg-id` | K R AE / G IH D |
| Remove an extra T before CH | `patched` | P AE T CH T | `pacht` | P AE CH T |
| Round the first vowel | `wan-der` | W AE N / D ER | `wawn-der` | W AO N / D ER |
| Open a short A | `bah` | B AE | `boh` | B AA |
| Move the open vowel to long O | `boh` | B AA | `bowe` | B OW |

Check the whole word again after moving a hyphen. The engine first attempts to recover the pronunciation of the joined word. Replacing a short piece globally can change other words and alter which consonant begins the next note.
