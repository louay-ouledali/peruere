# Terminal

`node-pty` is pinned to exactly 1.2.0-beta.19. The stable version (1.1.0, checked on 25 December 2026) has no ready-made files for Linux, so everybody there would need a compiler.
Move to the stable version, and drop the pin, as soon as one comes with `prebuilds/linux-x64` and `prebuilds/linux-arm64`.

It holds native files and starts a worker from its own folder. A build must leave the package outside the bundle, and outside the asar archive.
