"use client";

import { LogOut, Wrench } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { useMaintenance } from "@/components/maintenance-provider";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// The account menu: who is signed in, the maintenance switch for admins, and sign out.
export function UserMenu() {
  const { enabled, email, label, isAdmin, signOut } = useAuth();
  const { on: maintenanceOn, canToggle, setMaintenance } = useMaintenance();
  const shown = label || email;
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`Account menu for ${shown}`}
        title={shown}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground uppercase outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring"
      >
        {shown.charAt(0)}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 gap-1 p-2">
        <div className="px-2 py-1.5">
          <p className="text-xs text-muted-foreground">Signed in as</p>
          <p className="truncate text-sm font-medium" title={shown}>
            {shown}
          </p>
          <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${isAdmin ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>{isAdmin ? "Admin" : "Staff"}</span>
        </div>
        {canToggle ? (
          <>
            <div className="my-1 h-px bg-border" />
            <button
              type="button"
              onClick={() => void setMaintenance(!maintenanceOn)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Wrench aria-hidden className={`size-4 ${maintenanceOn ? "text-primary" : "text-muted-foreground"}`} />
              {maintenanceOn ? "Turn off maintenance" : "Turn on maintenance"}
            </button>
            <p className="px-2 pb-1 text-xs text-muted-foreground">{maintenanceOn ? "Staff are locked out now. Only admins can use the app." : "Lock staff out while you fix the system. Admins keep access."}</p>
          </>
        ) : null}
        <div className="my-1 h-px bg-border" />
        <button
          type="button"
          onClick={() => void signOut()}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <LogOut aria-hidden className="size-4 text-muted-foreground" />
          {enabled ? "Sign out" : "Reset session"}
        </button>
      </PopoverContent>
    </Popover>
  );
}
