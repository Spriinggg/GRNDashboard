"use client";

import { clearSlimCache } from "@/lib/slim-cache";
import type { Session } from "@supabase/supabase-js";
import { Eye, EyeOff } from "lucide-react";
import Image from "next/image";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useIdleLogout } from "@/hooks/use-idle-logout";
import { supabase } from "@/lib/supabase";
import type { Role } from "@/lib/types";

// Set just before an automatic sign-out, so the sign-in page can say why.
const IDLE_FLAG = "signedOutReason";

type AuthCtx = {
  /** True when Supabase is configured, so a sign-in is required. */
  enabled: boolean;
  userId: string | null;
  email: string;
  /** Display name, falling back to the email. */
  label: string;
  role: Role;
  isAdmin: boolean;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthCtx | null>(null);
export const useAuth = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth must be used inside AuthProvider");
  return c;
};

// Without Supabase the app runs on this machine only, so the local user is treated as admin.
const LOCAL: AuthCtx = { enabled: false, userId: null, email: "guest@uspizza.local", label: "Local user", role: "admin", isAdmin: true, signOut: async () => window.location.assign("/") };

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<Role>("user");
  const [ready, setReady] = useState(!supabase);
  // True while the person arrived from a reset-password email and has not chosen a new password yet.
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!alive) return;
        setSession(data.session);
        setReady(true);
      })
      .catch(() => alive && setReady(true));
    const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => {
      if (ev === "PASSWORD_RECOVERY") setRecovering(true);
      setSession(s);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Display hint only. The database policies (see supabase/auth_setup.sql) are what really enforce admin rights.
  const uid = session?.user.id ?? null;
  useEffect(() => {
    if (!supabase || !uid) {
      setRole("user");
      return;
    }
    let alive = true;
    void supabase
      .from("profiles")
      .select("role")
      .eq("id", uid)
      .maybeSingle()
      .then(({ data }) => {
        if (alive) setRole(data?.role === "admin" ? "admin" : "user");
      });
    return () => {
      alive = false;
    };
  }, [uid]);

  const signOut = useCallback(async () => {
    try {
      await supabase?.auth.signOut();
    } finally {
      await clearSlimCache(); // the browser copy of the short days belongs to the person who was signed in
      window.location.assign("/");
    }
  }, []);

  // Shared-device safeguard: sign out after 15 minutes with no activity, and tell the sign-in page why.
  const idleSignOut = useCallback(() => {
    try {
      sessionStorage.setItem(IDLE_FLAG, "idle");
    } catch {
      /* storage blocked: still sign out, just without the notice */
    }
    void signOut();
  }, [signOut]);
  useIdleLogout(!!(supabase && session), idleSignOut);

  const value = useMemo<AuthCtx>(() => {
    if (!supabase) return LOCAL;
    const u = session?.user;
    const md = (u?.user_metadata ?? {}) as { full_name?: string; name?: string };
    const email = u?.email ?? "";
    return { enabled: true, userId: u?.id ?? null, email, label: md.full_name || md.name || email, role, isAdmin: role === "admin", signOut };
  }, [session, role, signOut]);

  if (!ready) return <div className="grid min-h-svh place-items-center text-sm text-muted-foreground">Loading…</div>;
  if (supabase && session && recovering) return <SetNewPassword onDone={() => setRecovering(false)} />;
  if (supabase && !session) return <SignIn />;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

type Mode = "in" | "up" | "forgot";

const HEADING: Record<Mode, [string, string]> = {
  in: ["Welcome back", "Sign in to view the US Pizza Operations Hub."],
  up: ["Create your account", "Create an account to get access."],
  forgot: ["Reset your password", "Enter your email and we will send you a link to choose a new password."],
};

/** The split screen shared by the sign-in and the set-new-password pages. */
function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-2">
      {/* Brand panel: desktop only. A faint pizza (rings and slice lines) sits behind the logo. */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-primary/[0.08] via-primary/[0.04] to-background lg:flex lg:flex-col lg:items-center lg:justify-center lg:px-12">
        <svg aria-hidden="true" viewBox="-200 -200 400 400" className="pointer-events-none absolute -bottom-40 -left-40 size-[34rem] text-primary opacity-[0.12]" fill="none" stroke="currentColor" strokeWidth="3">
          <circle r="190" />
          <circle r="165" strokeWidth="1.5" />
          <circle r="100" strokeWidth="1.5" />
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i * Math.PI) / 4;
            return <line key={i} x1={Math.cos(a) * 100} y1={Math.sin(a) * 100} x2={Math.cos(a) * 165} y2={Math.sin(a) * 165} strokeWidth="1.5" />;
          })}
        </svg>
        <svg aria-hidden="true" viewBox="-200 -200 400 400" className="pointer-events-none absolute -right-24 -top-24 size-80 text-primary opacity-[0.08]" fill="none" stroke="currentColor" strokeWidth="3">
          <circle r="190" />
          <circle r="150" strokeWidth="1.5" />
        </svg>
        <div className="relative flex max-w-md flex-col items-center gap-6 text-center">
          <Image src="/logo.png" alt="US Pizza" width={365} height={216} unoptimized priority className="h-28 w-auto" />
          <p className="font-display text-2xl font-bold leading-snug text-primary">Stock, sales and costs across every outlet, in one place.</p>
          <p className="text-sm text-muted-foreground">US Pizza Operations Hub</p>
        </div>
      </aside>

      <main className="grid place-items-center p-6">
        <div className="w-full max-w-sm space-y-5">
          <Image src="/logo.png" alt="US Pizza" width={365} height={216} unoptimized className="h-12 w-auto lg:hidden" />
          <div className="space-y-1">
            <h1 className="font-display text-3xl font-bold text-primary">{title}</h1>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

function PasswordInput({ value, onChange, show, onToggle, autoComplete, placeholder = "At least 6 characters", ariaLabel }: { value: string; onChange: (v: string) => void; show: boolean; onToggle: () => void; autoComplete: string; placeholder?: string; ariaLabel?: string }) {
  return (
    <div className="relative">
      <Input type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} required minLength={6} autoComplete={autoComplete} placeholder={placeholder} aria-label={ariaLabel} className="h-11 pr-11" />
      <button
        type="button"
        onClick={onToggle}
        aria-label={show ? "Hide password" : "Show password"}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

function SignIn() {
  const [mode, setMode] = useState<Mode>("in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  // Explain an automatic sign-out once, then forget it.
  useEffect(() => {
    try {
      if (sessionStorage.getItem(IDLE_FLAG) === "idle") {
        setNotice("You were signed out after 15 minutes of inactivity.");
        sessionStorage.removeItem(IDLE_FLAG);
      }
    } catch {
      /* storage blocked */
    }
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setErr("");
    setBusy(true);
    try {
      if (mode === "forgot") {
        // The reset link brings the person back to this site, where Supabase raises PASSWORD_RECOVERY.
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
        if (error) throw error;
        // The same words whether or not the email has an account, so the page does not reveal who is registered.
        setNotice("If that email has an account, a reset link is on its way. Check your inbox and spam folder.");
        setMode("in");
        return;
      }
      const creds = { email: email.trim(), password: pass };
      if (mode === "in") {
        const { error } = await supabase.auth.signInWithPassword(creds);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ ...creds, options: { data: { full_name: name.trim() } } });
        if (error) throw error;
        if (!data.session) {
          setErr("Account created. Check your email to confirm, then sign in.");
          setMode("in");
        }
      }
    } catch (x) {
      setErr(x instanceof Error ? x.message : mode === "forgot" ? "Could not send the reset link" : "Sign in failed");
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setErr("");
    if (m !== "in") setNotice("");
  };

  return (
    <AuthShell title={HEADING[mode][0]} subtitle={HEADING[mode][1]}>
      <form onSubmit={submit} className="space-y-5">
        {mode !== "forgot" ? (
          <div role="tablist" aria-label="Sign in or create account" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
            {(["in", "up"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => switchMode(m)}
                className={`h-9 rounded-lg text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${mode === m ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {m === "in" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>
        ) : null}

        {notice ? (
          <p role="status" className="rounded-lg bg-muted px-3 py-2 text-center text-sm text-muted-foreground">
            {notice}
          </p>
        ) : null}
        {mode === "up" ? (
          <label className="block space-y-1.5 text-sm font-medium">
            Name
            <Input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" placeholder="e.g. John Doe" className="h-11" />
          </label>
        ) : null}
        <label className="block space-y-1.5 text-sm font-medium">
          Email address
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="you@uspizza.com" className="h-11" />
        </label>
        {mode !== "forgot" ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-sm font-medium">
              <span>Password</span>
              {mode === "in" ? (
                <button type="button" onClick={() => switchMode("forgot")} className="font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                  Forgot password?
                </button>
              ) : null}
            </div>
            <PasswordInput value={pass} onChange={setPass} show={show} onToggle={() => setShow((v) => !v)} autoComplete={mode === "in" ? "current-password" : "new-password"} ariaLabel="Password" />
          </div>
        ) : null}
        {err ? (
          <p role="alert" className="text-sm text-danger">
            {err}
          </p>
        ) : null}
        <Button type="submit" className="h-11 w-full text-base" disabled={busy}>
          {busy ? "…" : mode === "in" ? "Sign in" : mode === "up" ? "Create account" : "Send reset link"}
        </Button>
        {mode === "forgot" ? (
          <button type="button" onClick={() => switchMode("in")} className="mx-auto block text-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            Back to sign in
          </button>
        ) : null}
      </form>
    </AuthShell>
  );
}

/** Shown after the person opens the link in a reset-password email: they are signed in, but must choose a new password first. */
function SetNewPassword({ onDone }: { onDone: () => void }) {
  const [pass, setPass] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (pass !== again) {
      setErr("The two passwords do not match.");
      return;
    }
    setErr("");
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pass });
      if (error) throw error;
      onDone(); // the session from the link is already signed in, so the dashboard opens
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not change the password");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Choose a new password" subtitle="Enter a new password for your account.">
      <form onSubmit={submit} className="space-y-5">
        <label className="block space-y-1.5 text-sm font-medium">
          New password
          <PasswordInput value={pass} onChange={setPass} show={show} onToggle={() => setShow((v) => !v)} autoComplete="new-password" />
        </label>
        <label className="block space-y-1.5 text-sm font-medium">
          Confirm new password
          <PasswordInput value={again} onChange={setAgain} show={show} onToggle={() => setShow((v) => !v)} autoComplete="new-password" placeholder="Type it again" />
        </label>
        {err ? (
          <p role="alert" className="text-sm text-danger">
            {err}
          </p>
        ) : null}
        <Button type="submit" className="h-11 w-full text-base" disabled={busy}>
          {busy ? "…" : "Save new password"}
        </Button>
      </form>
    </AuthShell>
  );
}
