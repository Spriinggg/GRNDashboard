"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { CaseStatusText, EventText, Initial, stamp } from "@/components/anomaly-case-parts";
import { signed } from "@/components/chart-kit";
import { ItemTimeline } from "@/components/item-timeline";
import { Seg } from "@/components/sales-ui";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CASE_CAUSES, CASE_STATUSES, CAUSE_LABEL, STATUS_LABEL, TRACK_FROM, draftError, draftOf, entriesOf, sameDraft, shownStatus } from "@/lib/anomaly-cases";
import type { AnomalyCase, CaseDraft } from "@/lib/anomaly-cases";
import { reasonLabel } from "@/lib/anomaly-detect";
import type { Anomaly } from "@/lib/anomaly-detect";
import { anomalyKey } from "@/lib/anomaly-lines";
import { formatDate } from "@/lib/date-span";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

const STATUS_OPTIONS = CASE_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }));

type Props = {
  /** The counts the arrows walk through, as they stood when the panel was opened, so saving one does not move the others. */
  queue: Anomaly[];
  at: number;
  onMove: (at: number) => void;
  onClose: () => void;
  cases: Record<string, AnomalyCase>;
  /** Gives null when it is saved, or what went wrong. */
  onSave: (a: Anomaly, d: CaseDraft) => Promise<string | null>;
  me: string;
};

// One flagged count, from the right like the item and outlet panels: what happened, the follow-up, then who did what. Its arrows go to the next
// count without closing it. What was typed but not saved is kept while the page is open, so moving on or closing never loses it.
export function AnomalyCaseSheet({ queue, at, onMove, onClose, cases, onSave, me }: Props) {
  const [drafts, setDrafts] = useState<Record<string, CaseDraft>>({});
  // The panel keeps its last count while it slides out.
  const [shown, setShown] = useState<{ a: Anomaly; at: number } | null>(null);
  const now = queue[at] ?? null;
  useEffect(() => {
    if (now) setShown({ a: now, at });
  }, [now, at]);
  const a = now ?? shown?.a ?? null;
  const place = now ? at : (shown?.at ?? 0);
  const key = a ? anomalyKey(a) : "";
  const saved = cases[key];
  const status = a ? shownStatus(saved, a.iso) : "open";

  return (
    <Sheet open={now !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0">
        {a ? (
          <>
            <SheetHeader className="border-b pr-12">
              <div className="flex min-h-7 flex-wrap items-center gap-3">
                <CaseStatusText status={status} />
                {queue.length > 1 ? (
                  <div className="ml-auto flex items-center gap-1">
                    <span className="mr-1 text-xs text-muted-foreground tabular-nums">
                      {place + 1} of {queue.length}
                    </span>
                    <Button variant="ghost" size="icon-sm" aria-label="Previous count" disabled={place <= 0} onClick={() => onMove(at - 1)}>
                      <ChevronLeft aria-hidden />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label="Next count" disabled={place >= queue.length - 1} onClick={() => onMove(at + 1)}>
                      <ChevronRight aria-hidden />
                    </Button>
                  </div>
                ) : null}
              </div>
              <SheetTitle className="font-display text-2xl font-bold">{a.item}</SheetTitle>
              <SheetDescription>
                {a.outlet} &middot; {formatDate(a.iso)} &middot; <span className={cn("font-semibold tabular-nums", a.rm < 0 ? "text-danger" : "text-success")}>{signed(a.rm)}</span>
              </SheetDescription>
            </SheetHeader>
            {saved?.changed ? (
              <p role="status" className="border-b bg-warning-soft px-4 py-3 text-sm">
                This count was uploaded again with other figures after the last follow-up{saved.status === "open" ? ", so it is open again" : ""}. Check that the cause still fits.
              </p>
            ) : null}
            {status === "before" ? (
              <p className="border-b bg-muted px-4 py-3 text-sm">Follow-up starts with counts from {formatDate(TRACK_FROM)}, so this one does not need it. You can still fill it in.</p>
            ) : null}
            <FollowUp
              key={key}
              saved={saved}
              draft={drafts[key] ?? draftOf(saved)}
              onDraft={(d) => setDrafts((all) => ({ ...all, [key]: d }))}
              me={me}
              onSubmit={async (d) => {
                const why = await onSave(a, d);
                if (why) return why;
                // What was typed while it was saving is a new draft, so it stays.
                setDrafts(({ [key]: typed, ...rest }) => (typed === d || !typed ? rest : { ...rest, [key]: typed }));
                toast.success("Follow-up saved", supabase ? undefined : { description: "Kept in this browser only." });
                return null;
              }}
              history={entriesOf(key, saved)}
            >
              <section aria-label="What happened" className="flex flex-col gap-3">
                <h3 className="text-base font-semibold">What happened</h3>
                <ItemTimeline pick={a} />
                <p className="text-xs text-muted-foreground">Flagged because: {a.reasons.map(reasonLabel).join("; ")}.</p>
              </section>
            </FollowUp>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function FollowUp({ saved, draft, onDraft, onSubmit, me, history, children }: { saved: AnomalyCase | undefined; draft: CaseDraft; onDraft: (d: CaseDraft) => void; onSubmit: (d: CaseDraft) => Promise<string | null>; me: string; history: ReturnType<typeof entriesOf>; children: ReactNode }) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = !sameDraft(draft, draftOf(saved));
  const change = (part: Partial<CaseDraft>) => {
    onDraft({ ...draft, ...part });
    setError(null);
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving) return;
        const why = draftError(draft) ?? (dirty ? null : "Nothing has changed yet.");
        if (why) return setError(why);
        setError(null);
        setSaving(true);
        setError(await onSubmit(draft));
        setSaving(false);
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto p-4 pb-8">
        {children}

        <section aria-label="Follow-up" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold">Follow-up</h3>
            <Seg label="Status" value={draft.status} options={STATUS_OPTIONS} onChange={(status) => change({ status })} />
          </div>
          <div>
            <p id={`${id}-cause`} className="mb-2 text-sm font-medium">What caused it?</p>
            <div role="group" aria-labelledby={`${id}-cause`} className="flex flex-wrap gap-2">
              {CASE_CAUSES.map((c) => {
                const on = draft.cause === c;
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={on}
                    onClick={() => change({ cause: on ? null : c })}
                    className={cn("min-h-8 rounded-full border px-3 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "border-primary bg-primary/10 font-semibold text-primary" : "bg-card hover:bg-muted")}
                  >
                    {CAUSE_LABEL[c]}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <label htmlFor={`${id}-note`} className="mb-2 block text-sm font-medium">Note</label>
            <textarea
              id={`${id}-note`}
              rows={3}
              maxLength={500}
              value={draft.note}
              onChange={(e) => change({ note: e.target.value })}
              placeholder="What was found and what was done"
              className="block w-full rounded-lg border border-input bg-transparent px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            />
          </div>
        </section>

        <section aria-label="History" className="flex flex-col gap-4">
          <h3 className="text-base font-semibold">History</h3>
          {history.length ? (
            <ol>
              {history.map((e, i) => (
                <li key={e.id} className="relative flex gap-3 pb-5 text-sm last:pb-0">
                  {i < history.length - 1 ? <span aria-hidden className="absolute top-8 bottom-0 left-4 w-px bg-border" /> : null}
                  <Initial name={e.by} />
                  <div className="min-w-0 pt-1.5">
                    <EventText entry={e} />
                    <time dateTime={e.at} className="mt-0.5 block text-xs text-muted-foreground tabular-nums">{stamp(e.at)}</time>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">No one has followed this up yet.</p>
          )}
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t bg-popover p-4">
        <p role="alert" className="w-full text-sm text-danger empty:hidden">{error}</p>
        <p className="min-w-0 flex-1 text-xs break-words text-muted-foreground">{dirty ? "Not saved yet. " : ""}Saves as {me}</p>
        <Button type="submit" size="lg" disabled={saving}>{saving ? "Saving…" : "Save follow-up"}</Button>
      </div>
    </form>
  );
}
