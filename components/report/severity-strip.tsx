"use client";

import { SEVERITIES } from "@/lib/scanner/severity";
import type { Severity } from "@/lib/scanner/types";
import { cn } from "@/lib/utils";

const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
  info: "Info",
};

/**
 * Severity count tiles as filter toggles (aria-pressed) plus an "All" reset.
 * An empty active set means "show everything".
 */
export function SeverityStrip({
  counts,
  active,
  onToggle,
  onReset,
  shownCount,
}: {
  counts: Record<Severity, number>;
  active: ReadonlySet<Severity>;
  onToggle: (severity: Severity) => void;
  onReset: () => void;
  shownCount: number;
}) {
  return (
    <div>
      <fieldset className="flex flex-wrap gap-2 border-0 p-0">
        <legend className="sr-only">Filter findings by severity</legend>
        <button
          type="button"
          onClick={onReset}
          aria-pressed={active.size === 0}
          className={cn(
            "min-h-11 rounded-[6px] border px-3 text-sm",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]",
            active.size === 0
              ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--bg)]"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]",
          )}
        >
          All
        </button>
        {SEVERITIES.map((severity) => {
          const pressed = active.has(severity);
          return (
            <button
              key={severity}
              type="button"
              onClick={() => onToggle(severity)}
              aria-pressed={pressed}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-[6px] border px-3 text-sm",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]",
                pressed
                  ? "border-[var(--ink)] bg-[var(--surface-2)] text-[var(--ink)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]",
              )}
            >
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: `var(--${severity})` }}
              />
              {SEVERITY_LABEL[severity]}
              <span className="font-mono text-xs tabular-nums">{counts[severity]}</span>
            </button>
          );
        })}
      </fieldset>
      <p aria-live="polite" className="sr-only">
        Showing {shownCount} findings
      </p>
    </div>
  );
}
