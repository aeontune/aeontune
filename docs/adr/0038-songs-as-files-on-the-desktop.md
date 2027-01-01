# ADR 0038: Songs of the native app are ordinary files

Status: accepted, 2027-01-01. Opening files is built; saving, autosave and the cache are not. The owner chose files over a library.

Context: ADR 0036 planned one library folder that both desktop versions would share. A song on a computer is easier to find, copy, send and back up as a file of its own, and `.aeon` files hold everything that a song needs.

Decision:

- The native app opens and saves `.aeon` files in any folder, in the format of the web version. There is no library folder. The two desktop versions and the web version exchange songs as files.
- Saving writes a new file beside the old one and then swaps them, so a crash or a full disk leaves the old song whole.
- Autosave keeps a recovery copy in the folder of the app and never writes into the file of the user. After a crash the app offers the copy.
- Recordings of an open song stay in a cache by their hash, so Undo finds one that was removed. Those that nothing uses are cleared later.
- Before saving, the app notices a file that something else changed, and offers to save under another name or to read the file again.
- `desktop/files` reads archives with a reader of its own, which follows `shared/zip.ts` limit by limit. A ZIP library would accept other archives than the web version. `npm run cases:files` writes files that open and others that do not, and both versions have to answer the same.
- A file opens from the dialog, by drop, from the list of recent files, by double click once the app is packaged, or as an argument of the command. A file that was open before and has not changed is shown as it was left. One that has changed is read again.
- The list of recent files has ten paths with the titles of their songs. It stays on the computer, in the folder of the app.
- Example songs are built into the app.

Consequences: **Remove unused sounds** and the browser's list of projects have no counterpart in the native app. Recent files take the place of the list. How the Tauri version stores songs is decided when that part starts.
