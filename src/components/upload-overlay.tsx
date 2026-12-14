"use client";

import { UploadProgressView } from "@/components/upload-progress";
import { useData } from "@/components/data-provider";
import { uploadFraction } from "@/lib/upload-report";

// While files are being read and saved: the page behind goes dim, so nothing else is started, and a ring in the middle shows how far
// the upload is. First it follows the files read, then the outlet days saved to Supabase.
export function UploadOverlay() {
  const { progress } = useData();
  if (!progress) return null;
  const reading = progress.stage === "reading";
  const line = reading ? `File ${Math.min(progress.done + 1, progress.total)} of ${progress.total}` : progress.total ? `${progress.done.toLocaleString("en")} of ${progress.total.toLocaleString("en")} outlet days` : "Almost done";
  const frac = uploadFraction({ stage: progress.stage, done: progress.done, total: progress.total });
  return <UploadProgressView stage={progress.stage} line={line} frac={frac} detail={reading && progress.name ? progress.name : undefined} />;
}
