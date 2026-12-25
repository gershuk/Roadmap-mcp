import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  NodeToolbar,
  Position,
  MarkerType,
  EdgeLabelRenderer,
  getSmoothStepPath,
  useNodesState,
  useEdgesState,
  useStoreApi,
  useUpdateNodeInternals,
  useViewport,
  type Node,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type NodeTypes,
  type NodeProps,
  type NodeMouseHandler,
  type OnConnect,
  type OnEdgesDelete,
  type OnNodeDrag,
  type EdgeMouseHandler,
  type ReactFlowInstance,
} from '@xyflow/react';
import ELK, { type ElkExtendedEdge, type ElkNode, type LayoutOptions } from 'elkjs/lib/elk.bundled.js';
import { toPng } from 'html-to-image';

import { getItem, removeItem, setItem, STORAGE_KEYS } from '../utils/storage.js';
import TagBadge from './TagBadge.js';
import TaskDescriptionModal, { type TaskTagOption, type TaskUpdatePatch } from './TaskDescriptionModal.js';
import SelectMenu, { type SelectMenuItem } from './SelectMenu.js';
import TaskFormFields, { type TaskFormValues } from './TaskFormFields.js';
import EdgeDescriptionModal from './EdgeDescriptionModal.js';
import ConfirmModal from './ConfirmModal.js';

// ─── Interfaces ────────────────────────────────────────────────────────────────

interface GraphSummary {
  id: string;
  name: string;
  description: string;
  dimension: string | null;
  revision: number;
  nodeCount: number;
}

interface ViewNode {
  taskId: string;
  x: number;
  y: number;
  collapsed: boolean;
  note: string | null;
}

interface ViewEdge {
  id: string;
  fromTaskId: string;
  toTaskId: string;
  kind: 'hard';
  description?: string | null;
  createdAt: string;
}

interface DependencyView {
  id: string;
  projectId: string;
  name: string;
  description: string;
  dimension: string | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
  nodes: ViewNode[];
  edges: ViewEdge[];
}

interface DependencyViewMutationResponse {
  view: DependencyView;
}

interface TaskItem {
  id: string;
  title: string;
  status: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  description?: string;
  summary?: string;
  tags: string[];
}

interface TaskTemplateListItem {
  name: string;
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  source: 'builtin' | 'user';
}

type TaskStatus = 'todo' | 'in-progress' | 'review' | 'done';
type TaskPriority = TaskItem['priority'];

interface TagItem {
  id: string;
  name: string;
  color: string;
}

interface LayoutedEdgeData extends Record<string, unknown> {
  sourceStatus: string;
  description: string | null;
  isLocked: boolean;
  isUpdating: boolean;
  onEditDescription: (edgeId: string) => void;
  onReverse: (edgeId: string) => void;
  onDelete: (edgeId: string) => void;
}

type DisplayMode = 'compact' | 'detailed';

interface DependencyViewsPanelProps {
  projectId: string | null;
  projectName?: string;
  refreshTick: number;
  visibleTaskIds: string[];
  displayMode: DisplayMode;
  tasks: TaskItem[];
  tags: TagItem[];
  onGraphsChange: (graphs: GraphSummary[]) => void;
  onTaskStatusChange: (taskId: string, status: TaskStatus) => Promise<boolean>;
  onDeleteTask: (taskId: string) => Promise<boolean>;
  onTaskUpdate: (taskId: string, patch: TaskUpdatePatch) => Promise<boolean>;
  onCreateTag: (name: string) => Promise<TaskTagOption | null>;
  isGraphListCollapsed: boolean;
  onGraphListCollapsedChange: (collapsed: boolean) => void;
  leadingOverlayCount?: number;
  canvasOverlay?: ReactNode;
}

type SavedGraphSelections = Record<string, string>;
type TaskFlowEdge = Edge<LayoutedEdgeData, 'layoutedEdge'>;

const elk = new ELK();
const GRAPH_MOTION_STYLES = `
  @keyframes dependency-edge-flow {
    to {
      stroke-dashoffset: -52;
    }
  }

  @keyframes dependency-ready-glow {
    0%,
    100% {
      box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.12), 0 16px 36px rgba(15, 23, 42, 0.12);
    }

    50% {
      box-shadow: 0 0 0 8px rgba(16, 185, 129, 0.1), 0 22px 44px rgba(16, 185, 129, 0.2);
    }
  }

  .dependency-edge-flow {
    animation: dependency-edge-flow 1.2s linear infinite;
  }

  .dependency-ready-card {
    animation: dependency-ready-glow 1.8s ease-in-out infinite;
  }

  .roadmap-graph .react-flow__node.draggable {
    cursor: default;
  }

  .roadmap-graph .react-flow__node.draggable.dragging {
    cursor: grabbing;
  }

  .roadmap-graph .react-flow__node.draggable .dependency-node-drag-handle {
    cursor: grab;
  }

  .roadmap-graph .react-flow__node.draggable.dragging .dependency-node-drag-handle {
    cursor: grabbing;
  }

  @media (max-width: 1023px) {
    .roadmap-graph .react-flow__controls {
      margin-bottom: 6.5rem;
    }
  }

  .roadmap-graph-locked .react-flow__edge.inactive {
    pointer-events: visibleStroke;
    cursor: pointer;
  }
`;

function applyTemplateHeading(description: string, title: string): string {
  const lines = description.split('\n');
  const headingIndex = lines.findIndex((line) => line.trim().startsWith('# '));

  if (headingIndex === -1) {
    return `# ${title}\n\n${description}`;
  }

  lines[headingIndex] = `# ${title}`;
  return lines.join('\n');
}

function normalizeDependencyView(payload: DependencyView | DependencyViewMutationResponse | null | undefined): DependencyView | null {
  const view = payload && 'view' in payload ? payload.view : payload;
  if (!view) {
    return null;
  }

  return {
    ...view,
    nodes: Array.isArray(view.nodes) ? view.nodes : [],
    edges: Array.isArray(view.edges) ? view.edges : [],
  };
}

// ─── ReactFlow custom node data

interface TaskNodeData extends Record<string, unknown> {
  task: TaskItem;
  tagMap: Record<string, TagItem>;
  isDone: boolean;
  isReady: boolean;
  blockedByTitles: string[];
  displayMode: DisplayMode;
  layoutDirection: LayoutDirection;
  onAddNext: (taskId: string) => void;
  onDeleteRequest: (taskId: string) => void;
  onClearSelection: () => void;
  onStatusChange: (taskId: string, status: TaskStatus) => Promise<boolean>;
  onPriorityChange: (taskId: string, priority: string) => void;
  onEditTask: (taskId: string) => void;
  isStatusUpdating: boolean;
  isLocked: boolean;
}

type TaskFlowNode = Node<TaskNodeData, 'taskNode'>;

// ─── Constants

type LayoutDirection = 'horizontal' | 'vertical';

interface LayoutConfig {
  nodeWidth: number;
  nodeHeight: number;
  layerXGap: number;
  nodeGap: number;
}

const DISPLAY_MODE_CONFIG: Record<DisplayMode, LayoutConfig> = {
  compact: {
    nodeWidth: 276,
    nodeHeight: 144,
    layerXGap: 88,
    nodeGap: 48,
  },
  detailed: {
    nodeWidth: 328,
    nodeHeight: 184,
    layerXGap: 96,
    nodeGap: 56,
  },
};

const DRAG_HANDLE_CLASS = 'dependency-node-drag-handle';

const PRIORITY_COLORS: Record<string, string> = {
  critical: '#dc2626',
  high: '#d97706',
  medium: '#3b82f6',
  low: '#10b981',
};

const STATUS_CONFIG: Record<string, { label: string; cls: string }> = {
  todo: { label: 'TODO', cls: 'bg-slate-100 text-slate-600' },
  'in-progress': { label: 'In Progress', cls: 'bg-blue-100 text-blue-700' },
  review: { label: 'Review', cls: 'bg-amber-100 text-amber-700' },
  done: { label: 'Done', cls: 'bg-emerald-100 text-emerald-700' },
};

const PRIORITY_MENU_ITEMS: SelectMenuItem[] = [
  { value: 'critical', label: 'Critical', color: PRIORITY_COLORS.critical },
  { value: 'high', label: 'High', color: PRIORITY_COLORS.high },
  { value: 'medium', label: 'Medium', color: PRIORITY_COLORS.medium },
  { value: 'low', label: 'Low', color: PRIORITY_COLORS.low },
];

const STATUS_MENU_ITEMS: SelectMenuItem[] = [
  { value: 'todo', label: 'TODO', color: '#94a3b8' },
  { value: 'in-progress', label: 'In Progress', color: '#3b82f6' },
  { value: 'review', label: 'Review', color: '#f59e0b' },
  { value: 'done', label: 'Done', color: '#10b981' },
];

const LAYOUT_DIRECTION_MENU_ITEMS: SelectMenuItem[] = [
  { value: 'horizontal', label: 'Horizontal', color: '#6366f1', description: 'Layers flow left to right' },
  { value: 'vertical', label: 'Vertical', color: '#10b981', description: 'Layers flow top to bottom' },
];

function getEdgePalette(
  status: string,
  isSelected: boolean
): {
  stroke: string;
  strokeWidth: number;
  animated: boolean;
  opacity: number;
} {
  if (isSelected) {
    return {
      stroke: '#10b981',
      strokeWidth: 3,
      animated: false,
      opacity: 1,
    };
  }

  switch (status) {
    case 'in-progress':
      return {
        stroke: '#2563eb',
        strokeWidth: 2.75,
        animated: true,
        opacity: 0.95,
      };
    case 'review':
      return {
        stroke: '#d97706',
        strokeWidth: 2.75,
        animated: true,
        opacity: 0.95,
      };
    case 'done':
      return {
        stroke: '#94a3b8',
        strokeWidth: 2,
        animated: false,
        opacity: 0.7,
      };
    default:
      return {
        stroke: '#94a3b8',
        strokeWidth: 2,
        animated: false,
        opacity: 0.9,
      };
  }
}

function buildElkLayoutOptions(config: LayoutConfig, direction: LayoutDirection): LayoutOptions {
  const nodeGap = Math.max(config.nodeGap, 32);

  return {
    'elk.algorithm': 'layered',
    'elk.direction': direction === 'vertical' ? 'DOWN' : 'RIGHT',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.separateConnectedComponents': 'false',
    'elk.layered.spacing.nodeNodeBetweenLayers': String(Math.max(config.layerXGap, 48)),
    'elk.spacing.nodeNode': String(nodeGap),
    'elk.spacing.componentComponent': String(nodeGap),
    'elk.spacing.edgeEdge': '12',
    'elk.spacing.edgeNode': '14',
    'elk.layered.spacing.edgeNodeBetweenLayers': '14',
    'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
    'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
    'elk.layered.nodePlacement.favorStraightEdges': 'true',
    'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    'elk.layered.unnecessaryBendpoints': 'true',
    'elk.layered.highDegreeNodes.treatment': 'true',
    'elk.layered.highDegreeNodes.threshold': '6',
  };
}

function hasStoredPosition(node: ViewNode): boolean {
  return Number.isFinite(node.x) && Number.isFinite(node.y) && (node.x !== 0 || node.y !== 0);
}

async function computeAutoLayoutPositions(
  nodeIds: string[],
  viewEdges: ViewEdge[],
  config: LayoutConfig,
  direction: LayoutDirection
): Promise<Record<string, { x: number; y: number }>> {
  if (nodeIds.length === 0) {
    return {};
  }

  const visibleIds = new Set(nodeIds);
  const elkNodes: ElkNode[] = nodeIds.map((id) => ({
    id,
    width: config.nodeWidth,
    height: config.nodeHeight,
  }));
  const elkEdges: ElkExtendedEdge[] = viewEdges
    .filter((edge) => visibleIds.has(edge.fromTaskId) && visibleIds.has(edge.toTaskId))
    .map((edge) => ({
      id: edge.id,
      sources: [edge.fromTaskId],
      targets: [edge.toTaskId],
    }));

  const layoutedGraph = await elk.layout({
    id: 'dependency-view-root',
    layoutOptions: buildElkLayoutOptions(config, direction),
    children: elkNodes,
    edges: elkEdges,
  });

  const positions: Record<string, { x: number; y: number }> = {};
  for (const child of layoutedGraph.children ?? []) {
    if (child.x === undefined || child.y === undefined) {
      continue;
    }
    positions[child.id] = { x: Math.round(child.x), y: Math.round(child.y) };
  }

  return positions;
}

function LayoutedEdgeComponent({
  id,
  data,
  markerEnd,
  style,
  interactionWidth,
  selected,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
}: EdgeProps<TaskFlowEdge>) {
  const [path] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 16,
    offset: 18,
  });

  const sourceStatus = typeof data?.sourceStatus === 'string' ? data.sourceStatus : 'todo';
  const stroke = typeof style?.stroke === 'string' ? style.stroke : '#94a3b8';
  const strokeWidth = typeof style?.strokeWidth === 'number' ? style.strokeWidth : 2;
  const opacity = typeof style?.opacity === 'number' ? style.opacity : 1;
  const isAnimated = sourceStatus === 'in-progress' || sourceStatus === 'review';
  const glowStroke =
    sourceStatus === 'review'
      ? 'rgba(217, 119, 6, 0.26)'
      : sourceStatus === 'in-progress'
        ? 'rgba(37, 99, 235, 0.24)'
        : 'rgba(148, 163, 184, 0.18)';

  const { zoom } = useViewport();
  const description = typeof data?.description === 'string' ? data.description.trim() : '';
  const isLocked = data?.isLocked === true;
  const isUpdating = data?.isUpdating === true;
  const onEditDescription = data?.onEditDescription;
  const onReverse = data?.onReverse;
  const onDelete = data?.onDelete;

  const [isHovered, setIsHovered] = useState(false);
  const hoverTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  const handleLabelPointerEnter = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setIsHovered(true);
  }, []);

  const handleLabelPointerLeave = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
    }
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      setIsHovered(false);
    }, 140);
  }, []);

  const hasDescription = description.length > 0;
  const screenLength = Math.hypot(targetX - sourceX, targetY - sourceY) * zoom;
  const isExpanded = isHovered || Boolean(selected);
  const showChip = hasDescription && isExpanded;
  const showBadge = hasDescription && !showChip;
  const chipWidth = Math.min(Math.max(screenLength * 0.6, 104), 240);
  const chipText = description.replace(/\s+/g, ' ');
  const showToolbar = Boolean(selected) && !isLocked;
  const labelX = (sourceX + targetX) / 2;
  const labelY = (sourceY + targetY) / 2;
  const labelScale = zoom > 0 ? 1 / zoom : 1;
  const labelTransform = `translate(-50%, -50%) translate(${labelX}px, ${labelY}px) scale(${labelScale})`;
  const labelZIndex = 1001;

  return (
    <>
      <g onMouseEnter={handleLabelPointerEnter} onMouseLeave={handleLabelPointerLeave}>
        <path
          d={path}
          fill="none"
          stroke={glowStroke}
          strokeWidth={strokeWidth + 8}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={isAnimated ? 0.85 : 0.35}
        />
        <path
          id={id}
          d={path}
          fill="none"
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={opacity}
          markerEnd={markerEnd}
        />
        {isAnimated && (
          <path
            d={path}
            fill="none"
            stroke="#ffffff"
            strokeWidth={Math.max(strokeWidth - 0.2, 1.6)}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="14 12"
            className="dependency-edge-flow"
            markerEnd={markerEnd}
          />
        )}
        <path
          d={path}
          fill="none"
          stroke="transparent"
          strokeWidth={Math.max(interactionWidth ?? 20, strokeWidth + 16)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      {(showChip || showBadge || showToolbar) && (
        <EdgeLabelRenderer>
          {showChip && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onEditDescription?.(id);
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              onMouseEnter={handleLabelPointerEnter}
              onMouseLeave={handleLabelPointerLeave}
              title={description}
              aria-label={`Description: ${description}`}
              className="nodrag nopan pointer-events-auto absolute line-clamp-3 whitespace-normal break-words rounded-lg border border-slate-200/90 bg-white/95 px-2 py-1 text-left text-[10px] font-semibold leading-snug text-slate-600 shadow-sm transition-colors hover:border-emerald-200 hover:text-emerald-700"
              style={{
                transform: labelTransform,
                zIndex: labelZIndex,
                maxWidth: `min(${Math.round(chipWidth)}px, 38vw)`,
              }}
            >
              {chipText}
            </button>
          )}
          {showBadge && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onEditDescription?.(id);
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              onMouseEnter={handleLabelPointerEnter}
              onMouseLeave={handleLabelPointerLeave}
              title={description}
              aria-label={`Description: ${description}`}
              className="nodrag nopan pointer-events-auto absolute flex h-[18px] w-[18px] items-center justify-center rounded-full border border-slate-200/90 bg-white/95 text-[9px] leading-none text-slate-500 shadow-sm transition-colors hover:border-emerald-200 hover:text-emerald-700"
              style={{ transform: labelTransform, zIndex: labelZIndex }}
            >
              💬
            </button>
          )}
          {showToolbar && (
            <div
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onMouseEnter={handleLabelPointerEnter}
              onMouseLeave={handleLabelPointerLeave}
              className="nodrag nopan pointer-events-auto absolute flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
              style={{ transform: `${labelTransform} translateY(-30px)`, zIndex: labelZIndex }}
            >
              <button
                type="button"
                onClick={() => onEditDescription?.(id)}
                disabled={isUpdating}
                title="Edit description"
                aria-label="Edit description"
                className="rounded-lg px-2 py-1 text-xs font-bold text-emerald-600 transition-colors hover:bg-emerald-50 disabled:cursor-not-allowed disabled:text-slate-300"
              >
                ✎
              </button>
              <button
                type="button"
                onClick={() => onReverse?.(id)}
                disabled={isUpdating}
                title="Reverse edge direction"
                aria-label="Reverse edge direction"
                className="rounded-lg px-2 py-1 text-xs font-bold text-indigo-600 transition-colors hover:bg-indigo-50 disabled:cursor-not-allowed disabled:text-slate-300"
              >
                ⇄
              </button>
              <button
                type="button"
                onClick={() => onDelete?.(id)}
                disabled={isUpdating}
                title="Delete edge"
                aria-label="Delete edge"
                className="rounded-lg px-2 py-1 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:text-slate-300"
              >
                ✕
              </button>
            </div>
          )}
        </EdgeLabelRenderer>
      )}
    </>
  );
}

// ─── Task Node Component (defined outside main to prevent re-creation)

function TaskNodeComponent({ data, selected }: NodeProps<TaskFlowNode>) {
  const task = data.task as TaskItem;
  const tagMap = data.tagMap as Record<string, TagItem>;
  const onDeleteRequest = data.onDeleteRequest as (taskId: string) => void;
  const onClearSelection = data.onClearSelection as () => void;
  const isDone = data.isDone as boolean;
  const isReady = data.isReady as boolean;
  const blockedByTitles = data.blockedByTitles as string[];
  const displayMode = data.displayMode as DisplayMode;
  const layoutDirection = (data.layoutDirection as LayoutDirection | undefined) ?? 'horizontal';
  const isVerticalLayout = layoutDirection === 'vertical';
  const onAddNext = data.onAddNext as (id: string) => void;
  const onStatusChange = data.onStatusChange as (taskId: string, status: TaskStatus) => Promise<boolean>;
  const onPriorityChange = data.onPriorityChange as (taskId: string, priority: string) => void;
  const onEditTask = data.onEditTask as (taskId: string) => void;
  const isStatusUpdating = data.isStatusUpdating as boolean;
  const isLocked = data.isLocked as boolean;
  const color = PRIORITY_COLORS[task.priority] ?? '#3b82f6';
  const status = STATUS_CONFIG[task.status] ?? { label: task.status, cls: 'bg-slate-100 text-slate-600' };
  const layout = DISPLAY_MODE_CONFIG[displayMode];
  const isCompact = displayMode === 'compact';
  const readinessState = isDone ? 'done' : isReady ? 'ready' : 'blocked';
  const readinessBadge = isDone
    ? { label: 'Completed', cls: 'bg-slate-200 text-slate-600', iconCls: 'text-slate-500' }
    : isReady
      ? { label: 'Ready', cls: 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/30', iconCls: 'text-white/90' }
      : { label: 'Waiting', cls: 'bg-amber-100 text-amber-700 ring-1 ring-amber-200', iconCls: 'text-amber-500' };
  const baseSurfaceStyle = isDone
    ? {
        width: layout.nodeWidth,
        border: `2px solid ${color}`,
        boxShadow: `0 2px 10px ${color}18`,
        background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
        opacity: 0.55,
      }
    : isReady
      ? {
          width: layout.nodeWidth,
          border: `2px solid ${color}`,
          background: `linear-gradient(135deg, ${color}18 0%, #ffffff 34%, #f8fafc 100%)`,
          boxShadow: `0 0 0 5px ${color}16, 0 18px 40px ${color}30`,
          transform: 'translateY(-3px)',
        }
      : {
          width: layout.nodeWidth,
          border: `2px solid ${color}70`,
          background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
          boxShadow: '0 6px 18px rgba(15, 23, 42, 0.08)',
          opacity: 0.92,
          filter: 'saturate(0.85)',
        };

  const surfaceStyle = selected
    ? {
        ...baseSurfaceStyle,
        outline: '3px solid #10b981',
        outlineOffset: '3px',
        boxShadow: `${baseSurfaceStyle.boxShadow ?? ''}, 0 0 0 6px rgba(16, 185, 129, 0.22)`,
      }
    : baseSurfaceStyle;

  const handleStatusSelect = async (nextStatus: TaskStatus) => {
    if (isLocked || nextStatus === task.status) {
      return;
    }

    await onStatusChange(task.id, nextStatus);
  };

  const readinessIcon = isDone ? (
    <svg aria-hidden="true" className={`h-3 w-3 ${readinessBadge.iconCls}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.25" d="M5 13l4 4L19 7" />
    </svg>
  ) : isReady ? (
    <svg aria-hidden="true" className={`h-3 w-3 ${readinessBadge.iconCls}`} fill="currentColor" viewBox="0 0 24 24">
      <path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" />
    </svg>
  ) : (
    <svg aria-hidden="true" className={`h-3 w-3 ${readinessBadge.iconCls}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 2" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
  const waitingTooltip = !isDone && !isReady && blockedByTitles.length > 0 ? `Waiting for: ${blockedByTitles.join(', ')}` : undefined;

  return (
    <>
      {selected && !isLocked && (
        <NodeToolbar
          isVisible
          position={Position.Top}
          offset={10}
          className="nodrag nopan flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onClearSelection();
            }}
            title="Clear selection"
            aria-label="Clear selection"
            className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 transition-colors hover:bg-slate-100"
          >
            ✕
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onEditTask(task.id);
            }}
            title="Edit task"
            className="rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-bold text-white transition-colors hover:bg-emerald-600"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onDeleteRequest(task.id);
            }}
            title="Delete node"
            className="rounded-lg bg-rose-500 px-2.5 py-1 text-xs font-bold text-white transition-colors hover:bg-rose-600"
          >
            Delete
          </button>
        </NodeToolbar>
      )}
      <div className={`bg-white rounded-2xl ${readinessState === 'ready' ? 'dependency-ready-card' : ''}`} style={surfaceStyle}>
        <Handle
          type="target"
          position={isVerticalLayout ? Position.Top : Position.Left}
          style={{ background: '#94a3b8', width: 10, height: 10, border: '2px solid white' }}
        />
        {/* Priority / Status header */}
        <div className={`px-4 py-2.5 ${isLocked ? '' : DRAG_HANDLE_CLASS}`} style={{ backgroundColor: `${color}15` }}>
          <div className="flex items-start justify-between gap-3">
            {isLocked ? (
              <span className="flex items-center gap-1 rounded-lg pt-1 text-[10px] font-black uppercase tracking-widest" style={{ color }}>
                {task.priority}
              </span>
            ) : (
              <SelectMenu
                label="Set Priority"
                value={task.priority}
                items={PRIORITY_MENU_ITEMS}
                onSelect={(value) => onPriorityChange(task.id, value)}
                disabled={isStatusUpdating}
                title="Change task priority"
                ariaLabel="Change task priority"
                menuWidth={192}
                triggerClassName={`flex items-center gap-1 rounded-lg pt-1 text-[10px] font-black uppercase tracking-widest transition-opacity ${isStatusUpdating ? 'cursor-wait opacity-60' : 'cursor-pointer hover:opacity-80'}`}
                trigger={
                  <span className="flex items-center gap-1" style={{ color }}>
                    {task.priority}
                    <svg aria-hidden="true" className="h-3 w-3 opacity-70" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
                    </svg>
                  </span>
                }
              />
            )}
            <div className="flex max-w-[70%] flex-wrap justify-end gap-1.5">
              <span
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-widest ${readinessBadge.cls}`}
                title={waitingTooltip}
              >
                {readinessIcon}
                {readinessBadge.label}
              </span>
              {isLocked ? (
                <span
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${status.cls}`}
                >
                  {status.label}
                </span>
              ) : (
                <SelectMenu
                  label="Set Status"
                  value={task.status}
                  items={STATUS_MENU_ITEMS}
                  onSelect={(value) => void handleStatusSelect(value as TaskStatus)}
                  disabled={isStatusUpdating}
                  title="Change task status"
                  ariaLabel="Change task status"
                  menuWidth={192}
                  triggerClassName={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold transition-all ${status.cls} ${isStatusUpdating ? 'cursor-wait opacity-70' : 'cursor-pointer hover:ring-2 hover:ring-slate-200'}`}
                  trigger={
                    <>
                      {status.label}
                      <svg aria-hidden="true" className="h-3 w-3 opacity-70" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.25" d="M19 9l-7 7-7-7" />
                      </svg>
                    </>
                  }
                />
              )}
            </div>
          </div>
        </div>
        {/* Title + goal */}
        <div className="px-4 pt-2.5 pb-1">
          <p className={`font-bold text-slate-800 leading-snug line-clamp-2 ${isCompact ? 'text-[13px]' : 'text-sm'}`}>{task.title}</p>
          {task.summary && (
            <p className={`text-xs text-slate-400 mt-1 leading-relaxed ${isCompact ? 'line-clamp-1' : 'line-clamp-3'}`}>{task.summary}</p>
          )}
          {!isCompact && (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              {task.tags.map((tagId) => {
                const tag = tagMap[tagId];
                if (!tag) {
                  return null;
                }

                return <TagBadge key={tagId} name={tag.name} color={tag.color} size="sm" className="rounded-lg font-bold" />;
              })}
              {!isLocked && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onEditTask(task.id);
                  }}
                  onDoubleClick={(event) => event.stopPropagation()}
                  title="Edit tags and task details"
                  className="nodrag nopan rounded-lg border border-dashed border-slate-300 px-1.5 py-0.5 text-[10px] font-bold text-slate-400 transition-colors hover:border-emerald-400 hover:text-emerald-600"
                >
                  + Tag
                </button>
              )}
            </div>
          )}
        </div>
        {/* Actions */}
        {!isLocked && (
          <div className={`px-4 pb-3 flex items-center justify-between ${isCompact ? 'mt-0.5' : 'mt-1'}`}>
            <button
              type="button"
              className={`nodrag flex items-center gap-1 font-bold text-emerald-600 hover:text-white hover:bg-emerald-500 rounded-lg transition-all ${isCompact ? 'text-[11px] px-2 py-1' : 'text-xs px-2.5 py-1'}`}
              onClick={(event) => {
                event.stopPropagation();
                onAddNext(task.id);
              }}
            >
              <span className="text-sm leading-none">+</span>
              <span>Next</span>
            </button>
            <button
              type="button"
              className="nodrag text-slate-300 hover:text-rose-500 hover:bg-rose-50 p-1 rounded-lg transition-all"
              title="Delete node"
              aria-label="Delete node"
              onClick={(event) => {
                event.stopPropagation();
                onDeleteRequest(task.id);
              }}
            >
              <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}
        <Handle
          type="source"
          position={isVerticalLayout ? Position.Bottom : Position.Right}
          style={{ background: '#10b981', width: 10, height: 10, border: '2px solid white' }}
        />
      </div>
    </>
  );
}

const nodeTypes: NodeTypes = { taskNode: TaskNodeComponent };
const edgeTypes: EdgeTypes = { layoutedEdge: LayoutedEdgeComponent };

function CanvasInteractivitySync({ locked }: { locked: boolean }) {
  const store = useStoreApi();

  useEffect(() => {
    store.setState({
      nodesDraggable: !locked,
      nodesConnectable: !locked,
      elementsSelectable: !locked,
    });
  }, [locked, store]);

  return null;
}

function CanvasNodeMeasureSync({
  nodeIdsKey,
  displayMode,
  layoutDirection,
  layoutTick,
  locked,
}: {
  nodeIdsKey: string;
  displayMode: DisplayMode;
  layoutDirection: LayoutDirection;
  layoutTick: number;
  locked: boolean;
}) {
  const updateNodeInternals = useUpdateNodeInternals();

  useEffect(() => {
    if (!nodeIdsKey) {
      return;
    }
    updateNodeInternals(nodeIdsKey.split('|'));
  }, [nodeIdsKey, displayMode, layoutDirection, layoutTick, locked, updateNodeInternals]);

  return null;
}

// ─── Main Component

export default function DependencyViewsPanel({
  projectId,
  projectName,
  refreshTick,
  visibleTaskIds,
  displayMode,
  tasks,
  tags,
  onGraphsChange,
  onTaskStatusChange,
  onDeleteTask,
  onTaskUpdate,
  onCreateTag,
  isGraphListCollapsed,
  onGraphListCollapsedChange,
  leadingOverlayCount = 0,
  canvasOverlay,
}: DependencyViewsPanelProps) {
  const [graphs, setGraphs] = useState<GraphSummary[]>([]);
  const [selectedGraphId, setSelectedGraphId] = useState<string | null>(null);
  const [currentView, setCurrentView] = useState<DependencyView | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Modal state
  const [isCreateGraphOpen, setIsCreateGraphOpen] = useState(false);
  const [newGraphName, setNewGraphName] = useState('');
  const [newGraphDesc, setNewGraphDesc] = useState('');
  const [isAddTaskOpen, setIsAddTaskOpen] = useState(false);
  const [addTaskSuccessorId, setAddTaskSuccessorId] = useState<string | null>(null);
  const [taskTemplates, setTaskTemplates] = useState<TaskTemplateListItem[]>([]);
  const [isTaskTemplatesLoading, setIsTaskTemplatesLoading] = useState(false);
  const [selectedTemplateName, setSelectedTemplateName] = useState<string | null>(null);
  const [addTaskStep, setAddTaskStep] = useState<'template' | 'form' | 'existing'>('template');
  const [addTaskForm, setAddTaskForm] = useState<TaskFormValues | null>(null);
  const [isAddingFromTemplate, setIsAddingFromTemplate] = useState(false);
  const [existingTaskQuery, setExistingTaskQuery] = useState('');
  const [isAddingExistingTask, setIsAddingExistingTask] = useState(false);
  const [addTaskLinkDescription, setAddTaskLinkDescription] = useState('');
  const [templateModalError, setTemplateModalError] = useState('');
  const [isCreateTemplateOpen, setIsCreateTemplateOpen] = useState(false);
  const [editingTemplateName, setEditingTemplateName] = useState<string | null>(null);
  const [editingGraph, setEditingGraph] = useState<{ id: string; name: string; description: string } | null>(null);
  const [isSavingGraphEdit, setIsSavingGraphEdit] = useState(false);
  const [newTemplateForm, setNewTemplateForm] = useState<{
    name: string;
    title: string;
    priority: TaskPriority;
    description: string;
  }>({
    name: '',
    title: '',
    priority: 'medium',
    description: '',
  });
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [createTemplateError, setCreateTemplateError] = useState('');
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [nodeDeletePrompt, setNodeDeletePrompt] = useState<{ taskId: string; title: string } | null>(null);
  const [taskDeletePrompt, setTaskDeletePrompt] = useState<{ taskId: string; title: string } | null>(null);
  const [deletePromptError, setDeletePromptError] = useState('');
  const [isDeletingNode, setIsDeletingNode] = useState(false);
  const [isDeletingTask, setIsDeletingTask] = useState(false);
  const [descriptionTask, setDescriptionTask] = useState<{
    id: string;
    title: string;
    startInEdit?: boolean;
  } | null>(null);
  const [edgeDescription, setEdgeDescription] = useState<{
    id: string;
    from: string;
    to: string;
    description: string;
  } | null>(null);
  const [isUpdatingEdge, setIsUpdatingEdge] = useState(false);
  const [viewReloadTick, setViewReloadTick] = useState(0);
  const [updatingTaskIds, setUpdatingTaskIds] = useState<Set<string>>(() => new Set());
  const [isExportingImage, setIsExportingImage] = useState(false);
  const [isCanvasFullscreen, setIsCanvasFullscreen] = useState(false);
  const [isCanvasLocked, setIsCanvasLocked] = useState(false);
  const [isAutoLayouting, setIsAutoLayouting] = useState(false);
  const [layoutTick, setLayoutTick] = useState(0);
  const [layoutDirection, setLayoutDirection] = useState<LayoutDirection>(() => {
    const stored = getItem<LayoutDirection>(STORAGE_KEYS.GRAPH_LAYOUT_DIRECTION);
    return stored === 'vertical' ? 'vertical' : 'horizontal';
  });

  // ReactFlow state
  const [nodes, setNodes, onNodesChange] = useNodesState<TaskFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // Refs for stable callbacks (no need to re-create on projectId / selectedGraphId changes)
  const projectIdRef = useRef(projectId);
  const selectedGraphIdRef = useRef(selectedGraphId);
  const selectedEdgeIdRef = useRef<string | null>(selectedEdgeId);
  const graphListRequestIdRef = useRef(0);
  const graphViewRequestIdRef = useRef(0);
  const selectedGraphProjectRef = useRef<string | null>(null);
  const loadedViewKeyRef = useRef<string | null>(null);
  const reactFlowWrapperRef = useRef<HTMLDivElement | null>(null);
  const reactFlowInstanceRef = useRef<ReactFlowInstance<TaskFlowNode, Edge> | null>(null);
  const isCanvasLockedRef = useRef(isCanvasLocked);
  const isDraggingNodeRef = useRef(false);
  const positionSavePendingRef = useRef(false);
  const pendingRebuildRef = useRef(false);
  const isAutoLayoutingRef = useRef(false);
  const measuredModeKeyRef = useRef('');
  const nodesRef = useRef<TaskFlowNode[]>([]);
  nodesRef.current = nodes;
  projectIdRef.current = projectId;
  selectedGraphIdRef.current = selectedGraphId;
  selectedEdgeIdRef.current = selectedEdgeId;
  isCanvasLockedRef.current = isCanvasLocked;
  const tagMap = useMemo(() => Object.fromEntries(tags.map((tag) => [tag.id, tag])), [tags]);
  const visibleTaskIdSet = useMemo(() => new Set(visibleTaskIds), [visibleTaskIds]);
  const nodeIdsKey = useMemo(() => nodes.map((node) => node.id).join('|'), [nodes]);

  const existingTaskCandidates = useMemo(() => {
    const nodeIds = new Set((currentView?.nodes ?? []).map((node) => node.taskId));
    const query = existingTaskQuery.trim().toLowerCase();
    return tasks.filter((task) => !nodeIds.has(task.id)).filter((task) => (query ? task.title.toLowerCase().includes(query) : true));
  }, [currentView, tasks, existingTaskQuery]);

  // Load graphs when projectId changes
  useEffect(() => {
    if (!projectId) {
      graphListRequestIdRef.current += 1;
      graphViewRequestIdRef.current += 1;
      selectedGraphProjectRef.current = null;
      setGraphs([]);
      setSelectedGraphId(null);
      setCurrentView(null);
      setIsLoading(false);
      return;
    }

    graphListRequestIdRef.current += 1;
    const requestId = graphListRequestIdRef.current;

    void (async () => {
      const res = await fetch(`/api/projects/${projectId}/dependency-views`);
      const payload = (await res.json()) as { success: boolean; data: Array<GraphSummary & { nodes: ViewNode[] }> };
      if (requestId !== graphListRequestIdRef.current || projectIdRef.current !== projectId) {
        return;
      }

      if (!payload.success) {
        selectedGraphProjectRef.current = projectId;
        setGraphs([]);
        setSelectedGraphId(null);
        setCurrentView(null);
        return;
      }

      const nextGraphs = payload.data.map((graph) => ({
        ...graph,
        nodeCount: graph.nodes.length,
      }));
      const currentSelection = selectedGraphIdRef.current;
      const savedSelections = getItem<SavedGraphSelections>(STORAGE_KEYS.SELECTED_GRAPH_BY_PROJECT);
      const savedGraphId = savedSelections?.[projectId] ?? null;

      let nextGraphId = nextGraphs[0]?.id ?? null;
      if (currentSelection && selectedGraphProjectRef.current === projectId && nextGraphs.some((graph) => graph.id === currentSelection)) {
        nextGraphId = currentSelection;
      } else if (savedGraphId && nextGraphs.some((graph) => graph.id === savedGraphId)) {
        nextGraphId = savedGraphId;
      }

      selectedGraphProjectRef.current = projectId;
      setGraphs(nextGraphs);
      onGraphsChange(nextGraphs);
      setSelectedGraphId(nextGraphId);
    })();
  }, [projectId, onGraphsChange, refreshTick]);

  useEffect(() => {
    if (!projectId) {
      return;
    }

    const savedSelections = getItem<SavedGraphSelections>(STORAGE_KEYS.SELECTED_GRAPH_BY_PROJECT) ?? {};

    if (selectedGraphId) {
      if (savedSelections[projectId] === selectedGraphId) {
        return;
      }

      setItem(STORAGE_KEYS.SELECTED_GRAPH_BY_PROJECT, {
        ...savedSelections,
        [projectId]: selectedGraphId,
      });
      return;
    }

    if (!(projectId in savedSelections)) {
      return;
    }

    const { [projectId]: _removedSelection, ...restSelections } = savedSelections;
    if (Object.keys(restSelections).length === 0) {
      removeItem(STORAGE_KEYS.SELECTED_GRAPH_BY_PROJECT);
      return;
    }

    setItem(STORAGE_KEYS.SELECTED_GRAPH_BY_PROJECT, restSelections);
  }, [projectId, selectedGraphId]);

  const isGraphListCollapsedEffective = isGraphListCollapsed;

  // Keep the graph fitted to the canvas when its size changes (window resize, orientation change, panel toggles)
  useEffect(() => {
    const element = reactFlowWrapperRef.current;
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }

    let lastWidth = element.clientWidth;
    let lastHeight = element.clientHeight;
    let timer = 0;

    const observer = new ResizeObserver(() => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (width === 0 || height === 0) {
        return;
      }
      if (Math.abs(width - lastWidth) < 4 && Math.abs(height - lastHeight) < 4) {
        return;
      }

      lastWidth = width;
      lastHeight = height;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        reactFlowInstanceRef.current?.fitView({ padding: 0.2, duration: 200 });
      }, 140);
    });

    observer.observe(element);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [projectId]);

  // On narrow screens the canvas sits below the panels, so bring it into view when a graph is picked
  useEffect(() => {
    if (!selectedGraphId) {
      return;
    }
    if (typeof window === 'undefined' || window.matchMedia('(min-width: 1024px)').matches) {
      return;
    }

    const timer = window.setTimeout(() => {
      reactFlowWrapperRef.current?.scrollIntoView({ block: 'start' });
    }, 260);
    return () => window.clearTimeout(timer);
  }, [selectedGraphId]);

  const syncGraphSummary = useCallback(
    (view: DependencyView | null) => {
      if (!view) {
        return;
      }

      setGraphs((currentGraphs) => {
        let hasChanges = false;
        const nextGraphs = currentGraphs.map((graph) => {
          if (graph.id !== view.id) {
            return graph;
          }

          const nextGraph = {
            ...graph,
            name: view.name,
            description: view.description,
            dimension: view.dimension,
            revision: view.revision,
            nodeCount: view.nodes.length,
          };

          if (
            nextGraph.name !== graph.name ||
            nextGraph.description !== graph.description ||
            nextGraph.dimension !== graph.dimension ||
            nextGraph.revision !== graph.revision ||
            nextGraph.nodeCount !== graph.nodeCount
          ) {
            hasChanges = true;
          }

          return nextGraph;
        });

        if (!hasChanges) {
          return currentGraphs;
        }

        onGraphsChange(nextGraphs);
        return nextGraphs;
      });
    },
    [onGraphsChange]
  );

  const loadTaskTemplates = useCallback(async () => {
    setIsTaskTemplatesLoading(true);
    try {
      const res = await fetch('/api/task-templates');
      const payload = (await res.json()) as { success?: boolean; data?: TaskTemplateListItem[] };
      if (payload.success && Array.isArray(payload.data)) {
        setTaskTemplates(payload.data);
      }
    } catch (error) {
      console.error('Failed to load task templates', error);
    } finally {
      setIsTaskTemplatesLoading(false);
    }
  }, []);

  const resetAddTaskState = useCallback(() => {
    setIsAddTaskOpen(false);
    setAddTaskSuccessorId(null);
    setSelectedTemplateName(null);
    setAddTaskStep('template');
    setAddTaskForm(null);
    setExistingTaskQuery('');
    setAddTaskLinkDescription('');
    setTemplateModalError('');
  }, []);

  const handleOpenAddTaskModal = useCallback(
    (successorId: string | null = null) => {
      if (isCanvasLockedRef.current) {
        return;
      }
      setAddTaskSuccessorId(successorId);
      setSelectedTemplateName(null);
      setAddTaskStep('template');
      setAddTaskForm(null);
      setExistingTaskQuery('');
      setAddTaskLinkDescription('');
      setTemplateModalError('');
      setIsAddTaskOpen(true);
      void loadTaskTemplates();
    },
    [loadTaskTemplates]
  );

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsCanvasFullscreen(document.fullscreenElement === reactFlowWrapperRef.current);
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && document.fullscreenElement === reactFlowWrapperRef.current) {
        void document.exitFullscreen();
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  // Entering read-only mode drops any in-flight editing surface
  useEffect(() => {
    if (!isCanvasLocked) {
      return;
    }
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setDescriptionTask(null);
    setEdgeDescription(null);
    setIsAddTaskOpen(false);
    setTemplateModalError('');
  }, [isCanvasLocked]);

  // Load selected view when selectedGraphId changes
  useEffect(() => {
    if (!projectId || !selectedGraphId) {
      graphViewRequestIdRef.current += 1;
      loadedViewKeyRef.current = null;
      setCurrentView(null);
      setSelectedEdgeId(null);
      setIsLoading(false);
      return;
    }

    if (selectedGraphProjectRef.current !== projectId) {
      return;
    }

    const viewKey = `${projectId}:${selectedGraphId}`;
    const isRefresh = loadedViewKeyRef.current === viewKey;
    graphViewRequestIdRef.current += 1;
    const requestId = graphViewRequestIdRef.current;
    if (!isRefresh) {
      setIsLoading(true);
    }

    void (async () => {
      const res = await fetch(`/api/projects/${projectId}/dependency-views/${selectedGraphId}`);
      const payload = (await res.json()) as { success: boolean; data: DependencyView | DependencyViewMutationResponse };
      if (
        requestId !== graphViewRequestIdRef.current ||
        projectIdRef.current !== projectId ||
        selectedGraphIdRef.current !== selectedGraphId
      ) {
        return;
      }

      if (payload.success) {
        loadedViewKeyRef.current = viewKey;
        setCurrentView(normalizeDependencyView(payload.data));
      } else if (!res.ok) {
        graphListRequestIdRef.current += 1;
        setSelectedGraphId(null);
        setCurrentView(null);
      } else {
        setCurrentView(null);
      }
      setIsLoading(false);
    })();
  }, [projectId, selectedGraphId, refreshTick, viewReloadTick]);

  const persistNodePositions = useCallback(async (positions: Record<string, { x: number; y: number }>) => {
    const pid = projectIdRef.current;
    const gid = selectedGraphIdRef.current;
    const entries = Object.entries(positions)
      .filter(([, position]) => Number.isFinite(position.x) && Number.isFinite(position.y))
      .map(([taskId, position]) => ({ taskId, x: Math.round(position.x), y: Math.round(position.y) }));

    if (!pid || !gid || entries.length === 0) {
      return;
    }

    positionSavePendingRef.current = true;
    try {
      const res = await fetch(`/api/projects/${pid}/dependency-views/${gid}/nodes`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodes: entries }),
      });
      const payload = (await res.json()) as {
        success?: boolean;
        data?: DependencyView | DependencyViewMutationResponse;
      };
      const nextView = normalizeDependencyView(payload.data);
      if (res.ok && payload.success && nextView && projectIdRef.current === pid && selectedGraphIdRef.current === gid) {
        setCurrentView(nextView);
      }
    } finally {
      positionSavePendingRef.current = false;
      if (pendingRebuildRef.current) {
        pendingRebuildRef.current = false;
        setViewReloadTick((tick) => tick + 1);
      }
    }
  }, []);

  const handleNodeDragStart: OnNodeDrag = useCallback((_event, node) => {
    isDraggingNodeRef.current = true;
    setSelectedEdgeId(null);
    setSelectedNodeId(node.id);
  }, []);

  const handleNodeDragStop: OnNodeDrag = useCallback(
    (_event, node) => {
      isDraggingNodeRef.current = false;
      if (isCanvasLockedRef.current) {
        return;
      }

      const position = { x: Math.round(node.position.x), y: Math.round(node.position.y) };
      if (position.x === 0 && position.y === 0) {
        position.y = 1;
      }
      setCurrentView((view) =>
        view
          ? {
              ...view,
              nodes: view.nodes.map((item) => (item.taskId === node.id ? { ...item, x: position.x, y: position.y } : item)),
            }
          : view
      );
      void persistNodePositions({ [node.id]: position });
    },
    [persistNodePositions]
  );

  const handleAutoLayout = useCallback(
    async (direction: LayoutDirection = layoutDirection) => {
      const view = currentView;
      if (!view || isCanvasLockedRef.current || isAutoLayoutingRef.current) {
        return;
      }

      const taskIds = new Set(tasks.map((task) => task.id));
      const nodeIds = view.nodes.filter((node) => taskIds.has(node.taskId) && visibleTaskIdSet.has(node.taskId)).map((node) => node.taskId);
      if (nodeIds.length === 0) {
        return;
      }

      isAutoLayoutingRef.current = true;
      setIsAutoLayouting(true);
      try {
        const positions = await computeAutoLayoutPositions(nodeIds, view.edges, DISPLAY_MODE_CONFIG[displayMode], direction);
        setCurrentView({
          ...view,
          nodes: view.nodes.map((node) => {
            const position = positions[node.taskId];
            return position ? { ...node, x: position.x, y: position.y } : node;
          }),
        });
        await persistNodePositions(positions);
        setLayoutTick((tick) => tick + 1);
        window.setTimeout(() => {
          reactFlowInstanceRef.current?.fitView({ padding: 0.2, duration: 260 });
        }, 0);
      } finally {
        isAutoLayoutingRef.current = false;
        setIsAutoLayouting(false);
      }
    },
    [currentView, displayMode, layoutDirection, persistNodePositions, tasks, visibleTaskIdSet]
  );

  const handleLayoutDirectionSelect = useCallback(
    (value: string) => {
      const nextDirection: LayoutDirection = value === 'vertical' ? 'vertical' : 'horizontal';
      if (nextDirection === layoutDirection) {
        return;
      }
      setLayoutDirection(nextDirection);
      setItem(STORAGE_KEYS.GRAPH_LAYOUT_DIRECTION, nextDirection);
      void handleAutoLayout(nextDirection);
    },
    [handleAutoLayout, layoutDirection]
  );

  // Stable callbacks via refs
  const handleAddNext = useCallback(
    (taskId: string) => {
      handleOpenAddTaskModal(taskId);
    },
    [handleOpenAddTaskModal]
  );

  useEffect(() => {
    resetAddTaskState();
    setIsCreateGraphOpen(false);
    setIsCreateTemplateOpen(false);
    setNewGraphName('');
    setNewGraphDesc('');
    setSelectedEdgeId(null);
    setIsUpdatingEdge(false);
    setUpdatingTaskIds(new Set());
  }, [projectId, selectedGraphId, resetAddTaskState]);

  const handleTaskStatusChange = useCallback(
    async (taskId: string, status: TaskStatus) => {
      if (isCanvasLockedRef.current) {
        return false;
      }
      setUpdatingTaskIds((current) => {
        const next = new Set(current);
        next.add(taskId);
        return next;
      });
      try {
        return await onTaskStatusChange(taskId, status);
      } finally {
        setUpdatingTaskIds((current) => {
          const next = new Set(current);
          next.delete(taskId);
          return next;
        });
      }
    },
    [onTaskStatusChange]
  );

  const handleTaskPriorityChange = useCallback(
    async (taskId: string, priority: string) => {
      if (isCanvasLockedRef.current) {
        return;
      }
      setUpdatingTaskIds((current) => {
        const next = new Set(current);
        next.add(taskId);
        return next;
      });
      try {
        await onTaskUpdate(taskId, { priority });
      } finally {
        setUpdatingTaskIds((current) => {
          const next = new Set(current);
          next.delete(taskId);
          return next;
        });
      }
    },
    [onTaskUpdate]
  );

  const handleTaskEditOpen = useCallback(
    (taskId: string) => {
      if (isCanvasLockedRef.current) {
        return;
      }
      const task = tasks.find((item) => item.id === taskId);
      setDescriptionTask({ id: taskId, title: task?.title ?? taskId, startInEdit: true });
    },
    [tasks]
  );

  const handleAddTaskTemplateNext = useCallback(() => {
    const template = taskTemplates.find((item) => item.name === selectedTemplateName);
    if (!template) {
      setTemplateModalError('Select a template first.');
      return;
    }

    const title = template.title || template.name;
    setAddTaskForm({
      title,
      status: 'todo',
      priority: template.priority,
      dueDate: '',
      assignee: '',
      tags: [],
      description: applyTemplateHeading(template.description, title),
    });
    setTemplateModalError('');
    setAddTaskStep('form');
  }, [selectedTemplateName, taskTemplates]);

  const handleAddTaskBackToTemplates = useCallback(() => {
    setAddTaskStep('template');
    setAddTaskForm(null);
    setTemplateModalError('');
  }, []);

  const handleCreateTaskFromForm = useCallback(async () => {
    if (isCanvasLockedRef.current) {
      return;
    }
    const pid = projectIdRef.current;
    const gid = selectedGraphIdRef.current;

    if (!pid || !gid || !addTaskForm) {
      setTemplateModalError('Task details are missing.');
      return;
    }

    const title = addTaskForm.title.trim();
    if (!title) {
      setTemplateModalError('Title is required.');
      return;
    }

    setIsAddingFromTemplate(true);
    setTemplateModalError('');

    try {
      const createRes = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: pid,
          title,
          description: addTaskForm.description,
          status: addTaskForm.status,
          priority: addTaskForm.priority,
          tags: addTaskForm.tags,
          dueDate: addTaskForm.dueDate.trim() || undefined,
          assignee: addTaskForm.assignee.trim() || undefined,
        }),
      });
      const createPayload = (await createRes.json()) as {
        success?: boolean;
        data?: { id: string };
        error?: string;
      };

      if (!createRes.ok || !createPayload.success || !createPayload.data) {
        setTemplateModalError(createPayload.error ?? 'Failed to create task');
        return;
      }

      const taskId = createPayload.data.id;
      const addRes = await fetch(`/api/projects/${pid}/dependency-views/${gid}/nodes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId }),
      });
      const addPayload = (await addRes.json()) as {
        success: boolean;
        data: DependencyView | DependencyViewMutationResponse;
        error?: string;
      };

      if (!addPayload.success) {
        setTemplateModalError(addPayload.error ?? 'Task created, but adding it to the graph failed');
        return;
      }

      let updatedView = normalizeDependencyView(addPayload.data);

      if (addTaskSuccessorId) {
        const edgeRes = await fetch(`/api/projects/${pid}/dependency-views/${gid}/edges`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fromTaskId: addTaskSuccessorId,
            toTaskId: taskId,
            description: addTaskLinkDescription.trim() || undefined,
          }),
        });
        const edgePayload = (await edgeRes.json()) as {
          success: boolean;
          data: DependencyView | DependencyViewMutationResponse;
        };
        if (edgePayload.success) {
          updatedView = normalizeDependencyView(edgePayload.data);
        }
      }

      if (updatedView) {
        setCurrentView(updatedView);
      }

      setIsAddTaskOpen(false);
      setAddTaskSuccessorId(null);
      setSelectedTemplateName(null);
      setAddTaskStep('template');
      setAddTaskForm(null);
    } catch (error) {
      console.error('Failed to create task:', error);
      setTemplateModalError('Failed to create task');
    } finally {
      setIsAddingFromTemplate(false);
    }
  }, [addTaskForm, addTaskSuccessorId, addTaskLinkDescription]);

  const handleAddExistingTask = useCallback(
    async (taskId: string) => {
      if (isCanvasLockedRef.current || isAddingExistingTask) {
        return;
      }

      const pid = projectIdRef.current;
      const gid = selectedGraphIdRef.current;

      if (!pid || !gid) {
        setTemplateModalError('Pick a graph before adding tasks.');
        return;
      }

      setIsAddingExistingTask(true);
      setTemplateModalError('');

      try {
        const addRes = await fetch(`/api/projects/${pid}/dependency-views/${gid}/nodes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ taskId }),
        });
        const addPayload = (await addRes.json()) as {
          success?: boolean;
          data?: DependencyView | DependencyViewMutationResponse;
          error?: string;
        };
        const addedView = normalizeDependencyView(addPayload.data);

        if (!addRes.ok || !addPayload.success || !addedView) {
          setTemplateModalError(addPayload.error ?? 'Failed to add the task to the graph');
          return;
        }

        let updatedView: DependencyView | null = addedView;

        if (addTaskSuccessorId && addTaskSuccessorId !== taskId) {
          const edgeRes = await fetch(`/api/projects/${pid}/dependency-views/${gid}/edges`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fromTaskId: addTaskSuccessorId,
              toTaskId: taskId,
              description: addTaskLinkDescription.trim() || undefined,
            }),
          });
          const edgePayload = (await edgeRes.json()) as {
            success?: boolean;
            data?: DependencyView | DependencyViewMutationResponse;
          };
          const nextView = normalizeDependencyView(edgePayload.data);
          if (edgeRes.ok && edgePayload.success && nextView) {
            updatedView = nextView;
          }
        }

        if (updatedView) {
          setCurrentView(updatedView);
        }

        resetAddTaskState();
      } catch (error) {
        console.error('Failed to add existing task:', error);
        setTemplateModalError('Failed to add the task to the graph');
      } finally {
        setIsAddingExistingTask(false);
      }
    },
    [addTaskSuccessorId, addTaskLinkDescription, isAddingExistingTask, resetAddTaskState]
  );

  const openEditTemplate = useCallback((template: TaskTemplateListItem) => {
    setEditingTemplateName(template.name);
    setCreateTemplateError('');
    setNewTemplateForm({
      name: template.name,
      title: template.title,
      priority: template.priority,
      description: template.description,
    });
    setIsCreateTemplateOpen(true);
  }, []);

  const handleDeleteTemplate = useCallback(
    async (name: string) => {
      if (!window.confirm(`Delete task template "${name}"?`)) {
        return;
      }

      try {
        const res = await fetch(`/api/task-templates/${encodeURIComponent(name)}`, { method: 'DELETE' });
        const payload = (await res.json()) as { success?: boolean; error?: string };
        if (!res.ok || !payload.success) {
          alert(payload.error ?? 'Failed to delete template');
          return;
        }

        if (selectedTemplateName === name) {
          setSelectedTemplateName(null);
        }
        setEditingTemplateName(null);
        setIsCreateTemplateOpen(false);
        await loadTaskTemplates();
      } catch (error) {
        console.error('Failed to delete task template', error);
        alert('Failed to delete template');
      }
    },
    [loadTaskTemplates, selectedTemplateName]
  );

  const handleUpdateGraph = useCallback(async () => {
    if (!editingGraph) {
      return;
    }

    const pid = projectIdRef.current;
    const name = editingGraph.name.trim();
    if (!pid || !name) {
      return;
    }

    setIsSavingGraphEdit(true);
    try {
      const res = await fetch(`/api/projects/${pid}/dependency-views/${editingGraph.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description: editingGraph.description }),
      });
      const payload = (await res.json()) as {
        success?: boolean;
        data?: DependencyView | DependencyViewMutationResponse;
        error?: string;
      };
      const nextView = normalizeDependencyView(payload.data);
      if (!res.ok || !payload.success || !nextView) {
        alert(payload.error ?? 'Failed to update graph');
        return;
      }

      const description = editingGraph.description;
      setGraphs((current) => {
        const next = current.map((graph) => (graph.id === editingGraph.id ? { ...graph, name, description } : graph));
        onGraphsChange(next);
        return next;
      });
      if (selectedGraphIdRef.current === editingGraph.id) {
        setCurrentView(nextView);
      }
      setEditingGraph(null);
    } catch (error) {
      console.error('Failed to update graph', error);
      alert('Failed to update graph');
    } finally {
      setIsSavingGraphEdit(false);
    }
  }, [editingGraph, onGraphsChange]);

  const handleSaveTemplate = useCallback(async () => {
    const name = newTemplateForm.name.trim();
    if (!name) {
      setCreateTemplateError('Template name is required.');
      return;
    }
    if (!newTemplateForm.description.trim()) {
      setCreateTemplateError('Template description is required.');
      return;
    }

    setIsSavingTemplate(true);
    setCreateTemplateError('');

    try {
      const res = await fetch('/api/task-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          title: newTemplateForm.title.trim(),
          priority: newTemplateForm.priority,
          description: newTemplateForm.description,
        }),
      });
      const payload = (await res.json()) as {
        success?: boolean;
        data?: TaskTemplateListItem;
        error?: string;
      };

      if (!res.ok || !payload.success || !payload.data) {
        setCreateTemplateError(payload.error ?? 'Failed to save template');
        return;
      }

      await loadTaskTemplates();
      setSelectedTemplateName(payload.data.name);
      setIsCreateTemplateOpen(false);
      setEditingTemplateName(null);
      setNewTemplateForm({ name: '', title: '', priority: 'medium', description: '' });
    } catch (error) {
      console.error('Failed to save task template:', error);
      setCreateTemplateError('Failed to save template');
    } finally {
      setIsSavingTemplate(false);
    }
  }, [newTemplateForm, loadTaskTemplates]);

  const handleDeleteEdge = useCallback(async (edgeId: string) => {
    if (isCanvasLockedRef.current) return;
    const pid = projectIdRef.current;
    const gid = selectedGraphIdRef.current;
    if (!pid || !gid) return;

    setIsUpdatingEdge(true);
    try {
      const res = await fetch(`/api/projects/${pid}/dependency-views/${gid}/edges/${edgeId}`, {
        method: 'DELETE',
      });
      const payload = (await res.json()) as {
        success?: boolean;
        data?: DependencyView | DependencyViewMutationResponse;
        error?: string;
      };
      const nextView = normalizeDependencyView(payload.data);
      if (!res.ok || !payload.success || !nextView) {
        alert(payload.error ?? 'Failed to delete edge');
        return;
      }
      setCurrentView(nextView);
      setSelectedEdgeId(null);
    } finally {
      setIsUpdatingEdge(false);
    }
  }, []);

  const handleReverseEdge = useCallback(
    async (edgeId: string) => {
      if (isCanvasLockedRef.current) return;
      const pid = projectIdRef.current;
      const gid = selectedGraphIdRef.current;
      const view = currentView;
      if (!pid || !gid || !view) return;

      const edge = view.edges.find((item) => item.id === edgeId);
      if (!edge) return;

      setIsUpdatingEdge(true);
      try {
        const updateRes = await fetch(`/api/projects/${pid}/dependency-views/${gid}/edges/${edgeId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fromTaskId: edge.toTaskId, toTaskId: edge.fromTaskId }),
        });
        const updatePayload = (await updateRes.json()) as {
          success?: boolean;
          data?: DependencyView | DependencyViewMutationResponse;
          error?: string;
        };
        const nextView = normalizeDependencyView(updatePayload.data);
        if (!updateRes.ok || !updatePayload.success || !nextView) {
          alert(updatePayload.error ?? 'Failed to reverse edge');
          return;
        }

        setCurrentView(nextView);
        setSelectedEdgeId(null);
      } finally {
        setIsUpdatingEdge(false);
      }
    },
    [currentView]
  );

  useEffect(() => {
    syncGraphSummary(currentView);
  }, [currentView, syncGraphSummary]);

  const handleEdgeEditRequest = useCallback(
    (edgeId: string) => {
      const viewEdge = currentView?.edges.find((item) => item.id === edgeId);
      if (!viewEdge) {
        return;
      }

      const titleByTaskId = new Map(tasks.map((item) => [item.id, item.title]));
      setEdgeDescription({
        id: viewEdge.id,
        from: titleByTaskId.get(viewEdge.fromTaskId) ?? viewEdge.fromTaskId,
        to: titleByTaskId.get(viewEdge.toTaskId) ?? viewEdge.toTaskId,
        description: viewEdge.description ?? '',
      });
    },
    [currentView, tasks]
  );

  const handleClearSelection = useCallback(() => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  }, []);

  const handleDeleteNodeRequest = useCallback(
    (taskId: string) => {
      if (isCanvasLockedRef.current) {
        return;
      }
      const task = tasks.find((item) => item.id === taskId);

      setDeletePromptError('');
      setNodeDeletePrompt({ taskId, title: task?.title ?? taskId });
    },
    [tasks]
  );

  const handleConfirmNodeDelete = useCallback(async () => {
    if (!nodeDeletePrompt) {
      return;
    }

    const pid = projectIdRef.current;
    const gid = selectedGraphIdRef.current;
    if (!pid || !gid) {
      return;
    }

    setIsDeletingNode(true);
    setDeletePromptError('');
    try {
      const res = await fetch(`/api/projects/${pid}/dependency-views/${gid}/nodes/${nodeDeletePrompt.taskId}`, {
        method: 'DELETE',
      });
      const payload = (await res.json()) as {
        success?: boolean;
        data?: DependencyView | DependencyViewMutationResponse;
        error?: string;
      };
      const nextView = normalizeDependencyView(payload.data);
      if (!res.ok || !payload.success || !nextView) {
        setDeletePromptError(payload.error ?? 'Failed to remove node from the graph');
        return;
      }

      setCurrentView(nextView);
      setSelectedNodeId(null);
      setNodeDeletePrompt(null);
      setTaskDeletePrompt({ taskId: nodeDeletePrompt.taskId, title: nodeDeletePrompt.title });
    } catch (error) {
      setDeletePromptError(error instanceof Error ? error.message : 'Failed to remove node from the graph');
    } finally {
      setIsDeletingNode(false);
    }
  }, [nodeDeletePrompt]);

  const handleConfirmTaskDelete = useCallback(async () => {
    if (!taskDeletePrompt) {
      return;
    }

    setIsDeletingTask(true);
    setDeletePromptError('');
    try {
      const deleted = await onDeleteTask(taskDeletePrompt.taskId);
      if (!deleted) {
        setDeletePromptError('Failed to delete task');
        return;
      }

      setSelectedNodeId(null);
      setTaskDeletePrompt(null);
    } finally {
      setIsDeletingTask(false);
    }
  }, [taskDeletePrompt, onDeleteTask]);

  // Rebuild ReactFlow graph whenever the view or task list changes
  useEffect(() => {
    if (isDraggingNodeRef.current || positionSavePendingRef.current) {
      pendingRebuildRef.current = true;
      return;
    }

    if (!currentView) {
      setNodes([]);
      setEdges([]);
      setSelectedEdgeId(null);
      return;
    }

    const taskMap = new Map(tasks.map((t) => [t.id, t]));
    const layoutConfig = DISPLAY_MODE_CONFIG[displayMode];
    const visibleViewNodes = currentView.nodes.filter((node) => taskMap.has(node.taskId) && visibleTaskIdSet.has(node.taskId));
    const visibleViewNodeIds = new Set(visibleViewNodes.map((node) => node.taskId));

    // React Flow resets node measurements (and hides the node) when a rebuilt node loses `measured`,
    // and the resize observer does not re-fire for unchanged sizes, so carry the measurements over.
    const measurementModeKey = `${displayMode}:${isCanvasLocked ? 'locked' : 'editable'}`;
    const canReuseMeasurements = measuredModeKeyRef.current === measurementModeKey;
    measuredModeKeyRef.current = measurementModeKey;
    const previousNodesById = new Map(nodesRef.current.map((node) => [node.id, node]));

    const buildNodes = (positions: Map<string, { x: number; y: number }>): TaskFlowNode[] =>
      visibleViewNodes.map((n) => {
        const task = taskMap.get(n.taskId) as TaskItem;
        const blockingTasks = currentView.edges
          .filter((edge) => edge.toTaskId === n.taskId)
          .map((edge) => taskMap.get(edge.fromTaskId))
          .filter((upstreamTask): upstreamTask is TaskItem => upstreamTask !== undefined)
          .filter((upstreamTask) => upstreamTask.status !== 'done');
        const previousNode = canReuseMeasurements ? previousNodesById.get(n.taskId) : undefined;

        return {
          id: n.taskId,
          type: 'taskNode' as const,
          position: positions.get(n.taskId) ?? { x: 0, y: 0 },
          dragHandle: `.${DRAG_HANDLE_CLASS}`,
          measured: previousNode?.measured,
          selected: n.taskId === selectedNodeId,
          data: {
            task,
            tagMap,
            isDone: task.status === 'done',
            isReady: blockingTasks.length === 0,
            blockedByTitles: blockingTasks.map((blockingTask) => blockingTask.title),
            displayMode,
            layoutDirection,
            onAddNext: handleAddNext,
            onDeleteRequest: handleDeleteNodeRequest,
            onClearSelection: handleClearSelection,
            onStatusChange: handleTaskStatusChange,
            onPriorityChange: handleTaskPriorityChange,
            onEditTask: handleTaskEditOpen,
            isStatusUpdating: updatingTaskIds.has(n.taskId),
            isLocked: isCanvasLocked,
          } as unknown as TaskNodeData,
        };
      });

    const viewEdges: TaskFlowEdge[] = currentView.edges
      .filter((edge) => visibleViewNodeIds.has(edge.fromTaskId) && visibleViewNodeIds.has(edge.toTaskId))
      .map((edge) => {
        const sourceTaskStatus = taskMap.get(edge.fromTaskId)?.status ?? 'todo';
        const palette = getEdgePalette(sourceTaskStatus, selectedEdgeId === edge.id);

        return {
          id: edge.id,
          source: edge.fromTaskId,
          target: edge.toTaskId,
          type: 'layoutedEdge',
          selected: selectedEdgeId === edge.id,
          markerEnd: { type: MarkerType.ArrowClosed, color: palette.stroke },
          animated: palette.animated,
          style: {
            stroke: palette.stroke,
            strokeWidth: palette.strokeWidth,
            opacity: palette.opacity,
          },
          data: {
            sourceStatus: sourceTaskStatus,
            description: edge.description ?? null,
            isLocked: isCanvasLocked,
            isUpdating: isUpdatingEdge,
            onEditDescription: handleEdgeEditRequest,
            onReverse: handleReverseEdge,
            onDelete: handleDeleteEdge,
          },
        };
      });

    const storedPositions = new Map<string, { x: number; y: number }>();
    let needsAutoLayout = false;
    for (const node of visibleViewNodes) {
      if (hasStoredPosition(node)) {
        storedPositions.set(node.taskId, { x: node.x, y: node.y });
      } else {
        needsAutoLayout = true;
      }
    }

    if (!needsAutoLayout) {
      setNodes(buildNodes(storedPositions));
      setEdges(viewEdges);
      return;
    }

    let isCancelled = false;

    void (async () => {
      const computed = await computeAutoLayoutPositions([...visibleViewNodeIds], currentView.edges, layoutConfig, layoutDirection);

      if (isCancelled) {
        return;
      }

      const positions = new Map<string, { x: number; y: number }>();
      for (const taskId of visibleViewNodeIds) {
        positions.set(taskId, computed[taskId] ?? storedPositions.get(taskId) ?? { x: 0, y: 0 });
      }

      setNodes(buildNodes(positions));
      setEdges(viewEdges);
      setLayoutTick((tick) => tick + 1);
      void persistNodePositions(Object.fromEntries(positions));
    })();

    return () => {
      isCancelled = true;
    };
  }, [
    currentView,
    tasks,
    tagMap,
    handleAddNext,
    handleDeleteNodeRequest,
    handleEdgeEditRequest,
    handleReverseEdge,
    handleDeleteEdge,
    handleClearSelection,
    handleTaskStatusChange,
    handleTaskPriorityChange,
    handleTaskEditOpen,
    selectedEdgeId,
    selectedNodeId,
    displayMode,
    layoutDirection,
    isUpdatingEdge,
    setNodes,
    setEdges,
    updatingTaskIds,
    visibleTaskIdSet,
    isCanvasLocked,
    persistNodePositions,
  ]);

  useEffect(() => {
    if (!currentView || !selectedEdgeId) {
      return;
    }
    const stillExists = currentView.edges.some((edge) => edge.id === selectedEdgeId);
    if (!stillExists) {
      setSelectedEdgeId(null);
    }
  }, [currentView, selectedEdgeId]);

  // Drag connect between handles
  const handleConnect: OnConnect = useCallback((connection) => {
    if (isCanvasLockedRef.current) return;
    const pid = projectIdRef.current;
    const gid = selectedGraphIdRef.current;
    if (!pid || !gid || !connection.source || !connection.target) return;
    void (async () => {
      const res = await fetch(`/api/projects/${pid}/dependency-views/${gid}/edges`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromTaskId: connection.source, toTaskId: connection.target }),
      });
      const payload = (await res.json()) as { success: boolean; data: DependencyView | DependencyViewMutationResponse };
      if (payload.success) {
        setCurrentView(normalizeDependencyView(payload.data));
      }
    })();
  }, []);

  // Delete edges via keyboard
  const handleEdgesDelete: OnEdgesDelete = useCallback((deletedEdges) => {
    if (isCanvasLockedRef.current) return;
    const pid = projectIdRef.current;
    const gid = selectedGraphIdRef.current;
    if (!pid || !gid) return;
    void (async () => {
      for (const edge of deletedEdges) {
        const res = await fetch(`/api/projects/${pid}/dependency-views/${gid}/edges/${edge.id}`, {
          method: 'DELETE',
        });
        const payload = (await res.json()) as { success: boolean; data: DependencyView | DependencyViewMutationResponse };
        if (payload.success) {
          setCurrentView(normalizeDependencyView(payload.data));
          if (edge.id === selectedEdgeIdRef.current) {
            setSelectedEdgeId(null);
          }
        }
      }
    })();
  }, []);

  const isCompact = displayMode === 'compact';
  const handleEdgeClick: EdgeMouseHandler = useCallback((_event, edge) => {
    if (isCanvasLockedRef.current) return;
    setSelectedEdgeId(edge.id);
    setSelectedNodeId(null);
  }, []);

  const handleNodeClick: NodeMouseHandler = useCallback((_event, node) => {
    if (isCanvasLockedRef.current) return;
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
  }, []);

  const handleNodeDoubleClick: NodeMouseHandler = useCallback((_event, node) => {
    const task = (node.data as unknown as TaskNodeData | undefined)?.task;
    setDescriptionTask({ id: node.id, title: task?.title ?? node.id });
  }, []);

  const handleEdgeDoubleClick: EdgeMouseHandler = useCallback(
    (_event, edge) => {
      handleEdgeEditRequest(edge.id);
    },
    [handleEdgeEditRequest]
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (isCanvasLockedRef.current) {
        return;
      }

      if (descriptionTask || edgeDescription || nodeDeletePrompt || taskDeletePrompt) {
        return;
      }

      if (selectedNodeId) {
        event.preventDefault();
        handleDeleteNodeRequest(selectedNodeId);
        return;
      }

      if (selectedEdgeId) {
        event.preventDefault();
        void handleDeleteEdge(selectedEdgeId);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedNodeId,
    selectedEdgeId,
    descriptionTask,
    edgeDescription,
    nodeDeletePrompt,
    taskDeletePrompt,
    handleDeleteNodeRequest,
    handleDeleteEdge,
  ]);

  const handleExportImage = useCallback(async () => {
    const viewport = reactFlowWrapperRef.current?.querySelector('.react-flow__viewport');
    if (!(viewport instanceof HTMLElement)) {
      alert('Graph canvas is not ready to export yet.');
      return;
    }

    setIsExportingImage(true);
    try {
      reactFlowInstanceRef.current?.fitView({ padding: 0.2, duration: 0 });
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });

      const dataUrl = await toPng(viewport, {
        backgroundColor: '#f8fafc',
        pixelRatio: 2,
        cacheBust: true,
      });

      const downloadLink = document.createElement('a');
      const exportName =
        (currentView?.name || 'dependency-graph')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'dependency-graph';
      downloadLink.download = `${exportName}.png`;
      downloadLink.href = dataUrl;
      downloadLink.click();
    } catch (error) {
      console.error('Failed to export graph image:', error);
      alert('Failed to export graph image. Please try again.');
    } finally {
      setIsExportingImage(false);
    }
  }, [currentView?.name]);

  const handleToggleFullscreen = useCallback(async () => {
    const wrapper = reactFlowWrapperRef.current;
    if (!wrapper) {
      return;
    }

    try {
      if (document.fullscreenElement === wrapper) {
        await document.exitFullscreen();
      } else {
        await wrapper.requestFullscreen();
      }
    } catch (error) {
      console.error('Failed to toggle graph fullscreen mode:', error);
    }
  }, []);

  // Create graph
  const handleCreateGraph = useCallback(async () => {
    const pid = projectIdRef.current;
    if (!pid || !newGraphName.trim()) return;
    const res = await fetch(`/api/projects/${pid}/dependency-views`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newGraphName.trim(), description: newGraphDesc }),
    });
    const payload = (await res.json()) as { success: boolean; data: DependencyView | DependencyViewMutationResponse };
    if (payload.success) {
      const v = normalizeDependencyView(payload.data);
      if (!v) {
        return;
      }
      const summary: GraphSummary = {
        id: v.id,
        name: v.name,
        description: v.description,
        dimension: v.dimension,
        revision: v.revision,
        nodeCount: v.nodes.length,
      };
      const updated = [...graphs, summary];
      setGraphs(updated);
      onGraphsChange(updated);
      setSelectedGraphId(v.id);
      setNewGraphName('');
      setNewGraphDesc('');
      setIsCreateGraphOpen(false);
    }
  }, [newGraphName, newGraphDesc, graphs, onGraphsChange]);

  // Delete graph
  const handleDeleteGraph = useCallback(
    async (graphId: string) => {
      const pid = projectIdRef.current;
      if (!pid || !confirm('Delete this dependency graph? This cannot be undone.')) return;
      const res = await fetch(`/api/projects/${pid}/dependency-views/${graphId}`, { method: 'DELETE' });
      if (res.ok) {
        const updated = graphs.filter((g) => g.id !== graphId);
        setGraphs(updated);
        onGraphsChange(updated);
        if (selectedGraphId === graphId) {
          setSelectedGraphId(updated.length > 0 ? updated[0].id : null);
        }
      }
    },
    [graphs, onGraphsChange, selectedGraphId]
  );

  if (!projectId) {
    return (
      <div className="relative flex min-h-[60vh] flex-1 items-center justify-center">
        {canvasOverlay}
        <div className="text-center text-slate-400">
          <div className="text-5xl mb-4">🖥️</div>
          <p className="font-semibold text-slate-500">Select a project to manage dependency graphs</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-0 lg:flex-row">
      {/* Sidebar */}
      <aside
        className={`flex flex-shrink-0 flex-col overflow-hidden rounded-2xl bg-white/45 shadow-sm backdrop-blur-sm transition-all duration-300 ${
          isGraphListCollapsedEffective
            ? 'pointer-events-none mb-0 max-h-0 min-h-0 min-w-0 border-0 p-0 opacity-0 lg:mr-0 lg:w-0 lg:max-h-0 lg:min-h-0'
            : `mb-3 min-h-[160px] border border-white/60 p-3 sm:p-4 lg:mb-0 lg:mr-4 lg:min-h-[200px] ${isCompact ? 'lg:w-48' : 'lg:w-56'}`
        }`}
      >
        <div className="mb-4 flex shrink-0 items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-[10px] font-black uppercase tracking-widest text-slate-400">Graphs</h2>
            {projectName && <p className="mt-0.5 truncate text-xs font-semibold text-slate-600">{projectName}</p>}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => onGraphListCollapsedChange(true)}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/80 bg-white text-slate-500 hover:text-slate-800 hover:shadow-sm transition-all"
              title="Collapse graph list"
              aria-label="Collapse graph list"
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => setIsCreateGraphOpen(true)}
              className="w-8 h-8 flex-shrink-0 flex items-center justify-center bg-emerald-500 text-white rounded-full hover:bg-emerald-600 active:scale-95 transition-all shadow-sm shadow-emerald-500/30 text-xl leading-none"
              title="Create new graph"
            >
              +
            </button>
          </div>
        </div>

        <div className="min-h-[110px] max-h-[36vh] flex-1 overflow-y-auto pr-1 lg:max-h-none lg:min-h-[110px]">
          <div className="space-y-1.5">
            {graphs.length === 0 ? (
              <div className="py-10 text-center text-slate-400">
                <div className="text-3xl mb-2">📊</div>
                <p className="text-xs font-medium">No graphs yet</p>
                <p className="text-xs text-slate-300">Click + to create one</p>
              </div>
            ) : (
              graphs.map((graph) => (
                <div key={graph.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => setSelectedGraphId(graph.id)}
                    className={`w-full rounded-xl transition-all duration-300 ${
                      selectedGraphId === graph.id
                        ? 'bg-white shadow-md ring-1 ring-slate-100 text-slate-900 font-bold'
                        : 'text-slate-500 hover:bg-white/50 hover:text-slate-800'
                    } text-left px-3 py-2.5 text-sm`}
                  >
                    <div className="truncate pr-12">{graph.name}</div>
                    <div
                      className={`text-[10px] mt-0.5 font-bold px-2 py-0.5 rounded-full inline-block ${selectedGraphId === graph.id ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}
                    >
                      {selectedGraphId === graph.id && currentView ? currentView.nodes.length : graph.nodeCount} nodes
                    </div>
                  </button>
                  <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-all">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingGraph({ id: graph.id, name: graph.name, description: graph.description ?? '' });
                      }}
                      className="p-1.5 text-slate-300 hover:text-emerald-500 transition-all rounded-lg hover:bg-emerald-50"
                      title="Edit graph"
                      aria-label="Edit graph"
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteGraph(graph.id);
                      }}
                      className="p-1.5 text-slate-300 hover:text-rose-500 transition-all rounded-lg hover:bg-rose-50"
                      title="Delete graph"
                      aria-label="Delete graph"
                    >
                      <svg aria-hidden="true" className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </aside>

      {/* Main Canvas */}
      <div
        ref={reactFlowWrapperRef}
        className={`roadmap-graph relative h-[60vh] flex-none overflow-hidden bg-slate-50 lg:h-auto lg:min-h-0 lg:flex-1 ${isCanvasLocked ? 'roadmap-graph-locked' : ''} ${isCanvasFullscreen ? 'h-screen w-screen rounded-none border-0 shadow-none' : 'rounded-2xl border border-white/50 shadow-sm'}`}
      >
        {canvasOverlay}
        {!selectedGraphId ? (
          <div className="flex items-center justify-center h-full">
            <div className="text-center text-slate-400">
              <div className="text-5xl mb-4">🗺️</div>
              <p className="font-semibold text-slate-500">
                {graphs.length === 0 ? 'Create a graph to get started' : 'Select a graph to view'}
              </p>
            </div>
          </div>
        ) : isLoading ? (
          <div className="flex items-center justify-center h-full">
            <div className="text-center text-slate-400">
              <div className="text-3xl mb-3 animate-spin">⟳</div>
              <p className="text-sm font-medium">Loading graph…</p>
            </div>
          </div>
        ) : (
          <>
            {/* Toolbar overlay */}
            <div
              className={`absolute left-3 right-3 top-3 z-10 flex flex-wrap items-center gap-2 lg:right-auto ${leadingOverlayCount >= 2 ? 'left-24' : leadingOverlayCount === 1 ? 'left-14' : ''}`}
            >
              <button
                type="button"
                onClick={() => handleOpenAddTaskModal(null)}
                disabled={isCanvasLocked}
                title={isCanvasLocked ? 'Unlock the canvas padlock to edit the graph' : undefined}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white rounded-xl shadow-sm border border-slate-100 hover:border-emerald-200 hover:shadow-md text-xs font-bold text-slate-700 transition-all disabled:cursor-not-allowed disabled:border-slate-100 disabled:text-slate-400 disabled:hover:shadow-sm"
              >
                <span className="text-emerald-500 text-sm leading-none">+</span> Add Task
              </button>
              <div className="flex items-stretch overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm transition-all hover:border-indigo-200 hover:shadow-md">
                <button
                  type="button"
                  onClick={() => void handleAutoLayout()}
                  disabled={isCanvasLocked || isAutoLayouting || nodes.length === 0}
                  title={
                    isCanvasLocked
                      ? 'Unlock the canvas padlock to relayout the graph'
                      : `Arrange all nodes with the automatic layout (${layoutDirection})`
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 transition-all disabled:cursor-not-allowed disabled:text-slate-400"
                >
                  <span className={`text-indigo-500 text-sm leading-none ${isAutoLayouting ? 'animate-spin' : ''}`}>✦</span>
                  {isAutoLayouting ? 'Layouting...' : 'Auto layout'}
                </button>
                <SelectMenu
                  label="Layout direction"
                  value={layoutDirection}
                  items={LAYOUT_DIRECTION_MENU_ITEMS}
                  onSelect={handleLayoutDirectionSelect}
                  disabled={isCanvasLocked || isAutoLayouting || nodes.length === 0}
                  title={isCanvasLocked ? 'Unlock the canvas padlock to choose a layout direction' : 'Choose the auto layout direction'}
                  ariaLabel="Choose the auto layout direction"
                  menuWidth={208}
                  triggerClassName="flex items-center gap-1 border-l border-slate-100 pl-2 pr-1.5 text-xs font-bold text-slate-500 transition-colors hover:text-indigo-600 disabled:cursor-not-allowed disabled:text-slate-300"
                  trigger={
                    <span className="flex items-center gap-1">
                      <span aria-hidden="true" className="text-sm leading-none">
                        {layoutDirection === 'vertical' ? '↓' : '→'}
                      </span>
                      <svg aria-hidden="true" className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
                      </svg>
                    </span>
                  }
                />
              </div>
              {isCanvasLocked && (
                <span
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-xs font-bold text-amber-700 shadow-sm"
                  title="The graph is read-only. Click the closed padlock in the bottom-left corner to unlock editing."
                >
                  <span aria-hidden="true">🔒</span>
                  Read-only
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleExportImage()}
                disabled={isExportingImage || nodes.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white rounded-xl shadow-sm border border-slate-100 hover:border-sky-200 hover:shadow-md text-xs font-bold text-slate-700 transition-all disabled:cursor-not-allowed disabled:border-slate-100 disabled:text-slate-400"
              >
                <span className="text-sky-500 text-sm leading-none">↓</span>
                {isExportingImage ? 'Exporting...' : 'Export PNG'}
              </button>
              <button
                type="button"
                onClick={() => void handleToggleFullscreen()}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white rounded-xl shadow-sm border border-slate-100 hover:border-violet-200 hover:shadow-md text-xs font-bold text-slate-700 transition-all"
                title={isCanvasFullscreen ? 'Exit fullscreen' : 'View graph in fullscreen'}
              >
                <span className="text-violet-500 text-sm leading-none">⛶</span>
                {isCanvasFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              </button>
            </div>

            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={handleConnect}
              onEdgesDelete={handleEdgesDelete}
              onEdgeClick={handleEdgeClick}
              onNodeClick={handleNodeClick}
              onNodeDoubleClick={handleNodeDoubleClick}
              onEdgeDoubleClick={handleEdgeDoubleClick}
              onPaneClick={handleClearSelection}
              onNodeDragStart={handleNodeDragStart}
              onNodeDragStop={handleNodeDragStop}
              onInit={(instance) => {
                reactFlowInstanceRef.current = instance;
              }}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              nodesDraggable={!isCanvasLocked}
              nodesConnectable={!isCanvasLocked}
              elementsSelectable={!isCanvasLocked}
              panOnDrag={[1]}
              selectionOnDrag={false}
              zoomOnDoubleClick={false}
              fitView
              fitViewOptions={{ padding: 0.2 }}
              minZoom={0.1}
              maxZoom={2}
              deleteKeyCode={null}
            >
              <style>{GRAPH_MOTION_STYLES}</style>
              <Background gap={24} color="#e2e8f0" />
              <CanvasInteractivitySync locked={isCanvasLocked} />
              <CanvasNodeMeasureSync
                nodeIdsKey={nodeIdsKey}
                displayMode={displayMode}
                layoutDirection={layoutDirection}
                layoutTick={layoutTick}
                locked={isCanvasLocked}
              />
              <Controls
                className="!rounded-xl !shadow-md !border-0 !bg-white"
                onInteractiveChange={(interactive) => setIsCanvasLocked(!interactive)}
              />
            </ReactFlow>

            {nodes.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="text-center">
                  <div className="text-4xl mb-3">✨</div>
                  <p className="text-sm font-semibold text-slate-500">No tasks in this graph yet</p>
                  <p className="text-xs text-slate-400 mt-1">Click “Add Task” above to add nodes</p>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {editingGraph &&
        createPortal(
          <div className="fixed inset-0 bg-black/40 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
              <div className="px-6 py-5 border-b border-slate-100">
                <h2 className="text-lg font-bold text-slate-900">Edit Dependency Graph</h2>
                <p className="text-sm text-slate-500 mt-0.5">Rename the graph or change its description</p>
              </div>
              <div className="p-6 space-y-4">
                <div>
                  <label htmlFor="dependency-graph-edit-name" className="block text-sm font-semibold text-slate-700 mb-1.5">
                    Graph Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="dependency-graph-edit-name"
                    type="text"
                    value={editingGraph.name}
                    onChange={(e) => setEditingGraph({ ...editingGraph, name: e.target.value })}
                    className="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-sm transition-all"
                  />
                </div>
                <div>
                  <label htmlFor="dependency-graph-edit-description" className="block text-sm font-semibold text-slate-700 mb-1.5">
                    Description
                  </label>
                  <textarea
                    id="dependency-graph-edit-description"
                    value={editingGraph.description}
                    onChange={(e) => setEditingGraph({ ...editingGraph, description: e.target.value })}
                    placeholder="Optional description…"
                    rows={2}
                    className="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-sm resize-none transition-all"
                  />
                </div>
              </div>
              <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingGraph(null)}
                  className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleUpdateGraph()}
                  disabled={!editingGraph.name.trim() || isSavingGraphEdit}
                  className="px-5 py-2 text-sm font-bold bg-emerald-500 text-white rounded-xl hover:bg-emerald-600 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-all shadow-sm shadow-emerald-500/20"
                >
                  {isSavingGraphEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {isCreateGraphOpen &&
        createPortal(
          <div className="fixed inset-0 bg-black/40 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
              <div className="px-6 py-5 border-b border-slate-100">
                <h2 className="text-lg font-bold text-slate-900">Create Dependency Graph</h2>
                <p className="text-sm text-slate-500 mt-0.5">Visualize task dependencies as a directed graph</p>
              </div>
              <div className="p-6 space-y-4">
                <div>
                  <label htmlFor="dependency-graph-name" className="block text-sm font-semibold text-slate-700 mb-1.5">
                    Graph Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="dependency-graph-name"
                    type="text"
                    value={newGraphName}
                    onChange={(e) => setNewGraphName(e.target.value)}
                    placeholder="e.g. Sprint 1 Dependencies"
                    className="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-sm transition-all"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newGraphName.trim()) void handleCreateGraph();
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="dependency-graph-description" className="block text-sm font-semibold text-slate-700 mb-1.5">
                    Description
                  </label>
                  <textarea
                    id="dependency-graph-description"
                    value={newGraphDesc}
                    onChange={(e) => setNewGraphDesc(e.target.value)}
                    placeholder="Optional description…"
                    rows={2}
                    className="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-sm resize-none transition-all"
                  />
                </div>
              </div>
              <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsCreateGraphOpen(false)}
                  className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreateGraph()}
                  disabled={!newGraphName.trim()}
                  className="px-5 py-2 text-sm font-bold bg-emerald-500 text-white rounded-xl hover:bg-emerald-600 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-all shadow-sm shadow-emerald-500/20"
                >
                  Create Graph
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {isAddTaskOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl">
              <div className="border-b border-slate-100 px-6 py-5">
                <h2 className="text-lg font-bold text-slate-900">
                  {addTaskStep === 'form'
                    ? `New task${selectedTemplateName ? ` from template "${selectedTemplateName}"` : ''}`
                    : addTaskStep === 'existing'
                      ? addTaskSuccessorId
                        ? 'Add Next Task from Project'
                        : 'Add Existing Task to Graph'
                      : addTaskSuccessorId
                        ? 'Add Next Task'
                        : 'Add Task to Graph'}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {addTaskStep === 'form'
                    ? 'Fill in the task details: the task is created in the project and added to the graph.'
                    : addTaskStep === 'existing'
                      ? 'Pick a task from this project that is not in this graph yet. A task can live in several graphs of the same project.'
                      : 'Pick a task template to start from, then fill in the task details.'}
                </p>
                {addTaskStep !== 'form' && (
                  <div className="mt-4 inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => {
                        setAddTaskStep('template');
                        setTemplateModalError('');
                      }}
                      className={`rounded-lg px-3 py-1.5 transition-colors ${addTaskStep === 'template' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                      New task
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddTaskStep('existing');
                        setTemplateModalError('');
                      }}
                      className={`rounded-lg px-3 py-1.5 transition-colors ${addTaskStep === 'existing' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                      Existing task
                    </button>
                  </div>
                )}
              </div>

              {addTaskStep === 'template' ? (
                <>
                  <div className="max-h-80 space-y-2 overflow-y-auto px-6 py-5">
                    {isTaskTemplatesLoading && taskTemplates.length === 0 && <p className="text-sm text-slate-400">Loading templates...</p>}
                    {!isTaskTemplatesLoading && taskTemplates.length === 0 && (
                      <p className="text-sm text-slate-400">No templates yet. Create your own template to start.</p>
                    )}
                    {taskTemplates.map((template) => {
                      const isSelected = selectedTemplateName === template.name;
                      const preview =
                        template.description
                          .split('\n')
                          .map((line) => line.trim())
                          .find((line) => line && !line.startsWith('#')) ?? '';

                      return (
                        <div key={template.name} className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTemplateName(template.name);
                              setTemplateModalError('');
                            }}
                            className={`min-w-0 flex-1 rounded-xl border-2 px-4 py-3 text-left transition-all ${isSelected ? 'border-emerald-500 bg-emerald-50' : 'border-transparent hover:border-slate-200 hover:bg-slate-50'}`}
                          >
                            <div className="flex items-center gap-2">
                              <span className="truncate font-semibold text-slate-800">{template.name}</span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${template.source === 'user' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}
                              >
                                {template.source}
                              </span>
                            </div>
                            {preview && <p className="mt-1 line-clamp-1 text-xs text-slate-400">{preview}</p>}
                          </button>
                          {template.source === 'user' && (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditTemplate(template)}
                                title="Edit template"
                                aria-label={`Edit template ${template.name}`}
                                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600 transition-colors hover:border-emerald-200 hover:text-emerald-600"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteTemplate(template.name)}
                                title="Delete template"
                                aria-label={`Delete template ${template.name}`}
                                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600 transition-colors hover:border-rose-200 hover:text-rose-600"
                              >
                                Delete
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {templateModalError && <p className="px-6 pb-3 text-sm font-medium text-rose-600">{templateModalError}</p>}

                  <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-6 py-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTemplateName(null);
                        setCreateTemplateError('');
                        setNewTemplateForm({ name: '', title: '', priority: 'medium', description: '' });
                        setIsCreateTemplateOpen(true);
                      }}
                      className="rounded-xl px-4 py-2 text-sm font-bold text-emerald-700 transition-colors hover:bg-emerald-50"
                    >
                      New template
                    </button>
                    <button
                      type="button"
                      onClick={resetAddTaskState}
                      className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleAddTaskTemplateNext}
                      disabled={!selectedTemplateName}
                      className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-bold text-white shadow-sm shadow-emerald-500/20 transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      Next
                    </button>
                  </div>
                </>
              ) : addTaskStep === 'existing' ? (
                <>
                  <div className="px-6 pt-5">
                    <input
                      type="search"
                      value={existingTaskQuery}
                      onChange={(event) => setExistingTaskQuery(event.target.value)}
                      placeholder="Search tasks in this project..."
                      className="w-full rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-700 outline-none transition-colors focus:border-emerald-400"
                    />
                  </div>
                  <div className="max-h-80 space-y-2 overflow-y-auto px-6 py-4">
                    {existingTaskCandidates.length === 0 ? (
                      <p className="text-sm text-slate-400">
                        {existingTaskQuery.trim()
                          ? 'No matching tasks outside this graph.'
                          : 'Every task of this project is already in this graph.'}
                      </p>
                    ) : (
                      existingTaskCandidates.map((task) => (
                        <button
                          key={task.id}
                          type="button"
                          onClick={() => void handleAddExistingTask(task.id)}
                          disabled={isAddingExistingTask}
                          className="flex w-full items-center justify-between gap-3 rounded-xl border-2 border-transparent px-4 py-3 text-left transition-all hover:border-emerald-200 hover:bg-emerald-50 disabled:cursor-wait disabled:opacity-60"
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-slate-800">{task.title}</span>
                            <span className="mt-0.5 block text-[11px] font-bold uppercase tracking-wide text-slate-400">
                              {task.status} · {task.priority}
                            </span>
                          </span>
                          <span className="shrink-0 rounded-lg bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-700">
                            {isAddingExistingTask ? 'Adding...' : 'Add'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                  {addTaskSuccessorId && (
                    <div className="px-6 pb-3">
                      <label
                        htmlFor="task-existing-link-description"
                        className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400"
                      >
                        Reason for the link (optional)
                      </label>
                      <input
                        id="task-existing-link-description"
                        type="text"
                        value={addTaskLinkDescription}
                        onChange={(event) => setAddTaskLinkDescription(event.target.value)}
                        placeholder="Why this task comes after the current one"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none transition-colors focus:border-emerald-400"
                      />
                    </div>
                  )}
                  {templateModalError && <p className="px-6 pb-3 text-sm font-medium text-rose-600">{templateModalError}</p>}
                  <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-6 py-4">
                    <button
                      type="button"
                      onClick={resetAddTaskState}
                      className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="max-h-[60vh] overflow-y-auto px-6 py-5">
                    {addTaskForm && (
                      <TaskFormFields
                        form={addTaskForm}
                        onChange={setAddTaskForm}
                        tags={tags}
                        onCreateTag={onCreateTag}
                        idPrefix="task-create"
                      />
                    )}
                    {templateModalError && <p className="mt-3 text-sm font-medium text-rose-600">{templateModalError}</p>}
                    {addTaskSuccessorId && (
                      <div className="mt-4">
                        <label
                          htmlFor="task-create-link-description"
                          className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400"
                        >
                          Reason for the link (optional)
                        </label>
                        <input
                          id="task-create-link-description"
                          type="text"
                          value={addTaskLinkDescription}
                          onChange={(event) => setAddTaskLinkDescription(event.target.value)}
                          placeholder="Why this task comes after the current one"
                          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none transition-colors focus:border-emerald-400"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-6 py-4">
                    <button
                      type="button"
                      onClick={handleAddTaskBackToTemplates}
                      className="rounded-xl px-4 py-2 text-sm font-bold text-emerald-700 transition-colors hover:bg-emerald-50"
                    >
                      Back to templates
                    </button>
                    <button
                      type="button"
                      onClick={resetAddTaskState}
                      className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCreateTaskFromForm()}
                      disabled={isAddingFromTemplate || !addTaskForm}
                      className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-bold text-white shadow-sm shadow-emerald-500/20 transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      {isAddingFromTemplate ? 'Creating...' : addTaskSuccessorId ? 'Create & link' : 'Create task'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body
        )}

      {isCreateTemplateOpen &&
        createPortal(
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
              <div className="border-b border-slate-100 px-6 py-5">
                <h2 className="text-lg font-bold text-slate-900">{editingTemplateName ? 'Edit Task Template' : 'New Task Template'}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {editingTemplateName
                    ? 'Update the default title, priority and markdown body of this template.'
                    : 'Templates are stored next to your projects and can be reused in any project or from MCP.'}
                </p>
              </div>
              <div className="space-y-4 p-6">
                <div>
                  <label htmlFor="new-template-name" className="mb-1 block text-sm font-semibold text-slate-700">
                    Name *
                  </label>
                  <input
                    id="new-template-name"
                    type="text"
                    value={newTemplateForm.name}
                    onChange={(event) => setNewTemplateForm({ ...newTemplateForm, name: event.target.value })}
                    placeholder="e.g. bugfix, feature, release"
                    disabled={editingTemplateName !== null}
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
                    autoFocus
                  />
                </div>
                <div>
                  <label htmlFor="new-template-title" className="mb-1 block text-sm font-semibold text-slate-700">
                    Default title
                  </label>
                  <input
                    id="new-template-title"
                    type="text"
                    value={newTemplateForm.title}
                    onChange={(event) => setNewTemplateForm({ ...newTemplateForm, title: event.target.value })}
                    placeholder="e.g. Fix bug"
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label htmlFor="new-template-priority" className="mb-1 block text-sm font-semibold text-slate-700">
                    Priority
                  </label>
                  <select
                    id="new-template-priority"
                    value={newTemplateForm.priority}
                    onChange={(event) => setNewTemplateForm({ ...newTemplateForm, priority: event.target.value as TaskPriority })}
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="new-template-description" className="mb-1 block text-sm font-semibold text-slate-700">
                    Description (markdown) *
                  </label>
                  <textarea
                    id="new-template-description"
                    value={newTemplateForm.description}
                    onChange={(event) => setNewTemplateForm({ ...newTemplateForm, description: event.target.value })}
                    rows={8}
                    placeholder={'# Task title\n\n## Goal\n...\n\n## Acceptance criteria\n- [ ] ...'}
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 font-mono text-xs leading-relaxed focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                {createTemplateError && <p className="text-sm font-medium text-rose-600">{createTemplateError}</p>}
              </div>
              <div className="flex items-center gap-3 border-t border-slate-100 px-6 py-4">
                {editingTemplateName && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteTemplate(editingTemplateName)}
                    disabled={isSavingTemplate}
                    className="rounded-xl bg-rose-500 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    Delete template
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsCreateTemplateOpen(false);
                    setEditingTemplateName(null);
                  }}
                  className="ml-auto rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveTemplate()}
                  disabled={isSavingTemplate}
                  className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-bold text-white shadow-sm shadow-emerald-500/20 transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                >
                  {isSavingTemplate ? 'Saving...' : 'Save template'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {descriptionTask && (
        <TaskDescriptionModal
          projectId={projectId}
          taskId={descriptionTask.id}
          title={descriptionTask.title}
          tags={tags}
          startInEdit={descriptionTask.startInEdit}
          readOnly={isCanvasLocked}
          onClose={() => setDescriptionTask(null)}
          onSaveTask={onTaskUpdate}
          onCreateTag={onCreateTag}
        />
      )}

      {edgeDescription && selectedGraphId && (
        <EdgeDescriptionModal
          projectId={projectId}
          viewId={selectedGraphId}
          edgeId={edgeDescription.id}
          fromTitle={edgeDescription.from}
          toTitle={edgeDescription.to}
          initialDescription={edgeDescription.description}
          readOnly={isCanvasLocked}
          onClose={() => setEdgeDescription(null)}
          onSaved={(payload) => {
            const nextView = normalizeDependencyView(payload as DependencyView | DependencyViewMutationResponse | null);
            setEdgeDescription(null);
            if (nextView) {
              setCurrentView(nextView);
              return;
            }
            setViewReloadTick((tick) => tick + 1);
          }}
        />
      )}

      {nodeDeletePrompt && (
        <ConfirmModal
          title="Remove node"
          message={<>Remove node &ldquo;{nodeDeletePrompt.title}&rdquo; from this graph?</>}
          confirmLabel="Remove node"
          cancelLabel="Cancel"
          isBusy={isDeletingNode}
          error={isDeletingNode ? '' : deletePromptError}
          onConfirm={() => {
            void handleConfirmNodeDelete();
          }}
          onCancel={() => {
            setNodeDeletePrompt(null);
            setDeletePromptError('');
          }}
        />
      )}

      {taskDeletePrompt && (
        <ConfirmModal
          title="Delete task"
          message={
            <>
              Delete task &ldquo;{taskDeletePrompt.title}&rdquo; from the project? Its description file will be removed and its nodes will
              disappear from every graph.
            </>
          }
          confirmLabel="Delete task"
          cancelLabel="Keep task"
          isBusy={isDeletingTask}
          error={isDeletingTask ? '' : deletePromptError}
          onConfirm={() => {
            void handleConfirmTaskDelete();
          }}
          onCancel={() => {
            setTaskDeletePrompt(null);
            setDeletePromptError('');
          }}
        />
      )}
    </div>
  );
}
