# MCP Mapping For Templates

## Prompts

- `start-from-template` starts a project from a reusable template: lists templates, applies the chosen one and reports the created project.

## Resources

- `roadmap://project-templates` — built-in and user project templates with task and tag counts
- `roadmap://project-templates/{templateName}` — one project template with its tasks, tags and estimated hours
- `roadmap://task-templates` — built-in and user task templates with their markdown bodies
- `roadmap://task-templates/{name}` — one task template including its markdown body

## Project template tools

- `list_templates` — list all templates (built-in and user)
- `get_template` — inspect one template: tasks, tags, priorities, estimated hours
- `apply_template` — create a new project from a template, or add the template tags and tasks to an existing project when `projectId` is provided
- `save_project_as_template` — snapshot an existing project into a user template (task descriptions are exported as markdown bodies, tags are stored by name)
- `delete_template` — remove a user template; built-in names are reserved and cannot be deleted or overwritten

## Task template tools

- `list_task_templates` / `get_task_template` — inspect built-in and user task templates
- `create_task_template` — save or overwrite a reusable task template (`name`, `description`, optional `title`, `priority`)
- `save_task_as_template` — save an existing task as a user task template: the task markdown file becomes the template body and title and priority default to the task values
- `delete_task_template` — remove a user task template
- `create_task_from_template` — create a task in a project from a template; the template markdown becomes the task description file and the `# heading` is replaced with the task title

## Typical flows

### New project from a template

1. `list_templates`
2. `get_template` to confirm tasks, tags and priorities
3. `apply_template` with `templateName`, `projectName`, `startDate`, `targetDate` and optional `description`
4. `get_project` to review the created tasks and tags
5. Adjust the result with `update_task` when the user wants different titles, priorities or dates

### Add a template to an existing project

1. `list_templates` / `get_template`
2. `apply_template` with both `templateName` and `projectId` — the template tags and tasks are added to the existing project

### Task from a task template

1. `list_task_templates` / `get_task_template`
2. `create_task_from_template` with `projectId`, `templateName` and optional `title`, `priority`, `tags`
3. Place the task into a planning view with `add_task_to_dependency_view` when sequencing matters

## Boundaries

- Template management stays here; backlog review and task enrichment belong to `roadmap-task-flow`.
- Dependency graphs built from template tasks belong to `roadmap-planning-views`.
