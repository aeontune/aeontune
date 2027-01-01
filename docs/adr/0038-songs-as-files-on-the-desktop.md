# ADR 0038: Songs of the native app are ordinary files

Status: accepted, 2027-01-01, not built yet. The owner chose files over a library.

Context: ADR 0036 planned one library folder that both desktop versions would share. A song on a computer is easier to find, copy, send and back up as a file of its own, and `.aeon` files hold everything that a song needs.

Decision:

- The native app opens and saves `.aeon` files in any folder, in the format of the web version. There is no library folder. The two desktop versions and the web version exchange songs as files.
- Saving writes a new file beside the old one and then swaps them, so a crash or a full disk leaves the old song whole.
- Autosave keeps a recovery copy in the folder of the app and never writes into the file of the user. After a crash the app offers the copy.
- Recordings of an open song stay in a cache by their hash, so Undo finds one that was removed. Those that nothing uses are cleared later.
- Before saving, the app notices a file that something else changed, and offers to save under another name or to read the file again.
- Until Milestone 2 of the [plan](../PLAN.md#native-app), the app plays the example songs that are built into it and reads no files.

Consequences: **Remove unused sounds** and the browser's list of projects have no counterpart in the native app. Recent files take the place of the list. How the Tauri version stores songs is decided when that part starts.
