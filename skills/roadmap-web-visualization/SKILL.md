---
name: roadmap-web-visualization
description: Opens and uses the local roadmap web workspace for visual review. Use when the user wants to inspect projects, tasks, kanban state, or planning views in the browser.
---

# Roadmap Web Visualization

Use this skill for the local browser workspace only.

## Scope

This skill handles:

- opening the local roadmap web interface
- closing the interface when requested
- briefly explaining when the browser is useful for visual review

Keep this skill lightweight and UI-oriented.

Do not turn this skill into a planning methodology guide. Route backlog work to `roadmap-task-flow` and graph organization work to `roadmap-planning-views`.

## What the workspace shows

- Kanban cards and graph nodes display the task Goal of the task description file.
- Clicking a node or edge selects it; double-clicking a node opens the rendered markdown task file, double-clicking an edge opens its description.
- Delete removes the selected item: a node deletes the task, an edge removes the dependency.
- Pan the graph canvas with the middle mouse button.
- Add Task and the node's + Next button open the task template picker: choose a template, press Next and fill in the task form (title, priority, status, due date, assignee, tags and the markdown description prefilled from the template) — "Back to templates" returns to the picker, "Create task" creates the task and adds it to the graph; "New template" saves a reusable markdown template.
- The priority label and the status pill on a graph node are styled dropdown menus: change the task priority or status right on the canvas (the same menus are used in the task form and the kanban edit dialog). In detailed mode the node also shows a "+ Tag" chip; selecting a node shows an Edit button in its toolbar.
- Double-clicking a node opens the task file with an Edit button that switches to the editor: title, priority, status, due date, assignee, tags (toggle existing tags or create a new tag inline) and the markdown description.

## Recommended workflow

1. Open the web workspace when the user wants visual inspection or interactive review.
2. Keep the action lightweight.
3. If the user then wants graph edits or backlog changes, continue with the relevant roadmap MCP workflow after the interface is open.

## References

- Browser workflow notes: [references/web-ui.md](references/web-ui.md)
