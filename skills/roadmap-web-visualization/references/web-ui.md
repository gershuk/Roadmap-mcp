# Browser Workflow Notes

## When to use the web workspace

Open the browser when the user wants:

- a visual kanban review
- a quick scan of tasks or project state
- a planning-view or graph overview in the UI

## Preferred entry points

- Use the `open-web-ui` prompt when prompt support is available.
- Otherwise use `open_web_interface` directly.
- Use `close_web_interface` when the user is done with the browser workspace.

## Reading before drawing

When the user wants to talk about a graph that is already open in the browser, read the same state first:

- `roadmap://project/{projectId}/dependency-views` for the list of views
- `roadmap://project/{projectId}/dependency-views/{viewId}` for nodes, edges and edge descriptions
- `get_dependency_view` and `analyze_dependency_view` for the agent-friendly view and readiness analysis

## Editing from the browser

The workspace is an editor, not only a viewer: tasks can be created, edited and deleted, nodes can be dragged, edges can be connected, reversed or removed, descriptions can be written, and the automatic layout can be re-applied in a horizontal or vertical direction. After a browser edit, re-read the view before the next agent change so both sides stay in sync.

## Keep this skill narrow

This skill should not explain the full roadmap method. It only handles entering and leaving the local visual workspace, plus a short explanation of why the UI is useful.
