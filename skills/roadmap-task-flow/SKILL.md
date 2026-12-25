---
name: roadmap-task-flow
description: Captures, enriches, tags, and prioritizes roadmap tasks. Use when the user wants to note work quickly, add missing task details, organize a backlog, or reprioritize an existing list of tasks.
---

# Roadmap Task Flow

Use this skill for backlog-oriented task work.

## Prerequisite

Use this skill only in a folder linked to a roadmap project: `resolve_project` must find a `.roadmap-mcp.json` marker in the working directory or its parents. If no marker exists, do not use the Roadmap-mcp server at all and tell the user the folder is not linked.

## Scope

This skill handles:

- quick task capture
- task detail enrichment
- task listing and backlog review
- task tagging and batch reprioritization

Keep the unit of work as tasks in a list or backlog.

This skill does not handle planning graphs or focused task-subset workspaces. Route those requests to `roadmap-planning-views`.

## Task description files

Every task description is a markdown file, not a one-line string. The MCP writes the file when a task is created or updated; `get_task` returns its content in `descriptionContent`.

Use this template for every task file:

```markdown
# <Task title>

## Goal

One or two sentences describing the outcome this task delivers.

## Context

Why the task exists, related decisions, links, prior art.

## Scope

### In scope

- ...

### Out of scope

- ...

## Acceptance criteria

- [ ] Observable, checkable criterion

## Implementation notes

- Modules, files, API, data shapes, constraints, order of work.

## Risks and open questions

- ...

## Verification

- Commands, tests or manual steps that prove the task is done.
```

## Atomic tasks and single responsibility

- One task is one unit of work with one responsibility (single responsibility principle) and one reason to change.
- One task delivers one verifiable outcome and carries its own acceptance criteria.
- Never nest subtasks inside a task file. If the work has several independent outcomes, create separate atomic tasks, connect them with dependency edges, and keep one outcome per task.
- If a task needs two unrelated changes, it is two tasks.
- Prefer a complete task file over a vague one: Goal, Scope, Acceptance criteria and Verification must be filled in.

## Choosing the next task

- Default scope is the current project resolved from the workspace marker: work only with its tasks unless the user explicitly asks to work across projects.
- Dependencies live in graphs, not in the task list: never start a task that has an unfinished blocker.
- Mandatory: call `get_next_tasks` before recommending or starting any task, even when the next task looks obvious from `list_tasks`, the conversation or earlier context. It skips blocked tasks and ranks ready work by priority and due date, and answering "what next" without it is not allowed.
- Mandatory: once `get_next_tasks` returns a task, always call `get_task` with the same `projectId` and the `taskId` of that task to read its full text (`descriptionContent`) before planning, recommending or starting the work. `get_next_tasks` and `list_tasks` return summaries only, so acting on the recommended task without `get_task` is not allowed.
- `list_tasks` with `readyOnly: true` is a fallback only when `get_next_tasks` is unavailable. Every task returned by `list_tasks` already carries `ready` and `blockedBy`.
- Scope both tools with `projectId`: pass the project resolved from the workspace marker to stay inside one project. Without `projectId` `get_next_tasks` analyzes all active projects and `list_tasks` returns tasks of all projects, so omit it only when the user really asks across projects. Dependencies never cross projects, so blocking is always computed per project.
- When the project has planning views, `analyze_graph` gives the execution layers plus ready and blocked tasks; use it when the user asks about order.
- If the ready work is not the highest-priority item, say so explicitly: explain which task blocks the higher-priority one.

## Recommended workflow

1. Identify the target project from the conversation or current context.
2. Prefer curated prompt workflows when they match the request.
3. Read project or task resources when more context is needed before changing state.
4. Fall back to direct task and tag tools for precise updates.
5. Keep task status, priority, and tags aligned with the real plan after making changes.

## Prompt-first defaults

- Use `quick-capture` for fast idea-to-task capture.
- Use `add-task-details` when a task needs a complete task file, acceptance criteria, or execution detail.
- Use `auto-prioritize` when the user wants the backlog reordered.
- Use `suggest-tasks` when the user asks what to do next; it still requires the mandatory `get_next_tasks` call.
- Use `split-task` when a task is too large and needs to become several atomic tasks with dependency edges.

## References

- Workflow boundaries: [references/workflow-boundaries.md](references/workflow-boundaries.md)
- MCP mapping: [references/mcp-mapping.md](references/mcp-mapping.md)
