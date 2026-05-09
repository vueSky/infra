'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import 'highlight.js/styles/github.css';

interface CitationItem {
  chunkId: string;
  documentId: string;
  filename: string;
  score: number;
  content: string;
}

interface MarkdownProps {
  text: string;
  citations?: CitationItem[];
}

function CitationRef({ index, citation }: { index: number; citation: CitationItem }) {
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  const open = useCallback(() => {
    clearTimeout(timerRef.current);
    setShow(true);
  }, []);

  const close = useCallback(() => {
    timerRef.current = setTimeout(() => setShow(false), 150);
  }, []);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  return (
    <span className="relative inline-block" ref={ref}>
      <button
        type="button"
        onMouseEnter={open}
        onMouseLeave={close}
        onClick={() => {
          window.open(`/knowledge?doc=${citation.documentId}&chunk=${citation.chunkId}`, '_blank');
        }}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-blue-100 text-[10px] font-semibold text-blue-700 hover:bg-blue-200 cursor-pointer align-super ml-0.5"
        title={`来源：${citation.filename}`}
      >
        {index}
      </button>
      {show && (
        <div
          onMouseEnter={open}
          onMouseLeave={close}
          className="absolute bottom-full left-1/2 z-50 mb-2 w-72 -translate-x-1/2 rounded-lg border border-zinc-200 bg-white p-3 shadow-lg text-xs text-zinc-700"
        >
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-medium text-zinc-900 truncate max-w-[200px]">{citation.filename}</span>
            <span className="ml-2 shrink-0 rounded bg-green-100 px-1.5 py-0.5 text-[10px] text-green-700">
              {(citation.score * 100).toFixed(0)}% 匹配
            </span>
          </div>
          <div className="leading-relaxed text-zinc-600 line-clamp-5 whitespace-pre-wrap">{citation.content}</div>
          <div className="mt-1.5 text-[10px] text-zinc-400">点击查看原文</div>
        </div>
      )}
    </span>
  );
}

export function Markdown({ text, citations }: MarkdownProps) {
  const citationMap = citations?.reduce(
    (acc, c, i) => { acc[i + 1] = c; return acc; },
    {} as Record<number, CitationItem>,
  );

  return (
    <div className="markdown text-sm leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          a: ({ children, ...rest }) => (
            <a {...rest} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">
              {children}
            </a>
          ),
          code: ({ className, children, ...rest }) => {
            const isInline = !className;
            if (isInline) {
              return (
                <code className="rounded bg-zinc-200 px-1 py-0.5 text-[0.85em]" {...rest}>
                  {children}
                </code>
              );
            }
            return (
              <code className={className} {...rest}>
                {children}
              </code>
            );
          },
          pre: ({ children }) => (
            <pre className="overflow-x-auto rounded bg-zinc-900 p-3 text-xs leading-snug text-zinc-100">
              {children}
            </pre>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table className="border-collapse text-sm">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border border-zinc-300 bg-zinc-100 px-2 py-1 text-left">{children}</th>
          ),
          td: ({ children }) => <td className="border border-zinc-300 px-2 py-1">{children}</td>,
          p: ({ children }) => {
            if (!citationMap || !children) return <p>{children}</p>;
            return <p>{processChildren(children, citationMap)}</p>;
          },
          li: ({ children }) => {
            if (!citationMap || !children) return <li>{children}</li>;
            return <li>{processChildren(children, citationMap)}</li>;
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function processChildren(
  children: React.ReactNode,
  citationMap: Record<number, CitationItem>,
): React.ReactNode {
  if (!children) return children;
  const childArray = Array.isArray(children) ? children : [children];
  return childArray.flatMap((child, i) => {
    if (typeof child !== 'string') return child;
    return splitCitations(child, citationMap, i);
  });
}

function splitCitations(
  text: string,
  citationMap: Record<number, CitationItem>,
  keyPrefix: number,
): React.ReactNode[] {
  const regex = /\[(\d+)\]/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const num = parseInt(match[1], 10);
    const citation = citationMap[num];
    if (!citation) continue;

    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(
      <CitationRef key={`c-${keyPrefix}-${match.index}`} index={num} citation={citation} />,
    );
    lastIndex = regex.lastIndex;
  }

  if (lastIndex === 0) return [text];
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}
