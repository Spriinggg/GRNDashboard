"use client";

import type { ComponentType } from "react";
import { useData } from "@/components/data-provider";

// A page that shows sales results remembers them (useMemo). When new sales are uploaded the remembered results are old, so the page is
// rebuilt with a new key. The page's own filters reset to their defaults at that moment, which is fine: it only happens after an upload.
export function withSalesVersion<P extends object>(Page: ComponentType<P>) {
  function SalesVersioned(props: P) {
    const { salesVer } = useData();
    return <Page key={salesVer} {...props} />;
  }
  SalesVersioned.displayName = `withSalesVersion(${Page.displayName || Page.name || "Page"})`;
  return SalesVersioned;
}
