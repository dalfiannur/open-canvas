<h1 align="center">Open Canvas</h1>

<p align="center">
  Open-source desktop design editor for Linux and Windows. Opens <code>.fig</code>, <code>.pen</code>, and <code>.sketch</code> design files and includes built-in AI.
</p>

<p align="center">
  <a href="https://dalfiannur.github.io/open-canvas/">Website</a> ·
  <a href="https://github.com/dalfiannur/open-canvas/releases">Download</a>
</p>

![Open Canvas](site/screenshot.png)

## Installation

Download an installer from the [releases page](https://github.com/dalfiannur/open-canvas/releases): `.AppImage`, `.deb`, or `.rpm` for Linux, `-setup.exe` for Windows. Requires Windows 10 or later, or Linux with glibc 2.39 or later (Ubuntu 24.04, Debian 13, Fedora 40) and, for the `.deb` and `.rpm`, WebKitGTK 2.40+.

Official builds send no pings, usage stats, or error reports.

## What it does

- **Opens `.fig`, `.pen`, and `.sketch` files** — read and write native Figma files, open supported pen.dev and Sketch documents from the app or OS file browser, copy & paste nodes between apps
- **AI builds designs** — describe what you want in chat, 100+ tools create and modify nodes. Bring your own key for the major providers or any compatible endpoint
- **Fully programmable** — XPath queries, the Figma Plugin API via `eval`, an MCP server for AI agents, a headless CLI, and desktop agent integrations for Claude Code, Codex, Antigravity CLI, Gemini CLI, Cursor, Grok Build, and Pi
- **Lint, convert, and extract tokens** — inspect documents, lint naming/layout/accessibility, convert between supported formats, analyze colors/typography/spacing/clusters, and extract design tokens
- **Components and variants** — create reusable components, group variants into component sets, insert local assets as instances, and switch variants from the inspector
- **Working controls** — give a component a Reka UI behaviour (switch, slider, tabs, text field, …) and preview it live over the canvas, with real inputs, focus, and keyboard
- **Image vectorization** — convert image layers into editable vector layers with Recraft or fal.ai
- **Design-to-code export** — export selections as JSX/Tailwind, generate token outputs, and map designs into component-oriented code workflows
- **Real-time collaboration** — share a peer-to-peer room over WebRTC with no account. Cursors, presence, follow mode, voice calls
- **Auto layout & CSS Grid** — flex and grid layout via Taffy WASM, with gap, padding, alignment, track sizing

## AI & MCP

### Built-in chat

Press <kbd>Ctrl</kbd><kbd>J</kbd> to open the AI assistant. It has 100+ tools that can create shapes, set fills and strokes, manage auto-layout, work with components and variables, run boolean operations, analyze design tokens, and export assets. Bring your own API key for OpenRouter, Anthropic, OpenAI, Google AI, DeepSeek, Z.ai, MiniMax, OpenCode Go, or compatible endpoints. No backend, no account.

### Coding agents

Use a coding agent you already have, such as Claude Code, Codex, or Gemini CLI, as the design agent in the chat panel. It runs with your own subscription and reaches the canvas through the app's built-in MCP server.

Open **Settings → Models → Run guided setup** and choose the agent. Guided setup installs its connector, signs it in, and confirms it reaches the canvas tools.

### MCP server

The app carries its own MCP server, so Claude Code, Cursor, or any other MCP client can inspect, modify, and export the open document. It listens only on your machine, at `http://127.0.0.1:7650/mcp`; **Settings → MCP** shows the address and whether it runs.

Clients connect with a bearer token, the `clientToken` in the file the server writes when it starts:

- Linux: `$XDG_RUNTIME_DIR/open-canvas/mcp.json`
- Windows: `%LOCALAPPDATA%\OpenCanvas\mcp.json`

```sh
claude mcp add --transport http open-canvas http://127.0.0.1:7650/mcp \
  --header "Authorization: Bearer <clientToken>"
```

The token changes each time the server starts. On a machine only you use, you can turn **Authentication** off in **Settings → MCP**, restart the server, and leave the header out.

## CLI

The CLI works on design files without opening the editor. It has no published package yet, so run it from a [checkout](#contributing) of this repository:

```sh
bun packages/cli/src/index.ts tree design.fig                            # Print the layers
bun packages/cli/src/index.ts query design.fig "//FRAME[@width < 300]"   # Find layers with XPath
bun packages/cli/src/index.ts export design.fig -f tailwind-jsx          # Also PNG, SVG, PDF, and more
bun packages/cli/src/index.ts convert design.pen -o design.fig           # Between document formats
bun packages/cli/src/index.ts import card.html --css card.css            # HTML/CSS → editable .fig
bun packages/cli/src/index.ts lint design.fig --preset strict            # Naming, layout, accessibility
bun packages/cli/src/index.ts analyze colors design.fig                  # Also typography, spacing, clusters
```

`eval` runs JavaScript against the document with Figma's Plugin API; `-w` writes the result back:

```sh
bun packages/cli/src/index.ts eval design.fig -c "figma.currentPage.children.forEach(n => n.opacity = 0.5)" -w
```

Run it with `--help` for all commands.

## Collaboration

Share a link to co-edit in real time. No account — peers connect directly via WebRTC.

1. Click the share button in the top-right panel
2. Share the generated link
3. Collaborators see your cursor, selection, and edits in real time
4. Click a peer's avatar to follow their viewport
5. Click the headphones beside the avatars to start or join the room's voice call

## Why

Figma is a closed platform that resists programmatic access: its MCP server is read-only, and automation outside the Plugin API breaks when it ships a point release. Your design files are in a proprietary binary format that only its software can fully read.

Open Canvas is the alternative: open source, local-first, reads .fig files natively, and every operation is scriptable.

See the [roadmap](packages/docs/development/roadmap.md) for product direction and current Figma compatibility gaps.

## Contributing

```sh
git clone https://github.com/dalfiannur/open-canvas.git
cd open-canvas
bun install
bun run build:packages
bun run tauri dev     # Desktop app (requires Rust)
bun run dev           # The editor alone, at http://localhost:1420
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers setup, quality gates, pull requests, and commits. [AGENTS.md](AGENTS.md) maps the repository and links the guide inside each package. Desktop builds need [Rust](https://rustup.rs/) and the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/); run `bun run tauri build`.

### Tech stack

| Layer         | Tech                                                            |
| ------------- | --------------------------------------------------------------- |
| Rendering     | Skia (CanvasKit WASM)                                           |
| Layout        | [Taffy](https://github.com/DioxusLabs/taffy) WASM (flex + grid) |
| UI            | Vue 3, Reka UI, Tailwind CSS 4                                  |
| File format   | Kiwi binary + Zstd + ZIP                                        |
| Collaboration | Trystero (WebRTC P2P) + Yjs (CRDT)                              |
| Desktop       | Tauri v2                                                        |
| AI/MCP        | Vercel AI SDK (multi-provider BYOK), MCP SDK, Hono              |

## License

[MIT](LICENSE), except the Cloud server and its pages, which are under the [Apache License 2.0](LICENSES/Apache-2.0.txt). [`REUSE.toml`](REUSE.toml) lists the exact paths.
