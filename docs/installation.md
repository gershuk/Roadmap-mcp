# Installation

Roadmap-mcp runs as a single HTTP service in Docker: one port serves the web workspace, the REST API and the MCP endpoint.

## Requirements

- Docker with Docker Compose (Compose v2)

## Run with Docker Compose

From the repository root:

```bash
docker compose up -d --build
```

What you get:

| Endpoint              | URL                         |
| --------------------- | --------------------------- |
| Web workspace         | <http://localhost:7860/>    |
| REST API              | <http://localhost:7860/api> |
| MCP (Streamable HTTP) | `http://localhost:7860/mcp` |

Data is stored in the named volume `roadmap-data`, mounted at `/home/node/.roadmap-mcp` inside the container, so projects, task files and user templates survive container restarts.

## Run with docker run

Build locally:

```bash
docker build -t roadmap-mcp .
docker run -d --name roadmap-mcp -p 7860:7860 -v roadmap-data:/home/node/.roadmap-mcp roadmap-mcp
```

Or pull a published image from Docker Hub (images are published by CI only on new `v*` release tags on `main`; the image tag matches `package.json` and the git tag, with `latest` as an alias; `0.5.1` is the current release):

```bash
docker pull blitz9/roadmap-mcp:0.5.1
docker run -d --name roadmap-mcp -p 7860:7860 -v roadmap-data:/home/node/.roadmap-mcp blitz9/roadmap-mcp:0.5.1
```

The runtime image is based on `node:22-alpine`.

## Configuration

| Variable | Default in the image | Meaning                                              |
| -------- | -------------------- | ---------------------------------------------------- |
| `PORT`   | `7860`               | port the HTTP server listens on                      |
| `HOST`   | `0.0.0.0`            | bind address (`127.0.0.1` outside Docker by default) |

To publish the service on another host port, change the port mapping in `docker-compose.yml` (for example `'9000:7860'`) and use `http://127.0.0.1:9000/mcp` in client configurations.

The data directory inside the container is `/home/node/.roadmap-mcp`; it holds `projects/` (project JSON files and task markdown files), `templates/` (user project templates) and `task-templates/` (user task templates).

## Client configuration

All clients connect over MCP Streamable HTTP. The generic configuration looks like:

```json
{
  "mcpServers": {
    "roadmap": {
      "type": "streamableHttp",
      "url": "http://127.0.0.1:7860/mcp"
    }
  }
}
```

Exact key names differ between clients and versions; the important part is the streamable HTTP transport pointed at `http://127.0.0.1:7860/mcp`.

### Claude Code

```bash
claude mcp add --transport http roadmap http://127.0.0.1:7860/mcp
```

### Claude Desktop

```json
{
  "mcpServers": {
    "roadmap": {
      "type": "http",
      "url": "http://127.0.0.1:7860/mcp"
    }
  }
}
```

### Copilot

Edit `~/.copilot/mcp-config.json`:

```json
{
  "mcpServers": {
    "roadmap": {
      "type": "http",
      "url": "http://127.0.0.1:7860/mcp"
    }
  }
}
```

### Cursor

```json
{
  "mcpServers": {
    "roadmap": {
      "url": "http://127.0.0.1:7860/mcp"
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
      "transport": {
        "type": "streamableHttp",
        "url": "http://127.0.0.1:7860/mcp"
      },
      "disabled": false,
      "timeout": 60
    }
  }
}
```

### Roo Code

```json
{
  "mcpServers": {
    "roadmap": {
      "type": "streamable-http",
      "url": "http://127.0.0.1:7860/mcp"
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
      "type": "remote",
      "url": "http://127.0.0.1:7860/mcp",
      "enabled": true
    }
  }
}
```

### Trae

`Settings` -> `MCP` -> `Add new MCP Server` and use the URL `http://127.0.0.1:7860/mcp` as a streamable HTTP server.

### VS Code

```json
{
  "servers": {
    "roadmap": {
      "type": "http",
      "url": "http://127.0.0.1:7860/mcp"
    }
  }
}
```

### Windsurf

```json
{
  "mcpServers": {
    "roadmap": {
      "serverUrl": "http://127.0.0.1:7860/mcp"
    }
  }
}
```

### Zed

```json
{
  "context_servers": {
    "roadmap": {
      "url": "http://127.0.0.1:7860/mcp"
    }
  }
}
```

### Codex CLI and Codex IDE

Edit `~/.codex/config.toml`:

```toml
[mcp_servers.roadmap]
url = "http://127.0.0.1:7860/mcp"
```

Notes:

- The server name must match `^[a-zA-Z0-9_-]+$`.
- Codex CLI and the Codex VS Code extension share `~/.codex/config.toml`; a syntax error breaks both.

## Skills

The skill pack lives in the repository under `skills/`:

```bash
npx skills add gershuk/Roadmap-mcp
```

## Development

```bash
npm run build          # bundle the server and build the web app
npm run dev            # rebuild the server bundle in watch mode
npm run dev:web        # Vite dev server for the web app (port 7861)
npm run dev:server     # server for development (port 7863)
npm run dev:full       # build, then start both dev servers
npm run typecheck      # TypeScript check
npm run test:unit      # unit tests (Vitest)
npx playwright install chromium  # install the Playwright browser once (or use system Chromium)
npm run test:e2e       # frontend E2E tests (builds and starts an isolated server on port 7870)
npm run test:e2e:ui    # frontend E2E tests in Playwright UI mode
```

The Vite dev server proxies `/api` to `http://localhost:7863`, so the frontend runs on 7861 against the dev backend on 7863 while the regular default stays 7860.

Branching follows git flow: start features and bugfixes from `develop` with `git flow feature start <name>` / `git flow bugfix start <name>`, prepare releases with `git flow release start <version>` and hotfixes from `main` with `git flow hotfix start <version>`. Do not commit directly to `main` or `develop`; see `AGENTS.md` for the complete workflow and release checklist.
Playwright tests use `playwright.config.ts`; `tests/e2e/server.mjs` serves the built app on port 7870 with a temporary `HOME` storage. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to override the Chromium path.

## Troubleshooting

- `Port <n> is already in use` — another process is bound to the port; map another host port or change `PORT`.
- `EACCES` or browser unreachable from another machine — bind `HOST=0.0.0.0` and publish the port.
- Older data does not show descriptions — task descriptions are migrated from inline text to markdown task files on startup; check the storage directory (`/home/node/.roadmap-mcp` in the container).
