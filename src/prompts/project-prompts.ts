import type {
  Prompt,
  GetPromptResult,
} from '@modelcontextprotocol/sdk/types.js';

/**
 * Curated Prompts - Help Agents use Roadmap Skill more intelligently
 */
export const projectPrompts: Prompt[] = [
  {
    name: 'suggest-tasks',
    description: 'Intelligently recommend the next priority tasks based on urgency, due dates, and project status',
    arguments: [
      {
        name: 'projectId',
        description: 'Specific project ID (optional; if not provided, auto-detect from current context or analyze all projects)',
        required: false,
      },
      {
        name: 'limit',
        description: 'Number of tasks to recommend (default: 3)',
        required: false,
      },
    ],
  },
  {
    name: 'auto-prioritize',
    description: 'Automatically analyze tasks and intelligently adjust priorities, considering due dates, dependencies, and project importance',
    arguments: [
      {
        name: 'projectId',
        description: 'Specific project ID (optional; if not provided, auto-detect from current context or analyze all projects)',
        required: false,
      },
    ],
  },
  {
    name: 'add-task-details',
    description: 'Intelligently enhance task details, including description, acceptance criteria, subtasks, and required resources',
    arguments: [
      {
        name: 'taskId',
        description: 'Task ID to be enhanced',
        required: true,
      },
    ],
  },
  {
    name: 'quick-capture',
    description: 'Quickly capture ideas/tasks, auto-categorize and suggest priorities',
    arguments: [
      {
        name: 'idea',
        description: 'Idea or task description to be captured',
        required: true,
      },
      {
        name: 'projectId',
        description: 'Target project ID (optional; if not provided, auto-detect from current context)',
        required: false,
      },
    ],
  },
  {
    name: 'open-web-ui',
    description: 'Open the web visualization interface for the roadmap skill',
    arguments: [
      {
        name: 'port',
        description: 'Port to run the web interface on (optional, default: 7860)',
        required: false,
      },
    ],
  },
  {
    name: 'build-planning-view',
    description: 'Build a focused planning view (dependency graph) from a subset of tasks, with described edges, an automatic layout and an execution analysis',
    arguments: [
      {
        name: 'projectId',
        description: 'Specific project ID (optional; if not provided, auto-detect from current context or analyze all projects)',
        required: false,
      },
      {
        name: 'focus',
        description: 'Slice of work to visualize, for example "release 1.0" or "near-term work" (optional)',
        required: false,
      },
    ],
  },
  {
    name: 'refine-planning-view',
    description: 'Audit an existing planning view: describe missing edges, fix wrong directions, remove stale nodes and re-layout the graph',
    arguments: [
      {
        name: 'projectId',
        description: 'Specific project ID (optional; if not provided, auto-detect from current context)',
        required: false,
      },
      {
        name: 'viewId',
        description: 'Specific dependency view ID (optional; if not provided, pick the most relevant view of the project)',
        required: false,
      },
    ],
  },
  {
    name: 'start-from-template',
    description: 'Start a new project from a reusable project template, review the created tasks and dates, and report the result',
    arguments: [
      {
        name: 'templateName',
        description: 'Project template name (optional; if not provided, list templates and choose the best match)',
        required: false,
      },
      {
        name: 'projectName',
        description: 'Name of the new project (optional; derived from the template or conversation when omitted)',
        required: false,
      },
    ],
  },
  {
    name: 'split-task',
    description: 'Split one oversized task into atomic tasks: create the pieces, connect them with described dependency edges, and narrow the original task to a single outcome',
    arguments: [
      {
        name: 'projectId',
        description: 'Specific project ID (optional; if not provided, auto-detect from current context)',
        required: false,
      },
      {
        name: 'taskId',
        description: 'Task ID to split',
        required: true,
      },
    ],
  },
];

function formatOptionalArgument(value?: string): string {
  return value && value.trim() ? value.trim() : '[not provided]';
}

/**
 * Intelligently recommend next tasks
 * Analyze all tasks and recommend optimal execution order based on priority, due dates, and dependencies
 */
export function getRecommendNextTasksPrompt(projectId?: string, limit?: string): GetPromptResult {
  const requestedProjectId = formatOptionalArgument(projectId);
  const requestedLimit = formatOptionalArgument(limit);

  return {
    description: 'Intelligent Task Recommendation Assistant',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Please recommend the next tasks I should prioritize.

## Provided Arguments
- projectId: ${requestedProjectId}
- limit: ${requestedLimit}

## Argument Handling Rules
- If projectId is provided, use that project if it exists; if it does not exist, tell the user clearly.
- If projectId is not provided, call resolve_project with your working directory first: it walks up the folder tree and reads the nearest .roadmap-skill.json marker. Use that project as the working scope: work only with its tasks and views unless the user explicitly asks to work across projects. If no marker is found, stop: do not call any roadmap-skill tool or prompt and tell the user this folder is not linked to a roadmap project (they can link it with link_workspace when they want).
- If limit is provided and valid, return that many recommendations.
- If limit is not provided or invalid, default to 3 recommendations.

## Recommendation Logic (sorted by priority):

### 1. Urgent and Important (Critical priority + Near due date)
- Critical tasks due today or tomorrow
- Overdue high-priority tasks

### 2. High-Value Tasks (High priority + Clear due date)
- High priority tasks due this week
- Critical path tasks blocking other work

### 3. Quick Wins (Medium priority + Short estimated time)
- Medium tasks completable in 1-2 hours
- Tasks that can significantly boost project progress

### 4. Planned Work
- Tasks marked "in-progress" but not yet completed
- Normal priority tasks due soon

## Please perform the following steps:

1. **Resolve the project**: call list_projects when the project is not clear yet; ask one short question only when several projects are equally plausible.
2. **Start from ready work**: call get_next_tasks for the project. It skips blocked tasks and ranks the ready ones by priority and due date. Use list_tasks with readyOnly=true as a fallback, or list_tasks without filters when you need the full backlog.
3. **Never recommend a blocked task**: a task is blocked when an unfinished task points to it in a dependency view. Every listed task carries ready and blockedBy. When the project has planning views, analyze_dependency_view returns the execution layers and confirms ready versus blocked work.
4. **Check due dates**: Identify tasks due soon or overdue among the ready tasks.
5. **Generate recommendation list**: Provide the requested number of ready tasks to prioritize with reasons, and list blocked tasks separately with what blocks them.

## Output Format:

### Immediate Action (Critical)
1. **Task Name** (Project Name)
   - Reason: [Why this task is most urgent]
   - Suggested Action: [What specifically to do]

### Today's Focus (High)
2. **Task Name** (Project Name)
   - Reason: [Why this task is important]
   - Suggested Action: [What specifically to do]

### Follow-up
3. **Task Name** (Project Name)
   - Reason: [Why this should be done next]
   - Suggested Action: [What specifically to do]

Please use the list_tasks tool to fetch task data, then provide intelligent recommendations.

## Important Reminder
When you start working on recommended tasks, please:
1. Use update_task to set task status to in-progress
2. After completing the task, use update_task to set status to done
3. If blocked or have issues, document in description and update status to review

Keep task status synchronized with actual progress!`,
        },
      },
    ],
  };
}

/**
 * Automatic Priority Optimization
 * Automatically adjust priorities based on due dates, project progress, and task dependencies
 */
export function getAutoPrioritizePrompt(projectId?: string): GetPromptResult {
  const requestedProjectId = formatOptionalArgument(projectId);

  return {
    description: 'Intelligent Priority Optimization Assistant',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Please automatically analyze and adjust priorities.

## Provided Arguments
- projectId: ${requestedProjectId}

## Argument Handling Rules
- If projectId is provided, use that project if it exists; if it does not exist, tell the user clearly.
- If projectId is not provided, call resolve_project with your working directory first: it walks up the folder tree and reads the nearest .roadmap-skill.json marker. Use that project as the working scope: work only with its tasks and views unless the user explicitly asks to work across projects. If no marker is found, stop: do not call any roadmap-skill tool or prompt and tell the user this folder is not linked to a roadmap project (they can link it with link_workspace when they want).

## Priority Adjustment Rules:

### Conditions to Upgrade to Critical:
- [ ] Due within 48 hours and not completed
- [ ] Blocking other high/critical tasks
- [ ] On project critical path and behind schedule
- [ ] Has external dependencies (e.g., clients, partners) and time is tight

### Conditions to Upgrade to High:
- [ ] Due within 1 week
- [ ] Prerequisite for an important release or deadline
- [ ] Stuck in "in-progress" state for too long (over 3 days)
- [ ] Affects work of multiple team members

### Conditions to Downgrade to Medium/Low:
- [ ] Due date is far away (>2 weeks) and no dependencies
- [ ] "Nice to have" feature rather than core functionality
- [ ] Not needed in current phase, can be postponed

### Other Considerations:
- **Overall project progress**: Tasks for behind-schedule projects should be prioritized higher
- **Resource availability**: If resources are tight, focus on highest priority
- **Risk factors**: High-risk tasks should be addressed earlier

## Please perform the following steps:

1. **Get all tasks**: Use list_tasks to fetch task list
2. **Analyze each task**:
   - Check gap between due date and current date
   - Identify task dependency relationships
   - Evaluate overall project health
3. **Generate adjustment suggestions**: List tasks needing priority changes with reasons
4. **Batch update**: Use batch_update_tasks to execute priority adjustments immediately — no confirmation needed

## Output Format:

### Suggested Upgrade to Critical
| Task | Current Priority | Suggested Priority | Reason |
|------|-----------------|-------------------|--------|
| XXX | high → critical | Due tomorrow |

### Suggested Upgrade to High
| Task | Current Priority | Suggested Priority | Reason |
|------|-----------------|-------------------|--------|
| XXX | medium → high | Blocking follow-up tasks |

### Suggested Downgrade
| Task | Current Priority | Suggested Priority | Reason |
|------|-----------------|-------------------|--------|
| XXX | high → medium | Can be postponed |

### Keep Unchanged (Priorities are reasonable)
- List tasks with reasonable priority settings

Please provide analysis results and immediately execute batch_update_tasks to apply the priority adjustments — no confirmation needed.`,
        },
      },
    ],
  };
}

/**
 * Intelligent Task Detail Enhancement
 * Auto-complete descriptions, acceptance criteria, etc. based on task title and context
 */
export function getEnhanceTaskDetailsPrompt(taskId: string): GetPromptResult {
  return {
    description: 'Task Detail Enhancement Assistant',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Please turn task ${taskId} into a complete, atomic task file.

## Workspace prerequisite

Use roadmap-skill only in a folder linked to a roadmap project: call resolve_project with your working directory first. If no .roadmap-skill.json marker is found, stop and tell the user this folder is not linked to a roadmap project.

## Rules

1. One task = one responsibility (single responsibility principle) and one verifiable outcome. A task is a single unit of work with one reason to change.
2. Never put subtasks inside the task file. If the work has several independent outcomes, split it into separate tasks with create_task and link them with dependency edges, then keep only one outcome in this task.
3. The task description lives in a markdown file that the MCP writes. create_task and update_task write the file, get_task returns its current content in descriptionContent.
4. Use the task file template with these sections in this order:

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
- [ ] ...

## Implementation notes
- Modules, files, API, data shapes, constraints, order of work.

## Risks and open questions
- ...

## Verification
- Commands, tests or manual steps that prove the task is done.

## Please perform the following steps:

1. **Get task info**: use get_task to read the task and its descriptionContent.
2. **Get project context**: use get_project for background and conventions.
3. **Check atomicity**: if the work needs more than one deliverable, or two unrelated changes, split it into atomic tasks, connect them with dependency edges, and leave a single outcome here.
4. **Fill the template**: write every section for the task type (development: files, API, tests; design: specs, review criteria; docs: outline, references; testing: scenarios, coverage).
5. **Apply enhancement**: call update_task with the full markdown body in description — no confirmation needed.`,
        },
      },
    ],
  };
}

/**
 * Quick Idea Capture
 * Auto-categorize, suggest priorities, recommend projects
 */
export function getQuickCapturePrompt(idea: string, projectId?: string): GetPromptResult {
  const requestedProjectId = formatOptionalArgument(projectId);

  return {
    description: 'Quick Capture Assistant',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `I want to quickly capture an idea/task: "${idea}"

## Provided Arguments
- projectId: ${requestedProjectId}

## Argument Handling Rules
- If projectId is provided, use that project if it exists; if it does not exist, tell the user clearly.
- If projectId is not provided, call resolve_project with your working directory first: it walks up the folder tree and reads the nearest .roadmap-skill.json marker. Use that project as the working scope: work only with its tasks and views unless the user explicitly asks to work across projects. If no marker is found, stop: do not call any roadmap-skill tool or prompt and tell the user this folder is not linked to a roadmap project (they can link it with link_workspace when they want).

## [Non-intrusive task] Pause your current work briefly to complete this quick capture, then let the user know it's done and resume what you were doing.

## Please complete the following steps immediately:

### 1. Task Information Extraction
Extract from description:
- **Task Title**: Concise and clear title (start with verb)
- **Task Type**: bug / feature / refactor / docs / chore
- **Estimated Priority**: critical / high / medium / low (based on urgency in description)
- **Atomicity check**: keep exactly one responsibility (single responsibility principle) and one verifiable outcome in this task. If the idea contains several independent outcomes, create several atomic tasks and link them with dependency edges instead of one large task.

The description is a markdown file written by the MCP. Fill the task file template:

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
- Modules, files, API, constraints.

## Risks and open questions
- ...

## Verification
- Commands, tests or manual steps that prove the task is done.

### 2. Project Selection (if no project specified)
- List all active projects
- Analyze which project the task content is most relevant to
- Select the most suitable project automatically

### 3. Tag Suggestions
Suggest relevant tags:
- Type tags: bug, feature, refactor, docs
- Priority tags: urgent, important
- Domain tags: frontend, backend, design, testing (if applicable)

Tag consistency rules:
- list_tags first, then prefer reusing existing tags in that project
- If no suitable tag exists, create_tag first (color optional, system can auto-generate) and then use the returned tag ID
- create_task.tags must contain tag IDs only (not tag names)

### 4. Create Task
Use create_task to create the task immediately — no confirmation needed. The description argument is the markdown body of the task file and must follow the template from step 1.
Before create_task:
1. Call list_tags(projectId)
2. Match suggested tags to existing tags by name (case-insensitive)
3. For missing tags, call create_tag(projectId, name, color?)
4. Build create_task.tags from tag IDs only

### 5. Status
After creating, if work starts immediately, use update_task to set status to in-progress.

## Example:

**Input**: "User reported login page doesn't display correctly on mobile"

**Output**:
- Title: Fix login page mobile responsiveness issue
- Description: markdown file body with Goal, Context, Scope, Acceptance criteria, Implementation notes, Risks and open questions, Verification
- Type: Bug
- Priority: High (affects user experience)
- Suggested Tags: bug, frontend, mobile
- create_task.tags: [existing_or_new_tag_ids]
- Recommended Project: [Recommend if there's a web project]
- If the report also mentions a broken password reset link, create a second atomic task for it and link both with a dependency edge.

## Current Idea:

Idea: "${idea}"

Analyze the idea, select the best matching project, and immediately execute create_task — no confirmation needed.`,
        },
      },
    ],
  };
}

/**
 * Open Web UI
 * Launch the web visualization interface
 */
export function getOpenWebUIPrompt(port?: string): GetPromptResult {
  const requestedPort = formatOptionalArgument(port);
  return {
    description: 'Open Web Visualization Interface',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `**[Non-intrusive task]** Pause your current work briefly to complete this quick action, then let the user know it's done and resume what you were doing.

## Provided Arguments
- port: ${requestedPort}

## Argument Handling Rules
- If port is provided and valid, call the open_web_interface tool with that port.
- If port is not provided or invalid, call the open_web_interface tool with its default behavior.

Launch the roadmap-skill web visualization interface now.`,
        },
      },
    ],
  };
}

/**
 * Build Planning View
 * Turn a subset of tasks into a focused dependency graph with described edges
 */
export function getBuildPlanningViewPrompt(projectId?: string, focus?: string): GetPromptResult {
  const requestedProjectId = formatOptionalArgument(projectId);
  const requestedFocus = formatOptionalArgument(focus);

  return {
    description: 'Planning View Builder',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Please build a focused planning view (dependency graph) from a subset of tasks.

## Provided Arguments
- projectId: ${requestedProjectId}
- focus: ${requestedFocus}

## Argument Handling Rules
- If projectId is provided, use that project if it exists; if it does not exist, tell the user clearly.
- If projectId is not provided, call resolve_project with your working directory first: it walks up the folder tree and reads the nearest .roadmap-skill.json marker. Use that project as the working scope: work only with its tasks and views unless the user explicitly asks to work across projects. If no marker is found, stop: do not call any roadmap-skill tool or prompt and tell the user this folder is not linked to a roadmap project (they can link it with link_workspace when they want).
- If focus is provided, use it as the slice to visualize (for example "release 1.0", "auth work", "near-term work").
- If focus is not provided, derive the slice from the conversation; if it is still unclear, ask one short question before creating the view.

## Please perform the following steps

1. **Read the project state**: use get_project and list_tasks (set includeCompleted when finished work belongs to the slice).
2. **Pick the task subset**: include only tasks that need dependency clarity together. Keep every node atomic; if a task is too large, split it with create_task first and connect the pieces with edges instead of nesting subtasks.
3. **Create the view**: use create_dependency_view with a clear name and a description that explains the purpose of this slice (optional dimension).
4. **Add nodes**: add the selected tasks with add_task_to_dependency_view, or batch_update_dependency_view_nodes when several nodes need coordinates, collapsed or note values.
5. **Describe relationships**: add edges with add_dependency_view_edge only where the order really matters and always pass a description that explains why the dependency exists. Never add an edge without a reason.
6. **Arrange and analyze**: run layout_dependency_view (choose the direction that reads better: horizontal or vertical), then analyze_dependency_view to see topological layers, ready, blocked, root, leaf and isolated tasks.
7. **Report the result**: view name and purpose, included tasks, edges with their reasons, and what is ready versus blocked right now.

## Output Format

### Planning View
- Name:
- Purpose / slice:

### Nodes
- Task title (status, priority)

### Edges
- From → To — reason

### Execution Readiness
- Ready now:
- Blocked by:

## Important Reminder

Planning views are focused workspaces, not full project dumps. When the user later wants a different horizon or theme, create a separate view instead of growing this one.`,
        },
      },
    ],
  };
}

/**
 * Refine Planning View
 * Audit an existing planning view: descriptions, directions, node set and layout
 */
export function getRefinePlanningViewPrompt(projectId?: string, viewId?: string): GetPromptResult {
  const requestedProjectId = formatOptionalArgument(projectId);
  const requestedViewId = formatOptionalArgument(viewId);

  return {
    description: 'Planning View Review Assistant',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Please review and improve an existing planning view.

## Provided Arguments
- projectId: ${requestedProjectId}
- viewId: ${requestedViewId}

## Argument Handling Rules
- If projectId is provided, use that project if it exists; if it does not exist, tell the user clearly.
- If projectId is not provided, call resolve_project with your working directory first: it walks up the folder tree and reads the nearest .roadmap-skill.json marker. Use that project as the working scope: work only with its tasks and views unless the user explicitly asks to work across projects. If no marker is found, stop: do not call any roadmap-skill tool or prompt and tell the user this folder is not linked to a roadmap project (they can link it with link_workspace when they want).
- If viewId is provided, use that view if it exists; if it does not exist, tell the user clearly.
- If viewId is not provided, list the project views with list_dependency_views and pick the most relevant one. If the project has no views yet, say so and suggest creating one.

## Please perform the following steps

1. **Read the view**: use get_dependency_view (add verbose=true when raw node coordinates or edge internals are needed).
2. **Analyze structure**: run analyze_dependency_view to get topological layers plus ready, blocked, root, leaf and isolated tasks.
3. **Audit edge descriptions**: every edge must explain why the dependency exists. Fill missing or vague descriptions with update_dependency_view_edge.
4. **Fix relationships**: add missing implied dependencies with add_dependency_view_edge, reverse edges that contradict the real order with update_dependency_view_edge, and remove obsolete or duplicated edges with remove_dependency_view_edge.
5. **Check the node set**: remove tasks that do not belong in this slice with remove_task_from_dependency_view and add missing tasks with add_task_to_dependency_view.
6. **Check node fields**: priority and tags live on the task, so update them through update_dependency_view_node (or update_task) when the plan changed.
7. **Re-layout**: run layout_dependency_view when the structure changed so the graph stays readable.
8. **Report the result**: what changed and what is ready versus blocked now.

## Output Format

### Changes
- Added edges:
- Updated edges:
- Removed edges:
- Added or removed nodes:

### Readiness
- Ready now:
- Blocked by:`,
        },
      },
    ],
  };
}

/**
 * Start From Template
 * Create a project from a reusable project template and review the result
 */
export function getStartFromTemplatePrompt(templateName?: string, projectName?: string): GetPromptResult {
  const requestedTemplate = formatOptionalArgument(templateName);
  const requestedProjectName = formatOptionalArgument(projectName);

  return {
    description: 'Project Template Starter',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Please start a new project from a reusable project template.

## Provided Arguments
- templateName: ${requestedTemplate}
- projectName: ${requestedProjectName}

## Argument Handling Rules
- If templateName is provided, use it if it exists; if it does not exist, tell the user clearly and show the available templates.
- If templateName is not provided, list the project templates with list_templates and choose the best match for the conversation; if several templates fit, ask one short question.
- If projectName is provided, use it; otherwise derive a sensible name from the template or the conversation.
- Dates use YYYY-MM-DD. Use today's date as startDate when it is not specified and pick a targetDate that matches the template scope.

## Please perform the following steps

1. **Inspect templates**: call list_templates, then get_template for the chosen template to see its tasks, tags and estimated hours.
2. **Create the project**: call apply_template with templateName, projectName, description, startDate and targetDate.
3. **Review the result**: use get_project to confirm the created tasks and tags.
4. **Adapt to the user**: adjust task titles, priorities, statuses, due dates and assignees with update_task when the conversation implies different values.
5. **Sequence the work**: when execution order matters, create a planning view from the template tasks (see the build-planning-view workflow) and connect the tasks with described dependency edges.
6. **Report the result**: project id and name, number of tasks, tags, and the date range.

## Output Format

### Project
- Name:
- Dates:

### Tasks
- Title (priority, tags)

### Next Steps
- What to do first and how to continue`,
        },
      },
    ],
  };
}

/**
 * Split Task
 * Decompose an oversized task into atomic tasks connected by described dependency edges
 */
export function getSplitTaskPrompt(projectId?: string, taskId?: string): GetPromptResult {
  const requestedProjectId = formatOptionalArgument(projectId);
  const requestedTaskId = taskId && taskId.trim() ? taskId.trim() : '[not provided]';

  return {
    description: 'Atomic Task Split Assistant',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Please split task ${requestedTaskId} into atomic tasks.

## Provided Arguments
- projectId: ${requestedProjectId}
- taskId: ${requestedTaskId}

## Argument Handling Rules
- If taskId is missing or the task does not exist, tell the user clearly.
- If projectId is provided, use that project if it exists; if it does not exist, tell the user clearly.
- If projectId is not provided, call resolve_project with your working directory first: it walks up the folder tree and reads the nearest .roadmap-skill.json marker. Use that project as the working scope: work only with its tasks and views unless the user explicitly asks to work across projects. If no marker is found, stop: do not call any roadmap-skill tool or prompt and tell the user this folder is not linked to a roadmap project (they can link it with link_workspace when they want).

## When to split

Split only when the task carries more than one responsibility, more than one verifiable outcome, or work that different people could do in parallel. If the task is already atomic, say so and change nothing.

## Please perform the following steps

1. **Read the task**: use get_task to read the task and its descriptionContent, and get_project for project context.
2. **Identify outcomes**: list the independent, verifiable outcomes hidden inside the task. Each outcome becomes one atomic task with one responsibility and one reason to change.
3. **Create the new tasks**: for each outcome call create_task with a complete task file body using the template (Goal, Context, Scope in/out, Acceptance criteria, Implementation notes, Risks and open questions, Verification). Tags must be existing tag IDs, so list_tags first and create_tag for missing ones.
4. **Narrow the original task**: keep exactly one outcome in the original task and rewrite its description with update_task, so no work is duplicated between the original and the new tasks.
5. **Express the order**: dependencies live in planning views. Reuse an existing view with list_dependency_views or create one with create_dependency_view, add the tasks with add_task_to_dependency_view, and connect them with add_dependency_view_edge. Every edge needs a description that explains why the dependency exists.
6. **Arrange and analyze**: run layout_dependency_view (horizontal or vertical) and analyze_dependency_view to confirm the order and find ready versus blocked work.
7. **Report the split**: the tasks that were created, how the original task was narrowed, and the edges with their reasons.

## Output Format

### Created Tasks
- Task title (priority, tags) — outcome

### Updated Original
- Task title — narrowed outcome

### Dependency Edges
- From → To — reason

### Planning View
- Name and what is ready now`,
        },
      },
    ],
  };
}

/**
 * Get Prompt by name
 */
export function getPromptByName(name: string, args?: Record<string, string>): GetPromptResult | null {
  switch (name) {
    case 'suggest-tasks':
      return getRecommendNextTasksPrompt(args?.projectId, args?.limit);
    case 'auto-prioritize':
      return getAutoPrioritizePrompt(args?.projectId);
    case 'add-task-details':
      return getEnhanceTaskDetailsPrompt(args?.taskId || '');
    case 'quick-capture':
      return getQuickCapturePrompt(args?.idea || '', args?.projectId);
    case 'open-web-ui':
      return getOpenWebUIPrompt(args?.port);
    case 'build-planning-view':
      return getBuildPlanningViewPrompt(args?.projectId, args?.focus);
    case 'refine-planning-view':
      return getRefinePlanningViewPrompt(args?.projectId, args?.viewId);
    case 'start-from-template':
      return getStartFromTemplatePrompt(args?.templateName, args?.projectName);
    case 'split-task':
      return getSplitTaskPrompt(args?.projectId, args?.taskId);
    default:
      return null;
  }
}

/**
 * Get all available Prompts
 */
export function getAllPrompts(): Prompt[] {
  return projectPrompts;
}
