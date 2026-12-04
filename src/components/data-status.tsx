"use client";

import { useData } from "@/components/data-provider";
import { HQ } from "@/lib/hq-outlets";
import { formatDate } from "@/lib/date-span";

// What this browser is showing, in one line: which Supabase project, how many of the 46 outlets and how many days are saved, and the
// latest saved day. Two computers that disagree can be compared at a glance: both lines must read the same. The build is the version
// of the app that is running (a computer on an old build shows a different one).
export function DataStatus() {
  const { daysByOutlet, bounds, store, cloud } = useData();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  let project = "this computer only";
  try {
    if (url) project = new URL(url).hostname.split(".")[0];
  } catch {
    project = "unknown project";
  }
  const outlets = Object.keys(daysByOutlet).length;
  const days = Object.values(daysByOutlet).reduce((n, d) => n + d, 0);
  const build = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local";
  return (
    <span className="tabular-nums" title="Compare this line on two computers. If they differ, one is on another Supabase project or an older build.">
      Data: {project} · {outlets} of {HQ.hqCount} outlets · {days.toLocaleString("en")} outlet days saved{bounds ? ` · latest ${formatDate(bounds.max)}` : ""} · {Object.keys(store).length.toLocaleString("en")} loaded{cloud === "error" ? " · could not sync" : ""} · build {build}
    </span>
  );
}
