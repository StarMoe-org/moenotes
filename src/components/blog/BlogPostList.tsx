"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@/components/shared/icons";

export interface BlogListItem {
  key: string;
  anchor?: string;
  url: string;
  title: string;
  published: string;
  publishedLabel: string;
  excerpt: string;
  lang?: string;
  content: ReactNode;
}

interface BlogListLabels {
  original: string;
  readMore: string;
  collapse: string;
}

export default function BlogPostList({
  posts,
  labels,
}: {
  posts: readonly BlogListItem[];
  labels: BlogListLabels;
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    const syncHash = () => {
      const rawHash = window.location.hash.replace(/^#/, "");
      if (!rawHash) return;
      let target = rawHash;
      try {
        target = decodeURIComponent(rawHash);
      } catch {
        target = rawHash;
      }
      const match = posts.find((post) => post.anchor === target && post.content);
      if (!match) return;
      setExpanded((previous) => {
        if (previous.has(match.key)) return previous;
        const next = new Set(previous);
        next.add(match.key);
        return next;
      });
      requestAnimationFrame(() => {
        document.getElementById(target)?.scrollIntoView({ block: "start" });
      });
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [posts]);

  function toggle(key: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <>
      {posts.map((post, index) => {
        const hasBody = Boolean(post.content);
        const isOpen = hasBody && expanded.has(post.key);
        const bodyId = `${post.anchor ?? `blog-post-${index}`}-body`;

        return (
          <article id={post.anchor} key={post.key} lang={post.lang} className="paper scroll-mt-24 p-4 [overflow-wrap:anywhere] sm:p-6">
            <div className="flex items-start justify-between gap-2">
              <h2 className="min-w-0 flex-1 text-subtitle">
                {hasBody ? (
                  <button
                    type="button"
                    onClick={() => toggle(post.key)}
                    aria-expanded={isOpen}
                    aria-controls={bodyId}
                    className="text-left hover:text-primary hover:underline"
                  >
                    {post.title}
                  </button>
                ) : (
                  <a className="hover:text-primary hover:underline" href={post.url} target="_blank" rel="noopener noreferrer">
                    {post.title}
                  </a>
                )}
              </h2>
              {hasBody && (
                <button
                  type="button"
                  onClick={() => toggle(post.key)}
                  aria-expanded={isOpen}
                  aria-controls={bodyId}
                  className="button button-flat button-small shrink-0"
                >
                  <span>{isOpen ? labels.collapse : labels.readMore}</span>
                  <Icon name={isOpen ? "chevronUp" : "chevronDown"} />
                </button>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 text-caption text-muted">
              <time dateTime={post.published}>{post.publishedLabel}</time>
              {hasBody && (
                <a className="text-primary hover:underline" href={post.url} target="_blank" rel="noopener noreferrer">
                  {labels.original}
                </a>
              )}
            </div>
            {hasBody && !isOpen && post.excerpt && (
              <p className="mt-3 line-clamp-2 text-sm leading-6 text-muted">{post.excerpt}</p>
            )}
            {hasBody && (
              <div id={bodyId} hidden={!isOpen}>
                {post.content}
                <div className="mt-4 flex justify-end border-t border-divider pt-2">
                  <button type="button" onClick={() => toggle(post.key)} className="button button-flat button-small">
                    <span>{labels.collapse}</span>
                    <Icon name="chevronUp" />
                  </button>
                </div>
              </div>
            )}
          </article>
        );
      })}
    </>
  );
}
