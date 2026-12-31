# Working together

Several people and AI sessions build this project at the same time. These rules keep the work from colliding.

## Rules
1. The contract lives in `packages/shared`. Everyone builds against it. Only the lead changes it: ask when something is missing.
2. One folder, one owner. Don't edit a folder you don't own; ask its owner.
3. Work in your own git worktree and branch. The lead reviews and merges into `main`.
4. Small commits, plain messages in the imperative ("Read the RAM speed on Linux"). No generated-by lines, no tool or AI names.
5. A piece is finished when `npm run typecheck` and `npm test` pass and its tests cover the failure cases, not only the good one.
6. Real facts only. A model, a size, a checksum or a licence comes from its official source, with the date it was checked. Never fill a gap with a guess: leave it out and say so.

## What the app must never do
- Touch drivers, clocks, power or graphics settings, or call a vendor tool that can wake or change a card (`nvidia-smi` included). Hardware is read passively, from the operating system.
- Change or move a file the user added. Delete a file only when the user asked for exactly that.
- Send anything to the internet that the user didn't start. Providers are contacted only after the user connected them. No usage tracking.
- Open a network port to other computers. The service listens on 127.0.0.1 and asks for a key.

## Code
- TypeScript that Node can run without a build: no enums, no namespaces, no parameter properties, imports with the `.ts` ending, `import type` for types.
- Works on Windows, macOS and Linux, with an NVIDIA, AMD, Intel or Apple chip, or with the processor only. A missing fact is `null` plus a plain sentence in `notes`, never a crash.
- Few dependencies, all MIT, BSD, ISC or Apache 2.0.
- Text the user can see is short, plain English: no jargon, no all caps, no dashes used as decoration.
