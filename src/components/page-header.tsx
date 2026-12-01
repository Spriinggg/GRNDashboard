"use client";

import { LiveClock } from "@/components/live-clock";

// Title, one sentence and the same big digital clock on every page.
export function PageHeader({ title, subtitle }: { title: string; subtitle: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0 flex-1 basis-80">
        <h1 className="font-display text-3xl leading-tight font-bold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>
      <LiveClock />
    </header>
  );
}
