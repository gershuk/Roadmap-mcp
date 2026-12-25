---
name: roadmap-web-visualization
description: Uses the roadmap web workspace served by the Roadmap-mcp app (http://localhost:7860) for visual review. Use when the user wants to inspect projects, tasks, kanban state, or planning views in the browser.
---

# Roadmap Web Visualization

Use this skill for the browser workspace only. The workspace is part of the same Roadmap-mcp app that serves the MCP endpoint at `/mcp`, so there is nothing to start or stop from MCP: the UI is always available at the app URL.

## Prerequisite

Use this skill only in a folder linked to a roadmap project: `resolve_project` must find a `.roadmap-mcp.json` marker in the working directory or its parents. If no marker exists, do not use the Roadmap-mcp server at all and tell the user the folder is not linked.

## Scope

This skill handles:

- pointing the user to the web workspace URL (`http://localhost:7860/` by default, or the host and port where the app runs)
- briefly explaining when the browser is useful for visual review

Keep this skill lightweight and UI-oriented.

Do not turn this skill into a planning methodology guide. Route backlog work to `roadmap-task-flow` and graph organization work to `roadmap-planning-views`.

## Opening the workspace

The app serves three surfaces on one port:

| Path   | Surface                                               |
| ------ | ----------------------------------------------------- |
| `/`    | web workspace (Kanban and Graph views)                |
| `/api` | REST API used by the UI                               |
| `/mcp` | MCP endpoint over Streamable HTTP (used by the agent) |

- Run the app with Docker (`docker compose up -d --build`) if it is not running, then share <http://localhost:7860/>.
- If the deployment uses another port or host, replace `localhost:7860` accordingly.
- There is no MCP tool or prompt to open or close the workspace; just give the user the URL.

## What the workspace shows

- Kanban and Graph modes for the selected project, with Compact and Detailed density and status, search and assignee filters.
- The Projects and Graphs side panels collapse on any screen width; the buttons that bring them back sit on the canvas, so narrow layouts give the graph the full area.
- Kanban cards and graph nodes display the task Goal of the task description file.
- Live sync: the header shows a LIVE badge while the browser listens for project changes (SSE with a polling fallback), so agent edits appear without a reload.
- Graph canvas toolbar: "Add Task", "Auto layout" with a direction menu (horizontal or vertical layers), "Export PNG", "Fullscreen" and the padlock in the zoom controls that locks the canvas into read-only mode.
- Nodes: Ready / Waiting / Completed badges, priority and status dropdowns right on the card, "+ Next" to add a successor task, drag by the header, click to select and get an Edit / Delete toolbar, double-click to read or edit the task file.
- The task file modal opens read-only with an Edit button that switches to the editor: title, priority, status, due date, assignee, tags (toggle existing tags or create a new tag inline) and the markdown description.
- Edges: drag from a node handle to connect two tasks, click an edge to get its toolbar (edit description, reverse, delete), double-click an edge to edit its description. Edge descriptions appear as a small badge and expand to a text label on hover or selection.
- Delete removes the selected item: a node first asks to confirm removing it from the opened graph and then asks whether to delete the task itself (deleting the task removes its nodes from every graph); an edge removes the dependency.
- Pan the graph canvas with the middle mouse button; use the zoom controls in the lower-left corner.
- Add Task and the node's + Next button open a dialog with two tabs. New task: pick a task template, press Next and fill in the task form (title, priority, status, due date, assignee, tags and the markdown description prefilled from the template) — "Back to templates" returns to the picker, "Create task" creates the task and adds it to the graph, "New template" saves a reusable markdown template. Existing task: pick a task of the same project that is not in this graph yet (for example one that already lives in another graph), so a task can belong to several graphs of one project.

## Recommended workflow

1. Share the web workspace URL when the user wants visual inspection or interactive review.
2. Keep the action lightweight.
3. If the user then wants graph edits or backlog changes, continue with the relevant roadmap MCP workflow.

## References

- Browser workflow notes: [references/web-ui.md](references/web-ui.md)
