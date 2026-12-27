# open-pencil-native

A native editor window for OpenPencil written in Rust: no webview, no JavaScript. It reads `.fig`
files with the `open-pencil-fig` crate and keeps them as an owned layer tree.

```sh
cd native/rune
cargo run --release -- design.fig
```

- `model/` is the document model, hit testing, and view math, a member of the repository's
  workspace.
- [`rune/`](rune/README.md) is the window, drawn with [Rune](https://github.com/dalfiannur/rune).
  It has its own workspace, toolchain, and lockfile, so the repository's `cargo` commands do not
  build or check it; run them from that folder.
