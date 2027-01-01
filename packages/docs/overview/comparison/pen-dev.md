---
title: Open Canvas vs pen.dev
description: How Open Canvas, an open-source design editor, and pen.dev (formerly Pencil), a proprietary AI design tool, differ in licensing, file formats, AI, collaboration, and price.
---

# Open Canvas vs pen.dev

[pen.dev](https://pen.dev) is a commercial AI design tool that keeps designs in `.pen` files and works alongside coding agents. Open Canvas is an open-source design editor that opens those `.pen` files as well as Figma's `.fig` files. The two are separate projects from different teams. This page compares them as of pen.dev desktop 1.2 and Open Canvas 0.17.

## At a Glance

|                    | Open Canvas                                                                                 | pen.dev                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| License            | Open source, MIT                                                                           | Proprietary                                                                  |
| Price              | Free                                                                                       | Free plan with limited AI; Pro and Ultra plans per user                      |
| Where it runs      | Desktop app for macOS, Windows, and Linux                                                  | Desktop app, code editor extension, and the browser                          |
| Native format      | Figma `.fig`                                                                               | `.pen`                                                                       |
| Opens `.pen` files | Yes                                                                                        | Yes                                                                          |
| Opens `.fig` files | Opens and saves them                                                                       | Imports them                                                                 |
| Built-in AI        | Chat assistant with 100+ design tools; your own provider keys                              | On-canvas agents; your own keys, a ChatGPT or Claude subscription, or plans  |
| Coding agents      | MCP server, plus Claude Code, Codex, Cursor, and others running inside the editor          | MCP server for Claude Code, Codex, Cursor, and others                        |
| Scripting          | Headless CLI and Figma Plugin API–compatible scripting                                     | CLI                                                                          |
| Code export        | Design JSX, HTML, Vue, and React with CSS or Tailwind                                      | HTML with CSS or Tailwind                                                    |
| Collaboration      | Real-time editing in peer-to-peer rooms, with comments                                     | Share links, live shares, comments, and versions                             |
| Self-hosting       | —                                                                                          | —                                                                            |

## License and Files

pen.dev is licensed, not sold: its terms forbid modifying or redistributing the app. Open Canvas is MIT-licensed, so you can read and change all of it.

Open Canvas saves in Figma's `.fig` format, which Figma and other tools open too. It opens `.pen` documents, so a pen.dev project can be brought over and saved as `.fig`; see [Exporting](/user-guide/exporting) for opening files.

## AI

Both editors are built for working with AI. pen.dev runs several agents on the canvas at once, generates images and SVGs, and counts AI use against plan limits unless you bring your own key or subscription.

Open Canvas's [AI assistant](/user-guide/ai-chat) works with your own key for Anthropic, OpenAI, Google AI, OpenRouter, and other providers, with no usage limit of ours. More than 100 tools are open to coding agents through the [MCP server](/developers/mcp-server), and the desktop app runs [coding agents](/user-guide/coding-agents) such as Claude Code and Codex inside the editor, each with its own cursor on the canvas.

## Collaboration

Open Canvas edits together in real time: open a [peer-to-peer room](/user-guide/collaboration) with no account and nothing to host. pen.dev shares designs by link and live share, with comments and versions, on its own service.

## Where pen.dev Is Ahead

- **Parallel agents.** pen.dev runs up to six agents on one canvas on its top plan.
- **Generated images.** pen.dev generates images and SVGs and removes backgrounds; Open Canvas vectorizes images through Recraft or fal.ai but doesn't generate them.
- **Code editor extension.** pen.dev runs inside VS Code and Cursor; Open Canvas runs beside them.

## Which to Choose

Choose Open Canvas if you want an open-source editor you can host yourself, files in a format Figma also opens, and AI on your own keys without plan limits. Choose pen.dev if you want several agents designing at once inside your code editor.
