# Packaging

Store and package-manager definitions for the desktop app, one folder per channel. Each repackages a release artifact that `.github/workflows/build.yml` builds; code that fills in versions or publishes a channel lives in `tools/release/release-packages/src/<channel>/`, beside `native/`.

- Store text, links, and categories come from the AppStream metainfo in `desktop/linux/io.github.dalfiannur.open-canvas.metainfo.xml`, which the `.deb`, `.rpm`, and AppImage install; a channel reads it from the artifact rather than repeating it (`packaging/snap/snapcraft.yaml`, `parse-info`).
- A channel takes its version from the artifact it repackages, never from a second manifest, so a release cannot ship mismatched versions (`dpkg-deb -f` in `packaging/snap/snapcraft.yaml`).
- `snap/` packs the release `.deb` for its architecture, copied into the folder as `open-canvas.deb`, with `snapcraft pack` run there (`packaging/snap/snapcraft.yaml`).
- The snap's `password-manager-service`, `removable-media`, and `audio-record` plugs need the Snap Store's auto-connection; until connected, saving a credential asks the user to run `snap connect open-canvas:password-manager-service`, and voice calls cannot use the microphone (`src/app/settings/credentials/errors.ts`).
- Channels maintained elsewhere, such as a Homebrew cask, get no folder here (`tools/AGENTS.md`, Releases).
