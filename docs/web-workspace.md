# Web Workspace

The web workspace is the local browser surface of Roadmap-mcp. It reads and edits the same storage directory as the MCP server, so changes made by an agent appear in the browser and changes made in the browser are visible to the agent.

Implementation:

- application: `src/app.ts` (`RoadmapApp`: owns the HTTP server and mounts `/mcp`)
- server entity: `src/web/web-server.ts` (`WebServer`)
- express app and routes: `src/web/server.ts`
- MCP endpoint: `src/mcp/mcp-http.ts`
- change feed: `src/web/change-feed.ts` (SSE clients; subscribes via `ProjectEventsService`)
- change watcher: `src/storage/change-watcher.ts` (`ProjectStorageWatcher`, exposed through `ProjectEventsService`)
- web app entry: `src/web/app/App.tsx`
- graph panel: `src/web/app/components/GraphsPanel.tsx`

## Running the Server

The HTTP server is started and owned by the application (`RoadmapApp`), together with the MCP endpoint:

| Entry point          | Notes                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------- |
| `docker compose up`  | the normal way to run it: port `7860` on the host, data in the `roadmap-data` volume    |
| `node dist/app.js`   | run the built server directly; `PORT` (default `7860`) and `HOST` (default `127.0.0.1`) |
| `npm run dev:server` | development backend on port `7863`                                                      |
| `npm run dev:web`    | Vite dev server for the UI on port `7861`, proxying `/api` to `7863`                    |

The server binds `127.0.0.1` by default and `0.0.0.0` inside the Docker image. There is no authentication: it is a single-user workspace.

One port serves everything: `/` — the web UI, `/api` — the REST API, `/mcp` — the MCP endpoint (Streamable HTTP, stateless: every request gets its own `McpServer` and transport over `POST`, `GET` or `DELETE`).

Static app files are resolved lazily on the first non-API, non-MCP request. Resolution order: package root `dist/web/app` via `require.resolve`, `__dirname/web/app`, `__dirname/app`, `process.cwd()/dist/web/app`, `__dirname/../web/app`. The first directory containing `index.html` wins; if none is found the request fails with `Cannot find web app static files`.

## HTTP API

The API returns JSON. Service failures map to `404` for `NOT_FOUND`, `400` for validation errors and `500` for unexpected errors; the body carries `error` (and `success: false` where the endpoint uses the envelope).

### Meta and events

| Method | Path          | Response                                              |
| ------ | ------------- | ----------------------------------------------------- |
| `GET`  | `/api/meta`   | `{ version, repositoryUrl }` read from `package.json` |
| `GET`  | `/api/events` | Server-Sent Events stream (see below)                 |

### Projects

| Method   | Path                        | Body / query               | Response                            |
| -------- | --------------------------- | -------------------------- | ----------------------------------- |
| `GET`    | `/api/projects`             | —                          | projects with task counts           |
| `GET`    | `/api/projects/:id`         | —                          | full `ProjectData` or `404`         |
| `POST`   | `/api/projects`             | project fields             | `{ success, data }` created project |
| `PUT`    | `/api/projects`             | `{ projectId, ...fields }` | updated project                     |
| `DELETE` | `/api/projects?projectId=…` | —                          | `{ success: true }`                 |

### Tasks

| Method   | Path                                                 | Body / query                                                                                                | Response                                            |
| -------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `GET`    | `/api/tasks`                                         | filters: `projectId`, `status`, `priority`, `tags`, `assignee`, `dueBefore`, `dueAfter`, `includeCompleted` | array of `{ task, project }`                        |
| `POST`   | `/api/tasks`                                         | `{ projectId, title, description, status, priority, tags, dueDate, assignee }`                              | created task                                        |
| `PUT`    | `/api/tasks`                                         | `{ projectId, taskId, ...fields }`                                                                          | updated task                                        |
| `DELETE` | `/api/tasks?projectId=…&taskId=…`                    | —                                                                                                           | `{ success: true }`                                 |
| `GET`    | `/api/projects/:projectId/tasks/:taskId/description` | —                                                                                                           | `{ success, data: { content } }` markdown task file |
| `POST`   | `/api/projects/:projectId/tasks/from-template`       | `{ templateName, title?, priority?, tags? }`                                                                | created task                                        |

### Tags

| Method   | Path                                   | Body                             | Response                         |
| -------- | -------------------------------------- | -------------------------------- | -------------------------------- |
| `GET`    | `/api/projects/:projectId/tags`        | —                                | tags                             |
| `POST`   | `/api/projects/:projectId/tags`        | `{ name, color?, description? }` | created tag                      |
| `PUT`    | `/api/projects/:projectId/tags/:tagId` | changed fields                   | updated tag                      |
| `DELETE` | `/api/projects/:projectId/tags/:tagId` | —                                | `{ deleted, tag, tasksUpdated }` |

### Graphs

| Method   | Path                                                     | Body                                       | Response                                                                    |
| -------- | -------------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------- |
| `GET`    | `/api/projects/:projectId/graphs`                        | —                                          | graph summaries                                                             |
| `POST`   | `/api/projects/:projectId/graphs`                        | `{ name, description?, dimension? }`       | created graph                                                               |
| `GET`    | `/api/projects/:projectId/graphs/:graphId`               | —                                          | one graph                                                                   |
| `PUT`    | `/api/projects/:projectId/graphs/:graphId`               | changed fields                             | updated graph                                                               |
| `DELETE` | `/api/projects/:projectId/graphs/:graphId`               | —                                          | `{ success: true }`                                                         |
| `POST`   | `/api/projects/:projectId/graphs/:graphId/nodes`         | `{ taskId, x?, y?, collapsed?, note? }`    | updated graph                                                               |
| `PUT`    | `/api/projects/:projectId/graphs/:graphId/nodes/:taskId` | node fields                                | updated graph                                                               |
| `PUT`    | `/api/projects/:projectId/graphs/:graphId/nodes`         | batch node updates                         | updated graph                                                               |
| `DELETE` | `/api/projects/:projectId/graphs/:graphId/nodes/:taskId` | —                                          | updated graph                                                               |
| `POST`   | `/api/projects/:projectId/graphs/:graphId/edges`         | `{ fromTaskId, toTaskId, description? }`   | updated graph                                                               |
| `PUT`    | `/api/projects/:projectId/graphs/:graphId/edges/:edgeId` | `{ fromTaskId?, toTaskId?, description? }` | updated graph                                                               |
| `DELETE` | `/api/projects/:projectId/graphs/:graphId/edges/:edgeId` | —                                          | updated graph                                                               |
| `GET`    | `/api/projects/:projectId/graphs/:graphId/analyze`       | —                                          | analysis: topological order, layers, ready/blocked, roots, leaves, isolated |

Graph mutations return the updated graph; the same project-isolation rules as the MCP tools apply (a graph accepts only tasks of its own project).

### Templates

| Method   | Path                                       | Body                                                                  | Response                                             |
| -------- | ------------------------------------------ | --------------------------------------------------------------------- | ---------------------------------------------------- |
| `GET`    | `/api/project-templates`                   | —                                                                     | built-in and user templates with task and tag counts |
| `GET`    | `/api/project-templates/:name`             | —                                                                     | template detail: tasks, tags, priorities             |
| `POST`   | `/api/project-templates/:name/apply`       | `{ projectName?, projectId?, description?, startDate?, targetDate? }` | created project id or applied changes                |
| `POST`   | `/api/project-templates/save-from-project` | `{ projectId, templateName?, description? }`                          | saved user template                                  |
| `DELETE` | `/api/project-templates/:name`             | —                                                                     | `{ deleted: true }`                                  |
| `GET`    | `/api/task-templates`                      | —                                                                     | task templates with markdown bodies                  |
| `GET`    | `/api/task-templates/:name`                | —                                                                     | one task template                                    |
| `POST`   | `/api/task-templates`                      | `{ name, description, title?, priority? }`                            | saved user task template                             |
| `DELETE` | `/api/task-templates/:name`                | —                                                                     | `{ deleted: true }`                                  |

Built-in template names are reserved: saving or deleting them fails with a validation error.

### Backups

| Method | Path          | Body           | Response                                                              |
| ------ | ------------- | -------------- | --------------------------------------------------------------------- |
| `GET`  | `/api/backup` | —              | full backup JSON as a download (`roadmap-mcp-backup-YYYY-MM-DD.json`) |
| `POST` | `/api/backup` | backup payload | `{ success, imported, errors, errorDetails }`                         |

`POST /api/backup` writes projects by project id: existing projects with the same id are overwritten and other projects stay untouched. Task markdown files from the payload are restored as well.

### Static app

`express.static` serves `dist/web/app`; any other non-`/api` path returns `index.html` so client-side routing works. Unknown `/api/*` paths return `404` JSON.

## Live Updates

The change feed pushes storage changes to the browser.

Server side (`ProjectChangeFeed`):

- subscribes to project change events via `ProjectEventsService.subscribe()`; the storage watcher uses `fs.watch` and falls back to polling every 2 seconds;
- fingerprints each project JSON file by `mtimeMs:size`, ignores temporary dot-prefixed files and non-`.json` files;
- debounces per project for 200 ms, then broadcasts `project-changed` with `{ projectId, updatedAt }`;
- sends `hello` with the server time to every new client, a `: ping` comment every 20 seconds, and `retry: 3000` on connect.

Client side (`useProjectEvents`):

- opens `EventSource('/api/events')`; the header badge shows `Live` while the stream is open, `Connecting` while reconnecting and `Polling` when it gave up on the stream;
- after 3 stream errors (or when `EventSource` is unavailable) it polls the API every 5 seconds and retries the stream every 30 seconds;
- on reconnect, or when a `project-changed` event matches the selected project, it reloads projects, tasks, tags and graphs.

## Web App UI

### Header

- workspace switch: `Kanban` and `Graph` (`Graph` is disabled until a project is selected);
- density switch: `Compact` and `Detailed`;
- tag filter (shown when the selected project has tags), status filter (`all`, `active`, `completed`), search field and assignee filter;
- live sync badge (`Live` / `Polling` / `Connecting`).

### Projects sidebar

- `All Projects` plus one entry per project with its task count;
- hover actions on a project: edit and delete;
- collapse button and `+` (new project);
- footer actions: `Manage Tags`, `Project Templates`, `Export Data`, `Import Data`;
- the sidebar can be collapsed on any screen width; a button over the board brings it back.

### Kanban board

- four columns: `TODO`, `In Progress`, `Review`, `Done`, each with a task counter and a `+` button that opens the create-task dialog for that status;
- cards are sorted by priority (`critical` to `low`) and dragged between columns to change status;
- compact cards show priority, title, project name, assignee and due date; detailed cards add tag badges and the task goal summary;
- card actions: `Graph` (add the task to one of the project's graphs), edit, delete;
- a counter line above the board shows the number of tasks after filters.

### Dialogs

- **Create task**: title, description (markdown task file body), priority, due date, assignee, tags with inline tag creation;
- **Edit task**: title, description loaded from the task markdown file, status, priority, assignee, tags, due date;
- **Create project**: name, description, type (`roadmap`, `skill-tree`, `kanban`), target date;
- **Edit project**: name, description, type, status, start date, target date;
- **Tag manager**: tag list with colors and task counts, create, update, delete; deleting a tag removes the reference from tasks;
- **Project templates**: built-in and user templates with source badge, task and tag counts; view details (tags and task titles with priorities); apply a template (project name, description, start and target date) and the new project becomes selected; save the current project as a template; delete user templates (built-in templates are read-only);
- **Backup**: `Export Data` downloads the backup; `Import Data` or dropping a JSON file on the workspace imports it and shows a status toast.

### Filters

- search matches task title, task goal summary and assignee;
- `Ctrl+F` / `Cmd+F` focuses and selects the search field;
- assignee filter is a case-insensitive substring match;
- tag filter requires every selected tag;
- status filter: `active` hides `done`, `completed` shows only `done`, `all` shows everything;
- in Graph mode completed tasks are loaded regardless of the status filter, so the graph can show them without a reload; the canvas then renders only the tasks that pass the active filters.

### Graph view

Graph mode works on one graph of the selected project.

Left panel (**Graphs**): list of graphs with node counts, create, edit (name and description) and delete, plus a collapse button.

Canvas toolbar:

- `Add Task` — opens the add-task dialog;
- `Auto layout` — applies the layered layout and persists node coordinates; the direction menu switches between horizontal and vertical layers;
- `Export PNG` — fits the graph, renders the canvas at pixel ratio 2 and downloads a PNG named after the graph (slugified graph name, fallback `graph`);
- `Fullscreen` — toggles browser fullscreen for the canvas (also exits on `Escape`);
- read-only notice while the canvas padlock is closed.

Canvas controls: zoom, fit view, and a padlock in the zoom controls that locks the canvas into read-only mode (dragging, connecting and selection are disabled while locked; reading and opening tasks still work).

Nodes:

- readiness badge: `Ready`, `Waiting` (with the titles of the blocking tasks in the tooltip) or `Completed`; ready nodes are highlighted;
- priority and status dropdowns directly on the node;
- `+ Next` — creates a successor task and connects it with an edge;
- tags and task details button — opens the task file modal;
- drag by the header to reposition (positions are persisted);
- click to select: the node toolbar offers edit and delete;
- double-click opens the task file modal.

Edges:

- drag from a node connection handle to another node to create a dependency;
- the edge description is shown as a small badge and expands into a label when the edge is hovered or selected;
- click to select: the edge toolbar offers edit description, reverse direction and delete;
- double-click opens the description editor.

Delete flows:

- deleting a node first asks to confirm removing it from the open graph, then asks whether to delete the task itself; deleting the task removes its nodes from every graph of the project;
- deleting an edge removes the dependency only.

Task file modal:

- opens from the graph as a `Task description` view with a `Read-only` badge and an `Edit` button;
- the editor shows title, priority, status, due date, assignee, tags (toggle existing or create inline) and the markdown description;
- saving updates the task record and the task markdown file.

The Kanban task edit action reuses the task form (title, description loaded from the markdown file, status, priority, assignee, tags, due date).

Add-task dialog:

- **New task**: pick a task template and press `Next` to get a prefilled form (title, priority, status, due date, assignee, tags, markdown description); `Back to templates` returns to the picker; `Create task` creates the task and adds it to the graph; the template picker can create, edit and delete user task templates;
- **Existing task**: search the project's tasks that are not in this graph yet and add one as a node, so a task can belong to several graphs of the same project.

Keyboard and navigation:

- `Delete` / `Backspace` removes the selected node or edge, `Escape` clears the selection or closes the open dialog;
- pan the canvas with the middle mouse button; zoom with the controls;
- filters from the header apply to the graph as well: only tasks visible after filtering are shown.

### Persisted UI state

Stored in `localStorage` (with an in-memory fallback when storage is unavailable):

| Key                                     | Content                         |
| --------------------------------------- | ------------------------------- |
| `roadmap_mcp:selected_project_id`       | selected project                |
| `roadmap_mcp:view_preferences`          | card density and workspace mode |
| `roadmap_mcp:selected_graph_by_project` | last opened graph per project   |
| `roadmap_mcp:project_sidebar_collapsed` | project sidebar state           |
| `roadmap_mcp:graph_sidebar_collapsed`   | graph panel state               |
| `roadmap_mcp:graph_layout_direction`    | last auto-layout direction      |
