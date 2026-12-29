"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { applyDraft, liveCase } from "@/lib/anomaly-cases";
import type { AnomalyCase, CaseDraft } from "@/lib/anomaly-cases";
import { readCases, saveCase } from "@/lib/anomaly-cases-db";
import type { Anomaly } from "@/lib/anomaly-detect";
import { anomalyKey } from "@/lib/anomaly-lines";
import { supabase } from "@/lib/supabase";

type Cases = Record<string, AnomalyCase>;

// Local-only mode has no Supabase, so there the follow-ups are kept in this browser.
const KEY = "anomaly-cases:v2";
function readLocal(): Cases {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}) as Cases;
  } catch {
    return {}; // storage blocked or not readable
  }
}
function saveLocal(about: Anomaly, draft: CaseDraft, by: string): Cases {
  const key = anomalyKey(about);
  const all = readLocal(); // read again, so a change made in another tab is not lost
  const was = all[key];
  const next = { ...all, [key]: applyDraft(was && liveCase(was, about), about, draft, by, new Date().toISOString()) };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

/**
 * The follow-ups by anomalyKey. `state` is "failed" when they could not be read: the statuses are then unknown, so nothing can be saved over them.
 * `save` gives null when it is saved, or what went wrong in words for the person.
 */
export function useAnomalyCases() {
  const { label } = useAuth();
  const [cases, setCases] = useState<Cases>({});
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  const reload = useCallback(async () => {
    try {
      setCases(supabase ? await readCases() : readLocal());
      setState("ready");
    } catch (e) {
      console.error("anomaly_cases read", e);
      setState((s) => (s === "ready" ? s : "failed")); // what was read before stays on the page
    }
  }, []);

  // Read again when the person comes back to the tab, so what others saved in the meantime shows.
  useEffect(() => {
    void reload();
    const back = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [reload]);

  const save = useCallback(
    async (about: Anomaly, draft: CaseDraft): Promise<string | null> => {
      if (!supabase) {
        try {
          setCases(saveLocal(about, draft, label));
          return null;
        } catch {
          return "This browser could not keep the change. Check that site storage is allowed.";
        }
      }
      if (state !== "ready") return "The follow-ups are not loaded, so nothing was saved. Load them again first.";
      const key = anomalyKey(about);
      try {
        // Somebody else may have saved this count while it was open here. Show theirs first, instead of writing over it.
        const latest = (await readCases(key))[key];
        if (latest && latest.at !== cases[key]?.at) {
          setCases((all) => ({ ...all, [key]: latest }));
          return `${latest.by} updated this count while you had it open. See the History, then save again if yours still fits.`;
        }
        await saveCase(about, draft);
      } catch (e) {
        console.error("anomaly_cases save", e);
        return "It could not be saved. Check the connection and try again. What you typed is still here.";
      }
      try {
        const now = await readCases(key);
        setCases((all) => ({ ...all, ...now }));
      } catch {
        void reload(); // it is saved; only showing it failed
      }
      return null;
    },
    [cases, label, reload, state],
  );

  return { cases, state, reload, save, me: label };
}
