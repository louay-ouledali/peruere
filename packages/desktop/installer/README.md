# Installers

Make one: `npm run build`, `node scripts/installer/bundled.ts fetch`, `node scripts/installer/make.mjs <empty folder outside the repository>`.

## Windows

The setup is our own program (`windows/`), in the look of the setup inside Peruere. electron-builder only makes the folder with the app; `scripts/installer/windows.mjs` compiles the program with the compiler that every Windows brings (.NET Framework 4.8, C# 5) and puts the app behind it, pressed with the LZMS of Windows. So nothing is fetched for it, and it starts on every Windows from 10 on.

| File | What it does |
|---|---|
| `Cargo.cs` | the files behind the program: pieces, sums, unpacking |
| `Setup.cs` | moving in, on and out, without a window |
| `Shell.cs` | links, the window that chooses a folder, which program runs from where |
| `Embers.cs`, `Parts.cs`, `Pages.cs`, `Work.cs` | what is seen |
| `Frame.cs`, `Program.cs` | the window, and the start |
| `dev/` | `Try` (tests), `Shoot` (pictures without a window), `Bake` (used while building) |

- Without an app behind it the program shows its pages and installs nothing: `node scripts/installer/windows.mjs preview <folder>`. With `--leaving` it shows how it removes.
- `/S` installs without a window, `/D=<folder>` says where. It ends with 0 (done), 1 (went wrong), 2 (can't live there), 3 (Peruere is still open).
- A new version is put down beside the old one, and only then do they change places. Whatever goes wrong before that, the old one stands.
- `installed.txt` lists every file. Only what stands in it is removed. Chats, settings and models stay unless somebody ticks that they go too.
- The app is asked to close with `Peruere.exe --leave`.
- The letters are cut from the app's own (Outfit, Inter; OFL): one weight per file, because Windows' text can't use fonts with all weights in one.
- Tests: `node --test packages/desktop/test/windows-setup.test.mjs`. They work in a temporary folder with a key of their own in the registry.

Still missing:
1. Updates from GitHub releases: switched off, needs a `publish` entry and something that fetches the new setup and starts it with `/S`.
2. Neither system is signed, so Windows warns at the first start. The setup can be signed as it is: it finds its files behind a signature too.
3. Linux packages can't be made on Windows without WSL: use `.github/workflows/installers.yml`.
4. Electron carries ffmpeg under the LGPL; all else is MIT, BSD, Apache 2.0 or as free.

## Linux

On Linux, as the window shows it:
- Asking about the screen and better words anywhere are not offered (the window in front can't be found), with a sentence in the settings.
- Dictating into other programs copies the words and says to press Ctrl V.
- Using programs says it works on Windows only; pages in the browser work.
- Saved keys lie in a file of the user's own, sealed with AES, not with Windows' own seal (`connector/keys.ts`).
- Missing without a word, in `packages/core/src`: watching what is done on the computer (`control/watch.ts`), a bot seeing the window in front (`service.ts`), card details, dark mode, crash notes and whether anyone is at the computer (`engine/windows.ts`, `util/dark.ts`, `util/faults.ts`, `util/still.ts`).
- The taskbar icon does not change with the theme.
There is no start with the computer on either system. None of this has been run on Linux.
The native parts koffi, node-pty and onnxruntime-node all bring Linux x64 builds.
