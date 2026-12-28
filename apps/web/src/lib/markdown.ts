/**
 * Lightweight Markdown utilities for Journalink.
 * Keeps `body` stored as clean plain-text Markdown across sync, search, and conflict previews.
 */

export const MAX_JOURNAL_BODY_CHARS = 50_000;

/**
 * Normalizes Highlight mark output so `<mark>...</mark>` becomes `==...==`
 * and cleans trailing spaces inside lines when needed.
 */
export function normalizeHighlightMarkdown(markdown: string): string {
  return markdown.replace(/<mark[^>]*>([\s\S]*?)<\/mark>/gi, (_match, inner: string) => `==${inner}==`);
}

/**
 * Detects whether a text likely contains Markdown formatting syntax.
 */
export function hasMarkdownSyntax(text: string): boolean {
  if (!text) return false;
  return (
    /(^|\n)\s{0,3}(#{1,6}\s|>\s|[-*+]\s|\d+\.\s|[-*+]\s\[[ xX]\]\s|```|---)/m.test(text) ||
    /(\*\*[^*]+\*\*|~~[^~]+~~|==[^=]+==|`[^`]+`|\[[^\]]+\]\([^)]+\)|\|.+\|)/.test(text)
  );
}

/**
 * Strips common Markdown/GFM syntax to produce clean plain text for search snippets and word counting.
 */
export function stripMarkdown(input: string): string {
  if (!input) return '';
  return (
    input
      // Code blocks (keep inner text, remove fences & language)
      .replace(/```[^\n]*\n?([\s\S]*?)```/g, ' $1 ')
      // Inline code
      .replace(/`([^`]+)`/g, '$1')
      // Images ![alt](url) -> alt
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      // Links [label](url) -> label
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      // HTML mark fallback
      .replace(/<mark[^>]*>([\s\S]*?)<\/mark>/gi, '$1')
      // Task list checkboxes
      .replace(/(^|\n)\s*[-*+]\s+\[[ xX]\]\s+/g, '$1')
      // Headings
      .replace(/(^|\n)\s{0,3}#{1,6}\s+/g, '$1')
      // Blockquotes
      .replace(/(^|\n)\s{0,3}>\s?/g, '$1')
      // Horizontal rules
      .replace(/(^|\n)\s*(?:-{3,}|\*{3,}|_{3,})\s*(?=\n|$)/g, '$1 ')
      // Unordered / ordered list markers
      .replace(/(^|\n)\s*(?:[-*+]|\d+\.)\s+/g, '$1')
      // Table delimiter rows like | --- | :---: |
      .replace(/(^|\n)\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{0,}:?\s*\|?\s*(?=\n|$)/g, '$1')
      // Table pipes
      .replace(/\|/g, ' ')
      // Bold, italic, strike, highlight
      .replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/~~([^~]+)~~/g, '$1')
      .replace(/==([^=]+)==/g, '$1')
      .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?;:]|$)/g, '$1$2')
      .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?;:]|$)/g, '$1$2')
      // Collapse whitespace
      .replace(/\s+/g, ' ')
      .trim()
  );
}

export interface TextMetrics {
  words: number;
  chars: number;
  readMinutes: number;
}

export function countWordsAndChars(markdown: string): TextMetrics {
  const chars = markdown.length;
  const plain = stripMarkdown(markdown);
  if (!plain) return { words: 0, chars, readMinutes: 0 };
  const words = plain.split(/\s+/).filter(Boolean).length;
  const readMinutes = Math.max(1, Math.ceil(words / 200));
  return { words, chars, readMinutes };
}
