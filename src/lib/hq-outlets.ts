// The 46 HQ outlets as the rule every file and every page uses. The names come from lib/outlet-locations (the `outlets` table).
import { outletLocations } from "@/lib/outlet-locations";
import { OUTLET_ALIASES } from "@/lib/outlet-aliases";
import { buildScope } from "@/lib/outlet-scope";

/** Checks a storage or branch name against the 46 HQ outlets. */
export const HQ = buildScope(
  outletLocations.map((l) => l.name),
  OUTLET_ALIASES,
);
/** The outlet keys of the 46 outlets, for asking Supabase for their days only. */
export const HQ_KEYS = outletLocations.map((l) => HQ.check(l.name)).flatMap((c) => (c.ok ? [c.key] : []));
/** Outlets whose stock files come from another system (Sabah). They are uploaded later, so they read "waiting for upload" until a file is in. */
export const WAITING_OUTLETS = ["Bundusan Sabah", "EG Mall Inanam Sabah"];
