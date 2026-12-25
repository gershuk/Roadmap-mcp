# Browser Workflow Notes

## When to use the web workspace

Open the browser when the user wants:

- a visual kanban review
- a quick scan of tasks or project state
- a planning-view or graph overview in the UI

## Preferred entry points

- The workspace is served by the Roadmap-mcp app itself: open <http://localhost:7860/> (or the configured host and port).
- There are no MCP tools or prompts to open or close the workspace; the UI runs whenever the app runs (`docker compose up -d`).
- The MCP endpoint for the agent is at `http://localhost:7860/mcp` on the same port.

## Reading before drawing

When the user wants to talk about a graph that is already open in the browser, read the same state first:

- `roadmap://project/{projectId}/graphs` for the list of graphs
- `roadmap://project/{projectId}/graphs/{graphId}` for nodes, edges and edge descriptions
- `get_graph` and `analyze_graph` for the agent-friendly graph and readiness analysis

## Editing from the browser

The workspace is an editor, not only a viewer: tasks can be created, edited and deleted, nodes can be dragged, edges can be connected, reversed or removed, descriptions can be written, and the automatic layout can be re-applied in a horizontal or vertical direction. After a browser edit, re-read the graph before the next agent change so both sides stay in sync.

## Keep this skill narrow

This skill should not explain the full roadmap method. It only handles entering and leaving the local visual workspace, plus a short explanation of why the UI is useful.
