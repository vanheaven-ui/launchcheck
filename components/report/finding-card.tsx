"use client";

import { Check, ChevronDown, Copy } from "lucide-react";
import { useId, useState } from "react";
import { SeverityBadge } from "@/components/severity-badge";
import { buildCopyText, confidenceLabel, effortLabel, safeHttpUrl } from "@/lib/report/helpers";
import type { UnlockedFinding } from "@/lib/report/payload";
import { cn } from "@/lib/utils";

/**
 * One finding: 3px severity bar, badge, plain title, effort chip, optional
 * "Potential issue" tag, and an accessible expandable body. All API text is
 * rendered as plain text nodes — never HTML.
 */
export function FindingCard({ finding }: { finding: UnlockedFinding }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const bodyId = useId();

  const potentialIssue = confidenceLabel(finding.confidence);
  const location = safeHttpUrl(finding.location);

  async function copyDetails() {
    try {
      await navigator.clipboard.writeText(buildCopyText(finding));
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  }

  return (
    <article
      className="relative overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--surface)]"
      style={{ borderLeft: `3px solid var(--${finding.severity})` }}
    >
      <div className="flex flex-wrap items-center gap-2 px-4 pt-4">
        <SeverityBadge severity={finding.severity} />
        {potentialIssue ? (
          <span className="rounded-[4px] border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--ink-muted)]">
            {potentialIssue}
          </span>
        ) : null}
        <span className="ml-auto rounded-[4px] border border-[var(--border)] px-2 py-0.5 font-mono text-xs text-[var(--ink-muted)]">
          {effortLabel(finding.effort)}
        </span>
      </div>

      <h3 className="px-4 pt-2 text-base font-medium text-[var(--ink)]">
        {finding.plainTitle || finding.title}
      </h3>

      <div className="px-4 pb-3 pt-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={bodyId}
          className={cn(
            "flex min-h-11 items-center gap-2 rounded-[6px] px-2 text-sm font-medium text-[var(--ink)]",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]",
          )}
        >
          <ChevronDown
            className={cn("h-4 w-4 transition-transform", open && "rotate-180")}
            aria-hidden="true"
          />
          {open ? "Hide details" : "Show details"}
        </button>

        <div id={bodyId} hidden={!open} className="flex flex-col gap-4 pb-2">
          <section>
            <h4 className="font-mono text-xs tracking-[0.15em] text-[var(--ink-muted)] uppercase">
              Why it matters
            </h4>
            <p className="mt-1 max-w-[68ch] text-sm text-[var(--ink)]">{finding.whyItMatters}</p>
          </section>
          <section>
            <h4 className="font-mono text-xs tracking-[0.15em] text-[var(--ink-muted)] uppercase">
              How to fix
            </h4>
            <p className="mt-1 max-w-[68ch] text-sm text-[var(--ink)]">{finding.suggestedFix}</p>
          </section>
          <section>
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-mono text-xs tracking-[0.15em] text-[var(--ink-muted)] uppercase">
                Evidence
              </h4>
              <button
                type="button"
                onClick={copyDetails}
                className={cn(
                  "flex min-h-11 items-center gap-1.5 rounded-[6px] border border-[var(--border)] px-2 text-xs text-[var(--ink-muted)]",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]",
                )}
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copied ? "Copied" : "Copy details"}
              </button>
            </div>
            <pre className="mt-2 max-h-56 overflow-auto rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] p-3 font-mono text-xs whitespace-pre-wrap break-words text-[var(--ink)]">
              {finding.evidence}
            </pre>
            <p aria-live="polite" className="sr-only">
              {copied ? "Copied" : copyFailed ? "Copy unavailable" : ""}
            </p>
            {location ? (
              <a
                href={location}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex min-h-11 items-center font-mono text-xs text-[var(--low)] underline underline-offset-4"
              >
                {location}
              </a>
            ) : null}
          </section>
        </div>
      </div>
    </article>
  );
}
