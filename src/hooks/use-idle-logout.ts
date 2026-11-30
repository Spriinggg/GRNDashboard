"use client";

import { useEffect } from "react";

// Signs the person out after a stretch of no activity, as a shared-device safeguard. The last time the person did
// anything is kept in localStorage, so every tab shares one clock and a tab that was asleep is caught the moment it
// wakes. Writes are throttled, and a timer checks the clock on an interval and when a tab becomes visible again.
const STORE_KEY = "lastActive";
const WRITE_EVERY = 5_000; // at most one localStorage write this often, however much the mouse moves
const CHECK_EVERY = 30_000; // how often the idle clock is checked

const now = () => Date.now();
const readLast = () => {
  try {
    return Number(localStorage.getItem(STORE_KEY)) || 0;
  } catch {
    return 0;
  }
};
const writeLast = (t: number) => {
  try {
    localStorage.setItem(STORE_KEY, String(t));
  } catch {
    // private mode or storage blocked: the in-tab interval still runs, it just will not share across tabs
  }
};

/**
 * @param enabled   only arm the timer while signed in
 * @param onIdle    called once the person has been idle for `limitMs` (e.g. sign out)
 * @param limitMs   how long with no activity before `onIdle` fires (default 15 minutes)
 */
export function useIdleLogout(enabled: boolean, onIdle: () => void, limitMs = 15 * 60_000) {
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    let lastWrite = 0;
    let done = false;
    writeLast(now());

    const mark = () => {
      const t = now();
      if (t - lastWrite >= WRITE_EVERY) {
        lastWrite = t;
        writeLast(t);
      }
    };

    const check = () => {
      if (done) return;
      const last = readLast();
      if (last && now() - last >= limitMs) {
        done = true; // fire once, so a slow sign-out is not called again on the next tick
        onIdle();
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };

    const events = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "click"] as const;
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    document.addEventListener("visibilitychange", onVisible);
    const id = window.setInterval(check, CHECK_EVERY);

    return () => {
      events.forEach((e) => window.removeEventListener(e, mark));
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(id);
    };
  }, [enabled, onIdle, limitMs]);
}
