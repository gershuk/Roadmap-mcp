import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getItem, setItem, STORAGE_KEYS } from './utils/storage.js';
import { useProjectEvents } from './utils/realtime.js';
import TagBadge from './components/TagBadge.js';
import TagFilter from './components/TagFilter.js';
import TagSelector from './components/TagSelector.js';
import DependencyViewsPanel from './components/DependencyViewsPanel.js';
import SelectMenu, { type SelectMenuItem } from './components/SelectMenu.js';
import TagManagerModal from './components/modals/TagManagerModal.js';

interface Project {
  id: string;
  name: string;
  description?: string;
  projectType: string;
  status: string;
  updatedAt: string;
}

interface ProjectSummary {
  project: Project;
  taskCount: number;
  dependencyViewCount?: number;
}

interface GraphSummary {
  id: string;
  name: string;
  description: string;
  dimension: string | null;
  revision: number;
  nodeCount?: number;
}

interface ProjectTemplateListItem {
  name: string;
  source: 'builtin' | 'user';
  displayName: string;
  description: string;
  projectType: string;
  taskCount: number;
  tagCount: number;
}

interface ProjectTemplateDetail {
  name: string;
  source: 'builtin' | 'user';
  description: string;
  projectType: string;
  tasks: Array<{ title: string; description: string; priority: string; tags: string[] }>;
  tags: Array<{ name: string; color: string }>;
}

interface Task {
  id: string;
  title: string;
  status: string;
  priority: string;
  description?: string;
  summary?: string;
  dueDate?: string;
  assignee?: string;
  tags: string[];
}

interface Tag {
  id: string;
  name: string;
  color: string;
  description?: string;
  createdAt?: string;
  taskCount?: number;
}

const PRIORITY_MENU_ITEMS: SelectMenuItem[] = [
  { value: 'critical', label: 'Critical', color: '#dc2626' },
  { value: 'high', label: 'High', color: '#d97706' },
  { value: 'medium', label: 'Medium', color: '#3b82f6' },
  { value: 'low', label: 'Low', color: '#10b981' },
];

const STATUS_MENU_ITEMS: SelectMenuItem[] = [
  { value: 'todo', label: 'TODO', color: '#94a3b8' },
  { value: 'in-progress', label: 'In Progress', color: '#3b82f6' },
  { value: 'review', label: 'Review', color: '#f59e0b' },
  { value: 'done', label: 'Done', color: '#10b981' },
];

type CardMode = 'compact' | 'detailed';
type StatusFilter = 'all' | 'active' | 'completed';
type TaskStatus = 'todo' | 'in-progress' | 'review' | 'done';
type TaskPriority = 'critical' | 'high' | 'medium' | 'low';
type WorkspaceMode = 'kanban' | 'dependency';

interface CreateTaskInput {
  projectId: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate?: string;
  assignee?: string;
  tags: string[];
}

function normalizeStatus(status: string): TaskStatus {
  const normalized = status.replace('_', '-');
  if (normalized === 'todo' || normalized === 'in-progress' || normalized === 'review' || normalized === 'done') {
    return normalized;
  }
  return 'todo';
}

const STATUS_CONFIG: Record<string, { label: string; color: string; bgColor: string }> = {
  todo: { label: 'TODO', color: 'text-slate-600', bgColor: 'bg-slate-100' },
  'in-progress': { label: 'In Progress', color: 'text-blue-600', bgColor: 'bg-blue-50' },
  review: { label: 'Review', color: 'text-amber-600', bgColor: 'bg-amber-50' },
  done: { label: 'Done', color: 'text-emerald-600', bgColor: 'bg-emerald-50' },
};

const PRIORITY_CONFIG: Record<string, { label: string; color: string; bgColor: string }> = {
  critical: { label: 'Critical', color: 'text-rose-700', bgColor: 'bg-rose-100' },
  high: { label: 'High', color: 'text-amber-700', bgColor: 'bg-amber-100' },
  medium: { label: 'Medium', color: 'text-blue-600', bgColor: 'bg-blue-50' },
  low: { label: 'Low', color: 'text-emerald-600', bgColor: 'bg-emerald-50' },
};

const KANBAN_COLUMNS: TaskStatus[] = ['todo', 'in-progress', 'review', 'done'];

const FolderToggleIcon: React.FC = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="h-4 w-4"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
  </svg>
);

const GraphToggleIcon: React.FC = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="h-4 w-4"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="5" cy="12" r="2" />
    <circle cx="19" cy="6" r="2" />
    <circle cx="19" cy="18" r="2" />
    <path d="M7 11l10-4M7 13l10 4" />
  </svg>
);

const App: React.FC = () => {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [tasks, setTasks] = useState<{ task: Task; project: Project }[]>([]);
  const [cardMode, setCardMode] = useState<CardMode>('compact');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('kanban');
  const [graphViews, setGraphViews] = useState<GraphSummary[]>([]);
  const [graphPickerTaskId, setGraphPickerTaskId] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [draggedTask, setDraggedTask] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [isCreateProjectOpen, setIsCreateProjectOpen] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [taskFormError, setTaskFormError] = useState('');
  const [newTaskForm, setNewTaskForm] = useState({
    title: '',
    description: '',
    priority: 'medium' as 'critical' | 'high' | 'medium' | 'low',
    dueDate: '',
    showDueDate: false,
    assignee: '',
    tags: [] as string[],
  });
  const [isCreateTaskModalOpen, setIsCreateTaskModalOpen] = useState(false);
  const [createTaskStatus, setCreateTaskStatus] = useState<TaskStatus>('todo');
  const [newProject, setNewProject] = useState({
    name: '',
    description: '',
    projectType: 'roadmap' as 'roadmap' | 'skill-tree' | 'kanban',
    startDate: new Date().toISOString().split('T')[0],
    targetDate: '',
  });
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [importStatus, setImportStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [isTagManagerOpen, setIsTagManagerOpen] = useState(false);
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [editingProject, setEditingProject] = useState<{
    id: string;
    name: string;
    description: string;
    projectType: 'roadmap' | 'skill-tree' | 'kanban';
    status: 'active' | 'completed' | 'archived';
    startDate: string;
    targetDate: string;
  } | null>(null);
  const [isTemplatesOpen, setIsTemplatesOpen] = useState(false);
  const [projectTemplates, setProjectTemplates] = useState<ProjectTemplateListItem[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [expandedTemplateName, setExpandedTemplateName] = useState<string | null>(null);
  const [templateDetails, setTemplateDetails] = useState<Record<string, ProjectTemplateDetail>>({});
  const [applyTemplateName, setApplyTemplateName] = useState<string | null>(null);
  const [applyTemplateForm, setApplyTemplateForm] = useState({
    projectName: '',
    description: '',
    startDate: new Date().toISOString().split('T')[0],
    targetDate: '',
  });
  const [saveTemplateForm, setSaveTemplateForm] = useState({ templateName: '', description: '' });
  const [templateError, setTemplateError] = useState('');
  const [isTemplateBusy, setIsTemplateBusy] = useState(false);
  const [isProjectSidebarCollapsed, setIsProjectSidebarCollapsed] = useState(
    () => getItem<boolean>(STORAGE_KEYS.PROJECT_SIDEBAR_COLLAPSED) ?? false
  );
  const [isGraphListCollapsed, setIsGraphListCollapsed] = useState(() => getItem<boolean>(STORAGE_KEYS.GRAPH_SIDEBAR_COLLAPSED) ?? false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tasksRequestIdRef = useRef(0);
  const tagsRequestIdRef = useRef(0);
  const graphViewsRequestIdRef = useRef(0);

  const resetNewTaskForm = () => {
    setNewTaskForm({
      title: '',
      description: '',
      priority: 'medium',
      dueDate: '',
      showDueDate: false,
      assignee: '',
      tags: [],
    });
  };

  // Load persisted state on mount
  useEffect(() => {
    const savedProjectId = getItem<string>(STORAGE_KEYS.SELECTED_PROJECT_ID);
    if (savedProjectId) {
      setSelectedProject(savedProjectId);
    }

    const savedViewPreferences = getItem<{ cardMode?: CardMode; workspaceMode?: WorkspaceMode }>(STORAGE_KEYS.VIEW_PREFERENCES);
    if (savedViewPreferences?.cardMode) {
      setCardMode(savedViewPreferences.cardMode);
    }
    if (savedViewPreferences?.workspaceMode) {
      setWorkspaceMode(savedViewPreferences.workspaceMode);
    }
  }, []);

  // Persist selected project when it changes
  useEffect(() => {
    if (selectedProject !== null) {
      setItem(STORAGE_KEYS.SELECTED_PROJECT_ID, selectedProject);
    } else {
      // Clear storage when "All Projects" is selected
      setItem(STORAGE_KEYS.SELECTED_PROJECT_ID, null);
    }
  }, [selectedProject]);

  useEffect(() => {
    setGraphPickerTaskId(null);
    setIsEditModalOpen(false);
    setEditingTask(null);
  }, [selectedProject]);

  // Persist view preferences when they change (debounced)
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      setItem(STORAGE_KEYS.VIEW_PREFERENCES, { cardMode, workspaceMode });
    }, 500);

    return () => clearTimeout(timeoutId);
  }, [cardMode, workspaceMode]);

  useEffect(() => {
    setItem(STORAGE_KEYS.PROJECT_SIDEBAR_COLLAPSED, isProjectSidebarCollapsed);
  }, [isProjectSidebarCollapsed]);

  useEffect(() => {
    setItem(STORAGE_KEYS.GRAPH_SIDEBAR_COLLAPSED, isGraphListCollapsed);
  }, [isGraphListCollapsed]);

  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);

  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const handleChange = () => setIsDesktop(query.matches);
    handleChange();
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, []);

  const isSidebarCollapsed = isProjectSidebarCollapsed;
  const wasDesktopRef = useRef(isDesktop);

  const isGraphListCollapsedEffective = isGraphListCollapsed;
  const showGraphsToggle = workspaceMode === 'dependency' && Boolean(selectedProject) && isGraphListCollapsedEffective;
  const overlayToggleCount = (isSidebarCollapsed ? 1 : 0) + (showGraphsToggle ? 1 : 0);

  // When the workspace switches from desktop to a narrow layout, bring the graph canvas into view
  useEffect(() => {
    const wasDesktop = wasDesktopRef.current;
    wasDesktopRef.current = isDesktop;

    if (!wasDesktop || isDesktop || workspaceMode !== 'dependency' || !selectedProject) {
      return;
    }

    const timer = window.setTimeout(() => {
      document.querySelector('main .roadmap-graph')?.scrollIntoView({ block: 'start' });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [isDesktop, workspaceMode, selectedProject]);

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/projects');
      setProjects((await res.json()) as ProjectSummary[]);
    } catch (error) {
      console.error('Failed to load projects', error);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const loadTasks = useCallback(async () => {
    const params = new URLSearchParams();
    if (selectedProject) {
      params.append('projectId', selectedProject);
    }
    if (workspaceMode === 'dependency' || statusFilter === 'all' || statusFilter === 'completed') {
      params.append('includeCompleted', 'true');
    }
    const queryString = params.toString();
    const url = `/api/tasks${queryString ? `?${queryString}` : ''}`;

    tasksRequestIdRef.current += 1;
    const requestId = tasksRequestIdRef.current;

    try {
      const res = await fetch(url);
      const data = (await res.json()) as { task: Task; project: Project }[];
      if (requestId !== tasksRequestIdRef.current) {
        return;
      }

      const normalized = data.map((item) => ({
        ...item,
        task: {
          ...item.task,
          status: normalizeStatus(item.task.status),
          tags: item.task.tags || [],
        },
      }));
      setTasks(normalized);
    } catch (error) {
      console.error('Failed to load tasks', error);
    }
  }, [selectedProject, statusFilter, workspaceMode]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const loadTags = useCallback(async () => {
    if (!selectedProject) {
      tagsRequestIdRef.current += 1;
      setTags([]);
      setSelectedTagIds([]);
      return;
    }

    tagsRequestIdRef.current += 1;
    const requestId = tagsRequestIdRef.current;

    try {
      const res = await fetch(`/api/projects/${selectedProject}/tags`);
      const data = (await res.json()) as { success: boolean; data: Tag[] };
      if (requestId !== tagsRequestIdRef.current) {
        return;
      }

      if (data.success) {
        setTags(data.data);
      }
    } catch (error) {
      console.error('Failed to load tags', error);
    }
  }, [selectedProject]);

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  useEffect(() => {
    const handleGlobalSearchShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') {
        return;
      }

      event.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };

    window.addEventListener('keydown', handleGlobalSearchShortcut);
    return () => window.removeEventListener('keydown', handleGlobalSearchShortcut);
  }, []);

  const tagsWithTaskCounts = useMemo(() => {
    if (!selectedProject) {
      return tags;
    }

    const taskTagCounts = new Map<string, number>();
    tasks
      .filter(({ project }) => project.id === selectedProject)
      .forEach(({ task }) => {
        (task.tags || []).forEach((id) => {
          taskTagCounts.set(id, (taskTagCounts.get(id) ?? 0) + 1);
        });
      });

    return tags.map((tag) => ({
      ...tag,
      taskCount: taskTagCounts.get(tag.id) ?? 0,
    }));
  }, [selectedProject, tags, tasks]);

  const loadGraphViews = useCallback(async () => {
    if (!selectedProject) {
      graphViewsRequestIdRef.current += 1;
      setGraphViews([]);
      setGraphPickerTaskId(null);
      return;
    }

    graphViewsRequestIdRef.current += 1;
    const requestId = graphViewsRequestIdRef.current;

    try {
      const res = await fetch(`/api/projects/${selectedProject}/dependency-views`);
      const payload = (await res.json()) as { success: boolean; data: GraphSummary[] };
      if (requestId !== graphViewsRequestIdRef.current) {
        return;
      }

      if (payload.success) {
        setGraphViews(payload.data);
      }
    } catch (error) {
      console.error('Failed to load dependency views', error);
    }
  }, [selectedProject]);

  useEffect(() => {
    void loadGraphViews();
  }, [loadGraphViews]);

  const [graphRefreshTick, setGraphRefreshTick] = useState(0);

  const refreshProjectData = useCallback(() => {
    void loadProjects();
    void loadTasks();
    void loadTags();
    void loadGraphViews();
    setGraphRefreshTick((tick) => tick + 1);
  }, [loadProjects, loadTasks, loadTags, loadGraphViews]);

  const realtimeStatus = useProjectEvents(selectedProject, refreshProjectData);

  const filteredTasks = useMemo(
    () =>
      tasks.filter(({ task }) => {
        if (statusFilter === 'completed') {
          if (normalizeStatus(task.status) !== 'done') return false;
        }
        if (statusFilter === 'active') {
          if (normalizeStatus(task.status) === 'done') return false;
        }
        if (selectedTagIds.length > 0) {
          if (!task.tags || !selectedTagIds.every((id) => task.tags.includes(id))) {
            return false;
          }
        }
        const assigneeValue = (task.assignee ?? '').toLowerCase();
        if (searchKeyword.trim()) {
          const keyword = searchKeyword.toLowerCase();
          const matchTitle = task.title.toLowerCase().includes(keyword);
          const matchSummary = task.summary?.toLowerCase().includes(keyword) ?? false;
          const matchAssignee = assigneeValue.includes(keyword);
          if (!matchTitle && !matchSummary && !matchAssignee) return false;
        }
        if (assigneeFilter.trim()) {
          if (!assigneeValue.includes(assigneeFilter.trim().toLowerCase())) return false;
        }
        return true;
      }),
    [tasks, statusFilter, selectedTagIds, searchKeyword, assigneeFilter]
  );

  const visibleTaskIds = useMemo(() => filteredTasks.map(({ task }) => task.id), [filteredTasks]);

  const handleTagsChange = (newTags: Tag[]) => {
    setTags(newTags);
    const tagIds = new Set(newTags.map((t) => t.id));
    setTasks((prev) =>
      prev.map((item) => ({
        ...item,
        task: {
          ...item.task,
          tags: (item.task.tags || []).filter((id) => tagIds.has(id)),
        },
      }))
    );
  };

  const handleAddTaskToGraph = async (taskId: string, projectId: string, graphId: string): Promise<void> => {
    try {
      const response = await fetch(`/api/projects/${projectId}/dependency-views/${graphId}/nodes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Failed to add task to graph');
      }

      setGraphPickerTaskId(null);
      if (selectedProject === projectId) {
        const viewsResponse = await fetch(`/api/projects/${projectId}/dependency-views`);
        const viewsPayload = await viewsResponse.json();
        if (viewsPayload.success) {
          setGraphViews(viewsPayload.data as GraphSummary[]);
        }
      }
    } catch (error) {
      console.error('Failed to add task to graph:', error);
    }
  };

  const handleEditTask = async (task: Task) => {
    const projectId = tasks.find((item) => item.task.id === task.id)?.project.id ?? selectedProject;
    let descriptionContent = task.description ?? '';

    if (projectId) {
      try {
        const res = await fetch(`/api/projects/${projectId}/tasks/${task.id}/description`);
        const payload = (await res.json()) as { success?: boolean; data?: { content: string } };
        if (payload.success && payload.data) {
          descriptionContent = payload.data.content;
        }
      } catch (error) {
        console.error('Failed to load task description', error);
      }
    }

    setEditingTask({ ...task, description: descriptionContent });
    setIsEditModalOpen(true);
  };

  const handleSaveTask = async () => {
    if (!editingTask) return;

    try {
      const response = await fetch(`/api/tasks`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: tasks.find((t) => t.task.id === editingTask.id)?.project.id,
          taskId: editingTask.id,
          title: editingTask.title,
          description: editingTask.description,
          status: normalizeStatus(editingTask.status),
          priority: editingTask.priority,
          tags: editingTask.tags,
          dueDate: editingTask.dueDate,
          assignee: editingTask.assignee ?? null,
        }),
      });

      if (response.ok) {
        const payload = (await response.json()) as { success?: boolean; data?: Task };
        const savedTask = payload.success && payload.data ? payload.data : null;

        setTasks((prev) =>
          prev.map((t) =>
            t.task.id === editingTask.id
              ? {
                  ...t,
                  task: {
                    ...editingTask,
                    ...(savedTask ?? {}),
                    status: normalizeStatus((savedTask ?? editingTask).status),
                  },
                }
              : t
          )
        );
        setIsEditModalOpen(false);
        setEditingTask(null);
      }
    } catch (error) {
      console.error('Failed to save task:', error);
    }
  };

  const handleDeleteTask = async (taskId: string, projectId: string) => {
    if (!confirm('Are you sure you want to delete this task?')) return;

    try {
      const response = await fetch(`/api/tasks?projectId=${projectId}&taskId=${taskId}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setTasks((prev) => prev.filter((t) => t.task.id !== taskId));
        setProjects((prev) => prev.map((p) => (p.project.id === projectId ? { ...p, taskCount: p.taskCount - 1 } : p)));
      }
    } catch (error) {
      console.error('Failed to delete task:', error);
    }
  };

  const deleteTaskById = useCallback(
    async (taskId: string): Promise<boolean> => {
      const target = tasks.find((item) => item.task.id === taskId);
      if (!target) {
        return false;
      }

      try {
        const response = await fetch(`/api/tasks?projectId=${target.project.id}&taskId=${taskId}`, {
          method: 'DELETE',
        });

        if (!response.ok) {
          return false;
        }

        setTasks((prev) => prev.filter((item) => item.task.id !== taskId));
        setProjects((prev) =>
          prev.map((project) => (project.project.id === target.project.id ? { ...project, taskCount: project.taskCount - 1 } : project))
        );
        return true;
      } catch (error) {
        console.error('Failed to delete task:', error);
        return false;
      }
    },
    [tasks]
  );

  const updateTaskFields = useCallback(
    async (
      taskId: string,
      patch: {
        title?: string;
        description?: string;
        status?: string;
        priority?: string;
        tags?: string[];
        dueDate?: string | null;
        assignee?: string | null;
      }
    ): Promise<boolean> => {
      const target = tasks.find((item) => item.task.id === taskId);
      if (!target) {
        return false;
      }

      try {
        const response = await fetch('/api/tasks', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: target.project.id,
            taskId,
            ...patch,
          }),
        });

        if (!response.ok) {
          return false;
        }

        const payload = (await response.json()) as { success?: boolean; data?: Task };
        if (!payload.success || !payload.data) {
          return false;
        }

        const savedTask = payload.data;
        setTasks((prev) =>
          prev.map((item) =>
            item.task.id === taskId ? { ...item, task: { ...item.task, ...savedTask, status: normalizeStatus(savedTask.status) } } : item
          )
        );
        return true;
      } catch (error) {
        console.error('Failed to update task:', error);
        return false;
      }
    },
    [tasks]
  );

  const createTagForProject = useCallback(
    async (name: string): Promise<Tag | null> => {
      const projectId = selectedProject;
      if (!projectId) {
        return null;
      }

      try {
        const response = await fetch(`/api/projects/${projectId}/tags`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name }),
        });

        if (!response.ok) {
          return null;
        }

        const payload = (await response.json()) as { success?: boolean; data?: Tag };
        if (!payload.success || !payload.data) {
          return null;
        }

        const createdTag = payload.data;
        setTags((prev) => (prev.some((tag) => tag.id === createdTag.id) ? prev : [...prev, createdTag]));
        return createdTag;
      } catch (error) {
        console.error('Failed to create tag:', error);
        return null;
      }
    },
    [selectedProject]
  );

  const handleDeleteProject = async (projectId: string) => {
    if (!confirm('Are you sure you want to delete this project? All tasks will be deleted.')) return;

    try {
      const response = await fetch(`/api/projects?projectId=${projectId}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setProjects((prev) => prev.filter((p) => p.project.id !== projectId));
        if (selectedProject === projectId) {
          setSelectedProject(null);
        }
        setTasks((prev) => prev.filter((t) => t.project.id !== projectId));
      }
    } catch (error) {
      console.error('Failed to delete project:', error);
    }
  };

  const handleExport = async () => {
    try {
      const response = await fetch('/api/backup');
      if (!response.ok) {
        throw new Error('Export failed');
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      const date = new Date().toISOString().split('T')[0];
      a.href = url;
      a.download = `roadmap-mcp-backup-${date}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (error) {
      alert('Export failed: ' + (error instanceof Error ? error.message : 'Unknown error'));
    }
  };

  const handleImport = async (file: File) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text);

      const response = await fetch('/api/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        throw new Error('Import failed');
      }

      const result = await response.json();
      if (result.success) {
        setImportStatus({ type: 'success', message: `Successfully imported ${result.imported} projects` });
        window.location.reload();
      } else {
        setImportStatus({ type: 'error', message: `Import completed with ${result.errors} errors` });
      }
    } catch (error) {
      setImportStatus({ type: 'error', message: 'Import failed: ' + (error instanceof Error ? error.message : 'Invalid file') });
    }
  };

  const handleDragOverFile = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      setIsDraggingFile(true);
    }
  };

  const handleDragLeaveFile = (e: React.DragEvent) => {
    if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) {
      return;
    }
    setIsDraggingFile(false);
  };

  const handleDropFile = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);

    const files = e.dataTransfer.files;
    if (files.length > 0) {
      const file = files[0];
      if (file.type === 'application/json' || file.name.endsWith('.json')) {
        await handleImport(file);
      } else {
        setImportStatus({ type: 'error', message: 'Please drop a JSON backup file' });
      }
    }
  };

  const handleCreateProject = async () => {
    try {
      const response = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newProject),
      });

      if (response.ok) {
        const result = await response.json();
        if (result.success) {
          setProjects((prev) => [
            ...prev,
            {
              project: result.data,
              taskCount: 0,
            },
          ]);
          setIsCreateProjectOpen(false);
          setNewProject({
            name: '',
            description: '',
            projectType: 'roadmap',
            startDate: new Date().toISOString().split('T')[0],
            targetDate: '',
          });
        }
      }
    } catch (error) {
      console.error('Failed to create project:', error);
    }
  };

  const openEditProject = (project: Project) => {
    setEditingProject({
      id: project.id,
      name: project.name,
      description: project.description ?? '',
      projectType: (project.projectType as 'roadmap' | 'skill-tree' | 'kanban') ?? 'roadmap',
      status: (project.status as 'active' | 'completed' | 'archived') ?? 'active',
      startDate: '',
      targetDate: '',
    });

    void (async () => {
      try {
        const res = await fetch(`/api/projects/${project.id}`);
        if (!res.ok) {
          return;
        }
        const data = (await res.json()) as { project?: { startDate?: string; targetDate?: string } };
        setEditingProject((current) =>
          current && current.id === project.id
            ? {
                ...current,
                startDate: data.project?.startDate ?? current.startDate,
                targetDate: data.project?.targetDate ?? current.targetDate,
              }
            : current
        );
      } catch (error) {
        console.error('Failed to load project details', error);
      }
    })();
  };

  const handleUpdateProject = async () => {
    if (!editingProject) {
      return;
    }

    const name = editingProject.name.trim();
    if (!name) {
      return;
    }

    try {
      const response = await fetch('/api/projects', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: editingProject.id,
          name,
          description: editingProject.description,
          projectType: editingProject.projectType,
          status: editingProject.status,
          ...(editingProject.startDate ? { startDate: editingProject.startDate } : {}),
          ...(editingProject.targetDate ? { targetDate: editingProject.targetDate } : {}),
        }),
      });

      if (!response.ok) {
        return;
      }

      const result = (await response.json()) as { success?: boolean; data?: { project?: Project } };
      const updated = result.data?.project;
      if (result.success && updated) {
        setProjects((prev) =>
          prev.map((item) => (item.project.id === updated.id ? { ...item, project: { ...item.project, ...updated } } : item))
        );
        setTasks((prev) =>
          prev.map((item) => (item.project.id === updated.id ? { ...item, project: { ...item.project, ...updated } } : item))
        );
        setEditingProject(null);
      }
    } catch (error) {
      console.error('Failed to update project:', error);
    }
  };

  const loadProjectTemplates = useCallback(async () => {
    setTemplatesLoading(true);
    setTemplateError('');
    try {
      const res = await fetch('/api/project-templates');
      const payload = (await res.json()) as { success?: boolean; data?: ProjectTemplateListItem[]; error?: string };
      if (payload.success && Array.isArray(payload.data)) {
        setProjectTemplates(payload.data);
      } else {
        setTemplateError(payload.error ?? 'Failed to load templates');
      }
    } catch (error) {
      console.error('Failed to load project templates', error);
      setTemplateError('Failed to load templates');
    } finally {
      setTemplatesLoading(false);
    }
  }, []);

  const toggleTemplateDetails = async (name: string) => {
    if (expandedTemplateName === name) {
      setExpandedTemplateName(null);
      return;
    }

    setExpandedTemplateName(name);
    if (templateDetails[name]) {
      return;
    }

    try {
      const res = await fetch(`/api/project-templates/${encodeURIComponent(name)}`);
      const payload = (await res.json()) as { success?: boolean; data?: ProjectTemplateDetail; error?: string };
      if (payload.success && payload.data) {
        setTemplateDetails((prev) => ({ ...prev, [name]: payload.data as ProjectTemplateDetail }));
      } else {
        setTemplateError(payload.error ?? 'Failed to load template');
      }
    } catch (error) {
      console.error('Failed to load template details', error);
      setTemplateError('Failed to load template');
    }
  };

  const startApplyTemplate = (template: ProjectTemplateListItem) => {
    setApplyTemplateName(template.name);
    setApplyTemplateForm({
      projectName: template.displayName || template.name,
      description: template.description ?? '',
      startDate: new Date().toISOString().split('T')[0],
      targetDate: '',
    });
    setTemplateError('');
  };

  const handleApplyTemplate = async () => {
    if (!applyTemplateName) {
      return;
    }

    const projectName = applyTemplateForm.projectName.trim();
    if (!projectName) {
      setTemplateError('Project name is required.');
      return;
    }

    setIsTemplateBusy(true);
    setTemplateError('');
    try {
      const res = await fetch(`/api/project-templates/${encodeURIComponent(applyTemplateName)}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName,
          description: applyTemplateForm.description,
          startDate: applyTemplateForm.startDate || undefined,
          targetDate: applyTemplateForm.targetDate || undefined,
        }),
      });
      const payload = (await res.json()) as { success?: boolean; data?: { projectId?: string }; error?: string };
      if (!res.ok || !payload.success) {
        setTemplateError(payload.error ?? 'Failed to apply template');
        return;
      }

      await loadProjects();
      if (payload.data?.projectId) {
        setSelectedProject(payload.data.projectId);
      }
      setApplyTemplateName(null);
    } catch (error) {
      console.error('Failed to apply template', error);
      setTemplateError('Failed to apply template');
    } finally {
      setIsTemplateBusy(false);
    }
  };

  const handleSaveProjectAsTemplate = async () => {
    if (!selectedProject) {
      return;
    }

    setIsTemplateBusy(true);
    setTemplateError('');
    try {
      const res = await fetch('/api/project-templates/save-from-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: selectedProject,
          templateName: saveTemplateForm.templateName.trim() || undefined,
          description: saveTemplateForm.description.trim() || undefined,
        }),
      });
      const payload = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !payload.success) {
        setTemplateError(payload.error ?? 'Failed to save template');
        return;
      }

      setSaveTemplateForm({ templateName: '', description: '' });
      await loadProjectTemplates();
    } catch (error) {
      console.error('Failed to save project as template', error);
      setTemplateError('Failed to save template');
    } finally {
      setIsTemplateBusy(false);
    }
  };

  const handleDeleteProjectTemplate = async (name: string) => {
    if (!window.confirm(`Delete template "${name}"?`)) {
      return;
    }

    setTemplateError('');
    try {
      const res = await fetch(`/api/project-templates/${encodeURIComponent(name)}`, { method: 'DELETE' });
      const payload = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !payload.success) {
        setTemplateError(payload.error ?? 'Failed to delete template');
        return;
      }

      setTemplateDetails((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
      if (expandedTemplateName === name) {
        setExpandedTemplateName(null);
      }
      if (applyTemplateName === name) {
        setApplyTemplateName(null);
      }
      await loadProjectTemplates();
    } catch (error) {
      console.error('Failed to delete template', error);
      setTemplateError('Failed to delete template');
    }
  };

  const createTaskForProject = async ({
    projectId,
    title,
    description,
    status,
    priority,
    dueDate,
    assignee,
    tags,
  }: CreateTaskInput): Promise<Task | null> => {
    const response = await fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId,
        title,
        description,
        status: normalizeStatus(status),
        priority,
        dueDate,
        assignee: assignee || undefined,
        tags,
      }),
    });

    if (!response.ok) {
      throw new Error('Failed to create task.');
    }

    const result = (await response.json()) as { success?: boolean; data?: Task };
    if (!result.success || !result.data) {
      throw new Error('Failed to create task.');
    }

    const normalizedTask: Task = {
      ...result.data,
      status: normalizeStatus(result.data.status),
      tags: result.data.tags || [],
    };
    const project = projects.find((item) => item.project.id === projectId)?.project;

    if (!project) {
      throw new Error('Project not found for the new task.');
    }

    setTasks((prev) => [...prev, { task: normalizedTask, project }]);
    setProjects((prev) => prev.map((item) => (item.project.id === projectId ? { ...item, taskCount: item.taskCount + 1 } : item)));

    return normalizedTask;
  };

  const updateTaskStatus = async (taskId: string, newStatus: TaskStatus): Promise<boolean> => {
    const taskItem = tasks.find((item) => item.task.id === taskId);
    const normalizedStatus = normalizeStatus(newStatus);
    if (!taskItem || normalizeStatus(taskItem.task.status) === normalizedStatus) {
      return true;
    }

    try {
      const response = await fetch('/api/tasks', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: taskItem.project.id,
          taskId,
          status: normalizedStatus,
        }),
      });

      if (!response.ok) {
        return false;
      }

      setTasks((prev) =>
        prev.map((item) => (item.task.id === taskId ? { ...item, task: { ...item.task, status: normalizedStatus } } : item))
      );
      return true;
    } catch (error) {
      console.error('Failed to update task status:', error);
      return false;
    }
  };

  const handleCreateTask = async () => {
    const title = newTaskForm.title.trim();
    if (!title) {
      setTaskFormError('Title is required.');
      return;
    }
    if (title.length < 3) {
      setTaskFormError('Title must be at least 3 characters.');
      return;
    }
    if (title.length > 120) {
      setTaskFormError('Title must be 120 characters or fewer.');
      return;
    }

    const targetProjectId = selectedProject;
    if (!targetProjectId) {
      setTaskFormError('Please select a project from the left sidebar before adding a task.');
      return;
    }

    try {
      await createTaskForProject({
        projectId: targetProjectId,
        title,
        description: newTaskForm.description,
        status: createTaskStatus,
        priority: newTaskForm.priority,
        dueDate: newTaskForm.dueDate || undefined,
        assignee: newTaskForm.assignee.trim() || undefined,
        tags: newTaskForm.tags,
      });
      resetNewTaskForm();
      setTaskFormError('');
      setIsCreateTaskModalOpen(false);
    } catch (error) {
      console.error('Failed to create task:', error);
      setTaskFormError('Failed to create task. Please try again.');
    }
  };

  const handleDragStart = (e: React.DragEvent, taskId: string) => {
    setDraggedTask(taskId);
    e.dataTransfer.setData('text/plain', taskId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, column: string) => {
    e.preventDefault();
    setDragOverColumn(column);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) {
      return;
    }
    setDragOverColumn(null);
  };

  const handleDrop = async (e: React.DragEvent, newStatus: string) => {
    e.preventDefault();
    setDragOverColumn(null);

    if (!draggedTask) return;

    const taskItem = tasks.find((t) => t.task.id === draggedTask);
    if (!taskItem || normalizeStatus(taskItem.task.status) === normalizeStatus(newStatus)) {
      setDraggedTask(null);
      return;
    }

    await updateTaskStatus(draggedTask, normalizeStatus(newStatus));
    setDraggedTask(null);
  };

  const getTasksByStatus = (status: TaskStatus) =>
    filteredTasks
      .filter(({ task }) => normalizeStatus(task.status) === status)
      .sort((a, b) => {
        const priorityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
        return priorityOrder[a.task.priority as keyof typeof priorityOrder] - priorityOrder[b.task.priority as keyof typeof priorityOrder];
      });

  const renderTaskCard = ({ task, project }: { task: Task; project: Project }) => {
    const priority = PRIORITY_CONFIG[task.priority] || PRIORITY_CONFIG.medium;
    const isDragging = draggedTask === task.id;

    return (
      <div
        key={task.id}
        draggable
        onDragStart={(e) => handleDragStart(e, task.id)}
        onDragEnd={() => setDraggedTask(null)}
        className={`bg-white rounded-2xl border border-slate-100/50 cursor-move transition-all duration-300 ease-out group flex flex-col ${
          isDragging
            ? 'shadow-2xl scale-105 border-emerald-400 rotate-1 z-10'
            : 'shadow-sm hover:shadow-lg hover:-translate-y-0.5 hover:border-emerald-100'
        } ${cardMode === 'compact' ? 'p-3' : 'p-5'}`}
      >
        <div className={`flex justify-between items-start mb-1`}>
          <span
            className={`text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded-lg ${priority.bgColor} ${priority.color} border border-current opacity-80`}
          >
            {priority.label}
          </span>
          <div
            className={`relative flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all ${cardMode === 'compact' ? 'scale-90' : ''}`}
          >
            {selectedProject === project.id && graphViews.length > 0 && (
              <>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setGraphPickerTaskId((current) => (current === task.id ? null : task.id));
                  }}
                  className={`text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded transition-all font-black ${cardMode === 'compact' ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-[11px]'}`}
                  title="Add to Graph"
                >
                  Graph
                </button>
                {graphPickerTaskId === task.id && (
                  <div className="absolute right-0 top-9 z-20 w-52 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                    <div className="px-2 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Add To Graph</div>
                    <div className="mt-1 space-y-1">
                      {graphViews.map((graph) => (
                        <button
                          key={graph.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleAddTaskToGraph(task.id, project.id, graph.id);
                          }}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-emerald-50"
                        >
                          <span className="truncate pr-2">{graph.name}</span>
                          <span className="text-[10px] text-slate-400">r{graph.revision}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                void handleEditTask(task);
              }}
              className={`text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 rounded transition-all ${cardMode === 'compact' ? 'p-1' : 'p-1.5'}`}
              title="Edit"
            >
              <svg className={cardMode === 'compact' ? 'w-3 h-3' : 'w-4 h-4'} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                />
              </svg>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleDeleteTask(task.id, project.id);
              }}
              className={`text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded transition-all ${cardMode === 'compact' ? 'p-1' : 'p-1.5'}`}
              title="Delete"
            >
              <svg className={cardMode === 'compact' ? 'w-3 h-3' : 'w-4 h-4'} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-4v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                />
              </svg>
            </button>
          </div>
        </div>
        <h3
          onClick={() => void handleEditTask(task)}
          className={`text-slate-800 font-bold cursor-pointer leading-tight hover:text-emerald-500 transition-colors line-clamp-2 ${cardMode === 'compact' ? 'text-sm' : 'text-base'}`}
        >
          {task.title}
        </h3>

        {cardMode === 'detailed' && task.tags && task.tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2 mb-0.5">
            {task.tags.map((tagId) => {
              const tag = tags.find((t) => t.id === tagId);
              return tag ? <TagBadge key={tagId} name={tag.name} color={tag.color} size="sm" className="rounded-lg font-bold" /> : null;
            })}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 mt-1 pt-1 border-t border-slate-50">
          <span className="text-[10px] text-slate-400 font-bold uppercase tracking-tighter truncate max-w-[100px]">{project.name}</span>
          <div className="flex items-center gap-2 min-w-0">
            {task.assignee && (
              <span className="text-[10px] text-slate-500 font-bold truncate max-w-[90px]" title={`Assignee: ${task.assignee}`}>
                🧑 {task.assignee}
              </span>
            )}
            {task.dueDate && (
              <div className="flex items-center gap-1 text-[10px] text-slate-400 font-bold">
                <span>📅</span>
                <span>{new Date(task.dueDate).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
              </div>
            )}
          </div>
        </div>

        {cardMode === 'detailed' && task.summary && (
          <p className="text-xs text-slate-500 line-clamp-2 mt-3 leading-relaxed bg-slate-50/50 p-2 rounded-lg border border-slate-100/50">
            {task.summary}
          </p>
        )}
      </div>
    );
  };

  const panelToggleOverlay =
    overlayToggleCount > 0 ? (
      <div className="absolute left-3 top-3 z-30 flex items-center gap-2">
        {isSidebarCollapsed && (
          <button
            type="button"
            onClick={() => setIsProjectSidebarCollapsed(false)}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-100 bg-white text-slate-500 shadow-sm transition-all hover:border-emerald-200 hover:text-emerald-800 hover:shadow-md"
            title="Show projects"
            aria-label="Show projects"
          >
            <FolderToggleIcon />
          </button>
        )}
        {showGraphsToggle && (
          <button
            type="button"
            onClick={() => setIsGraphListCollapsed(false)}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-100 bg-white text-slate-500 shadow-sm transition-all hover:border-emerald-200 hover:text-emerald-800 hover:shadow-md"
            title="Show graphs"
            aria-label="Show graphs"
          >
            <GraphToggleIcon />
          </button>
        )}
      </div>
    ) : null;

  return (
    <div className="flex min-h-[100dvh] flex-col bg-emerald-50/50 p-3 sm:p-6 lg:h-[100dvh] lg:overflow-hidden">
      <header className="mb-3 flex flex-col gap-3 sm:mb-5 lg:mb-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="shrink-0 leading-none">
          <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">
            Road<span className="text-emerald-500">map</span>
          </h1>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3 lg:flex-1 lg:justify-end">
          <span
            className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[10px] font-black uppercase tracking-widest ${
              realtimeStatus === 'live'
                ? 'bg-emerald-100 text-emerald-700'
                : realtimeStatus === 'polling'
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-slate-200/70 text-slate-500'
            }`}
            title="Project updates stream"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                realtimeStatus === 'live' ? 'bg-emerald-500' : realtimeStatus === 'polling' ? 'bg-amber-500' : 'bg-slate-400'
              }`}
            />
            {realtimeStatus === 'live' ? 'Live' : realtimeStatus === 'polling' ? 'Polling' : 'Connecting'}
          </span>
          <div className="flex bg-slate-200/50 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setWorkspaceMode('kanban')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                workspaceMode === 'kanban' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('dependency')}
              disabled={!selectedProject}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                workspaceMode === 'dependency' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              } disabled:cursor-not-allowed disabled:opacity-40`}
            >
              Graph
            </button>
          </div>
          <div className="flex bg-slate-200/50 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setCardMode('compact')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                cardMode === 'compact' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Compact
            </button>
            <button
              type="button"
              onClick={() => setCardMode('detailed')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                cardMode === 'detailed' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Detailed
            </button>
          </div>
          {tags.length > 0 && (
            <>
              <div className="hidden h-5 w-px bg-slate-300 lg:block" />
              <TagFilter tags={tagsWithTaskCounts} selectedTags={selectedTagIds} onChange={setSelectedTagIds} />
            </>
          )}
          <div className="hidden h-5 w-px bg-slate-300 lg:block" />
          <div className="flex bg-slate-200/50 rounded-xl p-1">
            {(['all', 'active', 'completed'] as StatusFilter[]).map((f) => (
              <button
                type="button"
                key={f}
                onClick={() => setStatusFilter(f)}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all capitalize ${
                  statusFilter === f ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="hidden h-5 w-px bg-slate-300 lg:block" />
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">🔍</span>
            <input
              ref={searchInputRef}
              type="text"
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              placeholder="Search..."
              className="pl-8 pr-3 py-1.5 text-sm bg-white/50 border border-transparent rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all w-36 shadow-inner sm:w-40"
            />
          </div>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">🧑</span>
            <input
              type="text"
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              placeholder="Assignee..."
              title="Filter tasks by assignee"
              className="pl-8 pr-3 py-1.5 text-sm bg-white/50 border border-transparent rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all w-32 shadow-inner sm:w-36"
            />
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-0 lg:flex-row">
        <aside
          className={`flex flex-shrink-0 flex-col overflow-hidden rounded-2xl bg-white/35 shadow-sm backdrop-blur-sm transition-all duration-300 lg:h-full lg:rounded-[28px] ${
            isSidebarCollapsed
              ? 'pointer-events-none mb-0 max-h-0 min-h-0 min-w-0 border-0 p-0 opacity-0 lg:mr-0 lg:w-0 lg:max-h-0 lg:min-h-0'
              : 'mb-4 min-h-[220px] border border-white/60 p-3 sm:p-4 lg:mb-0 lg:mr-6 lg:min-h-[240px] lg:w-60'
          }`}
        >
          <div className="mb-3 flex shrink-0 items-center justify-between gap-2 sm:mb-4 lg:mb-6">
            <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">Projects</h2>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => setIsProjectSidebarCollapsed(true)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/70 bg-white text-slate-500 hover:text-slate-800 hover:shadow-sm transition-all"
                title="Collapse project list"
                aria-label="Collapse project list"
              >
                ←
              </button>
              <button
                onClick={() => setIsCreateProjectOpen(true)}
                className="w-8 h-8 flex items-center justify-center bg-emerald-500 text-white rounded-full hover:bg-emerald-600 transition-all shadow-md shadow-emerald-500/20 active:scale-95"
                title="New Project"
              >
                <span className="text-lg">+</span>
              </button>
            </div>
          </div>
          <div className="min-h-[150px] max-h-[40vh] flex-1 overflow-y-auto pr-1 lg:max-h-none lg:min-h-[96px]">
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => setSelectedProject(null)}
                className={`w-full rounded-xl transition-all duration-300 ${!selectedProject ? 'bg-white shadow-md ring-1 ring-slate-100 text-slate-900 font-bold' : 'text-slate-500 hover:bg-white/50 hover:text-slate-800'} text-left px-4 py-3`}
              >
                <div className="flex items-center justify-between">
                  <span>All Projects</span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${!selectedProject ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}
                  >
                    {projects.reduce((sum, p) => sum + p.taskCount, 0)}
                  </span>
                </div>
              </button>
              {projects.map((p) => (
                <div key={p.project.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => setSelectedProject(p.project.id)}
                    className={`w-full rounded-xl transition-all duration-300 ${selectedProject === p.project.id ? 'bg-white shadow-md ring-1 ring-slate-100 text-slate-900 font-bold' : 'text-slate-500 hover:bg-white/50 hover:text-slate-800'} text-left px-4 py-3`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="truncate pr-12">{p.project.name}</span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-bold transition-opacity group-hover:opacity-0 ${selectedProject === p.project.id ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}
                      >
                        {p.taskCount}
                      </span>
                    </div>
                  </button>
                  <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-all">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditProject(p.project);
                      }}
                      className="p-1.5 text-slate-300 hover:text-emerald-500 transition-all"
                      title="Edit Project"
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteProject(p.project.id);
                      }}
                      className="p-1.5 text-slate-300 hover:text-red-500 transition-all"
                      title="Delete Project"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-3 grid max-h-[55%] min-h-[104px] grid-cols-2 gap-1.5 overflow-y-auto border-t border-slate-200/50 pt-3 sm:mt-4 lg:mt-4 lg:min-h-[88px] lg:grid-cols-1 lg:pt-4">
            <button
              type="button"
              onClick={() => setIsTagManagerOpen(true)}
              disabled={!selectedProject}
              className="w-full flex items-center gap-3 px-4 py-3 text-left text-slate-500 hover:bg-white/50 hover:text-slate-800 rounded-xl transition-all duration-300 group disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span className="text-lg group-hover:scale-125 transition-transform">🏷️</span>
              <span>Manage Tags</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsTemplatesOpen(true);
                setTemplateError('');
                setApplyTemplateName(null);
                void loadProjectTemplates();
              }}
              className="w-full flex items-center gap-3 px-4 py-3 text-left text-slate-500 hover:bg-white/50 hover:text-slate-800 rounded-xl transition-all duration-300 group"
            >
              <span className="text-lg group-hover:scale-125 transition-transform">📦</span>
              <span>Project Templates</span>
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="w-full flex items-center gap-3 px-4 py-3 text-left text-slate-500 hover:bg-white/50 hover:text-slate-800 rounded-xl transition-all duration-300"
              title="Export all data as JSON"
            >
              <span className="text-lg">📥</span>
              <span>Export Data</span>
            </button>
            <label className="w-full flex items-center gap-3 px-4 py-3 text-left text-slate-500 hover:bg-white/50 hover:text-slate-800 rounded-xl transition-all duration-300 cursor-pointer">
              <span className="text-lg">📤</span>
              <span>Import Data</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    handleImport(file);
                  }
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>
        </aside>

        <main
          className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${isDraggingFile ? 'ring-2 ring-blue-400 ring-dashed bg-blue-50/30' : ''}`}
          onDragOver={handleDragOverFile}
          onDragLeave={handleDragLeaveFile}
          onDrop={handleDropFile}
        >
          {isDraggingFile && (
            <div className="absolute inset-0 bg-blue-100/80 flex items-center justify-center z-50 rounded-xl">
              <div className="text-center">
                <div className="text-4xl mb-2">📁</div>
                <p className="text-lg font-medium text-blue-900">Drop backup file here</p>
                <p className="text-sm text-blue-600">JSON files only</p>
              </div>
            </div>
          )}
          {workspaceMode === 'kanban' && panelToggleOverlay}
          {importStatus && (
            <div
              className={`absolute top-4 right-4 px-4 py-3 rounded-lg shadow-lg z-50 transition-all ${
                importStatus.type === 'success' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
              }`}
            >
              {importStatus.message}
              <button onClick={() => setImportStatus(null)} className="ml-3 text-sm font-medium hover:opacity-70">
                ×
              </button>
            </div>
          )}
          {workspaceMode === 'kanban' ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div
                className={`mb-2 text-xs font-bold text-slate-400 sm:mb-4 ${overlayToggleCount > 0 ? 'flex min-h-[36px] items-center pl-14' : ''}`}
              >
                {filteredTasks.length} {filteredTasks.length === 1 ? 'Task' : 'Tasks'}
              </div>

              <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto sm:grid-cols-2 sm:gap-4 lg:grid-rows-2 xl:grid-cols-4 xl:grid-rows-1">
                {KANBAN_COLUMNS.map((column) => {
                  const columnTasks = getTasksByStatus(column);
                  const statusConfig = STATUS_CONFIG[column];
                  const isDragOver = dragOverColumn === column;
                  return (
                    <div
                      key={column}
                      className={`flex min-h-[240px] flex-col rounded-2xl p-3 transition-all duration-300 sm:p-4 lg:h-full lg:min-h-[160px] ${
                        isDragOver
                          ? 'bg-emerald-100/50 ring-2 ring-emerald-400 shadow-lg scale-[1.02]'
                          : 'bg-white/30 backdrop-blur-[2px] border border-white/50 shadow-sm'
                      }`}
                      onDragOver={(e) => handleDragOver(e, column)}
                      onDragLeave={handleDragLeave}
                      onDrop={(e) => handleDrop(e, column)}
                    >
                      <div className="mb-3 flex items-center justify-between px-1 sm:mb-4 lg:mb-6">
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-2 h-6 rounded-full ${statusConfig.bgColor.replace('bg-', 'bg-')}`}
                            style={{
                              backgroundColor: statusConfig.color.includes('blue')
                                ? '#3B82F6'
                                : statusConfig.color.includes('amber')
                                  ? '#F59E0B'
                                  : statusConfig.color.includes('emerald')
                                    ? '#10B981'
                                    : '#64748B',
                            }}
                          ></div>
                          <h3 className="font-bold text-slate-800 tracking-tight">{statusConfig.label}</h3>
                          <span className="text-[10px] font-bold bg-white/60 text-slate-500 px-2 py-0.5 rounded-full shadow-sm">
                            {columnTasks.length}
                          </span>
                        </div>
                        <button
                          onClick={() => {
                            setCreateTaskStatus(column);
                            setTaskFormError('');
                            setNewTaskForm({
                              title: '',
                              description: '',
                              priority: 'medium',
                              dueDate: '',
                              showDueDate: false,
                              assignee: '',
                              tags: [],
                            });
                            setIsCreateTaskModalOpen(true);
                          }}
                          className="w-8 h-8 flex items-center justify-center text-emerald-500 hover:text-emerald-600 hover:bg-white rounded-xl transition-all shadow-sm hover:shadow-md active:scale-90"
                        >
                          <span className="text-xl font-bold">+</span>
                        </button>
                      </div>

                      <div className="min-h-[80px] flex-1 overflow-y-auto pr-1 space-y-2 transition-all duration-300">
                        {columnTasks.map((taskItem, index) => (
                          <div key={taskItem.task.id} className="animate-fadeIn" style={{ animationDelay: `${index * 50}ms` }}>
                            {renderTaskCard(taskItem)}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <DependencyViewsPanel
              projectId={selectedProject}
              projectName={projects.find((project) => project.project.id === selectedProject)?.project.name}
              refreshTick={graphRefreshTick}
              visibleTaskIds={visibleTaskIds}
              onGraphsChange={setGraphViews}
              onTaskStatusChange={updateTaskStatus}
              onDeleteTask={deleteTaskById}
              onTaskUpdate={updateTaskFields}
              onCreateTag={createTagForProject}
              isGraphListCollapsed={isGraphListCollapsed}
              onGraphListCollapsedChange={setIsGraphListCollapsed}
              leadingOverlayCount={overlayToggleCount}
              canvasOverlay={panelToggleOverlay}
              displayMode={cardMode}
              tags={tagsWithTaskCounts.map((tag) => ({
                id: tag.id,
                name: tag.name,
                color: tag.color,
              }))}
              tasks={tasks
                .filter((item) => !selectedProject || item.project.id === selectedProject)
                .map((item) => ({
                  id: item.task.id,
                  title: item.task.title,
                  status: normalizeStatus(item.task.status),
                  priority: item.task.priority as 'low' | 'medium' | 'high' | 'critical',
                  description: item.task.description,
                  summary: item.task.summary,
                  tags: item.task.tags || [],
                }))}
            />
          )}
        </main>
      </div>

      {isEditModalOpen && editingTask && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-fadeIn"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsEditModalOpen(false);
              setEditingTask(null);
            }
          }}
        >
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto animate-slideUp">
            <div className="p-6 border-b border-slate-100">
              <h2 className="text-xl font-semibold text-slate-900">Edit Task</h2>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Title</label>
                <input
                  type="text"
                  value={editingTask.title}
                  onChange={(e) => setEditingTask({ ...editingTask, title: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  value={editingTask.description || ''}
                  onChange={(e) => setEditingTask({ ...editingTask, description: e.target.value })}
                  rows={3}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Status</label>
                  <SelectMenu
                    label="Set Status"
                    value={editingTask.status}
                    items={STATUS_MENU_ITEMS}
                    onSelect={(value) => setEditingTask({ ...editingTask, status: value })}
                    menuWidth={200}
                    triggerClassName="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:border-emerald-300"
                    trigger={
                      <span className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{
                            backgroundColor: STATUS_MENU_ITEMS.find((item) => item.value === editingTask.status)?.color ?? '#cbd5e1',
                          }}
                        />
                        {STATUS_MENU_ITEMS.find((item) => item.value === editingTask.status)?.label ?? editingTask.status}
                        <svg aria-hidden="true" className="h-3 w-3 opacity-60" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.25" d="M19 9l-7 7-7-7" />
                        </svg>
                      </span>
                    }
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Priority</label>
                  <SelectMenu
                    label="Set Priority"
                    value={editingTask.priority}
                    items={PRIORITY_MENU_ITEMS}
                    onSelect={(value) => setEditingTask({ ...editingTask, priority: value })}
                    menuWidth={200}
                    triggerClassName="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:border-emerald-300"
                    trigger={
                      <span className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{
                            backgroundColor: PRIORITY_MENU_ITEMS.find((item) => item.value === editingTask.priority)?.color ?? '#cbd5e1',
                          }}
                        />
                        {PRIORITY_MENU_ITEMS.find((item) => item.value === editingTask.priority)?.label ?? editingTask.priority}
                        <svg aria-hidden="true" className="h-3 w-3 opacity-60" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.25" d="M19 9l-7 7-7-7" />
                        </svg>
                      </span>
                    }
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Assignee</label>
                <input
                  type="text"
                  value={editingTask.assignee ?? ''}
                  onChange={(e) => setEditingTask({ ...editingTask, assignee: e.target.value })}
                  placeholder="Who is working on it?"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Tags</label>
                <TagSelector
                  tags={tags}
                  selectedTagIds={editingTask.tags || []}
                  onChange={(newTagIds) => setEditingTask({ ...editingTask, tags: newTagIds })}
                  onCreateTag={
                    selectedProject
                      ? async (name) => {
                          const created = await createTagForProject(name);
                          return created ? { id: created.id, name: created.name, color: created.color } : null;
                        }
                      : undefined
                  }
                />
              </div>

              {editingTask.dueDate && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={editingTask.dueDate}
                    onChange={(e) => setEditingTask({ ...editingTask, dueDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>
              )}
            </div>
            <div className="p-6 border-t border-slate-100 flex justify-end gap-3">
              <button
                onClick={() => {
                  setIsEditModalOpen(false);
                  setEditingTask(null);
                }}
                className="px-4 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveTask}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {isCreateTaskModalOpen && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-fadeIn"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsCreateTaskModalOpen(false);
            }
          }}
        >
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg animate-slideUp">
            <div className="p-6 border-b border-slate-100">
              <h2 className="text-xl font-semibold text-slate-900">Create New Task</h2>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Title *</label>
                <input
                  type="text"
                  value={newTaskForm.title}
                  onChange={(e) => setNewTaskForm({ ...newTaskForm, title: e.target.value })}
                  placeholder="Enter task title"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  value={newTaskForm.description}
                  onChange={(e) => setNewTaskForm({ ...newTaskForm, description: e.target.value })}
                  placeholder="Enter task description (optional)"
                  rows={3}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Priority</label>
                  <select
                    value={newTaskForm.priority}
                    onChange={(e) => setNewTaskForm({ ...newTaskForm, priority: e.target.value as 'critical' | 'high' | 'medium' | 'low' })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={newTaskForm.dueDate}
                    onChange={(e) => setNewTaskForm({ ...newTaskForm, dueDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Assignee</label>
                <input
                  type="text"
                  value={newTaskForm.assignee}
                  onChange={(e) => setNewTaskForm({ ...newTaskForm, assignee: e.target.value })}
                  placeholder="Who is working on it?"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Tags</label>
                <TagSelector
                  tags={tags}
                  selectedTagIds={newTaskForm.tags}
                  onChange={(newTagIds) => setNewTaskForm({ ...newTaskForm, tags: newTagIds })}
                  onCreateTag={
                    selectedProject
                      ? async (name) => {
                          const created = await createTagForProject(name);
                          return created ? { id: created.id, name: created.name, color: created.color } : null;
                        }
                      : undefined
                  }
                />
              </div>

              {taskFormError && <p className="text-sm text-red-600">{taskFormError}</p>}
            </div>
            <div className="p-6 border-t border-slate-100 flex justify-end gap-3">
              <button
                onClick={() => {
                  setIsCreateTaskModalOpen(false);
                  setTaskFormError('');
                }}
                className="px-4 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateTask}
                disabled={!newTaskForm.title.trim()}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors font-medium"
              >
                Create Task
              </button>
            </div>
          </div>
        </div>
      )}

      {editingProject && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-fadeIn"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setEditingProject(null);
            }
          }}
        >
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg animate-slideUp">
            <div className="p-6 border-b border-slate-100">
              <h2 className="text-xl font-semibold text-slate-900">Edit Project</h2>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Name *</label>
                <input
                  type="text"
                  value={editingProject.name}
                  onChange={(e) => setEditingProject({ ...editingProject, name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  value={editingProject.description}
                  onChange={(e) => setEditingProject({ ...editingProject, description: e.target.value })}
                  rows={3}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Type</label>
                  <select
                    value={editingProject.projectType}
                    onChange={(e) =>
                      setEditingProject({ ...editingProject, projectType: e.target.value as 'roadmap' | 'skill-tree' | 'kanban' })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="roadmap">Roadmap</option>
                    <option value="skill-tree">Skill Tree</option>
                    <option value="kanban">Kanban</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={editingProject.status}
                    onChange={(e) =>
                      setEditingProject({ ...editingProject, status: e.target.value as 'active' | 'completed' | 'archived' })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="active">Active</option>
                    <option value="completed">Completed</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={editingProject.startDate}
                    onChange={(e) => setEditingProject({ ...editingProject, startDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Target Date</label>
                  <input
                    type="date"
                    value={editingProject.targetDate}
                    onChange={(e) => setEditingProject({ ...editingProject, targetDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>
              </div>
            </div>
            <div className="p-6 border-t border-slate-100 flex justify-end gap-3">
              <button
                onClick={() => setEditingProject(null)}
                className="px-4 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleUpdateProject()}
                disabled={!editingProject.name.trim()}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors font-medium"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {isTemplatesOpen && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-fadeIn"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsTemplatesOpen(false);
            }
          }}
        >
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto animate-slideUp">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">Project Templates</h2>
                <p className="mt-1 text-sm text-slate-500">Built-in templates are read-only. User templates can be applied or deleted.</p>
              </div>
              <button
                onClick={() => setIsTemplatesOpen(false)}
                className="rounded-lg p-1 text-slate-300 transition-all hover:bg-rose-50 hover:text-rose-500"
                aria-label="Close project templates"
              >
                ✕
              </button>
            </div>
            <div className="p-6 space-y-5">
              {selectedProject && (
                <div className="rounded-xl border border-slate-200 p-4">
                  <p className="text-sm font-semibold text-slate-800">Save current project as a template</p>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={saveTemplateForm.templateName}
                      onChange={(e) => setSaveTemplateForm({ ...saveTemplateForm, templateName: e.target.value })}
                      placeholder="Template name (defaults to project name)"
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                    <input
                      type="text"
                      value={saveTemplateForm.description}
                      onChange={(e) => setSaveTemplateForm({ ...saveTemplateForm, description: e.target.value })}
                      placeholder="Description"
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSaveProjectAsTemplate()}
                    disabled={isTemplateBusy}
                    className="mt-3 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors text-sm font-medium"
                  >
                    Save as template
                  </button>
                </div>
              )}

              {templateError && <p className="text-sm font-medium text-rose-600">{templateError}</p>}

              {templatesLoading && <p className="text-sm text-slate-400">Loading templates...</p>}
              {!templatesLoading && projectTemplates.length === 0 && <p className="text-sm text-slate-400">No templates available.</p>}

              <div className="space-y-3">
                {projectTemplates.map((template) => (
                  <div key={template.name} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-semibold text-slate-900">{template.displayName || template.name}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${template.source === 'user' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}
                          >
                            {template.source}
                          </span>
                        </div>
                        {template.description && <p className="mt-1 text-xs text-slate-500">{template.description}</p>}
                        <p className="mt-1 text-[11px] text-slate-400">
                          {template.name} · {template.projectType} · {template.taskCount} tasks · {template.tagCount} tags
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void toggleTemplateDetails(template.name)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors"
                        >
                          {expandedTemplateName === template.name ? 'Hide' : 'View'}
                        </button>
                        <button
                          type="button"
                          onClick={() => startApplyTemplate(template)}
                          className="rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-600 transition-colors"
                        >
                          Apply
                        </button>
                        {template.source === 'user' && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteProjectTemplate(template.name)}
                            className="rounded-lg bg-rose-500 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-rose-600 transition-colors"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                    {expandedTemplateName === template.name && templateDetails[template.name] && (
                      <div className="mt-3 border-t border-slate-100 pt-3 space-y-2">
                        {templateDetails[template.name].tags.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {templateDetails[template.name].tags.map((tag) => (
                              <TagBadge key={tag.name} name={tag.name} color={tag.color} size="sm" className="rounded-lg font-bold" />
                            ))}
                          </div>
                        )}
                        <ul className="space-y-1">
                          {templateDetails[template.name].tasks.map((task, index) => (
                            <li key={`${template.name}-${index}`} className="flex items-center gap-2 text-xs text-slate-600">
                              <span className="text-slate-300">•</span>
                              <span className="truncate">{task.title}</span>
                              <span className="ml-auto shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500">
                                {task.priority}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {applyTemplateName === template.name && (
                      <div className="mt-3 border-t border-slate-100 pt-3 space-y-2">
                        <p className="text-xs font-semibold text-slate-700">Create a project from this template</p>
                        <input
                          type="text"
                          value={applyTemplateForm.projectName}
                          onChange={(e) => setApplyTemplateForm({ ...applyTemplateForm, projectName: e.target.value })}
                          placeholder="Project name"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                        <input
                          type="text"
                          value={applyTemplateForm.description}
                          onChange={(e) => setApplyTemplateForm({ ...applyTemplateForm, description: e.target.value })}
                          placeholder="Description"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <label className="text-xs text-slate-500">
                            Start date
                            <input
                              type="date"
                              value={applyTemplateForm.startDate}
                              onChange={(e) => setApplyTemplateForm({ ...applyTemplateForm, startDate: e.target.value })}
                              className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                            />
                          </label>
                          <label className="text-xs text-slate-500">
                            Target date
                            <input
                              type="date"
                              value={applyTemplateForm.targetDate}
                              onChange={(e) => setApplyTemplateForm({ ...applyTemplateForm, targetDate: e.target.value })}
                              className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                            />
                          </label>
                        </div>
                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setApplyTemplateName(null)}
                            className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleApplyTemplate()}
                            disabled={isTemplateBusy || !applyTemplateForm.projectName.trim()}
                            className="px-3 py-1.5 text-xs font-bold bg-emerald-500 text-white rounded-lg hover:bg-emerald-600 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors"
                          >
                            Create project
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {isCreateProjectOpen && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-fadeIn"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsCreateProjectOpen(false);
            }
          }}
        >
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg animate-slideUp">
            <div className="p-6 border-b border-slate-100">
              <h2 className="text-xl font-semibold text-slate-900">Create New Project</h2>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Name *</label>
                <input
                  type="text"
                  value={newProject.name}
                  onChange={(e) => setNewProject({ ...newProject, name: e.target.value })}
                  placeholder="Project name"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  value={newProject.description}
                  onChange={(e) => setNewProject({ ...newProject, description: e.target.value })}
                  placeholder="Project description"
                  rows={3}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Type</label>
                  <select
                    value={newProject.projectType}
                    onChange={(e) => setNewProject({ ...newProject, projectType: e.target.value as any })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="roadmap">Roadmap</option>
                    <option value="skill-tree">Skill Tree</option>
                    <option value="kanban">Kanban</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Target Date</label>
                  <input
                    type="date"
                    value={newProject.targetDate}
                    onChange={(e) => setNewProject({ ...newProject, targetDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>
              </div>
            </div>
            <div className="p-6 border-t border-slate-100 flex justify-end gap-3">
              <button
                onClick={() => setIsCreateProjectOpen(false)}
                className="px-4 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateProject}
                disabled={!newProject.name.trim()}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors font-medium"
              >
                Create Project
              </button>
            </div>
          </div>
        </div>
      )}

      <TagManagerModal
        isOpen={isTagManagerOpen}
        onClose={() => setIsTagManagerOpen(false)}
        projectId={selectedProject || ''}
        tags={tagsWithTaskCounts}
        onTagsChange={handleTagsChange}
      />
    </div>
  );
};

export default App;
