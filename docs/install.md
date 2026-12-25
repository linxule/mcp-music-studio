# Install and client setup

The shortest way is to let your agent do it. Send it this:

```text
Add the Music Studio MCP server to yourself, for all my projects. Ask me first which one I want:
- hosted, nothing to install: https://music-studio.linxule.com/mcp
- on my computer, needs Node 20.11+, and only this one runs live code to check it before I hear it: npx -y mcp-music-studio --stdio (in a terminal, add --render-mode browser)
Then play me a slow waltz for strings. If I have to restart you first, tell me what to say to you afterwards.
```

The rest of this page is for doing it by hand. The hosted server is `https://music-studio.linxule.com/mcp`; it needs no installation and no account.

You can also run the server on your own computer, with Node 20.11 or newer. Then the AI is told more about each pattern before it answers, and every piece can open in your browser by itself. It is not for working offline: the recorded instruments and most other sounds come from the web.

## In a terminal

The hosted server:

```bash
# Claude Code
claude mcp add --transport http --scope user music-studio https://music-studio.linxule.com/mcp

# Codex CLI
codex mcp add music-studio --url https://music-studio.linxule.com/mcp

# Antigravity CLI
agy mcp add music-studio https://music-studio.linxule.com/mcp
```

The server on your computer:

```bash
# Claude Code
claude mcp add --scope user music-studio -- npx -y mcp-music-studio --stdio

# Codex CLI
codex mcp add music-studio -- npx -y mcp-music-studio --stdio

# Antigravity CLI
agy mcp add music-studio -- npx -y mcp-music-studio --stdio

# Gemini CLI (here the two dashes stand after npx)
gemini mcp add --scope user music-studio npx -- -y mcp-music-studio --stdio

# OpenCode
opencode mcp add music-studio -- npx -y mcp-music-studio --stdio
```

A terminal cannot show the player. Add `--render-mode browser` to the end of a line for your computer, and each piece opens in your browser as soon as it is written. Without it you get a link for a short piece; for a longer one, the AI asks first, because that link stores the piece online.

## In an app

Add this to the app's MCP file:

```json
{
  "mcpServers": {
    "music-studio": {
      "command": "npx",
      "args": ["-y", "mcp-music-studio", "--stdio"]
    }
  }
}
```

| App | File |
|-----|------|
| Claude Desktop, macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Claude Desktop, Windows | `%APPDATA%\Claude\claude_desktop_config.json` |
| Claude Desktop, Linux | `~/.config/Claude/claude_desktop_config.json` |
| Cursor | `~/.cursor/mcp.json` |
| Devin Desktop (was Windsurf) | `~/.config/devin/mcp_config.json`; in Windsurf `~/.codeium/windsurf/mcp_config.json` |

**VS Code** calls the list `servers`, not `mcpServers`. One command adds it for you:

```bash
code --add-mcp '{"name":"music-studio","command":"npx","args":["-y","mcp-music-studio","--stdio"]}'
```

For one project only, write it into `.vscode/mcp.json`:

```json
{
  "servers": {
    "music-studio": {
      "command": "npx",
      "args": ["-y", "mcp-music-studio", "--stdio"]
    }
  }
}
```

**On Windows**, `npx` is a `.cmd` file and needs a shell around it: `"command": "cmd"` and `"args": ["/c", "npx", "-y", "mcp-music-studio", "--stdio"]`.

## Render modes

Apps that support MCP Apps show the player in the chat. For the others (Cherry Studio, terminals) there is `--render-mode`:

| Mode | What happens |
|------|----------|
| `auto` (default) | The player is in the chat where the app can show it. Elsewhere you get a link, as above |
| `browser` | Saves the player, with your piece in it, as one HTML file and opens it in your browser. The files are in `~/Desktop/mcp-music-studio`, or where `--output-dir` says |
| `html` | Returns a small HTML page as an embedded resource. The page loads the player from the web |

`browser` and `html` give you the same player as the chat, for scores and for patterns: it waits for Play, saves files itself, and can join a live session.

## HTTP mode

Without `--stdio` the server listens over Streamable HTTP, at `http://127.0.0.1:3001/mcp`. That endpoint is **unauthenticated**, so by default it is reached from this computer only, and browser pages from elsewhere are refused.

| Flag | Default | Purpose |
|------|---------|---------|
| `--host ADDR` | `127.0.0.1` | Bind address. Any other than this computer's own prints a warning and turns off the SDK's DNS-rebinding protection — put a proxy that authenticates in front of it |
| `--allow-origin ORIGIN` | pages from this computer | The web origins that may call it, instead of the default (comma-separated, repeatable; `*` allows all) |
| `PORT` (env) | `3001` | Listen port |

---

[← Back to the README](https://github.com/linxule/mcp-music-studio/blob/main/README.md)
