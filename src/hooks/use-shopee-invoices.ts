"use client";

import { useCallback, useEffect, useState } from "react";
import { isMissingTable } from "@/lib/day-summary";
import { reportError } from "@/lib/notify";
import { supabase } from "@/lib/supabase";
import type { InvoiceRow } from "@/lib/shopee-fees";

export type ShopeeInvoices = {
  /** loading, ready, missing (the shopee_invoices table has not been created), error (it could not be read) */
  status: "loading" | "ready" | "missing" | "error";
  rows: InvoiceRow[];
  reload: () => void;
};

const COLUMNS = "invoice_no,store,period_from,period_to,invoice_date,description,amount,tax,total";
const PAGE = 1000; // Supabase returns at most 1000 rows to one request, so a longer table is read page by page in a fixed order

// The invoices of a whole year are about 1,800 small rows. They are read once and kept for the other pages that ask in the same visit.
let cache: InvoiceRow[] | null = null;

async function readAll(): Promise<InvoiceRow[]> {
  const rows: InvoiceRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase!
      .from("shopee_invoices")
      .select(COLUMNS)
      .order("invoice_no")
      .order("description")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const r of data ?? []) rows.push({ ...r, amount: Number(r.amount), tax: Number(r.tax), total: Number(r.total) });
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}

/** Reads the Shopee invoice lines (public.shopee_invoices). When the table is not there yet the page says so, it is not an error toast. */
export function useShopeeInvoices(): ShopeeInvoices {
  const [state, setState] = useState<{ status: ShopeeInvoices["status"]; rows: InvoiceRow[] }>(() => (cache ? { status: "ready", rows: cache } : { status: "loading", rows: [] }));
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!supabase) {
      setState({ status: "missing", rows: [] });
      return;
    }
    if (cache && tick === 0) return;
    let alive = true;
    setState((s) => ({ ...s, status: "loading" }));
    readAll()
      .then((rows) => {
        cache = rows;
        if (alive) setState({ status: "ready", rows });
      })
      .catch((e) => {
        if (!alive) return;
        if (isMissingTable(e)) setState({ status: "missing", rows: [] });
        else {
          reportError(e, { what: "load the Shopee invoices", retry: () => setTick((n) => n + 1) });
          setState({ status: "error", rows: [] });
        }
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  const reload = useCallback(() => {
    cache = null;
    setTick((n) => n + 1);
  }, []);

  return { ...state, reload };
}
