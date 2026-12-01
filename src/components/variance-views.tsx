import { LayoutGrid, Store } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

// The two views of Food variance, as a switch under the page header. The view you are on is filled with the brand colour, the other is a plain
// white tab, so the other view is easy to see and the current one is never in doubt. Solid colours only.
const VIEWS = [
  { href: "/variance", label: "All outlets", hint: "Every outlet and item, over the dates you choose", Icon: LayoutGrid },
  { href: "/variance/day", label: "One outlet and day", hint: "The real count of one outlet on one day, item by item", Icon: Store },
] as const;

export function VarianceViews({ current }: { current: "/variance" | "/variance/day" }) {
  return (
    <nav aria-label="Food variance views" className="inline-flex w-fit max-w-full items-center gap-1 rounded-xl border bg-card p-1 shadow-sm">
      {VIEWS.map(({ href, label, hint, Icon }) => {
        const on = href === current;
        return (
          <Link
            key={href}
            href={href}
            title={hint}
            aria-current={on ? "page" : undefined}
            className={cn(
              "inline-flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring",
              on ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted",
            )}
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
