import React, { useMemo } from 'react';

type MarkdownBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'list'; items: Array<{ text: string; checked: boolean | null }> }
  | { type: 'code'; lines: string[] }
  | { type: 'paragraph'; text: string };

const LIST_ITEM_PATTERN = /^\s*[-*]\s+(.*)$/;
const TASK_ITEM_PATTERN = /^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/;
const HEADING_PATTERN = /^(#{1,6})\s+(.*)$/;
const INLINE_PATTERN = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;

function parseBlocks(content: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const lines = content.split('\n');
  let paragraph: string[] = [];
  let list: Array<{ text: string; checked: boolean | null }> = [];
  let code: string[] | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
      paragraph = [];
    }
  };

  const flushList = () => {
    if (list.length > 0) {
      blocks.push({ type: 'list', items: list });
      list = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');

    if (line.trim().startsWith('```')) {
      if (code === null) {
        flushParagraph();
        flushList();
        code = [];
      } else {
        blocks.push({ type: 'code', lines: code });
        code = null;
      }
      continue;
    }

    if (code !== null) {
      code.push(rawLine);
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }

    const headingMatch = HEADING_PATTERN.exec(line.trim());
    if (headingMatch) {
      flushParagraph();
      flushList();
      blocks.push({ type: 'heading', level: headingMatch[1].length, text: headingMatch[2].trim() });
      continue;
    }

    const taskItemMatch = TASK_ITEM_PATTERN.exec(line);
    if (taskItemMatch) {
      flushParagraph();
      list.push({ text: taskItemMatch[2].trim(), checked: taskItemMatch[1].toLowerCase() === 'x' });
      continue;
    }

    const listItemMatch = LIST_ITEM_PATTERN.exec(line);
    if (listItemMatch) {
      flushParagraph();
      list.push({ text: listItemMatch[1].trim(), checked: null });
      continue;
    }

    flushList();
    paragraph.push(line.trim());
  }

  if (code !== null) {
    blocks.push({ type: 'code', lines: code });
  }
  flushParagraph();
  flushList();

  return blocks;
}

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = new RegExp(INLINE_PATTERN.source, 'g');
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    key += 1;

    if (token.startsWith('**')) {
      nodes.push(
        <strong key={key} className="font-bold text-slate-900">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`')) {
      nodes.push(
        <code key={key} className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px] text-slate-700">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      nodes.push(
        <a
          key={key}
          href={linkMatch ? linkMatch[2] : '#'}
          target="_blank"
          rel="noreferrer"
          className="text-emerald-600 underline decoration-emerald-300 hover:decoration-emerald-600"
        >
          {linkMatch ? linkMatch[1] : token}
        </a>
      );
    } else {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function renderBlock(block: MarkdownBlock, index: number): React.ReactNode {
  if (block.type === 'heading') {
    if (block.level === 1) {
      return (
        <h2 key={index} className="text-base font-bold text-slate-900">
          {renderInline(block.text)}
        </h2>
      );
    }

    if (block.level === 2) {
      return (
        <h3 key={index} className="pt-1 text-[11px] font-black uppercase tracking-widest text-slate-400">
          {renderInline(block.text)}
        </h3>
      );
    }

    return (
      <h4 key={index} className="text-xs font-bold text-slate-500">
        {renderInline(block.text)}
      </h4>
    );
  }

  if (block.type === 'list') {
    return (
      <ul key={index} className="space-y-1">
        {block.items.map((item, itemIndex) => (
          <li key={itemIndex} className="flex gap-2 text-slate-600 leading-relaxed">
            <span className="mt-0.5 text-slate-400">{item.checked === null ? '•' : item.checked ? '☑' : '☐'}</span>
            <span className={item.checked ? 'text-slate-400 line-through' : ''}>{renderInline(item.text)}</span>
          </li>
        ))}
      </ul>
    );
  }

  if (block.type === 'code') {
    return (
      <pre key={index} className="overflow-x-auto rounded-xl bg-slate-900/95 p-3 text-[12px] leading-relaxed text-slate-100">
        {block.lines.join('\n')}
      </pre>
    );
  }

  return (
    <p key={index} className="text-slate-600 leading-relaxed">
      {renderInline(block.text)}
    </p>
  );
}

export function MarkdownView({ content }: { content: string }): React.ReactElement {
  const blocks = useMemo(() => parseBlocks(content), [content]);

  return <div className="space-y-2.5 text-sm">{blocks.map(renderBlock)}</div>;
}
