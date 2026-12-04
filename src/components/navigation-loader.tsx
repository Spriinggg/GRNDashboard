"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useData } from "@/components/data-provider";
import { LoadingCard } from "@/components/loading-card";

// Shows the loading card while the app changes page, so a click never looks like nothing happened.
// A click on a link inside the app starts it. It ends when the new page is there and no days are still being fetched.
// A quick change never shows it (it waits a moment first), and once shown it stays a little so it does not flash.
const SHOW_AFTER_MS = 150;
const STAY_MS = 450;
const GIVE_UP_MS = 20_000;
// A change of page that is not a link (a button that calls router.push) says so with this, so it shows the card too.
export const startNavigation = (path: string) => window.dispatchEvent(new CustomEvent("app:navigate", { detail: path.split("?")[0] }));

export function NavigationLoader() {
  const pathname = usePathname();
  const { ranging, load } = useData();
  const [target, setTarget] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);

  // A click on a link to another page of this app.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return; // same page, or only a #hash
      setTarget(url.pathname);
    };
    const onNavigate = (e: Event) => setTarget((e as CustomEvent<string>).detail);
    document.addEventListener("click", onClick);
    window.addEventListener("app:navigate", onNavigate);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("app:navigate", onNavigate);
    };
  }, []);

  // Show it only if the change is not quick.
  useEffect(() => {
    if (!target) return;
    const t = setTimeout(() => setVisible(true), SHOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [target]);

  // End: the page has changed and nothing is being fetched. A short wait first, because a page asks for its days just after it opens.
  useEffect(() => {
    if (!target || pathname !== target || ranging) return;
    const t = setTimeout(
      () => {
        setTarget(null);
        setVisible(false);
      },
      visible ? STAY_MS : 350,
    );
    return () => clearTimeout(t);
  }, [target, pathname, ranging, visible]);

  // Never stay on screen for good, whatever happens.
  useEffect(() => {
    if (!target) return;
    const t = setTimeout(() => {
      setTarget(null);
      setVisible(false);
    }, GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [target]);

  // The first load of the data has its own card.
  if (!target || !visible || load.stage !== "done") return null;
  const known = ranging && load.total > 0 && load.done < load.total;
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="fixed inset-0 z-50 grid place-items-center bg-foreground/25 p-4 backdrop-blur-[2px] animate-in fade-in-0 duration-200">
      <LoadingCard value={known ? load.done / load.total : null} title="Opening the page" detail={known ? `${load.done.toLocaleString("en")} of ${load.total.toLocaleString("en")} outlet days` : "Getting everything ready"} />
    </div>
  );
}
