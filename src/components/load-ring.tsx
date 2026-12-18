import { cn } from "@/lib/utils";

// A circle that fills as the data really arrives. With no figure to show yet (the list of days is still being read) it turns instead.
// `value` is 0 to 1, or null when the progress is not known.
export function LoadRing({ value, size = 72, className }: { value: number | null; size?: number; className?: string }) {
  const stroke = Math.max(4, Math.round(size / 12));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const known = value !== null;
  const shown = known ? Math.max(0, Math.min(1, value)) : 0.28;
  // A span, not a div, so the ring can sit inside a <p> or a <span> without breaking the HTML rules (a div there causes a hydration error).
  return (
    <span
      role="progressbar"
      aria-label="Loading your data"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={known ? Math.round(shown * 100) : undefined}
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={cn("-rotate-90", !known && "animate-spin motion-reduce:animate-none")} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--primary)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * shown} ${c}`}
          className="transition-[stroke-dasharray] duration-300 ease-out motion-reduce:transition-none"
        />
      </svg>
      {known && size >= 40 ? <span className="absolute text-sm font-semibold tabular-nums">{Math.round(shown * 100)}%</span> : null}
    </span>
  );
}
