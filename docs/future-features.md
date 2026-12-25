# Future Features

Ideas that are intentionally not implemented yet. Each entry describes what the feature means, why it is parked, and what implementing it would require.

## Milestones

### What it is

A milestone is a dated checkpoint of a project, not a task: something like "Release 1.0 — 2026-04-01" or "MVP demo — 2026-03-01". It answers "is the project on track for this date" independently of the task list.

Planned shape (previously sketched in the model, removed until it is implemented):

- `projectId`, `title`, `description`
- `targetDate` (date-only, `YYYY-MM-DD`)
- `completedAt` (ISO datetime or `null`)
- `createdAt`, `updatedAt`

### Why it is parked

The entity existed in the data model and in read-only resources, but there was no storage layer, no service, no tools and no UI. Resources reported `milestones: []` and `0%` milestone progress, which was misleading, so the entity was removed from the model, resources and stats until the feature is built end to end.

### What implementing it requires

1. **Storage and models**: milestone collection in the project JSON (`ProjectData` in `src/models/`) persisted by storage; the `milestones` field is just data, storage keeps no milestone rules.
2. **Service**: milestone CRUD in a dedicated service (for example `MilestoneService` in `src/services/`) with validation: non-empty title, `YYYY-MM-DD` target date, completing sets `completedAt`.
3. **Tools**: `list_milestones`, `create_milestone`, `update_milestone`, `delete_milestone` registered in `src/mcp/tools/tool-registry.ts`.
4. **Resources**: `milestones` and milestone progress back in `roadmap://project/{projectId}` and `roadmap://project/{projectId}/progress`, plus an optional `roadmap://project/{projectId}/milestones` resource template.
5. **Web workspace**: milestone count on project cards and a milestone timeline or progress indicator; completing a milestone from the UI.
6. **Prompts and skills**: milestone awareness in `auto-prioritize` and `suggest-tasks`, a milestone timeline in the task-flow and planning-view skills.
7. **Tests**: storage, service and tool tests; resource snapshots for the progress payload.

### Design notes

- Milestones are project-level, not per graph.
- A milestone should be dated, not derived from tasks, so overdue detection stays independent.
- Keep them read-friendly in resources: a compact list with `daysRemaining` in the progress resource.
