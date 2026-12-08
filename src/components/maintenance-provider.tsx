"use client";

// Maintenance mode. An admin flips a switch (stored in Supabase, so it reaches everyone) and the whole team is held out of
// the app behind a full-screen notice, so nobody uploads or edits data while the system is being fixed. Admins keep working,
// with a banner reminding them it is on. The switch lives in `app_settings` (key "maintenance"); the value is read on load,
// on window focus and every 20 seconds, so a change reaches other people's screens within about that long.

import { Wrench } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { DancingRobot } from "@/components/dancing-robot";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";

type Maint = { on: boolean; message: string; by: string; at: string };
type MaintCtx = Maint & {
  loading: boolean;
  /** True for an admin on a Supabase-backed app: the only case where the switch can be flipped. */
  canToggle: boolean;
  /** Returns null on success, or the error message. */
  setMaintenance: (on: boolean, message?: string) => Promise<string | null>;
};

const Ctx = createContext<MaintCtx | null>(null);
export const useMaintenance = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useMaintenance must be used inside MaintenanceProvider");
  return c;
};

const EMPTY: Maint = { on: false, message: "", by: "", at: "" };
const POLL_MS = 20_000;

export function MaintenanceProvider({ children }: { children: React.ReactNode }) {
  const { isAdmin, email, enabled } = useAuth();
  const [m, setM] = useState<Maint>(EMPTY);
  const [loading, setLoading] = useState(!!supabase);

  const read = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.from("app_settings").select("value").eq("key", "maintenance").maybeSingle();
    const v = (data?.value ?? {}) as Partial<Maint>;
    setM({ on: !!v.on, message: v.message ?? "", by: v.by ?? "", at: v.at ?? "" });
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    void read();
    const id = setInterval(() => void read(), POLL_MS);
    const onFocus = () => void read();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [read]);

  const setMaintenance = useCallback(
    async (on: boolean, message = "") => {
      if (!supabase) return null;
      const next: Maint = { on, message: message.trim(), by: email, at: new Date().toISOString() };
      const { error } = await supabase.from("app_settings").upsert({ key: "maintenance", value: next, updated_at: next.at, updated_by: email });
      if (error) return error.message;
      setM(next); // the admin who flipped it sees it at once; others pick it up on the next read
      return null;
    },
    [email],
  );

  const value = useMemo<MaintCtx>(() => ({ ...m, loading, canToggle: isAdmin && enabled, setMaintenance }), [m, loading, isAdmin, enabled, setMaintenance]);

  // Staff are held out while it is on; admins keep working behind a banner.
  if (m.on && !isAdmin) {
    return (
      <Ctx.Provider value={value}>
        <MaintenanceScreen m={m} />
      </Ctx.Provider>
    );
  }
  return (
    <Ctx.Provider value={value}>
      {m.on && isAdmin ? <AdminBanner onOff={() => void setMaintenance(false)} /> : null}
      {children}
    </Ctx.Provider>
  );
}

function MaintenanceScreen({ m }: { m: Maint }) {
  return (
    <div className="grid min-h-svh place-items-center bg-gradient-to-b from-primary/[0.07] to-background p-4">
      <div className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-8 text-center shadow-sm">
        <DancingRobot size={120} className="mx-auto text-primary" />
        <div className="mx-auto -mt-2 flex items-center justify-center gap-1.5 text-xs font-medium text-primary">
          <Wrench aria-hidden className="size-3.5" />
          <span>Our robot is on the job</span>
        </div>
        <h1 className="font-display text-xl font-bold">We’re doing some maintenance</h1>
        <p className="text-sm text-muted-foreground">{m.message || "The dashboard is being updated. Please check back in a little while — your data is safe."}</p>
        <p className="text-xs text-muted-foreground">You don’t need to do anything. This page will let you back in once it’s done.</p>
      </div>
    </div>
  );
}

function AdminBanner({ onOff }: { onOff: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-primary px-4 py-2 text-center text-sm font-medium text-primary-foreground">
      <Wrench aria-hidden className="size-4" />
      <span>Maintenance mode is ON — staff are locked out. Only admins can use the app.</span>
      <Button size="sm" variant="secondary" className="h-7" onClick={onOff}>
        Turn off
      </Button>
    </div>
  );
}
