# MCP Surface

This document lists everything the Roadmap-mcp MCP server exposes to a client such as Cline, Claude Code, Cursor or VS Code: tools, resources, resource templates and prompts.

Related documents: [`architecture.md`](./architecture.md) for system structure and storage, [`tool-interface-standard.md`](./tool-interface-standard.md) for tool contracts, [`web-workspace.md`](./web-workspace.md) for the local web workspace.

Implementation:

- server wiring and capability registration: `src/server.ts`
- tool definitions: `src/tools/*.ts`
- resources: `src/resources/project-resources.ts`
- prompts: `src/prompts/project-prompts.ts`

## Tools (48)

Tools are the write and read API for agents. Full input and output conventions live in [`tool-interface-standard.md`](./tool-interface-standard.md).

| Category         | Count | Tools                                                                                                                                                                                                                                                                                                                                                       |
| ---------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project          | 5     | `create_project`, `list_projects`, `get_project`, `update_project`, `delete_project`                                                                                                                                                                                                                                                                        |
| Task             | 7     | `create_task`, `list_tasks`, `get_next_tasks`, `get_task`, `update_task`, `delete_task`, `batch_update_tasks`                                                                                                                                                                                                                                               |
| Tag              | 5     | `create_tag`, `list_tags`, `update_tag`, `delete_tag`, `get_tasks_by_tag`                                                                                                                                                                                                                                                                                   |
| Dependency view  | 14    | `create_dependency_view`, `list_dependency_views`, `get_dependency_view`, `update_dependency_view`, `delete_dependency_view`, `add_task`, `update_dependency_view_node`, `batch_update_dependency_view_nodes`, `remove_task`, `add_dependency_view_edge`, `update_dependency_view_edge`, `remove_edge`, `layout_dependency_view`, `analyze_dependency_view` |
| Project template | 5     | `list_templates`, `get_template`, `apply_template`, `save_project_as_template`, `delete_template`                                                                                                                                                                                                                                                           |
| Task template    | 6     | `list_task_templates`, `get_task_template`, `create_task_template`, `save_task_as_template`, `delete_task_template`, `create_task_from_template`                                                                                                                                                                                                            |
| Web workspace    | 2     | `open_web_interface`, `close_web_interface`                                                                                                                                                                                                                                                                                                                 |
| Backup           | 2     | `export_backup`, `import_backup`                                                                                                                                                                                                                                                                                                                            |
| Workspace        | 2     | `resolve_project`, `link_workspace`                                                                                                                                                                                                                                                                                                                         |

Notes:

- Every data tool returns the `{ success, data }` / `{ success, error, code }` envelope documented in [`tool-interface-standard.md`](./tool-interface-standard.md); `open_web_interface` and `close_web_interface` return `{ message }` objects with an optional `url`.
- Most read and mutation tools return compact summaries by default and full objects with `verbose: true`.
- `create_task` and `update_task` take the markdown task file body as `description`; `get_task` returns it as `descriptionContent`.
- `list_tasks` marks every task with `ready` and `blockedBy` (IDs of unfinished blockers from the project dependency views) and supports `readyOnly: true`.
- `get_next_tasks` recommends ready work ranked by priority and due date, with the blockers of the skipped tasks; pass `projectId` for one project, omit it to analyze all active projects.
- `resolve_project` walks up from a folder to the nearest `.roadmap-mcp.json` marker (`{ "projectId": "proj_…" }`), so a marker in a nested subfolder wins over the parent folder; `link_workspace` writes or replaces that marker.
- A folder without a marker is not linked: agents should not use Roadmap-mcp there at all (no tools, prompts or resources), except when the user explicitly asks to create or link a project for that folder.
- A linked folder has one working project: agents should stay inside the resolved project and touch other projects only when the user explicitly asks to work across projects.
- Dependency views accept only tasks of their own project: adding a task or an edge that references another project fails with `NOT_FOUND` (task not in project) or `VALIDATION_ERROR` (task not in the view), and the hydrated view never exposes foreign tasks.
- `layout_dependency_view` takes `direction: 'horizontal' | 'vertical'` (default `horizontal`).
- Edge tools (`add_dependency_view_edge`, `update_dependency_view_edge`) accept `description`, the reason the dependency exists.
- Built-in templates are read-only: `create_task_template`, `save_task_as_template`, `delete_task_template`, `delete_template` and `save_project_as_template` reject built-in names.
- `export_backup` writes the backup file (default: `backups/roadmap-mcp-backup-YYYY-MM-DD.json` inside the storage directory) and returns its path and counts instead of the payload; `import_backup` accepts either `path` or the parsed `data` and overwrites projects by id.

## Resources

Resources are read-only JSON documents (`mimeType: application/json`). `resources/list` returns concrete URIs that can be read directly.

### Static resources

| URI                                          | Returns                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------- |
| `roadmap://projects`                         | All projects with id, name, status, type and task counts                  |
| `roadmap://project-templates`                | Built-in and user project templates with task and tag counts              |
| `roadmap://project-templates/{templateName}` | One project template with its tasks, tags, priorities and estimated hours |
| `roadmap://task-templates`                   | Built-in and user task templates including markdown bodies                |
| `roadmap://task-templates/{name}`            | One task template including its markdown body                             |

Single-template resources are listed in `resources/list` for every existing template, so a client can read them without knowing template names in advance.

### Per-project resources

`resources/list` returns these for every existing project, and `resources/templates/list` exposes the same shapes as URI templates.

| URI                                                       | Returns                                                                                            |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `roadmap://project/{projectId}`                           | Project, tasks, tags, dependency view summaries and stats                                          |
| `roadmap://project/{projectId}/tasks`                     | Tasks grouped by status with a status summary                                                      |
| `roadmap://project/{projectId}/tasks-full`                | All tasks with metadata, markdown description bodies and `blockedBy` / `blocks` task ID references |
| `roadmap://project/{projectId}/progress`                  | Completion, overdue tasks and priority breakdown                                                   |
| `roadmap://project/{projectId}/dependency-views`          | Dependency views with node, edge and described-edge counts                                         |
| `roadmap://project/{projectId}/dependency-views/{viewId}` | One view: nodes with task titles and coordinates, edges with titles and descriptions               |

Individual tasks are not enumerated in `resources/list`; read them by ID from the task list or from `list_tasks`.

### Resource templates

| URI template                                              | Description                                                                                                                                                                                            |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `roadmap://project/{projectId}`                           | Project details                                                                                                                                                                                        |
| `roadmap://project/{projectId}/tasks`                     | Project tasks                                                                                                                                                                                          |
| `roadmap://project/{projectId}/progress`                  | Project progress                                                                                                                                                                                       |
| `roadmap://project/{projectId}/dependency-views`          | Project dependency views                                                                                                                                                                               |
| `roadmap://project/{projectId}/tasks-full`                | Project tasks with metadata and markdown bodies                                                                                                                                                        |
| `roadmap://project/{projectId}/tasks/{taskId}`            | Task description file as `text/markdown`                                                                                                                                                               |
| `roadmap://project/{projectId}/tasks/{taskId}/meta`       | Full task state: status, priority, tag names and IDs, dates, assignee, description file path, and `dependencies` (`blockedBy` / `blocks` with view id, view name, task id, title and edge description) |
| `roadmap://project/{projectId}/dependency-views/{viewId}` | Single dependency view                                                                                                                                                                                 |
| `roadmap://project-templates/{templateName}`              | Project template details                                                                                                                                                                               |
| `roadmap://task-templates/{name}`                         | Task template details                                                                                                                                                                                  |

## Prompts

Prompts return a single user message with workflow instructions and an output format. Arguments are optional unless stated; missing values are described as `[not provided]` so the agent can infer them from context.

| Prompt                 | Arguments                         | Purpose                                                                                                   |
| ---------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `quick-capture`        | `idea` (required), `projectId?`   | Turn a free-form idea into an atomic task file with tags and priority                                     |
| `add-task-details`     | `taskId` (required)               | Expand a task into a complete task file: goal, scope, acceptance criteria, verification                   |
| `auto-prioritize`      | `projectId?`                      | Re-evaluate priorities against due dates, dependencies and project health, then batch update              |
| `suggest-tasks`        | `projectId?`, `limit?`            | Recommend the next ready tasks, skipping blocked work and explaining blockers                             |
| `build-planning-view`  | `projectId?`, `focus?`            | Build a focused planning view: nodes, described edges, layout and readiness analysis                      |
| `refine-planning-view` | `projectId?`, `viewId?`           | Audit an existing view: edge reasons, edge directions, node set, node fields and layout                   |
| `start-from-template`  | `templateName?`, `projectName?`   | Create a project from a project template, review and adapt the created tasks                              |
| `split-task`           | `taskId` (required), `projectId?` | Split an oversized task into atomic tasks, connect them with described edges and narrow the original task |
| `open-web-ui`          | `port?`                           | Open the local web workspace                                                                              |

## Typical client flow

1. `tools/list`, `resources/list` / `resources/templates/list`, `prompts/list` — the client discovers the surface (this is what the Cline MCP panel shows as Tools, Resources and Prompts).
2. `resources/read` — the client or agent reads project, view or template context.
3. `prompts/get` — the user or agent starts a curated workflow.
4. `tools/call` — the agent performs precise state changes.

Everything is local: resources and prompt text are produced from the files in the Roadmap-mcp storage directory, and no network access is required.
