# Roadmap-mcp

Roadmap-mcp is a local-first roadmap workspace for humans and AI agents. It runs as one HTTP service that serves the web workspace (Kanban and graph views), the REST API and the MCP server over Streamable HTTP on a single port.

It is a fork of [Roadmap Skill](https://github.com/shiquda/roadmap-skill) by [shiquda](https://github.com/shiquda), maintained by [Vladislav Gershuk (gershuk)](https://github.com/gershuk), and keeps the original MIT license.

## Goals

- One roadmap state for the human and the agent: an agent edits it through MCP tools, the human reviews and edits it in the browser, and both see the same data.
- Local-first by design: plain JSON and markdown files in a storage directory, with no accounts, no hosted sync and no remote database.
- Dependency-aware planning: tasks are atomic units of work, and ordering lives in explicit planning graphs with described edges.
- A precise public MCP surface: tools, resources and prompts with documented contracts.
- One deployable unit: the whole server runs in a single Docker container.

## What It Does

- Manages projects, tasks, tags, graphs, project templates and task templates.
- Stores every task description as a markdown task file built from a fixed template (Goal, Context, Scope, Acceptance criteria, Implementation notes, Risks, Verification).
- Computes task readiness from the planning graphs: `ready`, `blockedBy`, and a prioritized next-task ranking.
- Builds planning graphs: node placement, described dependency edges, automatic layered layout in horizontal or vertical direction, and structural analysis (topological order, layers, ready/blocked tasks, roots, leaves, isolated tasks).
- Ships built-in and user templates for whole projects and for single task bodies.
- Exports and imports full backups of all projects and task files.
- Binds a workspace folder to one project through a `.roadmap-mcp.json` marker, with nested-folder resolution.
- Serves a web workspace with a Kanban board and a graph canvas that update live when the agent changes data.
- Provides MCP resources for read models and MCP prompts for recurring workflows.
- Ships an agent skill pack in the repository (`skills/`).

## Features

### One port, three surfaces

| Path   | Surface                                                  |
| ------ | -------------------------------------------------------- |
| `/`    | web workspace (Kanban, graph canvas, templates, backups) |
| `/api` | REST API used by the web workspace                       |
| `/mcp` | MCP server over Streamable HTTP for AI clients           |

### MCP server

| Surface   | Content                                                                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tools     | 46 tools: projects (5), tasks (7), tags (5), graphs (14), project templates (5), task templates (6), backups (2), workspace markers (2)                                                                                            |
| Resources | Static (`roadmap://projects`, `roadmap://project-templates`, `roadmap://task-templates`), per-project and per-graph resources, and 10 URI templates, including the task markdown file and task metadata with dependency references |
| Prompts   | `quick-capture`, `add-task-details`, `auto-prioritize`, `suggest-tasks`, `build-planning-view`, `refine-planning-view`, `start-from-template`, `split-task`                                                                        |

Tool highlights:

- `list_tasks` marks every task with `ready` and `blockedBy` and filters by project, status, priority, tags, assignee and due dates.
- `get_next_tasks` ranks ready work by priority and due date and reports the blockers of skipped tasks.
- `analyze_graph` returns topological order, layers, ready and blocked tasks, roots, leaves and isolated tasks.
- `layout_graph` persists an automatic layered layout.
- `export_backup` and `import_backup` move full data snapshots.
- `resolve_project` and `link_workspace` manage the workspace marker.
- Most tools return compact summaries by default and full objects with `verbose: true`.

### Web workspace

- Kanban: `todo`, `in-progress`, `review`, `done` columns with drag and drop, quick create per column, compact and detailed cards.
- Graph view: canvas with nodes and edges per planning view, described edges, on-node status and priority controls, "+ Next" successor creation, readiness badges (Ready / Waiting / Completed).
- Graph toolbar: add task (new from template or form, or an existing project task), automatic layout with a direction menu, export PNG, fullscreen, canvas lock (read-only), zoom and fit view.
- Filtering: status, tags, assignee and free-text search over titles, task goals and assignees; `Ctrl+F` / `Cmd+F` focuses search.
- Live sync: SSE stream of project changes with a polling fallback, shown in the header as Live / Polling / Connecting.
- Tags: tag manager with colors and task counts, plus inline tag creation in task dialogs.
- Templates: browse built-in and user project templates, apply them, save the current project as a template, delete user templates.
- Backups: export and import from the sidebar or by dropping a JSON backup file on the workspace.
- Persisted UI state in localStorage (selected project, card density and workspace mode, collapsed panels, layout direction).

Details: [`docs/web-workspace.md`](./docs/web-workspace.md).

### Agent skills

`skills/roadmap/`, `skills/roadmap-task-flow/`, `skills/roadmap-planning-views/`, `skills/roadmap-templates/`, `skills/roadmap-web-visualization/`. They are distributed through the git repository; install them with `npx skills add gershuk/Roadmap-mcp`.

## Run with Docker

```bash
# build and start in the background
docker compose up -d --build
```

Then open:

- web workspace — <http://localhost:7860/>
- MCP endpoint — `http://localhost:7860/mcp`

Data lives in the named volume `roadmap-data` (mounted at `/home/node/.roadmap-mcp`), so it survives container restarts.

The Docker image is published to Docker Hub on release tags as `blitz9/roadmap-mcp:<version>` and `blitz9/roadmap-mcp:latest` (currently `0.5.1` / `latest`; the image tag matches `package.json` and the git tag). Download and use it directly:

```bash
docker pull blitz9/roadmap-mcp:0.5.1
docker run -d --name roadmap-mcp -p 7860:7860 -v roadmap-data:/home/node/.roadmap-mcp blitz9/roadmap-mcp:0.5.1
```

See [`docs/installation.md`](./docs/installation.md#run-with-docker-run) for details.

Generic MCP client configuration (Streamable HTTP):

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

Per-client configurations (Claude Code, Claude Desktop, Copilot, Cursor, Cline / JetBrains, Roo Code, OpenCode, Trae, VS Code, Windsurf, Zed, Codex) and the `docker run` equivalent are described in [`docs/installation.md`](./docs/installation.md).

The port and bind host are configured with the `PORT` and `HOST` environment variables (defaults: `7860` and `127.0.0.1`; inside the container `HOST=0.0.0.0`).

## Documentation

- [`docs/architecture.md`](./docs/architecture.md) — architecture, layers, data model, storage layout, deployment
- [`docs/mcp-surface.md`](./docs/mcp-surface.md) — complete MCP surface: tools, resources, resource templates, prompts
- [`docs/tool-interface-standard.md`](./docs/tool-interface-standard.md) — tool invocation rules and result contracts
- [`docs/web-workspace.md`](./docs/web-workspace.md) — HTTP API, MCP endpoint and web UI features
- [`docs/installation.md`](./docs/installation.md) — Docker setup, published images and per-client configuration
- [`docs/future-features.md`](./docs/future-features.md) — parked ideas that are not implemented yet
- [`AGENTS.md`](./AGENTS.md) — development conventions, git flow workflow, commands
- [`CHANGELOG.md`](./CHANGELOG.md) — version history

## Development

The repository follows the git flow branch model: `main` is production, `develop` is the integration branch, and work is done in `feature/`, `bugfix/`, `release/` and `hotfix/` branches created with the `git flow` utility. Commit messages follow Conventional Commits in English. CI lives in [`.github/workflows/main-ci.yml`](./.github/workflows/main-ci.yml) and runs only on new `v*` release tags created on `main`: it verifies the tag against `package.json`, runs checks and E2E, and publishes the `node:22-alpine` Docker image as `blitz9/roadmap-mcp:<version>` and `blitz9/roadmap-mcp:latest` on Docker Hub. See [`AGENTS.md`](./AGENTS.md) for the workflow, checks and release process, and [`docs/installation.md`](./docs/installation.md#development) for local commands.

## Data Storage

All data is stored as local files in the storage directory: project JSON files and task markdown files under `~/.roadmap-mcp/projects/`, user project templates under `~/.roadmap-mcp/templates/` and user task templates under `~/.roadmap-mcp/task-templates/`. A folder is linked to a project by a `.roadmap-mcp.json` marker in that folder or in one of its parents.

## License

MIT. The original [Roadmap Skill](https://github.com/shiquda/roadmap-skill) is © [shiquda](https://github.com/shiquda); this fork is maintained by [Vladislav Gershuk (gershuk)](https://github.com/gershuk). See [LICENSE](./LICENSE).
