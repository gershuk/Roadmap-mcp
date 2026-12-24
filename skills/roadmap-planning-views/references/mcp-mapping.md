# MCP Mapping For Planning Views

## Start with context

When the user has not clearly identified the project or candidate task subset, begin with:

- `roadmap://projects`
- `roadmap://project/{projectId}`
- `roadmap://project/{projectId}/tasks`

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

Every dependency edge carries its own `description` that explains why the dependency exists. Pass it when calling `add_dependency_view_edge` and update it with `update_dependency_view_edge`.

## Node priority and tags

A graph node shows its task, so the values live on the task:

- `update_task` (or `create_task`) assigns `priority`, existing tag IDs (`tags`), title, status, due date and assignee; create missing tags first with `create_tag` / `list_tags`.
- `update_dependency_view_node` and `batch_update_dependency_view_nodes` also accept `priority` and `tags` per node and forward them to the task, so a node can be tagged and reprioritised without a separate call.

## Adding new tasks to a graph

- `create_task_from_template` creates the task in the project from a reusable task template, then `add_task_to_dependency_view` places it in the view.
- `list_task_templates` / `get_task_template` / `create_task_template` / `delete_task_template` manage the reusable task templates.

## Tool usage pattern

1. Inspect project tasks.
2. Create or select the right planning view.
3. Add only the tasks that belong in the focused workspace.
4. Create edges for meaningful ordering or blocking relationships and describe each edge.
5. Run `analyze_dependency_view` when the user needs execution insight.
6. Refine notes or layout only when it improves readability.

## Boundary reminder

If the user is still only cleaning up backlog items, task metadata, or general priorities, route back to `roadmap-task-flow`.
