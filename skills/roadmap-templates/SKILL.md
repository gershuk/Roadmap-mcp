---
name: roadmap-templates
description: Starts projects from reusable templates and manages template libraries. Use when the user wants to scaffold a new roadmap from a template, save an existing project or task as a template, or list, inspect and remove project and task templates.
---

# Roadmap Templates

Use this skill when roadmap work involves reusable starting points: project templates and task templates.

## Prerequisite

Use this skill only in a folder linked to a roadmap project: `resolve_project` must find a `.roadmap-skill.json` marker in the working directory or its parents. If no marker exists, do not use the roadmap-skill MCP at all and tell the user the folder is not linked.

## Scope

This skill handles:

- listing and inspecting project templates
- creating a project from a project template
- adding a template's tags and tasks to an existing project
- saving an existing project as a user template
- deleting user templates while keeping built-in templates protected
- listing, inspecting, creating and deleting reusable task templates
- creating a task in a project from a task template

## Two template kinds

- **Project templates** describe a whole starting point: project type, tags and a set of tasks with markdown descriptions. Built-in templates ship with the package; user templates are saved in the storage directory.
- **Task templates** describe a single task body — the markdown skeleton for that kind of work. Built-in templates ship with the package; user templates live in a `task-templates/` folder inside the storage directory.

## Recommended workflow

1. Identify which template kind the user needs: a whole project scaffold or a single task body.
2. List templates first and inspect the chosen one before applying it.
3. Apply or create, then review the result: project tasks, tags and the written task description file.
4. Keep task bodies atomic: one responsibility, one verifiable outcome, no nested subtasks.
5. Built-in templates are read-only: copy them into a user template instead of trying to overwrite or delete them.

## Prompt-first defaults

- Use `start-from-template` when the user wants a new project from a template.

## References

- MCP mapping: [references/mcp-mapping.md](references/mcp-mapping.md)
