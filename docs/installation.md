# Installation

This document describes how to install Roadmap-mcp and connect it to MCP-compatible clients.

## Requirements

- Node.js >= 20
- an MCP-compatible client for agent-driven use; the web workspace works without any client

## Install options

### Run without installing (npx)

```bash
npx -y roadmap-mcp
```

Use this in MCP client configurations: the client starts the server on demand.

### Global install

```bash
npm install -g roadmap-mcp
```

This installs the package `roadmap-mcp` and two binaries:

- `roadmap-mcp` — the MCP server over stdio
- `roadmap-mcp-web [port]` — the local web workspace server (default port `7860`, `0` picks a free port)

### From a local repository checkout

```bash
cd Roadmap-mcp
npm install
npm run build
npm install -g --prefix ~/.local .
```

Installation into a custom prefix such as `~/.local` avoids `sudo`; make sure `<prefix>/bin` is in `PATH`. Installing from a folder creates a link to the repository, so later `npm run build` runs are picked up without reinstalling.

Alternatively use `npm link` from the repository root (requires write access to the global npm prefix).

### Inside another project

```bash
npm install /absolute/path/to/Roadmap-mcp
```

## Client configuration

All clients use the same idea: start `npx -y roadmap-mcp` (or the installed `roadmap-mcp` binary) over stdio. The examples below use `npx`.

### Claude Code

```bash
claude mcp add roadmap "npx -y roadmap-mcp"
```

### Claude Desktop

```json
{
  "mcpServers": {
    "roadmap": {
      "command": "npx",
      "args": ["-y", "roadmap-mcp"]
    }
  }
}
```

### Copilot

```bash
/mcp add
```

Or edit `~/.copilot/mcp-config.json`:

```json
{
  "mcpServers": {
    "roadmap": {
      "type": "local",
      "command": "npx",
      "args": ["-y", "roadmap-mcp"]
    }
  }
}
```

### Cursor

```json
{
  "mcpServers": {
    "roadmap": {
      "command": "npx",
      "args": ["-y", "roadmap-mcp"]
    }
  }
}
```

### Cline (VS Code and JetBrains)

Add to `cline_mcp_settings.json`:

```json
{
  "mcpServers": {
    "roadmap": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "roadmap-mcp"]
    }
  }
}
```

### Roo Code

```json
{
  "mcpServers": {
    "roadmap": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "roadmap-mcp"]
    }
  }
}
```

### OpenCode

Edit `~/.config/opencode/opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "roadmap": {
      "type": "local",
      "command": [
        "npx",
        "-y",
        "roadmap-mcp"
      ],
      "enabled": true
    }
  }
}
```

### Trae

`Settings` -> `MCP` -> `Add new MCP Server`:

```json
{
  "mcpServers": {
    "roadmap": {
      "command": "npx",
      "args": ["-y", "roadmap-mcp"]
    }
  }
}
```

### VS Code

```json
{
  "mcp": {
    "servers": {
      "roadmap": {
        "command": "npx",
        "args": ["-y", "roadmap-mcp"]
      }
    }
  }
}
```

### Windsurf

```json
{
  "mcpServers": {
    "roadmap": {
      "command": "npx",
      "args": ["-y", "roadmap-mcp"]
    }
  }
}
```

### Zed

```json
{
  "context_servers": {
    "roadmap": {
      "command": {
        "path": "npx",
        "args": ["-y", "roadmap-mcp"]
      }
    }
  }
}
```

### Codex CLI and Codex IDE

One-liner:

```bash
codex mcp add roadmap -- npx -y roadmap-mcp
```

Manual config in `~/.codex/config.toml`:

```toml
[mcp_servers.roadmap]
command = "npx"
args = ["-y", "roadmap-mcp"]
```

Notes:

- Windows: no `cmd /c` wrapper is needed, Codex starts the subprocess directly.
- The server name must match `^[a-zA-Z0-9_-]+$`.
- Codex CLI and the Codex VS Code extension share `~/.codex/config.toml`; a syntax error breaks both.

## Local web workspace

Start the workspace either from the MCP tool `open_web_interface` (optional `port`, default 7860) or directly:

```bash
roadmap-mcp-web 7860
```

The server binds to `127.0.0.1` and serves the UI plus the HTTP API described in [`web-workspace.md`](./web-workspace.md).

## Skills

The skill pack lives in the repository under `skills/` and is not part of the npm package:

```bash
npx skills add gershuk/Roadmap-mcp
```

## Development

```bash
npm run build          # bundle the MCP server, the web server and the web app
npm run dev            # rebuild the Node bundles in watch mode
npm run dev:web        # Vite dev server for the web app (port 7861)
npm run dev:server     # web server for development (port 7863)
npm run dev:full       # build, then start both dev servers
npm run inspector      # build, then run the MCP server inside MCP Inspector
npm run typecheck      # TypeScript check
npm run test:unit      # unit tests
```

The Vite dev server proxies `/api` to `http://localhost:7863`, so the frontend runs on 7861 against the dev backend on 7863 while the regular workspace default stays 7860.

## Troubleshooting

- `Cannot find web app static files` — the web app was not built; run `npm run build`, and make sure the package is installed with its `dist/` folder.
- `Port <n> is already in use` — another workspace instance is running; pass another port or `0` for a free port.
- Older data does not show descriptions — task descriptions are migrated from inline text to markdown task files on server start; check the storage directory `~/.roadmap-mcp/projects/`.
