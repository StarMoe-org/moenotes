import { Fragment, type ReactNode } from "react";

type Block =
  | { kind: "heading"; level: 3 | 4; text: string }
  | { kind: "paragraph"; lines: string[] }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] }
  | { kind: "quote"; lines: string[] }
  | { kind: "code"; text: string }
  | { kind: "rule" };

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const RULE_RE = /^(?:---+|\*\*\*+|___+)\s*$/;
const UL_RE = /^[-*+]\s+(.+)$/;
const OL_RE = /^\d+\.\s+(.+)$/;
const QUOTE_RE = /^>\s?(.*)$/;
const FENCE_RE = /^```/;
const INLINE_RE = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*/g;

function safeHref(raw: string): string | null {
  if (!/^https?:\/\//i.test(raw)) return null;
  try {
    const url = new URL(raw);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let key = 0;

  for (const match of text.matchAll(INLINE_RE)) {
    const index = match.index ?? 0;
    if (index > cursor) nodes.push(text.slice(cursor, index));

    const [full, code, linkLabel, linkTarget, strong, emphasis] = match;
    if (code !== undefined) {
      nodes.push(<code key={key++} className="rounded-[2px] bg-subtle px-1 py-0.5 text-[0.9em]">{code}</code>);
    } else if (linkLabel !== undefined && linkTarget !== undefined) {
      const href = safeHref(linkTarget);
      nodes.push(
        href
          ? <a key={key++} href={href} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{linkLabel}</a>
          : full,
      );
    } else if (strong !== undefined) {
      nodes.push(<strong key={key++} className="font-medium text-ink">{renderInline(strong)}</strong>);
    } else if (emphasis !== undefined) {
      nodes.push(<em key={key++}>{renderInline(emphasis)}</em>);
    }
    cursor = index + full.length;
  }

  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

function isBlockStarter(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed === "" ||
    FENCE_RE.test(trimmed) ||
    HEADING_RE.test(trimmed) ||
    RULE_RE.test(trimmed) ||
    UL_RE.test(trimmed) ||
    OL_RE.test(trimmed) ||
    QUOTE_RE.test(trimmed)
  );
}

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (FENCE_RE.test(trimmed)) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_RE.test(lines[i]!.trim())) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ kind: "code", text: codeLines.join("\n") });
      continue;
    }

    const heading = trimmed.match(HEADING_RE);
    if (heading?.[1] && heading[2]) {
      blocks.push({ kind: "heading", level: heading[1].length <= 2 ? 3 : 4, text: heading[2].trim() });
      i += 1;
      continue;
    }

    if (RULE_RE.test(trimmed)) {
      blocks.push({ kind: "rule" });
      i += 1;
      continue;
    }

    if (UL_RE.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const match = lines[i]!.trim().match(UL_RE);
        if (!match?.[1]) break;
        items.push(match[1].trim());
        i += 1;
      }
      blocks.push({ kind: "ul", items });
      continue;
    }

    if (OL_RE.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const match = lines[i]!.trim().match(OL_RE);
        if (!match?.[1]) break;
        items.push(match[1].trim());
        i += 1;
      }
      blocks.push({ kind: "ol", items });
      continue;
    }

    if (QUOTE_RE.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const match = lines[i]!.trim().match(QUOTE_RE);
        if (!match) break;
        quoteLines.push(match[1] ?? "");
        i += 1;
      }
      blocks.push({ kind: "quote", lines: quoteLines });
      continue;
    }

    const paragraphLines: string[] = [];
    while (i < lines.length && !isBlockStarter(lines[i]!)) {
      paragraphLines.push(lines[i]!.trim());
      i += 1;
    }
    blocks.push({ kind: "paragraph", lines: paragraphLines });
  }

  return blocks;
}

function renderLines(lines: string[]): ReactNode {
  return lines.map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {renderInline(line)}
    </Fragment>
  ));
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1");
}

export function blogExcerpt(markdown: string, maxChars: number = 220): string {
  const parts: string[] = [];
  let length = 0;

  for (const block of parseBlocks(markdown)) {
    if (block.kind === "rule" || block.kind === "code") continue;
    const raw = block.kind === "heading"
      ? block.text
      : block.kind === "paragraph" || block.kind === "quote"
        ? block.lines.join(" ")
        : block.items.join(" ");
    const clean = stripInlineMarkdown(raw).replace(/\s+/g, " ").trim();
    if (!clean) continue;
    parts.push(clean);
    length += clean.length + 1;
    if (length >= maxChars) break;
  }

  const joined = parts.join(" ").trim();
  return joined.length > maxChars ? `${joined.slice(0, maxChars).trimEnd()}…` : joined;
}

export default function BlogContent({ body }: { body: string }) {
  const blocks = parseBlocks(body);
  if (blocks.length === 0) return null;

  return (
    <div className="mt-4 space-y-3 text-sm leading-6 text-ink">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "heading":
            return block.level === 3
              ? <h3 key={index} className="pt-2 text-base font-medium leading-6 text-ink">{renderInline(block.text)}</h3>
              : <h4 key={index} className="pt-1 text-sm font-medium leading-6 text-ink">{renderInline(block.text)}</h4>;
          case "paragraph":
            return <p key={index}>{renderLines(block.lines)}</p>;
          case "ul":
            return (
              <ul key={index} className="list-disc space-y-1.5 pl-5">
                {block.items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item)}</li>)}
              </ul>
            );
          case "ol":
            return (
              <ol key={index} className="list-decimal space-y-1.5 pl-5">
                {block.items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item)}</li>)}
              </ol>
            );
          case "quote":
            return <blockquote key={index} className="border-l-2 border-divider pl-3 text-muted">{renderLines(block.lines)}</blockquote>;
          case "code":
            return <pre key={index} className="overflow-x-auto rounded-[2px] bg-subtle p-3 text-xs leading-5"><code>{block.text}</code></pre>;
          case "rule":
            return <hr key={index} className="border-divider" />;
        }
      })}
    </div>
  );
}
