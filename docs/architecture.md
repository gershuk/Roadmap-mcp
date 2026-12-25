# Architecture

Roadmap-mcp is a local-first roadmap workspace built around three public surfaces:

- an MCP server for structured roadmap operations (`roadmap-mcp`)
- a local web workspace for visual planning (`roadmap-mcp-web`, or the `open_web_interface` tool)
- an agent skill pack in the repository under `skills/`

This document is the reference for the system architecture, data model, storage layout and packaging. Related documents: [`mcp-surface.md`](./mcp-surface.md), [`tool-interface-standard.md`](./tool-interface-standard.md), [`web-workspace.md`](./web-workspace.md), [`installation.md`](./installation.md).

## Design Constraints

1. **Local-first.** Data lives in the user directory as JSON and markdown files. There are no accounts, no hosted sync and no remote database.
2. **One shared state.** The MCP server and the web server read and write the same storage directory, so a change made in chat is visible in the browser and a change made in the browser is visible to the agent.
3. **Tasks are files.** Every task description is a markdown file with a fixed section template; the task record keeps only metadata and a short summary derived from the file.
4. **Dependencies live in planning graphs.** A dependency is an edge inside a graph of one project, never a field on a task, and edges never cross projects.
5. **A stable, documented public surface.** The MCP tools, resources and prompts registered in `src/mcp/mcp-server.ts` plus the local web workspace are the contract; storage and service internals are implementation details.

## Repository Layout

```
Roadmap-mcp/
├── src/
│   ├── index.ts                       # process entry: signals and new McpServer().start()
│   ├── mcp/                           # MCP server abstraction
│   │   ├── mcp-server.ts              # McpServer: protocol handlers, lifecycle, transports
│   │   ├── tools/                     # public MCP tool definitions (9 categories, 48 tools)
│   │   │   └── tool-registry.ts       # allTools (48), input schema conversion, tool execution
│   │   ├── resources/                 # resource registry and payload builders (definitions live in src/mcp/defaults/resources)
│   │   ├── prompts/                   # MCP prompt loader (prompt JSON templates live in src/mcp/defaults/prompts)
│   │   └── defaults/                  # built-in MCP prompt and resource definitions: prompts/ and resources/
│   ├── models/                        # public entities, enums and input types (project, task, tag, graph, project-data)
│   ├── services/                      # domain logic: tasks, tags, graphs, templates, layout
│   ├── storage/                       # project JSON storage, task markdown files, task templates
│   ├── web/server.ts                  # local HTTP server: REST API, SSE feed, static web app
│   ├── web/change-feed.ts             # storage watcher broadcasting project change events
│   ├── web/app/                       # React web app (Kanban, Graph view, modals)
│   └── utils/                         # path and file helpers
├── templates/                         # built-in templates: project/ (project templates) and task/ (task templates)
├── skills/                            # agent skill pack (not shipped in the npm package)
├── tests/unit/                        # Vitest unit tests
├── docs/                              # architecture, MCP surface, web workspace, installation
└── .github/workflows/ci.yml           # tests on push, npm publish on version tags
```

## Layers

### MCP server

- Abstraction: `src/mcp/mcp-server.ts` (`McpServer` class) with `create()` (SDK server + handlers), `connect(transport)`, `start()` (create + startup hook + stdio transport) and `stop()`; `src/index.ts` only handles process signals and calls `new McpServer().start()`.
- Dependencies are overridable through `McpServerOptions`: `name`, `version`, `tools` (defaults to `allTools`) and `onStartup` (defaults to `storage.migrateTaskDescriptions()`).
- Capabilities registered: `tools`, `resources`, `prompts`.
- `src/mcp/tools/tool-registry.ts` holds `allTools` (48 entries), converts input schemas and executes a tool for `tools/call`.
- Tool input schemas are Zod objects in most modules and plain JSON schema objects in the web-tools module; `toToolDescriptor()` normalizes both with `zod-to-json-schema` so every client sees plain JSON schema.
- `tools/call` looks the tool up by name (unknown name throws `Unknown tool: <name>`) and serializes each result with `JSON.stringify(result, null, 2)` into a single text content block; an exception becomes `isError: true` with `Tool execution failed: <message>`.
- `resources/list` is computed per request from the resource definitions in `src/mcp/defaults/resources/`: the static resources plus concrete entries for every existing project, graph, project template and task template (rendered from the `list` block of each definition). `resources/templates/list` returns the URI templates declared by those definitions, and `resources/read` matches the URI against them to pick the payload builder in `src/mcp/resources/project-resources.ts`.
- `prompts/list` and `prompts/get` return the curated workflows loaded from the JSON files in `src/mcp/defaults/prompts/` by `src/mcp/prompts/prompt-loader.ts`: the loader discovers the files at runtime, validates them with zod and renders `{{arg}}` placeholders (missing or blank arguments become `[not provided]`).
- `start()` runs the startup hook (`storage.migrateTaskDescriptions()` by default) before connecting the transport, so legacy inline descriptions become markdown task files. Logs go to stderr to keep the stdio transport clean.

### Tool layer

Public tools live in `src/mcp/tools/`; each module exports tool objects with `name`, `description`, `inputSchema` (or `parameters`) and `execute`.

| Module                   | Tools | Responsibility                                                                               |
| ------------------------ | ----- | -------------------------------------------------------------------------------------------- |
| `project-tools.ts`       | 5     | project CRUD with summary and verbose read modes                                             |
| `task-tools.ts`          | 6     | task CRUD and `batch_update_tasks`                                                           |
| `next-task-tools.ts`     | 1     | `get_next_tasks`: dependency-aware ranking across one project or all active projects         |
| `tag-tools.ts`           | 5     | tag CRUD and `get_tasks_by_tag`                                                              |
| `graph-tools.ts`         | 14    | planning graphs: CRUD, nodes, edges, layout, analysis                                        |
| `template-tools.ts`      | 5     | project template listing, inspection, apply, save, delete                                    |
| `task-template-tools.ts` | 6     | task template listing, inspection, create, save from task, delete, create task from template |
| `web-tools.ts`           | 2     | `open_web_interface`, `close_web_interface` (process-level HTTP server lifecycle)            |
| `backup-tools.ts`        | 2     | `export_backup`, `import_backup`                                                             |
| `workspace-tools.ts`     | 2     | `resolve_project`, `link_workspace` and the `.roadmap-mcp.json` marker helpers               |

Readiness is computed from graphs: for a task, the unfinished tasks that point at it with an edge in any graph of the same project are its blockers. `list_tasks` adds `ready` and `blockedBy` to every returned task, and `get_next_tasks` uses the same rule to skip blocked work and to attach blocker details (`id`, `title`, `status`, `graphId`, `graphName`, edge `description`) to the entries it skips.

### Service layer

Services in `src/services/` contain the domain logic beyond schema validation, return a uniform `ServiceResult` (`{ success: true, data }` or `{ success: false, error, code }` with `NOT_FOUND` / `VALIDATION_ERROR`) and take the shared `storage` instance.

| Service                  | Responsibility                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TaskService`            | create, get, update, delete, list, batchUpdate; writes task markdown files and refreshes the derived summary                                             |
| `TagService`             | tag CRUD, deterministic color generation, cascade cleanup of tag references on delete, `getTasksByTag`                                                   |
| `GraphService`           | graph CRUD, node add/update/batch update/remove, edge add/update/remove, revision bumps on every mutation, structural analysis, project isolation checks |
| `graph-layout.ts`        | ELK layered layout (horizontal `RIGHT` or vertical `DOWN`), default node box 276×144, returned as node coordinates                                       |
| `ProjectTemplateService` | built-in and user project templates: list, get, apply (new project or add to existing), save from project, delete                                        |
| `TaskTemplateService`    | built-in and user task templates: list, get, save, delete, create task from template                                                                     |

Mutation results for graphs carry a compact `changes` summary; `verbose: true` returns the raw graph with node coordinates and edge internals.

### Storage layer

- `src/storage/index.ts` — `ProjectStorage` (exported as the shared `storage` instance).
- `src/storage/task-files.ts` — task markdown files: template, normalization, Goal extraction, 160-character summary, path safety checks.
- `src/storage/task-templates.ts` — built-in and user task template discovery and persistence.
- `src/utils/path-helpers.ts` — storage, user template and built-in template directory resolution.
- `src/utils/file-helpers.ts` — JSON read/write; writes are atomic (temporary file plus rename).

`ProjectStorage` operations: `createProject`, `readProject`, `updateProject`, `deleteProject`, `listProjects`, `searchTasks`, `readTaskDescription`, `migrateTaskDescriptions`, `exportAllData`, `importAllData`, `getStorageDir`.

### Web server and web app

The local workspace is a small Express server plus a React single-page app. The server exposes the REST API, an SSE change feed and the built web app; the app renders the Kanban board and the graph canvas. Both are documented in [`web-workspace.md`](./web-workspace.md).

The server binds `127.0.0.1` only. `ProjectChangeFeed` watches the storage directory, fingerprints project JSON files, debounces per project and broadcasts `project-changed` events; it falls back to directory polling when `fs.watch` is unavailable.

### Templates

- Built-in project templates: `templates/project/ai-project.json`, `templates/project/mobile-app.json`, `templates/project/web-app.json`.
- Built-in task templates: `templates/task/blank.json`, `bugfix.json`, `docs.json`, `feature.json`, `refactor.json`.
- Built-in prompts: `src/mcp/defaults/prompts/<name>.json`, one file per prompt with `name`, `order` (sort position in `prompts/list`), `description`, `resultDescription`, `arguments` and the `template` text.
- Built-in resource definitions: `src/mcp/defaults/resources/<id>.json`, one file per resource with `id`, `kind` (`static` or `template`), `order`, `uri` or `uriTemplate`, `name`, `mimeType`, `description` and an optional `list` block (`scope`: `project`, `graph`, `project-template` or `task-template`; `name` and `description` templates with `{{placeholder}}` values; optional `defaults`).
- User templates live in the storage tree and never override built-in names.

### Skills

`skills/` contains five skills that describe workflows on top of the MCP surface: `roadmap` (routing and the linked-workspace rule), `roadmap-task-flow`, `roadmap-planning-views`, `roadmap-templates`, `roadmap-web-visualization`.

## Data Model

Core entities are defined per entity in `src/models/` (`project.ts`, `task.ts`, `tag.ts`, `graph.ts`, `project-data.ts`) and re-exported from `src/models/index.ts`. They are stored inside one JSON document per project (`ProjectData`): `version`, `project`, `tasks`, `tags`, `graphs`.

| Entity          | Key fields                                                                                                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Project`       | `id`, `name`, `description`, `projectType`, `status`, `startDate`, `targetDate`, `createdAt`, `updatedAt`                                                                                               |
| `Task`          | `id`, `projectId`, `title`, `description` (path of the markdown file), `summary` (derived from the file Goal), `status`, `priority`, `tags` (tag IDs), `dueDate`, `assignee`, timestamps, `completedAt` |
| `Tag`           | `id`, `name`, `color`, `description`, `createdAt`                                                                                                                                                       |
| `Graph`         | `id`, `projectId`, `name`, `description`, `dimension`, `revision`, `nodes`, `edges`, timestamps                                                                                                         |
| `GraphNode`     | `taskId`, `x`, `y`, `collapsed`, `note`                                                                                                                                                                 |
| `GraphEdge`     | `id`, `fromTaskId`, `toTaskId`, `kind` (`hard`), `description`, `createdAt`                                                                                                                             |
| `GraphAnalysis` | `graphId`, `revision`, `topologicalOrder`, `layers`, `readyTaskIds`, `blockedTaskIds`, `roots`, `leaves`, `isolatedTaskIds`                                                                             |

Relationships:

- a project owns its tasks, tags and graphs;
- a task belongs to exactly one project and references tags by ID;
- a graph belongs to one project and references its tasks by ID;
- an edge connects two tasks of the same graph; the edge `description` explains why the dependency exists;
- graphs never expose or accept foreign tasks.

Enums: project types `roadmap`, `skill-tree`, `kanban`; project statuses `active`, `completed`, `archived`; task statuses `todo`, `in-progress`, `review`, `done`; task priorities `low`, `medium`, `high`, `critical`; batch tag operations `add`, `remove`, `replace`. Dates are ISO 8601 strings; date-only values use `YYYY-MM-DD`.

### Task file template

Task descriptions are markdown files with these sections:

```markdown
# <Task title>

## Goal

## Context

## Scope

### In scope

### Out of scope

## Acceptance criteria

## Implementation notes

## Risks and open questions

## Verification
```

A plain string without `##` headings is wrapped into a file with a `Goal` section. The Goal section (truncated to 160 characters) becomes the task `summary`, which is what Kanban cards and graph nodes display.

## Storage Layout

```
~/.roadmap-mcp/
├── projects/
│   ├── <projectId>.json              # ProjectData: project, tasks, tags, graphs
│   ├── <projectId>/
│   │   └── <taskId>.md               # task description file
│   └── backups/
│       └── roadmap-mcp-backup-YYYY-MM-DD.json
├── templates/
│   └── <templateName>.json           # user project templates
└── task-templates/
    └── <templateName>.json           # user task templates
```

- The storage directory is selected by `getStorageDir()` and resolves to `~/.roadmap-mcp/projects`.
- Task JSON files are written atomically; the web change feed ignores temporary dot-prefixed files.
- A workspace folder is linked to a project by `.roadmap-mcp.json` (`{ "projectId": "proj_…" }`), stored in the user's folder, not in the storage tree. Resolution walks up from the given path and the nearest marker wins, so a marker in a nested folder overrides a parent marker.

## Request Flows

### MCP tool call

1. Client sends `tools/call` with a tool name and arguments.
2. `src/mcp/mcp-server.ts` looks the tool up in the registry and calls `executeTool()`.
3. The tool validates input, delegates to a service (or to storage for simple reads) and maps the result to a summary or verbose payload.
4. The service reads or mutates `ProjectData` and, for task mutations, the task markdown file.
5. The result is serialized as JSON text in the MCP response.

### MCP resource read

1. Client reads a `roadmap://` URI.
2. `handleResourceRequest` matches the URI and builds a read model from storage: project details, tasks by status, `tasks-full` with markdown bodies, progress statistics, graphs, single graph, task file, task metadata, template details.
3. Task markdown files are returned as `text/markdown`; everything else as `application/json`.

### Web request and live update

1. The browser calls `/api/...` on the local server.
2. The server reads or mutates the same storage through storage/services.
3. When an agent changes data, the change feed detects the modified project file and emits `project-changed` over `/api/events` (SSE).
4. The app refetches projects, tasks, tags and graphs for the selected project; when SSE is unavailable it polls every five seconds instead.

### Workspace resolution

1. An agent calls `resolve_project` with a folder.
2. The tool walks up to the nearest `.roadmap-mcp.json`, loads the project and returns a summary.
3. Without a marker the folder counts as not linked; `link_workspace` writes or replaces the marker.

## Public Surface vs Internal Implementation

Stable public contract:

- MCP tools, resources and prompts registered in `src/mcp/mcp-server.ts`
- the local web workspace and its HTTP API
- the storage locations, the `.roadmap-mcp.json` marker and the `roadmap://` URI scheme

Internal implementation:

- storage internals under `src/storage/`
- domain logic under `src/services/`
- helper modules and web app components that are not part of the MCP surface

## Build and Packaging

- `npm run build` runs `tsup` (two bundles) and then `vite build`.
- `tsup` bundles `src/index.ts` into `dist/index.js` and `src/web/server.ts` into `dist/web/server.js` (ESM, `es2022` target, sourcemaps, `#!/usr/bin/env node` banner, `express` kept external in the web bundle).
- `vite build` builds the React app from `src/web/app` into `dist/web/app`.
- Published package contents (npm `files`): `dist/`, `templates/`, `src/mcp/defaults/`, `README.md`, `LICENSE`, `CHANGELOG.md`; binaries `roadmap-mcp` and `roadmap-mcp-web`.
- `skills/` are distributed through git only.
- CI (`.github/workflows/ci.yml`): typecheck, unit tests and build on Node 20.x and 22.x for pushes and pull requests; on a `v*` tag the publish job builds the project and publishes to npm with provenance.

## Testing

Vitest unit tests live in `tests/unit/` and cover storage, task files, tags, graph layout and isolation, graph node fields, next-task ranking, backups, workspace markers, MCP surface registration, web server, web stdio and web tools. `npm run typecheck` and `npm run test:unit` are the required pre-commit checks.

## Extending

- **New tool:** add a module in `src/mcp/tools/`, export it from `src/mcp/tools/index.ts`, add it to `allTools` in `src/mcp/tools/tool-registry.ts`, document it in `docs/mcp-surface.md` and `docs/tool-interface-standard.md`, add unit tests.
- **New resource:** add a JSON file to `src/mcp/defaults/resources/` for the definition (including the optional `list` block when it should be enumerated) and a payload builder plus a `case` for its `id` in `src/mcp/resources/project-resources.ts`; document it in `docs/mcp-surface.md`.
- **New prompt:** add a JSON file to `src/mcp/defaults/prompts/` (`name`, `order?`, `description`, `resultDescription?`, `arguments`, `template` with `{{arg}}` placeholders) and document it in `docs/mcp-surface.md`; no code changes are needed. Prompts are listed by `order`, then by name.
- **New web endpoint:** add it in `src/web/server.ts`, only if the UI needs it; agent-facing operations belong in MCP tools.
- **New built-in template:** add a JSON file under `templates/project/` or `templates/task/`; built-in names stay reserved.

## Canonical Entry Points

- `README.md`
- `llms.txt` and `llms-full.txt`
- `docs/architecture.md` (this document)
- `docs/mcp-surface.md`
- `docs/tool-interface-standard.md`
- `docs/web-workspace.md`
- `docs/installation.md`
- `docs/future-features.md`
- `AGENTS.md`
