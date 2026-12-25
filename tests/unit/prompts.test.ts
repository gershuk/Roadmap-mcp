import { describe, expect, it } from 'vitest';

import { getAllPrompts, getPromptByName } from '../../src/prompts/index.js';

function textOf(name: string, args?: Record<string, string>): string {
  const result = getPromptByName(name, args);
  expect(result).not.toBeNull();
  const content = result!.messages[0].content;
  expect(content.type).toBe('text');
  return content.type === 'text' ? content.text : '';
}

describe('Prompt files', () => {
  it('loads every prompt from the templates directory with its metadata', () => {
    const prompts = getAllPrompts();
    const names = prompts.map((prompt) => prompt.name);

    expect(names).toContain('suggest-tasks');
    expect(names).toContain('auto-prioritize');
    expect(names).toContain('add-task-details');
    expect(names).toContain('quick-capture');
    expect(names).toContain('open-web-ui');
    expect(names).toContain('build-planning-view');
    expect(names).toContain('refine-planning-view');
    expect(names).toContain('start-from-template');
    expect(names).toContain('split-task');

    const quickCapture = prompts.find((prompt) => prompt.name === 'quick-capture');
    expect(quickCapture?.description).toContain('Quickly capture');
    expect(quickCapture?.arguments).toEqual([
      { name: 'idea', description: 'Idea or task description to be captured', required: true },
      {
        name: 'projectId',
        description: 'Target project ID (optional; if not provided, auto-detect from current context)',
        required: false,
      },
    ]);
  });

  it('substitutes provided arguments and marks missing ones', () => {
    const withArgs = textOf('refine-planning-view', { projectId: 'proj_1', graphId: 'graph_2' });
    expect(withArgs).toContain('- projectId: proj_1');
    expect(withArgs).toContain('- graphId: graph_2');

    const withoutArgs = textOf('refine-planning-view', { projectId: '   ' });
    expect(withoutArgs).toContain('- projectId: [not provided]');
    expect(withoutArgs).toContain('- graphId: [not provided]');

    const trimmed = textOf('quick-capture', { idea: '  Switch auth to JWT  ', projectId: ' proj_9 ' });
    expect(trimmed).toContain('I want to quickly capture an idea/task: "Switch auth to JWT"');
    expect(trimmed).toContain('Idea: "Switch auth to JWT"');
    expect(trimmed).toContain('- projectId: proj_9');
  });

  it('uses the prompt result description and returns null for unknown prompts', () => {
    const result = getPromptByName('open-web-ui', { port: '7870' });

    expect(result?.description).toBe('Open Web Visualization Interface');
    expect(result?.messages).toHaveLength(1);
    expect(result?.messages[0].role).toBe('user');
    expect(getPromptByName('missing-prompt')).toBeNull();
  });
});
