# Architecture

Roadmap-mcp is a local-first roadmap workspace delivered as one HTTP service (a single Docker container). One port exposes three surfaces:

- the web workspace (Kanban and graphs) at `/`
- the REST API at `/api`
- the MCP server over Streamable HTTP at `/mcp`

The repository also ships an agent skill pack under `skills/`.

This document is the reference for the system architecture, data model, storage layout and deployment. Related documents: [`mcp-surface.md`](./mcp-surface.md), [`tool-interface-standard.md`](./tool-interface-standard.md), [`web-workspace.md`](./web-workspace.md), [`installation.md`](./installation.md).

## Design Constraints

1. **Local-first.** Data lives in the user directory as JSON and markdown files. There are no accounts, no hosted sync and no remote database.
2. **One shared state.** The MCP endpoint and the web API read and write the same storage directory, so a change made by an agent is visible in the browser and the other way round.
3. **One deployable unit.** `RoadmapApp` owns one HTTP server that serves the UI, the REST API and the MCP endpoint; the image ships everything needed to run it.
4. **Tasks are files.** Every task description is a markdown file with a fixed section template; the task record keeps only metadata and a short summary derived from the file.
5. **Dependencies live in planning graphs.** A dependency is an edge inside a graph of one project, never a field on a task, and edges never cross projects.
6. **A stable, documented public surface.** The MCP tools, resources and prompts registered in the MCP server plus the HTTP API are the contract; storage and service internals are implementation details.

## Repository Layout

```
Roadmap-mcp/
├── src/
│   ├── app.ts                         # RoadmapApp (owns the HTTP server with UI, REST and /mcp) and the process entry
│   ├── runtime-paths.ts               # runtime asset lookup (app root, built-in templates and MCP defaults)
│   ├── mcp/                           # MCP server abstraction
│   │   ├── mcp-server.ts              # McpServer: protocol handlers and capabilities
│   │   ├── mcp-http.ts                # Streamable HTTP router for /mcp (stateless, per-request server)
│   │   ├── tools/                     # public MCP tool definitions (8 categories, 46 tools)
│   │   │   └── tool-registry.ts       # allTools (46), input schema conversion, tool execution
│   │   ├── resources/                 # resource registry and payload builders (definitions live in src/mcp/defaults/resources)
│   │   ├── prompts/                   # MCP prompt loader (prompt JSON templates live in src/mcp/defaults/prompts)
│   │   └── defaults/                  # built-in MCP prompt and resource definitions: prompts/ and resources/
│   ├── models/                        # public types: entities, templates, backups and read models (per-domain modules)
│   ├── services/                      # domain logic: tasks, tags, graphs, templates, layout
│   ├── storage/                       # storage layer: projects, task files, built-in and user templates, change watcher
│   │   └── builtin-templates/         # built-in templates: project/ (project templates) and task/ (task templates)
│   ├── web/
│   │   ├── server.ts                  # Express app factory: REST API, SSE feed, static web app
│   │   ├── web-server.ts              # WebServer: owns the http.Server instance (start/stop)
│   │   ├── change-feed.ts             # SSE broadcaster subscribed to storage project changes
│   │   └── app/                       # React web app (Kanban, Graph view, modals)
├── scripts/copy-assets.mjs            # copies built-in templates and MCP defaults into dist/assets
├── skills/                            # agent skill pack (distributed through git)
├── tests/unit/                        # Vitest unit tests
├── tests/e2e/                         # Playwright frontend E2E tests with an isolated test server
├── docs/                              # architecture, MCP surface, web workspace, installation
├── Dockerfile                         # multi-stage image (build + node:22-alpine runtime)
├── docker-compose.yml                 # service on port 7860 with the roadmap-data volume
└── .github/workflows/main-ci.yml      # main/tag CI: checks, E2E and Docker Hub publishing
```

## Layers

### Application

- `src/app.ts`: `RoadmapApp` owns a `WebServer` and mounts the MCP router on `/mcp`; `start()` migrates task descriptions and starts listening, `stop()` closes the server. The same file wires process signals and runs `main()` only when executed directly (`isDirectRun()`), so tests can import the class without starting a server; `PORT` (default `7860`) and `HOST` (default `127.0.0.1`, `0.0.0.0` in the container) configure the listener.
- `src/web/web-server.ts`: `WebServer` is the server entity: constructor takes `{ port, host, configure }`, `start()` resolves with the bound port, `stop()` closes connections. It wraps `createServer()` from `src/web/server.ts`.

### MCP server

- `src/mcp/mcp-server.ts`: `McpServer` owns the protocol surface: `create()` builds the high-level SDK `McpServer` wrapper and registers the handlers for `tools/list`, `tools/call`, `resources/list`, `resources/templates/list`, `resources/read`, `prompts/list`, `prompts/get` on its underlying low-level server; `connect(transport)` attaches a transport; `stop()` closes the server. Options (`name`, `version`, `tools`) are overridable for tests.
- `src/mcp/mcp-http.ts`: `createMcpRouter()` serves `/mcp` with `StreamableHTTPServerTransport` in stateless mode (`sessionIdGenerator: undefined`): every request creates a fresh `McpServer` + transport, handles the request and closes them when the response ends. `POST /mcp`, `GET /mcp` and `DELETE /mcp` are routed.
- `src/mcp/tools/tool-registry.ts`: `allTools` (46 entries), `toToolDescriptor()` (Zod or plain JSON schema → MCP JSON schema via `zod-to-json-schema`) and `executeTool()`.
- `tools/call` looks the tool up by name (unknown name throws `Unknown tool: <name>`) and serializes the result with `JSON.stringify(result, null, 2)` into a single text block; an exception becomes `isError: true` with `Tool execution failed: <message>`. Logs go to stderr.
- `resources/list` is computed per request from the resource definitions in `src/mcp/defaults/resources/`; `resources/read` matches the URI against the declared templates and calls the payload builder in `src/mcp/resources/project-resources.ts`.
- `prompts/list` and `prompts/get` render the JSON templates from `src/mcp/defaults/prompts/` via `src/mcp/prompts/prompt-loader.ts` (`{{arg}}` placeholders, missing values become `[not provided]`).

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
| `backup-tools.ts`        | 2     | `export_backup`, `import_backup`                                                             |
| `workspace-tools.ts`     | 2     | `resolve_project`, `link_workspace` and the `.roadmap-mcp.json` marker helpers               |

Readiness is computed from graphs: for a task, the unfinished tasks that point at it with an edge in any graph of the same project are its blockers. `list_tasks` adds `ready` and `blockedBy` to every returned task, and `get_next_tasks` uses the same rule to skip blocked work and to attach blocker details (`id`, `title`, `status`, `graphId`, `graphName`, edge `description`) to the entries it skips.

### Service layer

Services in `src/services/` contain the domain logic beyond schema validation and return a uniform `ServiceResult` (`{ success: true, data }` or `{ success: false, error, code }` with `NOT_FOUND` / `VALIDATION_ERROR`).

| Service                    | Responsibility                                                                                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TaskService`              | create, get, update, delete, search/list, readiness list, batchUpdate, description reads and legacy description migration; formats task markdown files and summaries |
| `TagService`               | tag CRUD, deterministic color generation, cascade cleanup of tag references on delete, `getTasksByTag`                                                               |
| `GraphService`             | graph CRUD, node and edge mutations, revision bumps on every mutation, structural analysis, project isolation                                                        |
| `graph-layout.ts`          | ELK layered layout (horizontal `RIGHT` or vertical `DOWN`), default node box 276×144                                                                                 |
| `ProjectService`           | project CRUD, defaults and `ProjectListEntry` list sorted by `updatedAt`                                                                                             |
| `NextTaskService`          | dependency-aware next task ranking (`get_next_tasks`)                                                                                                                |
| `WorkspaceService`         | `.roadmap-mcp.json` marker resolution and linking                                                                                                                    |
| `BackupService`            | backup export/import flows, error mapping and counters                                                                                                               |
| `ProjectEventsService`     | project change subscriptions for the SSE layer                                                                                                                       |
| `TaskDependencyService`    | dependency index (`ready`/`blockedBy`), blockers and task dependency references                                                                                      |
| `project-stats-service.ts` | task status counts, project detail/progress stats, overdue tasks, priority breakdown and days remaining                                                              |
| `task-description.ts`      | task file template, description normalization, Goal extraction and 160-character summary                                                                             |
| `ProjectTemplateService`   | built-in and user project templates: list, get, apply, save from project, delete                                                                                     |
| `TaskTemplateService`      | built-in and user task templates: list, get, save, delete, create task from template                                                                                 |

### Storage layer

- `src/storage/index.ts` — `ProjectStorage` (the shared `storage` instance; all accepted and returned data types come from `src/models/`): data persistence only — `saveProject`, `readProject`, `readAllProjects`, `mutateProject`, `deleteProject`, `readTaskDescription`, `writeTaskDescriptionFile`/`deleteTaskDescriptionFile`, `readTaskFileContent`, built-in and user task templates (`listBuiltinTaskTemplates`, `getBuiltinTaskTemplate`, `listUserTaskTemplates`, `getUserTaskTemplate`, `saveUserTaskTemplate`, `deleteUserTaskTemplate`), built-in and user project templates (`listBuiltinProjectTemplates`, `getBuiltinProjectTemplate`, `listUserProjectTemplates`, `getUserProjectTemplate`, `saveUserProjectTemplate`, `deleteUserProjectTemplate`), `exportAllData`/`importAllData`, backup primitives (`exportBackupToFile`, `importBackupFromFile`, `importBackupPayload`, `BackupReadError`, `BackupValidationError`) and `subscribeToProjectChanges`. No business rules: project defaults, sorting, filtering, readiness, description formatting and template protection live in `src/services/`. The storage path is private to this class (`ProjectStorageOptions.storageDir`); nothing outside `src/storage/` reads or writes storage files directly.
- `src/storage/task-files.ts` — task markdown file I/O and path safety only; description formatting rules live in `src/services/task-description.ts`.
- `src/storage/task-templates.ts` — built-in (`src/storage/builtin-templates/task/`) and user task template parsing and persistence.
- `src/storage/project-templates.ts` — built-in (`src/storage/builtin-templates/project/`) and user project templates next to the projects directory.
- `src/storage/change-watcher.ts` — watches project JSON files (`fs.watch`, polling fallback), fingerprints, debounces 200 ms per project and notifies subscribers.
- `src/storage/paths.ts` — storage and user template directory resolution; built-in template directories come from `src/runtime-paths.ts`.
- `src/storage/file-helpers.ts` — JSON read/write; writes are atomic (temporary file plus rename).

### Web server and web app

- `src/web/server.ts` exposes `createServer(port, { host, configure })`: it builds the Express app with all `/api/*` routes, the SSE feed endpoint `/api/events`, the extra routes registered through `configure` (the MCP router), and the static web app from `dist/web/app` (resolved lazily on the first non-API, non-MCP request).
- `src/web/change-feed.ts` subscribes through `ProjectEventsService.subscribe()` (`src/services/project-events-service.ts`), keeps the SSE clients and broadcasts `project-changed` events with `{ projectId, updatedAt }`; the watching, fingerprinting, debounce and polling fallback live in the storage layer.
- `src/web/app/` is the React app; it talks only to `/api` and `/api/events`.
- The server binds `127.0.0.1` by default; the Docker image sets `HOST=0.0.0.0`. There is no authentication: it is a single-user workspace.

### Templates and defaults

- Built-in project templates: `src/storage/builtin-templates/project/ai-project.json`, `mobile-app.json`, `web-app.json` (read through `storage.listBuiltinProjectTemplates`/`getBuiltinProjectTemplate`).
- Built-in task templates: `src/storage/builtin-templates/task/blank.json`, `bugfix.json`, `docs.json`, `feature.json`, `refactor.json` (read through `storage.listBuiltinTaskTemplates`/`getBuiltinTaskTemplate`).
- Built-in prompts: `src/mcp/defaults/prompts/<name>.json` (resolved by `src/runtime-paths.ts`) with `name`, `order`, `description`, `resultDescription`, `arguments` and the `template` text.
- Built-in resource definitions: `src/mcp/defaults/resources/<id>.json` with `id`, `kind` (`static` or `template`), `order`, `uri` or `uriTemplate`, `name`, `mimeType`, `description` and an optional `list` block (`scope`, `name`, `description`, `defaults`).
- User templates live in the storage tree (`~/.roadmap-mcp/templates/`, `~/.roadmap-mcp/task-templates/`) and never override built-in names.

### Skills

`skills/` contains five skills that describe workflows on top of the MCP surface: `roadmap` (routing and the linked-workspace rule), `roadmap-task-flow`, `roadmap-planning-views`, `roadmap-templates`, `roadmap-web-visualization`. They are distributed through git only.

## Data Model

`src/models/` is the single home of every public data type, split by domain (`project.ts` for projects, project data, templates and stats; `task.ts` for tasks, task templates and next-task types; `tag.ts`, `graph.ts`, `backup.ts`, `workspace.ts`) and re-exported from `src/models/index.ts`: entities and enums (`Project`, `ProjectType`, `ProjectStatus`, `Task`, `TaskStatus`, `TaskPriority`, `Tag`, `Graph`, `ProjectData`), inputs (`CreateProjectInput`, `UpdateProjectInput`, `SaveTaskTemplateInput`, `ImportBackupInput`), read models (`ProjectListEntry`, `ProjectSummary`, `TaskSearchResult`, `TaskSummary`, `TaskReadinessEntry`, `TaskDescriptionFile`, `TaskDescriptionMigrationResult`, `TaskDependencyReference`, `TaskTemplate`, `NextTaskEntry`, `NextTaskResult`, `ProjectTemplatePreview`, stats and workspace types) and the backup contract (`BackupData`, `ImportBackupResult`, `BackupFileExport`, `BackupFileImport`, `BackupExportData`, `BackupImportData`). Storage keeps only its own mechanics in `src/storage/index.ts`: `ProjectStorageOptions`, `ProjectMutationResult<T>`, `BackupReadError` and `BackupValidationError`; every method signature uses the model types. Entities are stored inside one JSON document per project (`ProjectData`): `version`, `project`, `tasks`, `tags`, `graphs`.

| Entity          | Key fields                                                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Project`       | `id`, `name`, `description`, `projectType`, `status`, `startDate`, `targetDate`, timestamps                                                                                |
| `Task`          | `id`, `projectId`, `title`, `description` (path of the markdown file), `summary`, `status`, `priority`, `tags` (tag IDs), `dueDate`, `assignee`, timestamps, `completedAt` |
| `Tag`           | `id`, `name`, `color`, `description`, `createdAt`                                                                                                                          |
| `Graph`         | `id`, `projectId`, `name`, `description`, `dimension`, `revision`, `nodes`, `edges`, timestamps                                                                            |
| `GraphNode`     | `taskId`, `x`, `y`, `collapsed`, `note`                                                                                                                                    |
| `GraphEdge`     | `id`, `fromTaskId`, `toTaskId`, `kind` (`hard`), `description`, `createdAt`                                                                                                |
| `GraphAnalysis` | `graphId`, `revision`, `topologicalOrder`, `layers`, `readyTaskIds`, `blockedTaskIds`, `roots`, `leaves`, `isolatedTaskIds`                                                |

Relationships:

- a project owns its tasks, tags and graphs;
- a task belongs to exactly one project and references tags by ID;
- a graph belongs to one project and references its tasks by ID;
- an edge connects two tasks of the same graph; the edge `description` explains why the dependency exists;
- graphs never expose or accept foreign tasks.

Enums: project types `roadmap`, `skill-tree`, `kanban`; project statuses `active`, `completed`, `archived`; task statuses `todo`, `in-progress`, `review`, `done`; task priorities `low`, `medium`, `high`, `critical`; batch tag operations `add`, `remove`, `replace`. Dates are ISO 8601 strings; date-only values use `YYYY-MM-DD`.

### Task file template

Task descriptions are markdown files with a `Goal` (the source of `summary`), `Context`, `Scope`, `Acceptance criteria`, `Implementation notes`, `Risks and open questions` and `Verification` sections.

## Storage Layout

```
~/.roadmap-mcp/                  # inside the container: /home/node/.roadmap-mcp (volume roadmap-data)
├── projects/
│   ├── <projectId>.json           # ProjectData
│   ├── <projectId>/
│   │   └── <taskId>.md            # task description file
│   └── backups/
│       └── roadmap-mcp-backup-YYYY-MM-DD.json
├── templates/                     # user project templates
└── task-templates/                # user task templates
```

A workspace folder is linked to a project by `.roadmap-mcp.json` (`{ "projectId": "proj_…" }`) stored in the user's folder, not in the storage tree; resolution walks up and the nearest marker wins.

## Request Flows

### MCP tool call

1. Client sends `POST /mcp` (JSON-RPC `tools/call`) to the application HTTP server.
2. The MCP router creates a stateless `StreamableHTTPServerTransport` and a fresh `McpServer`, connects them and hands the request to the SDK.
3. `McpServer` resolves the tool in `allTools` (or its custom tool list) and calls `execute`.
4. The tool validates input, delegates to a service (or storage) and maps the result to a summary or verbose payload.
5. The SDK streams or returns the JSON-RPC response; the router closes the server when the response ends.

### MCP resource and prompt requests

Resources and prompts follow the same HTTP path: the router creates a server per request, `resources/read` matches the URI against the definitions and calls the payload builder, `prompts/get` renders the JSON template.

### Web request and live update

1. The browser calls `/api/...` on the same server.
2. Routes call storage/services directly and write the same files the MCP tools use.
3. The storage change watcher detects project JSON changes and notifies `ProjectChangeFeed`, which emits `project-changed` over `/api/events` (SSE); the app refetches or polls every 5 seconds as a fallback.

### Startup and shutdown

1. `src/app.ts` creates `RoadmapApp` and handles `SIGINT` / `SIGTERM` by calling `stop()`.
2. `RoadmapApp.start()` migrates legacy inline task descriptions to markdown files and starts the HTTP server (`/mcp` was mounted at construction).
3. `RoadmapApp.stop()` closes the server and its connections.

## Public Surface vs Internal Implementation

Stable public contract:

- MCP tools, resources and prompts exposed at `/mcp`
- the HTTP API at `/api`, the web workspace at `/`, and the SSE stream `/api/events`
- the storage locations (`~/.roadmap-mcp`, the `roadmap-data` volume), the `.roadmap-mcp.json` marker and the `roadmap://` URI scheme

Internal implementation: storage internals under `src/storage/`, domain logic under `src/services/`, helper modules and web app components.

## Build and Deployment

- `npm run build` runs `tsup` (one bundle: `src/app.ts` → `dist/app.js`, ESM, `es2022`, sourcemaps; `onSuccess` copies built-in templates and MCP defaults into `dist/assets/`) and `vite build` (web app → `dist/web/app`).
- Runtime files needed by the server: `dist/` (bundle, web app and `dist/assets/` with built-in templates, prompts and resource definitions) and `package.json` for the reported version.
- The package is private: it is not published to npm.
- `Dockerfile`: multi-stage build on `node:22-alpine`; the runtime stage installs production dependencies (`npm ci --omit=dev`), copies `dist` (including `dist/assets/`) and `package.json`, prepares the owned `/home/node/.roadmap-mcp` directory, runs as the `node` user, sets `HOST=0.0.0.0` and `PORT=7860`, and starts `node dist/app.js`.
- `docker-compose.yml`: builds the image, publishes `7860:7860` and mounts the named volume `roadmap-data` at `/home/node/.roadmap-mcp`.
- Branch model (git flow): `main` is production, `develop` is the integration branch, and work happens in `feature/`, `bugfix/`, `release/` and `hotfix/` branches.
- CI (`.github/workflows/main-ci.yml`): triggered only by new release tag pushes `v*` on `main` (branch pushes and pull requests are not tested by CI). The `verify` job checks that the tag commit is on `main` and that `v<version>` matches `package.json`; `test` runs `npm run format:check`, `npm run typecheck`, `npm run test:unit` and `npm run build` on Node 20.x and 22.x; `e2e` runs `npm run test:e2e` on Node 22.x with Playwright Chromium. `docker` runs after the checks and pushes `blitz9/roadmap-mcp:<version>` and `blitz9/roadmap-mcp:latest` to Docker Hub using the `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` secrets.
- Docker image: multi-stage `node:22-alpine` build (minimal runtime with production dependencies only) published to Docker Hub as `blitz9/roadmap-mcp` on release tags; local builds use the same `Dockerfile` as the published image.

## Testing

Vitest unit tests live in `tests/unit/` and cover storage, task files, tags, graph layout and isolation, graph node fields, next-task ranking, backups, workspace markers, MCP surface (tools, resources, prompts), the MCP server over `InMemoryTransport`, the HTTP app (`RoadmapApp` with REST and MCP over Streamable HTTP) and the web server API and change feed. `npm run typecheck`, `npm run test:unit` and `npm run format:check` are the required checks. Playwright frontend E2E tests live in `tests/e2e/` (`playwright.config.ts` + `tests/e2e/server.mjs`), start the built app on port 7870 with a temporary `HOME` storage and run with `npm run test:e2e` (build + tests).

## Extending

- **New tool:** add a module in `src/mcp/tools/`, export it from `src/mcp/tools/index.ts`, add it to `allTools` in `src/mcp/tools/tool-registry.ts`, document it in `docs/mcp-surface.md` and `docs/tool-interface-standard.md`, add unit tests.
- **New resource:** add a JSON file to `src/mcp/defaults/resources/` for the definition (including the optional `list` block when it should be enumerated) and a payload builder plus a `case` for its `id` in `src/mcp/resources/project-resources.ts`; document it in `docs/mcp-surface.md`.
- **New prompt:** add a JSON file to `src/mcp/defaults/prompts/` (`name`, `order?`, `description`, `resultDescription?`, `arguments`, `template` with `{{arg}}` placeholders) and document it in `docs/mcp-surface.md`; no code changes are needed. Prompts are listed by `order`, then by name.
- **New built-in template:** add a JSON file under `src/storage/builtin-templates/project/` or `src/storage/builtin-templates/task/`; built-in names stay reserved.
- **New web endpoint:** add it in `src/web/server.ts`, only if the UI needs it; agent-facing operations belong in MCP tools.

## Canonical Entry Points

- `README.md`
- `docs/architecture.md` (this document)
- `docs/mcp-surface.md`
- `docs/tool-interface-standard.md`
- `docs/web-workspace.md`
- `docs/installation.md`
- `docs/future-features.md`
- `AGENTS.md`
