# MCP Mapping For Task Flow

## Prefer these prompts first

- `quick-capture`
- `add-task-details`
- `auto-prioritize`
- `suggest-tasks`
- `start-from-template` when the user wants to start from a reusable template instead of an empty project
- `split-task` when one task hides several independent outcomes and should become atomic tasks with dependency edges

## Resolving the project

- `resolve_project` with the working directory reads the nearest `.roadmap-mcp.json` marker and returns the project; use it before `list_projects` guessing.
- `link_workspace` writes or replaces that marker for a folder.

## Useful read-only resources

- `roadmap://projects` to identify candidate projects
- `roadmap://project/{projectId}` to inspect project context (tasks, tags, graph summaries)
- `roadmap://project/{projectId}/tasks` to understand current backlog state
- `roadmap://project/{projectId}/tasks-full` to read every task with metadata and its markdown body
- `roadmap://project/{projectId}/tasks/{taskId}` for one task file as markdown, `.../tasks/{taskId}/meta` for its full state without the body (including the dependency edges that touch the task and why they exist)
- `roadmap://project/{projectId}/progress` to check progress and overdue work
- `roadmap://project-templates` and `roadmap://task-templates` to see reusable starting points

## Primary tools

- `list_projects`
- `get_project`
- `create_task`
- `list_tasks` (supports `readyOnly`; summaries include `ready` and `blockedBy`; without `projectId` returns tasks of all projects)
- `get_next_tasks` (ready tasks ranked by priority and due date, with the blockers of the others; scoped to `projectId`, or all active projects when `projectId` is omitted)
- `get_task`
- `update_task`
- `batch_update_tasks`
- `create_tag`
- `list_tags`
- `update_tag`
- `get_tasks_by_tag`

## Choosing the next task

- Mandatory first step: call `get_next_tasks` before recommending or starting any task. It skips tasks blocked by unfinished work in the project graphs and ranks ready tasks by priority, then due date; never pick or suggest a task from `list_tasks`, memory or the conversation alone.
- Mandatory second step: after `get_next_tasks` returns the next task, always call `get_task` with the same `projectId` and the task's `taskId` to read the full task file (`descriptionContent`) before acting on it; the recommendation carries a summary only.
- Pass the resolved `projectId` to keep the call inside one project; without `projectId` it analyzes all active projects. Blocking is computed per project because dependencies live in that project's graphs. Only omit `projectId` when the user explicitly asks to work across projects; the default working scope is the current project.
- `list_tasks` summaries carry `ready` and `blockedBy` (IDs of unfinished blockers); `readyOnly: true` is a fallback only when `get_next_tasks` is unavailable.
- When the user asks about order or sequencing, run `analyze_graph` on the relevant graph for execution layers, roots, leaves and isolated tasks.

## Task description files

- `create_task.description` and `update_task.description` are the full markdown body of the task file; the MCP writes it to disk.
- `get_task` returns `description` (the file path) and `descriptionContent` (the markdown body).
- Keep every task atomic: one responsibility, one verifiable outcome, no nested subtasks. Split larger work into separate tasks and link them with dependency edges.

## Task templates

Task templates are reusable markdown bodies stored in `~/.roadmap-mcp/task-templates/` next to built-in templates.

- `list_task_templates` and `get_task_template` to inspect available templates.
- `create_task_template` to save or overwrite a reusable template (`name`, `description`, optional `title` and `priority`).
- `save_task_as_template` to save an existing task's markdown file as a reusable template without retyping the body.
- `delete_task_template` to remove a user template.
- `create_task_from_template` to create a task in a project from a template (`projectId`, `templateName`, optional `title`, `priority`, `tags`); the template markdown becomes the task description file and the title heading is replaced by the task title.

Project templates:

- `list_templates`, `get_template` to inspect project templates.
- `apply_template` creates a new project, or adds the template tags and tasks to an existing project when `projectId` is provided; tasks are created through the task service, so each one gets its markdown description file.
- `save_project_as_template` snapshots an existing project into a user project template, `delete_template` removes it.

## Template boundaries

Template management (applying, saving, deleting project templates and CRUD for task templates) belongs to `roadmap-templates`; use it when the request is about templates themselves rather than about one backlog task.

## Fallback logic

- If prompt support exists and the request matches a curated workflow, start there.
- If prompt support is unavailable or too coarse for the request, use resources and direct tools.
- If the user starts talking about graph organization or dependency reasoning for a chosen subset, switch to `roadmap-planning-views`.
