---
name: roadmap
description: Introduces Roadmap-mcp and routes roadmap work to the right workflow. Use when the user needs brief context about Roadmap-mcp, or wants help deciding between backlog task flow, planning views, and the web workspace.
---

# Roadmap-mcp

Use this skill as the lightweight entry point for Roadmap-mcp.

## What Roadmap-mcp is

`roadmap-mcp` is a local-first roadmap MCP for managing projects, tasks, tags, planning views, and a browser-based workspace. The MCP already contains the detailed tool, prompt, and resource descriptions, so this skill should stay brief and focus on routing.

## Hard rule: linked workspaces only

Use this MCP only in a folder that is linked to a roadmap project — that is, a `.roadmap-mcp.json` marker exists in the folder or in one of its parent folders.

1. Call `resolve_project` with the working directory first.
2. Marker found: work normally with Roadmap-mcp tools, prompts and resources.
3. No marker found: do not use Roadmap-mcp at all this session — no tool calls, prompts or resources. Tell the user the folder is not linked to a roadmap project and stop.

Only exception: when the user explicitly asks to create or link a roadmap project for the folder, you may call `list_projects` and `link_workspace` (or `create_project`) to create the marker; after that the normal rule applies.

Project scope: work only with the project resolved from the marker. Do not list, read or edit tasks, tags, graphs or templates of other projects unless the user explicitly asks to work across projects.

## Hard rule: read the full task text

1. Call `get_next_tasks` to pick the next task.
2. Always call `get_task` with the same project ID and the task ID to read the full task text (`descriptionContent`) before planning, recommending or starting that task. The recommendation and list tools return summaries only.

## How to route work

- Use `roadmap-task-flow` for capturing tasks, enriching task details, tagging work, or reprioritizing a backlog.
- Use `roadmap-planning-views` when the user wants to build a focused graph from a subset of tasks, reason about dependencies, or organize near-term versus later work in a planning workspace.
- Use `roadmap-templates` when the user wants to scaffold a project from a template, save a project or task as a template, or manage the template library.
- Use `roadmap-web-visualization` when the user wants to open or close the local web workspace, or review roadmap state visually in a browser.

## Resolving the project

The roadmap project for a workspace folder is stored in a `.roadmap-mcp.json` marker: `{ "projectId": "proj_…" }`. It can live in the repo root or in a subfolder; resolution walks up from the working directory and the nearest marker wins, so a subfolder marker overrides a parent one.

- Call `resolve_project` with the working directory before guessing from names.
- Use `link_workspace` to create or replace a marker for a folder.
- If no marker exists, do not use Roadmap-mcp at all (see the hard rule above); only link the folder when the user explicitly asks for it.

## Default approach

1. Keep the introduction brief.
2. Identify whether the user is asking for backlog flow, planning views, templates, or the web workspace.
3. Read the corresponding reference file only when needed.
4. Let the MCP's own prompt, resource, and tool descriptions carry the implementation detail.
5. Avoid duplicating detailed MCP docs inside this skill.

## References

- Product overview: [references/overview.md](references/overview.md)
- Routing guide: [references/routing.md](references/routing.md)
