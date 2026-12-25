# Tool Interface Standard

This document describes the public MCP tool contract exposed by Roadmap-mcp.

Scope:

- public tools registered in `src/mcp/tools/tool-registry.ts` (48 tools)
- shared input and output conventions
- category-level guidance for common tool calls

Roadmap-mcp also exposes MCP resources and prompts through the MCP server (`src/mcp/mcp-server.ts`). Those surfaces are documented in [`mcp-surface.md`](./mcp-surface.md); this document focuses on the public tool surface only.

## Invocation Model

The MCP server exposes tools through the standard `list_tools` and `call_tool` request flow.

Relevant implementation:

- tool registry: `src/mcp/tools/tool-registry.ts`
- tool definitions: `src/mcp/tools/`

At runtime:

1. `list_tools` returns each tool `name`, `description`, and `inputSchema`.
2. `call_tool` accepts a tool name and argument object.
3. The server executes the tool and serializes the result as JSON text.

## Schema Standard

Most tools define input with Zod `inputSchema`. The web tools use a plain `parameters` object, but the server normalizes both forms into JSON schema for MCP clients.

Common input rules:

- IDs are strings
- date-only values use `YYYY-MM-DD`
- nullable fields use `null`
- optional fields are omitted when not needed
- many read and mutation tools support `verbose: true` to return fuller data

## Result Standard

### Tool-Level Result Pattern

Most data-oriented tools return one of these shapes:

```json
{ "success": true, "data": {} }
```

```json
{ "success": false, "error": "Human-readable message" }
```

Some failures also include a stable `code` field: `NOT_FOUND` for a missing project, task, tag, graph, edge, template or marker target, and `VALIDATION_ERROR` for rejected input or an invalid operation.

### MCP Transport Pattern

The server wraps the tool result as text content:

```json
{
  "content": [
    {
      "type": "text",
      "text": "{\n  \"success\": true, \"data\": ...\n}"
    }
  ]
}
```

If a tool throws instead of returning a failure envelope, the server returns `isError: true` and text like:

```json
{
  "content": [
    {
      "type": "text",
      "text": "Tool execution failed: <message>"
    }
  ],
  "isError": true
}
```

### Exception: Web Tools

`open_web_interface` and `close_web_interface` return direct objects like:

```json
{ "message": "Web interface started successfully and opened in browser", "url": "http://localhost:7860" }
```

They do not use the `{ success, data }` envelope on success. Clients should treat them as operational tools rather than data-model CRUD tools.

## Shared Conventions

### IDs and References

- `projectId` identifies a project
- `taskId` identifies a task
- `tagId` identifies a tag
- `graphId` identifies a graph
- `edgeId` identifies a dependency edge
- task tags are referenced by tag ID, not by tag name

### Enum Values

Project types:

- `roadmap`
- `skill-tree`
- `kanban`

Project status:

- `active`
- `completed`
- `archived`

Task status:

- `todo`
- `in-progress`
- `review`
- `done`

Task priority:

- `low`
- `medium`
- `high`
- `critical`

Batch task tag operations:

- `add`
- `remove`
- `replace`

### Summary vs Verbose

Many tools default to compact, agent-friendly summary objects. When `verbose: true` is provided, the tool usually returns the full stored structure.

Use summary mode when:

- deciding what to do next
- reviewing lists
- minimizing context size

Use verbose mode when:

- editing the full object
- inspecting raw node or edge layout data
- debugging storage-level details

## Public Tool Categories

The public MCP surface currently exposes 48 tools.

### Project Tools

Defined in `src/mcp/tools/project-tools.ts`.

| Tool             | Key Input                                                       | Default Output                |
| ---------------- | --------------------------------------------------------------- | ----------------------------- |
| `create_project` | `name`, `description`, `projectType`, `startDate`, `targetDate` | project summary               |
| `list_projects`  | `verbose?`                                                      | project summaries             |
| `get_project`    | `projectId`, `verbose?`                                         | project with summarized tasks |
| `update_project` | `projectId` plus changed fields                                 | updated project summary       |
| `delete_project` | `projectId`                                                     | `{ deleted: true }`           |

### Task Tools

Defined in `src/mcp/tools/task-tools.ts`.

| Tool                 | Key Input                                                  | Default Output                                                    |
| -------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------- |
| `create_task`        | `projectId`, `title`, `description`, `priority`, `tags`    | task summary                                                      |
| `list_tasks`         | optional project/status/priority/tag filters, `readyOnly?` | task summaries with `ready` and `blockedBy`                       |
| `get_next_tasks`     | `projectId?`, `limit?`, `includeBlocked?`, `assignee?`     | ranked ready tasks with blocker details                           |
| `get_task`           | `projectId`, `taskId`                                      | full task with `descriptionContent` (the markdown task file body) |
| `update_task`        | `projectId`, `taskId` plus changed fields                  | task summary                                                      |
| `delete_task`        | `projectId`, `taskId`                                      | `{ deleted: true }`                                               |
| `batch_update_tasks` | `projectId`, `taskIds`, batch fields                       | `{ updatedTasks, updatedCount, notFoundIds }`                     |

Notes:

- `list_tasks` excludes `done` tasks by default unless `includeCompleted: true` is passed; without `projectId` it returns tasks of all projects.
- `create_task` and `update_task` accept the markdown task file body as `description`; `get_task` returns it as `descriptionContent`.
- `list_tasks` marks each task with `ready` (not done and nothing blocks it) and `blockedBy` (IDs of unfinished blockers computed from the project graphs); `readyOnly: true` keeps only ready tasks.
- `get_next_tasks` considers `todo` and `in-progress` tasks, skips blocked ones unless `includeBlocked: true`, ranks by priority, then due date, and analyzes all active projects when `projectId` is omitted.
- `dueDate` uses `YYYY-MM-DD`.
- `assignee` and `dueDate` may be set to `null` in updates.

### Tag Tools

Defined in `src/mcp/tools/tag-tools.ts`.

| Tool               | Key Input                                    | Default Output                   |
| ------------------ | -------------------------------------------- | -------------------------------- |
| `create_tag`       | `projectId`, `name`, `color?`, `description` | tag                              |
| `list_tags`        | `projectId`                                  | tags                             |
| `update_tag`       | `projectId`, `tagId` plus changed fields     | updated tag                      |
| `delete_tag`       | `projectId`, `tagId`                         | `{ deleted, tag, tasksUpdated }` |
| `get_tasks_by_tag` | `projectId`, `tagName`                       | `{ tag, tasks, count }`          |

Notes:

- `create_tag` can generate color deterministically when `color` is omitted.
- `get_tasks_by_tag` uses a tag name lookup, not a tag ID input.

### Graph Tools

Defined in `src/mcp/tools/graph-tools.ts`.

| Tool                       | Key Input                                                                     | Default Output                                               |
| -------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `create_graph`             | `projectId`, `name`, `description?`, `dimension?`                             | graph summary                                                |
| `list_graphs`              | `projectId`, `includeTasks?`, `verbose?`                                      | summaries, or hydrated snapshots when `includeTasks` is true |
| `get_graph`                | `projectId`, `graphId`, `verbose?`                                            | agent-friendly hydrated graph by default                     |
| `update_graph`             | `projectId`, `graphId` plus changed fields                                    | updated summary                                              |
| `delete_graph`             | `projectId`, `graphId`                                                        | `{ deleted: true }`                                          |
| `add_task`                 | `projectId`, `graphId`, `taskId`, optional node fields                        | mutation summary with `changes`                              |
| `update_graph_node`        | `projectId`, `graphId`, `taskId`, optional node fields                        | mutation summary with `changes`                              |
| `batch_update_graph_nodes` | `projectId`, `graphId`, `nodes[]`                                             | mutation summary with `changes`                              |
| `remove_task`              | `projectId`, `graphId`, `taskId`                                              | mutation summary with `changes`                              |
| `add_graph_edge`           | `projectId`, `graphId`, `fromTaskId`, `toTaskId`, `description?`              | mutation summary with `changes`                              |
| `update_graph_edge`        | `projectId`, `graphId`, `edgeId`, optional task endpoints, `description?`     | mutation summary with `changes`                              |
| `remove_edge`              | `projectId`, `graphId`, `edgeId`                                              | mutation summary with `changes`                              |
| `layout_graph`             | `projectId`, `graphId`, `direction?` (`horizontal` \| `vertical`), `verbose?` | mutation summary with `changes`                              |
| `analyze_graph`            | `projectId`, `graphId`                                                        | dependency analysis                                          |

Important behavior:

- `get_graph` returns an agent-friendly hydrated graph by default, not raw internal node coordinates.
- `list_graphs` returns compact summaries by default.
- `verbose: true` returns raw graph structures with node layout and edge internals.
- mutation tools return a compact summary with `changes` unless `verbose: true` is requested.
- tasks cannot be mixed across projects: a graph only accepts tasks of its own project, edges must reference nodes of that graph, and cross-project task or edge ids are rejected with `NOT_FOUND` or `VALIDATION_ERROR`.

### Project Template Tools

Defined in `src/mcp/tools/template-tools.ts`.

| Tool                       | Key Input                                                                                 | Default Output                                         |
| -------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `list_templates`           | none                                                                                      | built-in and user templates with task and tag counts   |
| `get_template`             | `templateName`                                                                            | template tasks, tags, priorities and estimated hours   |
| `apply_template`           | `templateName`, `projectName?`, `projectId?`, `description?`, `startDate?`, `targetDate?` | created or updated project with created tasks and tags |
| `save_project_as_template` | `projectId`, `templateName?`, `description?`                                              | saved user template                                    |
| `delete_template`          | `templateName`                                                                            | `{ deleted: true }`                                    |

Notes:

- `apply_template` creates a new project when `projectId` is omitted, and adds the template tags and tasks to an existing project when `projectId` is provided.
- Built-in template names are reserved: they cannot be overwritten or deleted.

### Task Template Tools

Defined in `src/mcp/tools/task-template-tools.ts`.

| Tool                        | Key Input                                                     | Default Output                                        |
| --------------------------- | ------------------------------------------------------------- | ----------------------------------------------------- |
| `list_task_templates`       | none                                                          | task templates with markdown bodies                   |
| `get_task_template`         | `name`                                                        | one task template                                     |
| `create_task_template`      | `name`, `description`, `title?`, `priority?`                  | saved task template                                   |
| `save_task_as_template`     | `projectId`, `taskId`, `templateName?`, `title?`, `priority?` | saved task template built from the task markdown file |
| `delete_task_template`      | `name`                                                        | `{ deleted: true }`                                   |
| `create_task_from_template` | `projectId`, `templateName`, `title?`, `priority?`, `tags?`   | created task summary                                  |

Notes:

- Task template markdown becomes the task description file; its `# heading` is replaced with the task title.
- Built-in task templates are read-only.

### Backup Tools

Defined in `src/mcp/tools/backup-tools.ts`.

| Tool            | Key Input                      | Default Output                                                      |
| --------------- | ------------------------------ | ------------------------------------------------------------------- |
| `export_backup` | `outputPath?`, `verbose?`      | `{ path, version, exportedAt, projectCount, taskFileCount, bytes }` |
| `import_backup` | `path?` or `data?`, `verbose?` | `{ source, imported, errors, errorDetails }`                        |

Notes:

- `export_backup` writes the full backup (all projects plus task description files) to a JSON file instead of returning the payload, which keeps responses small; the default location is `backups/roadmap-mcp-backup-YYYY-MM-DD.json` inside the storage directory.
- `import_backup` writes projects by project id, so existing projects with the same id are overwritten and other projects stay untouched. Pass either a file path or the parsed backup payload.

### Workspace Tools

Defined in `src/mcp/tools/workspace-tools.ts`.

| Tool              | Key Input                                           | Default Output                                              |
| ----------------- | --------------------------------------------------- | ----------------------------------------------------------- |
| `resolve_project` | `path?` (default: the MCP server working directory) | `{ projectId, markerPath, project, taskCount, graphCount }` |
| `link_workspace`  | `projectId`, `path?`                                | `{ projectId, projectName, markerPath, replaced }`          |

Notes:

- The marker file is `.roadmap-mcp.json` with `{ "projectId": "proj_…" }` and lives in the user's workspace folder, not in the Roadmap-mcp storage.
- Resolution walks up from the given path (a file path is resolved to its folder) and the nearest marker wins, so a marker in a nested subfolder overrides a marker in a parent folder.
- `resolve_project` fails with `NOT_FOUND` when no marker exists or the referenced project is missing, and with `VALIDATION_ERROR` when the marker JSON is invalid.
- A folder without a marker is treated as not linked: agents should not use Roadmap-mcp there at all, except when the user explicitly asks to create or link a project for that folder.
- In a linked folder the resolved project is the working scope; other projects are touched only on an explicit user request to work across projects.

### Web Workspace Tools

Defined in `src/mcp/tools/web-tools.ts`.

| Tool                  | Key Input | Default Output     |
| --------------------- | --------- | ------------------ |
| `open_web_interface`  | `port?`   | `{ message, url }` |
| `close_web_interface` | none      | `{ message }`      |

Use these tools when a human or agent wants to inspect the local workspace visually.

## Practical Calling Guidance

- prefer list tools first, then get details only for the selected entity
- use summary mode by default to reduce context size
- switch to `verbose: true` only when raw fields are necessary
- use IDs returned by earlier calls instead of reconstructing them manually
- read project context through resources (`roadmap://...`) before mutating state

## Canonical References

- public registration: `src/mcp/tools/tool-registry.ts` (`allTools`)
- tool exports: `src/mcp/tools/index.ts`
- MCP resources, resource templates and prompts: `docs/mcp-surface.md`
- data model: `src/models/` (re-exported from `src/models/index.ts`)
- architecture overview: `docs/architecture.md`
