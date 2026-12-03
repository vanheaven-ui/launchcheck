"use client";

import { gaugeGeometry } from "@/lib/report/helpers";
import { cn } from "@/lib/utils";

/**
 * Semicircular SVG gauge ("altimeter"). The needle sweeps over ~700ms on
 * mount under motion-safe; reduced motion gets the final position instantly.
 */
export function ScoreDial({ score, grade }: { score: number | null; grade: string | null }) {
  const geometry = gaugeGeometry(score ?? 0);
  const label = `Score ${geometry.score} out of 100${grade ? `, ${grade}` : ""}`;

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox="0 0 200 118"
        className="h-auto w-full max-w-[240px]"
        role="img"
        aria-label={label}
      >
        <path
          d={geometry.arcPath}
          fill="none"
          stroke="var(--border)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        {geometry.ticks.map((tick, i) => (
          <line
            // biome-ignore lint/suspicious/noArrayIndexKey: ticks are positional
            key={i}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            stroke="var(--ink-muted)"
            strokeWidth="1"
          />
        ))}
        <g
          style={{
            transform: `rotate(${geometry.needleRotation}deg)`,
            transformOrigin: "100px 105px",
            transition: "transform 700ms ease-out",
          }}
          className="motion-reduce:transition-none"
        >
          <line
            x1="100"
            y1="105"
            x2="100"
            y2="34"
            stroke="var(--ink)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
        <circle cx="100" cy="105" r="4" fill="var(--ink)" />
        <text
          x="100"
          y="86"
          textAnchor="middle"
          className="fill-[var(--ink)] font-display"
          fontSize="34"
        >
          {score ?? "—"}
        </text>
      </svg>
      {grade ? (
        <p
          className={cn(
            "mt-1 text-lg text-[var(--ink)]",
            "underline decoration-[var(--highlight)] decoration-[0.18em] underline-offset-4",
          )}
        >
          {grade}
        </p>
      ) : null}
    </div>
  );
}
