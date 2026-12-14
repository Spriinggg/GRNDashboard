"use client";

import { Upload as UploadIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { SourceLogo } from "@/components/source-logo";
import { Button } from "@/components/ui/button";
import { itemDbOn } from "@/lib/item-sales-db";
import { UploadProgressView } from "@/components/upload-progress";
import { runItemUpload, type ItemProgress } from "@/lib/item-sales-run";
import { reportOf } from "@/lib/item-sales-upload";
import { reportError, uploadResultDialog } from "@/lib/notify";
import { cn } from "@/lib/utils";

const UPLOAD_TOAST = "item-sales-upload";

/**
 * The "POS items" card: takes Sales Details Reports, reads them in the browser and, when Supabase is connected, saves them. Without Supabase
 * it only reads and reports, so a file can be tried on port 3200 first. The result is told the same way as for every other file type: a toast,
 * and the result dialog (SweetAlert2) when something is not plainly added; while it runs the dancing robot with the percentage is shown (the
 * same overlay as every other parser, src/components/upload-progress.tsx). `onDays` tells the page which outlet-days now have item sales.
 */
export function ItemSalesUploadCard({ title, hint, logo, onDays }: { title: string; hint: string; logo: { src: string; name: string }; onDays: (ids: string[], saved: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<ItemProgress | null>(null);
  const [names, setNames] = useState<string[]>([]);

  const go = async (files: File[]) => {
    if (busy || !files.length) return;
    setNames([]);
    setBusy({ stage: "reading", index: 0, total: files.length, name: files[0].name, frac: 0 });
    try {
      const run = await runItemUpload(files, (p) => setBusy(p));
      const taken = run.results.filter((x) => x.status === "saved" || x.status === "preview");
      setNames(taken.map((x) => x.name));
      onDays(run.results.flatMap((x) => (x.status === "saved" || x.status === "already" || x.status === "preview" ? x.dayIds : [])), run.saved);

      const report = reportOf(run.results);
      if (run.note) {
        report.extra.push({ name: "Monthly totals", detail: run.note });
        report.needsLook = true;
      }
      const total = run.results.length;
      const added = report.counts.added + report.counts.warning;
      if (report.allFailed) {
        void uploadResultDialog(report);
      } else if (report.needsLook) {
        toast.warning(`${added} of ${total} ${total === 1 ? "file" : "files"} added`, {
          id: UPLOAD_TOAST,
          description: report.counts.failed ? `${report.counts.failed} could not be added.` : itemDbOn ? "Added, with something to check." : "Read only: Supabase is not connected here.",
          duration: 10000,
          action: { label: "See details", onClick: () => void uploadResultDialog(report) },
        });
        void uploadResultDialog(report);
      } else {
        const days = run.results.reduce((t, x) => t + (x.status === "saved" ? x.days : 0), 0);
        toast.success(`${added} ${added === 1 ? "file" : "files"} added`, { id: UPLOAD_TOAST, description: `${days} outlet ${days === 1 ? "day" : "days"} saved to Supabase.`, duration: 6000 });
      }
    } catch (e) {
      reportError(e, { what: "read those files", dialog: true });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className={cn("flex flex-col gap-3 rounded-xl border-2 border-dashed bg-card p-5 shadow-sm transition-colors", names.length > 0 && "border-solid border-success/60", over && "border-solid border-primary bg-primary/5")}
      aria-busy={!!busy}
      onDragEnter={(e) => { e.preventDefault(); if (!busy) setOver(true); }}
      onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void go([...e.dataTransfer.files]); }}
    >
      <div className="flex min-h-8 items-start justify-between gap-3">
        <SourceLogo src={logo.src} name={logo.name} />
        <span className="shrink-0 text-xs text-muted-foreground">Optional</span>
      </div>
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <p className="text-xs text-muted-foreground">{itemDbOn ? "Read in your browser, then saved to your cloud." : "Supabase is not connected here: files are read and checked, but nothing is saved."}</p>
      {names.length ? (
        <ul aria-label={`Added this visit to ${title}`} className="text-xs font-medium break-all text-success">
          {names.slice(0, 2).map((n) => (
            <li key={n}>&#10003; {n}</li>
          ))}
          {names.length > 2 ? <li className="font-normal text-muted-foreground">and {names.length - 2} more</li> : null}
        </ul>
      ) : null}
      {busy ? <UploadProgressView stage={busy.stage} line={busy.stage === "saving" && busy.index >= busy.total ? "Almost done" : `File ${Math.min(busy.index + 1, busy.total)} of ${busy.total}`} frac={busy.frac} detail={busy.name} /> : null}
      <input
        ref={input}
        type="file"
        multiple
        accept=".xlsx,.xls"
        className="hidden"
        aria-label={`Choose files for ${title}`}
        onChange={(e) => {
          const f = [...(e.target.files || [])];
          e.target.value = "";
          void go(f);
        }}
      />
      <Button variant="outline" className="mt-auto self-start" disabled={!!busy} onClick={() => input.current?.click()}>
        <UploadIcon aria-hidden /> Upload files
      </Button>
    </div>
  );
}
