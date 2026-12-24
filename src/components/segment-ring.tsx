import { cn } from "@/lib/utils";

const SEGMENTS = 20;

// A ring of separate blocks that fill one after the other as the work moves on. `value` is 0 to 1, or null when how far it is is not known:
// the blocks then light up in turn around the ring. The percentage sits in the middle when the ring is big enough to hold it.
export function SegmentRing({ value, size = 120, className }: { value: number | null; size?: number; className?: string }) {
  const known = value !== null;
  const frac = known ? Math.max(0, Math.min(1, value)) : 0;
  const lit = Math.round(frac * SEGMENTS);
  const c = size / 2;
  const w = size * 0.075;
  const h = size * 0.17;
  return (
    <span
      role="progressbar"
      aria-label="Loading days"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={known ? Math.round(frac * 100) : undefined}
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <rect
            key={i}
            x={c - w / 2}
            y={size * 0.02}
            width={w}
            height={h}
            rx={w * 0.25}
            transform={`rotate(${(i * 360) / SEGMENTS} ${c} ${c})`}
            className={cn(
              "transition-colors duration-300 motion-reduce:transition-none",
              known ? (i < lit ? "fill-primary" : "fill-muted") : "fill-primary animate-[seg-chase_1.6s_linear_infinite] motion-reduce:animate-none motion-reduce:opacity-40",
            )}
            style={known ? undefined : { animationDelay: `${-(1.6 * (SEGMENTS - i)) / SEGMENTS}s` }}
          />
        ))}
      </svg>
      {known ? <span className={cn("absolute font-bold tabular-nums", size >= 96 ? "text-2xl" : "text-xs")}>{Math.round(frac * 100)}%</span> : null}
    </span>
  );
}
