# MCP Mapping For Planning Views

## Prompts

- `build-planning-view` — creates or refreshes a focused planning view from a task subset: adds nodes, connects them with described edges, lays the graph out and analyzes readiness.
- `refine-planning-view` — audits an existing view: fills missing edge descriptions, fixes directions, removes stale nodes and re-layouts the graph.

## Resolving the project

Call `resolve_project` with the working directory first: it walks up the folder tree and reads the nearest `.roadmap-skill.json` marker (nested markers win over parent folders). `link_workspace` writes or replaces a marker for a folder.

## Start with context

When the user has not clearly identified the project or candidate task subset, begin with:

- `roadmap://projects`
- `roadmap://project/{projectId}`
- `roadmap://project/{projectId}/tasks`

When a graph already exists, read it before changing anything:

- `roadmap://project/{projectId}/dependency-views` — view list with node, edge and described-edge counts
- `roadmap://project/{projectId}/dependency-views/{viewId}` — nodes with task titles plus edges with their descriptions

## Primary tools

- `create_dependency_view`
- `list_dependency_views`
- `get_dependency_view`
- `update_dependency_view`
- `add_task_to_dependency_view`
- `update_dependency_view_node`
- `batch_update_dependency_view_nodes`
- `remove_task_from_dependency_view`
- `add_dependency_view_edge`
- `update_dependency_view_edge`
- `remove_dependency_view_edge`
- `layout_dependency_view`
- `analyze_dependency_view`

## Edge descriptions

Every dependency edge carries its own `description` that explains why the dependency exists. Pass it when calling `add_dependency_view_edge` and update it with `update_dependency_view_edge`. Never add an edge without a reason: the web workspace shows this text as a label on the edge.

## Layout direction

`layout_dependency_view` accepts `direction`: `horizontal` (layers left to right, default) or `vertical` (layers top to bottom). Pick the direction that reads better for the shape of the graph; the web workspace offers the same choice in its Auto layout control.

## Node priority and tags

A graph node shows its task, so the values live on the task:

- `update_task` (or `create_task`) assigns `priority`, existing tag IDs (`tags`), title, status, due date and assignee; create missing tags first with `create_tag` / `list_tags`.
- `update_dependency_view_node` and `batch_update_dependency_view_nodes` also accept `priority` and `tags` per node and forward them to the task, so a node can be tagged and reprioritised without a separate call.

## Adding new tasks to a graph

- `create_task_from_template` creates the task in the project from a reusable task template, then `add_task_to_dependency_view` places it in the view.
- When a node is too large, run the `split-task` prompt: it creates atomic tasks and connects them with described edges before the view is laid out.
- `list_task_templates` / `get_task_template` / `create_task_template` / `delete_task_template` manage the reusable task templates.

## Tool usage pattern

1. Inspect project tasks.
2. Create or select the right planning view.
3. Add only the tasks that belong in the focused workspace.
4. Create edges for meaningful ordering or blocking relationships and describe each edge.
5. Run `analyze_dependency_view` when the user needs execution insight.
6. Refine notes or layout only when it improves readability.

## Next task selection

`analyze_dependency_view` computes ready and blocked tasks from the graph, and `get_next_tasks` exposes the same readiness as a ranked recommendation list for the project (or for all active projects). Calling `get_next_tasks` is mandatory whenever the user asks what to do next rather than only which layer comes first; use both together and pass the resolved `projectId`.

## Boundary reminder

If the user is still only cleaning up backlog items, task metadata, or general priorities, route back to `roadmap-task-flow`.
