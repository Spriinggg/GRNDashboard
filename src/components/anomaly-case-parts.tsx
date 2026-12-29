import { CircleAlert, CircleCheck, CircleDashed, History } from "lucide-react";
import { StatusIndicator } from "@/components/status-indicator";
import type { Tone } from "@/components/status-indicator";
import { CAUSE_LABEL, SHOWN_LABEL, eventVerb } from "@/lib/anomaly-cases";
import type { LogEntry, ShownStatus } from "@/lib/anomaly-cases";

// A new count starts as Open, so Open is calm grey: red on each row would stop meaning anything.
const TONE: Record<ShownStatus, Tone> = { open: "muted", checking: "warning", resolved: "success", before: "muted" };
const ICON = { open: CircleAlert, checking: CircleDashed, resolved: CircleCheck, before: History };
export function CaseStatusText({ status }: { status: ShownStatus }) {
  return (
    <StatusIndicator tone={TONE[status]} icon={ICON[status]}>
      {SHOWN_LABEL[status]}
    </StatusIndicator>
  );
}

export const clock = (at: string) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const stamp = (at: string) => `${new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${clock(at)}`;

export function Initial({ name }: { name: string }) {
  return (
    <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold uppercase ring-4 ring-card">
      {name.charAt(0)}
    </span>
  );
}

/** What one save says: who did what, the cause and the note. The same words in the panel and in the log. */
export function EventText({ entry }: { entry: LogEntry }) {
  return (
    <>
      <span className="block break-words">
        <b className="font-semibold">{entry.by}</b> {eventVerb(entry)}
        {entry.cause ? <span className="text-muted-foreground"> · {CAUSE_LABEL[entry.cause]}</span> : null}
      </span>
      {entry.newNote ? <span className="mt-1 block break-words text-muted-foreground">“{entry.newNote}”</span> : null}
    </>
  );
}
