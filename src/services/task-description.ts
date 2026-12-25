/**
 * Task description formatting rules: the markdown task file template, normalization and summary
 */

const SUMMARY_MAX_LENGTH = 160;
const TEMPLATE_SECTION_PATTERN = /^##\s+\S/m;

/**
 * Build an empty task description file body that follows the shared template
 */
export function buildTaskFileTemplate(title: string): string {
  return [
    `# ${title}`,
    '',
    '## Goal',
    '',
    '## Context',
    '',
    '## Scope',
    '',
    '### In scope',
    '',
    '### Out of scope',
    '',
    '## Acceptance criteria',
    '',
    '- [ ]',
    '',
    '## Implementation notes',
    '',
    '## Risks and open questions',
    '',
    '## Verification',
    '',
  ].join('\n');
}

/**
 * Normalize a task description into a file body that follows the shared template
 */
export function normalizeTaskDescription(title: string, description?: string | null): string {
  const content = (description ?? '').trim();

  if (!content) {
    return buildTaskFileTemplate(title);
  }

  const normalized = TEMPLATE_SECTION_PATTERN.test(content) ? content : `# ${title}\n\n## Goal\n${content}`;

  return normalized.endsWith('\n') ? normalized : `${normalized}\n`;
}

/**
 * Extract the Goal section body of a task description file
 */
export function extractTaskGoal(content: string): string {
  const lines = content.split('\n');
  const goalIndex = lines.findIndex((line) => /^##\s+goal\s*$/i.test(line.trim()));

  if (goalIndex === -1) {
    return '';
  }

  const goalLines: string[] = [];
  for (let index = goalIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];

    if (/^#{1,6}\s+/.test(line.trim())) {
      break;
    }

    if (line.trim()) {
      goalLines.push(line.trim());
    }
  }

  return goalLines.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Derive a short plain-text summary from a task description file body
 */
export function summarizeTaskDescription(content: string): string {
  const truncate = (value: string): string => (value.length > SUMMARY_MAX_LENGTH ? `${value.slice(0, SUMMARY_MAX_LENGTH - 1)}…` : value);

  if (/^##\s+goal\s*$/im.test(content)) {
    return truncate(extractTaskGoal(content));
  }

  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    const normalized = line
      .replace(/^[-*]\s+\[[ xX]\]\s*/, '')
      .replace(/^[-*]\s+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!normalized) {
      continue;
    }

    return truncate(normalized);
  }

  return '';
}
