# @opencanvas/mcp

Model Context Protocol server for [Open Canvas](https://github.com/dalfiannur/open-canvas). It lets MCP clients such as Claude Code, Cursor, and Windsurf inspect and edit designs through the running app, reusing the same tool definitions as the built-in AI chat.

```sh
npm install -g @opencanvas/mcp
opencanvas-mcp        # stdio transport for MCP clients
opencanvas-mcp-http   # Streamable HTTP transport for browser extensions and scripts
```

`npx -y @opencanvas/mcp` starts the stdio server without installing it; the package's `mcp` command is the same server. MCP clients that install from the [MCP Registry](https://registry.modelcontextprotocol.io) find it as `io.github.dalfiannur/opencanvas-mcp`.

On macOS and Linux, local clients prefer a private Unix domain socket; Windows and unavailable sockets fall back to localhost TCP. File access is limited to the effective MCP root.

Streamable HTTP clients initialize with a POST, then open GET/SSE with the returned `Mcp-Session-Id`; DELETE ends the session. The server keeps at most 10 sessions and closes those idle for 15 minutes (`OPENCANVAS_MCP_SESSION_IDLE_TIMEOUT_MS`, `0` disables). Running requests keep a session alive, an open SSE stream alone does not, and an expired session ID returns 404.

- Setup and client configuration: https://github.com/dalfiannur/open-canvas/blob/master/packages/docs/developers/mcp-server.md
- Source and issues: https://github.com/dalfiannur/open-canvas

MIT License.
