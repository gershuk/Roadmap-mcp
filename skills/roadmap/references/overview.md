# Roadmap-mcp Overview

## What this MCP provides

Roadmap-mcp is an MCP server for local roadmap management. Its capabilities are already described inside the MCP, but the high-level model is:

- prompts for higher-level workflows
- resources for read-only project context
- tools for precise state changes
- a local web workspace for visual review

## Task description files

Each task carries a markdown description file written by the MCP. Projects keep them next to the project JSON, one file per task. `create_task` and `update_task` take the markdown body, `get_task` returns it as `descriptionContent`.

Tasks are atomic: one responsibility, one verifiable outcome, no nested subtasks. Larger work is split into separate tasks connected by dependency edges.

## Prompt-first workflows

The MCP exposes curated prompts that are useful when the client supports prompt execution:

- `quick-capture` for turning an idea into a task quickly
- `add-task-details` for expanding a task into fuller execution detail
- `auto-prioritize` for backlog reprioritization
- `suggest-tasks` for recommending next work
- `build-planning-view` for turning a task subset into a described dependency graph
- `refine-planning-view` for auditing an existing planning view: edge reasons, directions, node set and layout
- `start-from-template` for creating a project from a reusable template
- `split-task` for turning an oversized task into atomic tasks with described dependency edges
- the browser workspace at `http://localhost:7860/` (served by the same app as the MCP endpoint at `/mcp`) for visual review

## Read-only resources

The MCP exposes read-only resources that are useful before making changes.

Static resources (no arguments):

- `roadmap://projects`
- `roadmap://project-templates` and `roadmap://project-templates/{templateName}`
- `roadmap://task-templates` and `roadmap://task-templates/{name}`

Per-project resources (also available as resource templates):

- `roadmap://project/{projectId}`
- `roadmap://project/{projectId}/tasks`
- `roadmap://project/{projectId}/progress`
- `roadmap://project/{projectId}/tasks-full` — all tasks with metadata and markdown bodies
- `roadmap://project/{projectId}/tasks/{taskId}` — the task description file as markdown
- `roadmap://project/{projectId}/tasks/{taskId}/meta` — full task state without the body, including its incoming and outgoing dependency edges with their reasons
- `roadmap://project/{projectId}/graphs`
- `roadmap://project/{projectId}/graphs/{graphId}`

Resource listings return concrete URIs for the projects and graphs that already exist, so a client can read them directly. Use resources when the task benefits from understanding existing state before mutating it.

## Workspace markers

A repository or folder can carry a `.roadmap-mcp.json` marker with the project id. `resolve_project` walks up from a folder to the nearest marker (nested markers win over parent folders) and returns the project, while `link_workspace` writes or replaces a marker.

Default scope: work only with the project resolved from the marker; other projects are touched only when the user explicitly asks to work across projects.

Hard rule: use Roadmap-mcp only in a folder that resolves to a marker. If `resolve_project` finds no marker, do not use the MCP at all (no tools, prompts or resources) and tell the user the folder is not linked; the only exception is an explicit user request to create or link a project for that folder.

## Core execution tools

The MCP includes tools for:

- project management
- task and tag management
- planning view creation and graph updates (nodes, described edges, layouts, analysis)
- readiness-aware next-task selection
- project templates and task templates
- backup export and import

The web workspace is not an MCP tool: it is served by the app itself at `http://localhost:7860/`.

This skill should not restate every tool signature. It should only route the agent to the right workflow and let the MCP definitions provide the detailed contract.
