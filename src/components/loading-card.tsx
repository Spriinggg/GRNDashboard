"use client";

import { useEffect, useState } from "react";
import { LoadRing } from "@/components/load-ring";

// Kind words that change every few seconds while someone waits, so a slow moment feels looked after rather than stuck.
const SWEET = [
  "Hang in there, almost ready!",
  "Good things take a moment.",
  "Thanks for your patience, you are doing great.",
  "Fetching the freshest numbers for you.",
  "Just a little longer, we are on it.",
  "Lining everything up nicely for you.",
  "Take a deep breath, it is nearly done.",
];
const EVERY_MS = 3200;

// One kind line at a time. It starts on a different line each time the card opens, so the same words are not always seen first.
export function SweetLine({ className }: { className?: string }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    setI(Math.floor(Math.random() * SWEET.length));
    const t = setInterval(() => setI((n) => (n + 1) % SWEET.length), EVERY_MS);
    return () => clearInterval(t);
  }, []);
  return (
    <p key={i} aria-hidden className={`animate-in fade-in-0 slide-in-from-bottom-1 duration-500 motion-reduce:animate-none ${className ?? ""}`}>
      {SWEET[i]}
    </p>
  );
}

// The ring, what is being loaded, and a kind line. Shared by the first load of the data and by every change of page.
// `value` is 0 to 1, or null when the progress is not known yet (the ring then turns).
export function LoadingCard({ value, title, detail }: { value: number | null; title: string; detail?: string }) {
  return (
    <div className="flex w-full max-w-xs flex-col items-center gap-4 rounded-2xl border bg-card px-8 py-7 text-center shadow-lg">
      <LoadRing value={value} size={104} />
      <div>
        <p className="text-base font-semibold">{title}</p>
        {detail ? <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">{detail}</p> : null}
        <SweetLine className="mt-3 min-h-10 text-sm font-medium text-primary" />
      </div>
    </div>
  );
}
