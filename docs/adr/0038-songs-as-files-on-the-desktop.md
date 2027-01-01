# ADR 0038: Songs of the native app are ordinary files

Status: accepted, 2027-01-01. Opening, saving, the recovery copy and the cache are built. The owner chose files over a library.

Context: ADR 0036 planned one library folder that both desktop versions would share. A song on a computer is easier to find, copy, send and back up as a file of its own, and `.aeon` files hold everything that a song needs.

Decision:

- The native app opens and saves `.aeon` files in any folder, in the format of the web version. There is no library folder. The two desktop versions and the web version exchange songs as files.
- Saving writes a new file beside the old one and then swaps them, so a crash or a full disk leaves the old song whole.
- One song is open at a time. Before it goes, by another song, **Close Song**, **Quit** or the button of the window, the app asks whether to save its changes.
- Autosave keeps a recovery copy in the folder of the app and never writes into the file of the user. It follows the changes every two seconds. Each run of the app has a folder with a lock, so a second run does not take a song that is still open for one that was left behind. After a crash, or a shutdown that could not ask, the list of songs offers the copy.
- Recordings of an open song stay in a cache by their hash, so Undo finds one that was removed. Those that no song has used for 30 days are cleared. Where a sound is in neither the cache nor the file, the app names it, keeps the recording in the song, and finds the sound in files that the user points to, by its hash.
- Before saving, the app notices a file that something else changed, and offers to save under another name or to read the file again.
- `desktop/files` reads archives with a reader of its own, which follows `shared/zip.ts` limit by limit. A ZIP library would accept other archives than the web version. `npm run cases:files` writes files that open and others that do not, and both versions have to answer the same.
- A file opens from the dialog, by drop, from the list of recent files, by double click once the app is packaged, or as an argument of the command. A file that is open already stays as it is, unless the file has changed.
- The list of recent files has ten paths with the titles of their songs. It stays on the computer, in the folder of the app.
- Example songs are built into the app.

Consequences: The swap makes a new file, so Finder tags of the old one are lost. **Remove unused sounds** and the browser's list of projects have no counterpart in the native app. Recent files take the place of the list. How the Tauri version stores songs is decided when that part starts.
