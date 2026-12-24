# @open-pencil/drawio

The draw.io (diagrams.net) file format: its document model, and a reader and writer for `.drawio` and `.dio` files and the diagrams draw.io embeds in its PNG and SVG exports.

The reader takes plain and compressed pages, keeps cells in draw.io's drawing order with their layers, styles, geometry and `UserObject` attributes, and unpacks everything a file holds within one size limit. The writer saves pages uncompressed, as draw.io does by default. Neither depends on `@open-pencil/scene-graph`; converting diagrams to and from design layers happens in `@open-pencil/core`.

```ts
import { loadDrawIO } from '@open-pencil/drawio'

const drawio = await loadDrawIO()
const file = drawio.readBytes(bytes) // `.drawio`, `.dio`, or a draw.io PNG or SVG export; null when it holds no diagram
const xml = drawio.writeFile(file)
```

## How it is built

The reader and writer are Rust, in `crate/`, compiled to `wasm/drawio.wasm`; `src/` holds the model's types, the host that loads the module and checks what it returns against `src/schema.ts`, and the style helpers importers call cell by cell. `bun run build` rebuilds the module when the crate or its toolchain changed (it needs Rust only then), and `bun run check:rust` runs rustfmt, Clippy, and the crate's tests.

- The module and its host share a raw ABI: bytes and text cross as (pointer, length) through `alloc` and `dealloc`, a result comes back through one output buffer, and `status` says whether it holds the file, nothing, or why the call failed (`src/module.ts`, `crate/src/wasm.rs`).
- Every export the host calls is listed in `EXPORTS` (`src/exports.ts`); the build keeps those and removes the rest.
- The model crosses as JSON, so a change to it is made in `crate/src/model.rs`, `src/model.ts`, and `src/schema.ts` together.
- `crate/src/style.rs` and `src/style.ts` hold the same style parsing: the reader needs it in Rust, and importers read styles cell by cell without a call into the module for each. A change is made in both.
- A host that serves the module itself, such as a bundled app, points the package at it with `setDrawIOLocator` before the first `loadDrawIO` (Core does, in `runtime-assets/install.ts`).
- XML is read strictly: a file that is not well-formed XML holds no diagram, where the earlier JavaScript reader let a stray `&` in text through.
