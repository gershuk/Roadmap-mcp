# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **CI triggers**: `.github/workflows/main-ci.yml` now runs only on new release tag pushes (`v*`) created on `main`; a `verify` job requires the tagged commit to be on `main` and the tag version to match `package.json` before `test`, `e2e` and Docker Hub publishing run; branch pushes and pull requests no longer trigger CI

## [0.5.1] - 2026-12-25

### Added

- **Docker Hub publishing**: `.github/workflows/main-ci.yml` now publishes the Docker Hub image on release tag pushes (`v*`): the `docker` job runs after `test` and `e2e`, verifies that the git tag matches `package.json` (`v<version>` ↔ `<version>`) and pushes `blitz9/roadmap-mcp:<version>` and `blitz9/roadmap-mcp:latest`; requires the `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` secrets
- **Git flow**: Initialized git flow in the repository (`main` as production branch, `develop` as integration branch, standard `feature/`, `bugfix/`, `release/`, `hotfix/` and `support/` prefixes) and documented the branch workflow in `AGENTS.md`, `README.md`, `docs/installation.md` and `docs/architecture.md`; CI workflow is `.github/workflows/main-ci.yml`

## [0.5.0] - 2026-12-25

### Added

- **Resource files**: Moved the resource metadata out of TypeScript into JSON files in `src/mcp/defaults/resources/<id>.json` (3 static resources and 10 resource templates, including the `list` blocks that describe the enumerable per-project, per-graph and per-template entries); `src/mcp/resources/resource-registry.ts` discovers, validates (zod) and matches them at runtime, so only the resource payload builders stay in code
- **Prompt files**: Moved the MCP prompts from TypeScript into JSON files in `src/mcp/defaults/prompts/<name>.json` (name, order, description, resultDescription, arguments and a template with `{{arg}}` placeholders); `src/mcp/prompts/prompt-loader.ts` discovers, validates (zod) and renders them at runtime, listing prompts by `order` and then by name, so a new prompt is a new JSON file without code changes
- **Formatting**: Added Prettier (`.prettierrc.json` with `printWidth: 140`, single quotes, two-space indentation, `es5` trailing commas, LF; `.prettierignore`) together with `npm run format` and `npm run format:check`, and formatted the repository with it

### Changed

- **MCP server abstraction**: Extracted the MCP server into `src/mcp/mcp-server.ts` (`McpServer` with `create()`, `connect(transport)`, `stop()` and overridable `name`/`version`/`tools` options) and `src/mcp/tools/tool-registry.ts` (`allTools`, input schema conversion, tool execution); `src/server.ts` is gone and the tools, resources and prompts modules moved under `src/mcp/`
- **MCP transport**: Replaced the stdio transport with MCP Streamable HTTP at `/mcp` (`src/mcp/mcp-http.ts`): the endpoint is stateless, creates a `McpServer` and `StreamableHTTPServerTransport` per request, and is served by the application HTTP server on the same port as the web workspace and the REST API
- **Application root**: `RoadmapApp` (`start()` and `stop()`) owns the HTTP server, mounts `/mcp` and runs the task description migration on startup; it lives in `src/app.ts`, which also wires process signals and starts the app when executed directly (`isDirectRun()`). The web server is now the `WebServer` entity in `src/web/web-server.ts` (`start()` / `stop()`), `createServer()` in `src/web/server.ts` accepts `host` and a `configure` hook for extra routes, binds the configured host (default `127.0.0.1`) and resolves the static web app lazily on the first UI request. `PORT` and `HOST` configure the listener
- **Docker**: Added `Dockerfile` (multi-stage `node:22-alpine`, runtime stage copies `dist`, `templates`, `src/mcp/defaults` and `package.json`, runs as the `node` user, `HOST=0.0.0.0`, `PORT=7860`), `docker-compose.yml` (publishes `7860:7860` and mounts the named volume `roadmap-data` at `/home/node/.roadmap-mcp`) and `.dockerignore`
- **Private package and CI**: The npm package is now private and is not published: removed `bin`, `files`, `types`, the `open` dependency and the publish workflow, and pointed the npm scripts at the single HTTP app; CI now runs `format:check`, `typecheck`, `test:unit` and `build` on Node 20.x/22.x and a separate `docker build` job
- **Skills and docs**: Rewrote the `roadmap-web-visualization` skill for the workspace served by the running app (no MCP tools to open or close it), dropped the removed prompt from `skills/roadmap/references/overview.md`, and rewrote `README.md`, `docs/installation.md`, `docs/architecture.md`, `docs/web-workspace.md`, `docs/mcp-surface.md`, `docs/tool-interface-standard.md`, `llms.txt`, `llms-full.txt` and `AGENTS.md` for Docker, the single port (UI, REST, MCP) and the 46-tool / 8-prompt surface
- **Built-in layout**: Built-in files are now organized as `src/storage/builtin-templates/project/` and `src/storage/builtin-templates/task/` for project and task templates, and `src/mcp/defaults/prompts/` and `src/mcp/defaults/resources/` for the MCP prompt and resource definitions
- **Graphs**: Renamed dependency views to graphs across the code and the public surface: types (`Graph`, `GraphNode`, `GraphEdge`, `GraphAnalysis`), services (`GraphService`, `computeGraphLayout`), tools (`create_graph`, `list_graphs`, `get_graph`, `update_graph`, `delete_graph`, `update_graph_node`, `batch_update_graph_nodes`, `add_graph_edge`, `update_graph_edge`, `layout_graph`, `analyze_graph`), resource URIs (`roadmap://project/{projectId}/graphs`, `.../graphs/{graphId}`), HTTP routes (`/api/projects/:projectId/graphs`), the project file field `graphs` (was `dependencyViews`) and the `graphId` / `graphName` fields; new graph ids use the `graph_` prefix. Existing project files keep working only after their `dependencyViews` field is renamed to `graphs` (not migrated automatically)
- **Project Rename**: Renamed the project and repository from `roadmap-skill` to `Roadmap-mcp` (docs, badges, links and prose use `Roadmap-mcp` and point to https://github.com/gershuk/Roadmap-mcp), while the npm package, CLI binaries, MCP server name, log prefixes and backup file names use lowercase `roadmap-mcp`; the `roadmap://` resource URI scheme is unchanged
- **Local Names**: Renamed the local identifiers from the original project: the storage directory is now `~/.roadmap-mcp` (was `~/.roadmap-skill`), the workspace marker is `.roadmap-mcp.json` (was `.roadmap-skill.json`), and the web UI persistence keys use the `roadmap_mcp:` prefix (was `roadmap_skill:`); existing data in the old directory is not migrated automatically
- **Fork Attribution**: Documented that the project is a fork of [shiquda/roadmap-skill](https://github.com/shiquda/roadmap-skill) maintained by [Vladislav Gershuk (gershuk)](https://github.com/gershuk), updated the LICENSE copyright holders and added a Contributors section to the README files
- **Web graph**: Deleting a node now asks to confirm removing the node from the opened graph and, after that, whether to delete the task itself (deleting the task removes its nodes from every graph)
- **Tools**: Renamed `remove_dependency_view_edge` to `remove_edge`, `add_task_to_dependency_view` to `add_task` and `remove_task_from_dependency_view` to `remove_task`, so the tool names match the graph vocabulary (exported symbols are `removeEdgeTool`, `addTaskTool` and `removeTaskTool`)
- **Skills**: `get_next_tasks` is now mandatory before recommending or starting any task in the task-flow and planning-view skills, and `list_tasks` with `readyOnly: true` is only a fallback when `get_next_tasks` is unavailable
- **Docs**: Rewrote `README.md` around the project purpose, goals and feature list (no badges, promotional copy or social links); added `docs/installation.md` with per-client configurations and `docs/web-workspace.md` with the web server API and UI features; rewrote `docs/architecture.md`; refreshed `docs/mcp-surface.md`, `docs/tool-interface-standard.md`, `llms.txt` and `llms-full.txt` to match the current architecture, web workspace and MCP surface
- **Dead code**: Removed the unused model input interfaces and the unused service context and service interface types, dropped the dead barrel re-exports in `src/mcp/prompts/index.ts`, `src/mcp/resources/index.ts`, `src/services/index.ts` and `src/mcp/tools/index.ts`, and stopped exporting module-private helpers and types
- **Models**: Split `src/models/index.ts` into per-entity modules (`project.ts`, `task.ts`, `tag.ts`, `graph.ts`, `project-data.ts`) with `index.ts` kept as the re-export barrel

- **Strict layer boundaries**: Storage keeps only file/data persistence (`saveProject`, `readProject`, `readAllProjects`, `mutateProject`, `deleteProject`, `writeTaskDescriptionFile`/`deleteTaskDescriptionFile`, `readTaskFileContent`, template files, backups, change watcher). Business logic moved into services: `ProjectService` (id/status/timestamps defaults, `ProjectListEntry` sorting, project CRUD), `TaskService.search`/`listWithReadiness`/`migrateDescriptions`/`readDescription` and description formatting (`src/services/task-description.ts`), `TaskDependencyService` (readiness index, blockers, dependency references), `NextTaskService`, `WorkspaceService`, `BackupService`, `ProjectEventsService`, `ProjectStatsService` (project/task stats for read models). MCP tools and resources no longer import storage or touch `fs`; web routes use services only; startup description migration moved from the web server into `RoadmapApp.start()` via `TaskService.migrateDescriptions()`
- **Model-owned public types**: Moved every outward-facing data type into `src/models/`: new `task-template.ts` (`TaskTemplate`, `TaskTemplatePriority`, `SaveTaskTemplateInput`), `project-template.ts` (`ProjectTemplatePriority`, `ProjectTemplateTask`, `ProjectTemplateMetadata`, `LoadedProjectTemplate`, `SavedProjectTemplate`) and `backup.ts` (`BackupData`, `ImportBackupInput`, `ImportBackupResult`, `BackupFileExport`, `BackupFileImport`); named the previously inline storage shapes (`ProjectListEntry`, `TaskSearchResult`, `TaskDescriptionFile`, `TaskDescriptionWriteResult`, `TaskDescriptionMigrationResult`) in `project.ts`/`task.ts`. Storage keeps only its own mechanics (`ProjectStorageOptions`, `ProjectMutationResult`, `BackupReadError`, `BackupValidationError`), no longer re-exports template/backup types, and services import those types from `src/models/`
- **Storage ownership of helpers, backups and templates**: Removed `src/utils/`: `file-helpers.ts` moved to `src/storage/file-helpers.ts`, storage/built-in template paths moved to `src/storage/paths.ts`, and `resolveBuiltinMcpDefaultDirs` moved to `src/mcp/paths.ts`. Built-in project and task templates now live in `src/storage/builtin-templates/` and are read through storage (`listBuiltinProjectTemplates`, `getBuiltinProjectTemplate`, `listBuiltinTaskTemplates`, `getBuiltinTaskTemplate`), while the template services only merge and shape the data. Backups are fully handled by storage: `importBackupFromFile` reads and parses a backup file, `importBackupPayload` validates an inline payload, both use `BackupReadError`/`BackupValidationError`, and the backup tools no longer touch the file system; the web backup route uses `storage.importBackupPayload`
- **Storage encapsulation**: The storage location is now private to `src/storage/`: removed `getStorageDir()`, `getFilePath()` and `ensureDirectory()` from the public surface and moved every storage file operation behind `ProjectStorage` methods: `writeTaskDescription`/`deleteTaskDescription` (used by `TaskService` instead of `writeTaskFile`/`deleteTaskFile`), `listUserTaskTemplates`/`getUserTaskTemplate`/`saveUserTaskTemplate`/`deleteUserTaskTemplate` (used by `TaskTemplateService`), `listUserProjectTemplates`/`getUserProjectTemplate`/`saveUserProjectTemplate`/`deleteUserProjectTemplate` (new `src/storage/project-templates.ts`, used by `ProjectTemplateService`), `exportBackupToFile` (used by the backup tools) and `subscribeToProjectChanges` (new `src/storage/change-watcher.ts` that owns the `fs.watch`/polling/debounce logic, while `src/web/change-feed.ts` now only manages SSE clients); `ProjectStorage` accepts `ProjectStorageOptions.storageDir`, `normalizeTaskTemplateName` is re-exported through the services layer, and unit tests no longer call private storage helpers
- **ELK typings**: Removed the ambient `src/elk-types/elk-bundled.d.ts` shim and added per-layer wrappers `src/services/elk.ts` and `src/web/app/utils/elk.ts` that take ELK types from the official `elkjs/lib/elk-api.js` typings and expose a typed `createElk()` constructor

### Removed

- **Web workspace tools**: Removed `open_web_interface` and `close_web_interface` (46 tools remain) and the `open-web-ui` prompt (8 prompts remain): the web workspace is always served by the application on the same port, so MCP no longer starts or stops it
- **Web binary**: Removed the standalone `roadmap-mcp-web` binary, the second `tsup` entry (`dist/web/server.js`) and its direct-run check
- **Chinese docs**: Dropped the duplicated `README.zh.md` together with its language switcher in `README.md` and its references in `llms.txt` and `llms-full.txt`; the remaining Chinese code comments were translated to English, so the repository is English-only
- **Unused files**: Removed the legacy `start-web.mjs` launcher, the unreferenced `imgs/` screenshots, the redundant `.npmignore` and the `.sisyphus/` ignore rule
- **Skill verification script**: Removed `scripts/verify-claude-roadmap-mcp.mjs`, its `verify:claude-skill*` npm scripts and `docs/claude-skill-verification.md`, because the scenario requires a locally installed and logged-in Claude Code instance
- **LLM docs**: Removed `llms.txt` and `llms-full.txt`; project documentation now lives only in `README.md` and `docs/`

## [0.4.0] - 2026-12-25

### Added

- **MCP Resources**: Resources now include `roadmap://project-templates`, `roadmap://task-templates` and single-template resources for every existing template, plus `roadmap://project/{projectId}/dependency-views` and `roadmap://project/{projectId}/dependency-views/{viewId}` with edge descriptions
- **Resource Templates**: Registered `resources/templates/list` with URI templates for project, tasks, progress and dependency view resources, while `resources/list` now returns concrete readable URIs for existing projects and views
- **Task Resources**: Added `roadmap://project/{projectId}/tasks-full` with every task's metadata, markdown body and dependency ID references, plus `.../tasks/{taskId}` (markdown file) and `.../tasks/{taskId}/meta` (full state with incoming and outgoing dependency edges) resource templates
- **Web Graph Editing**: The Add Task dialog now has an Existing task tab so a task of the same project that already lives in another graph can be added to the current graph
- **Project Isolation**: Dependency views accept only tasks of their own project; cross-project task and edge ids are rejected and covered by tests
- **Workspace Rule**: Skills and project prompts now forbid using Roadmap-mcp in a folder without a `.roadmap-skill.json` marker (except for an explicit request to create or link a project) and keep agents inside the resolved project unless the user explicitly asks to work across projects
- **Workspace Markers**: Added `resolve_project`, which walks up from a folder to the nearest `.roadmap-skill.json` marker (nested markers win over parent folders), and `link_workspace` to write or replace that marker
- **Task Readiness**: `list_tasks` now returns `ready` and `blockedBy` per task, supports `readyOnly: true`, and `get_next_tasks` recommends ready work ranked by priority and due date with the blockers of the skipped tasks
- **Task Templates**: Added `save_task_as_template`, which saves an existing task's markdown file as a reusable user task template
- **Backup Tools**: Added `export_backup`, which writes a dated backup file and returns its path and counts, and `import_backup`, which restores from a file path or an inline payload
- **MCP Prompts**: Added `build-planning-view`, `refine-planning-view`, `start-from-template` and `split-task` prompts

### Changed

- **MCP Version**: The MCP server now reports the version from `package.json` instead of a stale hardcoded value
- **Startup**: `open_web_interface` accepts `port: 0` to pick a free port and returns the actual bound port in the URL
- **Dependencies**: Removed unused `dagre`, `uuid` and their type packages
- **Resource Payloads**: `roadmap://project/{projectId}` now includes dependency view summaries and a `dependencyViewCount` stat
- **Prompt Behavior**: `suggest-tasks` uses `analyze_dependency_view` when planning views exist and all project-scoped prompts try `resolve_project` before guessing the project
- **Skills**: Added hard rules for picking the next task from dependency readiness in the task-flow and planning-view skills, added the `roadmap-templates` skill, refreshed routing, MCP mappings and web workspace notes across the existing skills, and covered the new skill in the Claude skill verification scenario
- **Documentation**: Added `docs/mcp-surface.md` with the full tool, resource and prompt inventory and updated the tool standard, architecture overview, README files and `llms` docs

### Removed

- **Test Script**: Dropped the `test:integration` script that pointed to a non-existent tests folder
- **Milestones**: Removed the unused milestone entity from the data model, storage summaries and resources, since it was never readable through tools or the UI; the feature is documented in `docs/future-features.md`

### Fixed

- **Skill Docs**: Removed stale statements that project template tools are not registered
- **Graph Links**: The UI "+ Next" flow now asks for an optional reason and stores it as the new edge description
- **Test Flakiness**: Tests start web servers on ephemeral ports instead of probing a free port first, which removes a port race between parallel test files
- **Storage Tests**: The storage test suite now exercises the real `ProjectStorage` instead of a drifting copy

## [0.3.0] - 2026-03-14

### Added

- **Graph View**: Added a full dependency graph workspace powered by React Flow for sequencing work, visualizing blockers, and reviewing execution order
- **Dependency Editing**: Added atomic dependency edge updates, inline dependency actions, and richer graph-side editing flows
- **Graph Export**: Added image export support for dependency views in the web workspace
- **Workspace Metadata**: Added repository and version metadata for the web workspace header and API responses
- **Agent Tooling**: Added agent-friendly dependency view read models, mutation change metadata, and dedicated dependency view tool coverage
- **Planning Skills**: Added the initial roadmap skill pack for roadmap routing, task flow, planning views, and web visualization guidance

### Changed

- **Dependency Planning UX**: Improved dependency view layout, controls, inline actions, ready/done presentation, and detailed task rendering
- **Workspace State**: Improved dependency view selection, persisted workspace state, graph layout stability, and general interaction polish
- **Graph Layout Engine**: Bundled `elkjs` support for graph layout improvements in the web client
- **Task Creation Flow**: Added an active-only status filter to the Add Tasks modal so large graphs are easier to extend
- **Prompt Behavior**: Normalized optional argument handling in project prompts to reduce branching friction for Agents
- **Documentation**: Expanded README messaging around Graph View, refreshed screenshots, and added Chinese README updates for the new planning experience

### Fixed

- **Mutation Responses**: Stabilized dependency view mutation responses and moved dependency change metadata generation into the service layer
- **Graph Persistence**: Fixed dependency view persistence and layout stability across workspace sessions
- **Metadata Detection**: Improved fallback behavior for app metadata resolution in the web server
- **Repository Cleanup**: Removed temporary root screenshots from the repository

## [0.2.11] - 2026-03-09

### Fixed

- **MCP Prompts**: Added non-intrusive task hints to `open-web-ui` and `quick-capture` prompts
- **Port Display**: Fixed NaN display when port parameter is not provided in `open-web-ui` prompt
- **Prompt Wording**: Removed command-like phrasing that could be misidentified as injection attempts

## [0.2.10] - 2026-02-27

### Added

- **Contributing Section**: Added Contributing section to README (en/zh)

### Changed

- **README**: Revamped copy for both en/zh versions, improved clarity and tone
- **Tag ID Workflow**: Unified tag-id handling with deterministic color fallback

## [0.2.9] - 2026-02-26

### Added

- **Development Scripts**: Added `dev:web`, `dev:server`, `dev:full`, and `inspector` npm scripts
- **Vite Proxy**: Frontend dev server now proxies API requests to backend automatically
- **Verbose Parameter**: Tools now support `verbose` parameter for compact vs full data responses
- **Summary Types**: Added `TaskSummary` and `ProjectSummary` types for lightweight responses
- **MCP Inspector**: Added `npm run inspector` command for debugging MCP server

### Changed

- **UI Layout**: Moved filter bar to header alongside title for better space usage
- **Compact Mode**: Optimized spacing, removed tags, reduced margins and padding
- **Hover Animation**: Reduced card hover displacement from `-translate-y-1` to `-translate-y-0.5`
- **Create Button**: Changed task creation button color to project theme green

### Fixed

- **Completed Tasks**: Fixed "All" filter to properly include completed tasks via `includeCompleted` parameter

## [0.2.8] - 2026-02-26

### Fixed

- **MCP Transport**: Resolved stdio transport issues for better CLI compatibility
- **Tag System**: Improved tag management and display in task cards

### Changed

- Updated README with latest features and improvements

## [0.2.7] - 2026-02-26

### Fixed

- **Static Files Path**: Corrected bundled static files path for npx environment execution

### Added

- **Release Documentation**: Added release workflow documentation to AGENTS.md

## [0.2.6] - 2026-02-26

### Fixed

- **Static Files Path**: Resolved static files path resolution for npx execution environment

## [0.2.5] - 2026-02-26

### Added

- **NovaBoard UI**: Integrated tag system with NovaBoard-style dashboard design
- **Tag System**: Full tag management with color coding and filtering

### Fixed

- **Server Path**: Use `__dirname` instead of `process.cwd()` for reliable static files path resolution

## [0.2.0] - 2026-02-10

### Added

- **Kanban Priority Sorting**: Tasks are now sorted by priority (Critical > High > Medium > Low) within each column
- **Task Creation Modal**: Added a dedicated modal for creating tasks with priority selection
- **Smooth Animations**: Added CSS animations for modal transitions, task card hover effects, and drag interactions
- **Agent Progress Sync Reminder**: Enhanced prompts to remind agents to update task status using `update_task` tool

### Changed

- Converted prompt text from Chinese to English for consistency

### Fixed

- Task priority is now properly utilized in the UI

## [0.1.0] - 2026-02-10

### Added

- Initial release with Web UI and Kanban board
- MCP server with full tool support (projects, tasks, tags)
- Local JSON file storage
- Auto browser open functionality
- Bilingual README (English/Chinese)
